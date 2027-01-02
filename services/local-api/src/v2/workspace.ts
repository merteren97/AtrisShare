import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, readdirSync, statSync } from "node:fs";
import { copyFile, mkdir, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { homedir } from "node:os";
import { basename, delimiter, extname, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { V2Store } from "./store.js";
import type { ImportMode, MediaToolSource, MediaToolsStatus, ThumbnailOption, V2Media, V2ProjectDetail, V2Segment, WhisperModelId } from "./types.js";
import { listInstalledWhisperModels } from "./media-analyzer.js";

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB
const MAX_CUSTOM_THUMB_BYTES = 4 * 1024 * 1024; // 4 MiB
const YOUTUBE_THUMB_TARGET_BYTES = 1_900_000; // Safely under YouTube's 2 MiB (2_097_152) limit
const CUSTOM_THUMB_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;

const MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".wmv": "video/x-ms-wmv"
};

export interface ProbeMetadata {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
}

export function mimeTypeForPath(filePath: string): string {
  const ext = extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? "application/octet-stream";
}

function sanitizeFilename(raw: string): string {
  const base = basename(raw).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim();
  const ext = extname(base).toLowerCase();
  const stem = base.slice(0, base.length - ext.length).replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "media";
  const safeExt = ext.replace(/[^a-z0-9.]/g, "").slice(0, 12) || ".mp4";
  return `${stem}-${randomUUID().slice(0, 8)}${safeExt}`;
}

export interface ProjectDirs {
  root: string;
  source: string;
  exports: string;
  thumbs: string;
}

export interface ResolvedMediaTool {
  path: string | null;
  source: MediaToolSource;
}

function isRegularFile(filePath: string): boolean {
  try {
    return existsSync(filePath) && statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function candidateFilenames(name: "ffmpeg" | "ffprobe" | "whisper"): string[] {
  const isWin = process.platform === "win32";
  if (name === "whisper") {
    return isWin
      ? ["whisper-cli.exe", "whisper.exe", "main.exe"]
      : ["whisper-cli", "whisper", "main"];
  }
  return [isWin ? `${name}.exe` : name];
}

function findInDirs(dirs: string[], filenames: string[]): string | null {
  for (const dir of dirs) {
    if (!dir) continue;
    for (const filename of filenames) {
      const candidate = join(dir, filename);
      if (isRegularFile(candidate)) return candidate;
    }
  }
  return null;
}

function findInSubdirsShallow(parentDir: string, matchRe: RegExp, filenames: string[]): string | null {
  try {
    if (!existsSync(parentDir)) return null;
    const entries = readdirSync(parentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !matchRe.test(entry.name)) continue;
      const pkgDir = join(parentDir, entry.name);
      const direct = findInDirs([pkgDir, join(pkgDir, "bin"), join(pkgDir, "Release")], filenames);
      if (direct) return direct;
      try {
        const subEntries = readdirSync(pkgDir, { withFileTypes: true });
        for (const sub of subEntries) {
          if (!sub.isDirectory()) continue;
          const subDir = join(pkgDir, sub.name);
          const nested = findInDirs([subDir, join(subDir, "bin"), join(subDir, "Release")], filenames);
          if (nested) return nested;
        }
      } catch {
        // Ignore unreadable nested directory
      }
    }
  } catch {
    // Ignore unreadable parent directory
  }
  return null;
}

export function resolveMediaToolBinary(
  name: "ffmpeg" | "ffprobe" | "whisper",
  dataDirectory: string
): ResolvedMediaTool {
  const filenames = candidateFilenames(name);

  // 1. Managed tools directory
  if (dataDirectory) {
    const managedDirs = name === "whisper"
      ? [
          join(dataDirectory, "tools", "whisper"),
          join(dataDirectory, "tools", "whisper", "Release"),
          join(dataDirectory, "tools", "whisper", "bin")
        ]
      : [
          join(dataDirectory, "tools", `ffmpeg-b6.1.1-${process.platform}-${process.arch}`)
        ];
    const managedMatch = findInDirs(managedDirs, filenames);
    if (managedMatch) return { path: managedMatch, source: "managed" };
  }

  // 2. System PATH
  const rawPath = process.env.PATH ?? process.env.Path ?? "";
  if (rawPath) {
    const pathDirs = rawPath.split(delimiter).map(d => d.trim()).filter(Boolean);
    const pathMatch = findInDirs(pathDirs, filenames);
    if (pathMatch) return { path: pathMatch, source: "system" };
  }

  // 3. Common Windows install folders
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local");
    const userProfile = process.env.USERPROFILE ?? homedir();
    const programData = process.env.ProgramData ?? "C:\\ProgramData";
    const commonDirs = [
      join(localAppData, "Microsoft", "WinGet", "Links"),
      "C:\\ffmpeg\\bin",
      join(userProfile, "scoop", "shims"),
      join(programData, "chocolatey", "bin"),
      join(userProfile, ".local", "bin")
    ];
    const commonMatch = findInDirs(commonDirs, filenames);
    if (commonMatch) return { path: commonMatch, source: "system" };

    const wingetPackages = join(localAppData, "Microsoft", "WinGet", "Packages");
    const pkgMatch = name === "whisper"
      ? findInSubdirsShallow(wingetPackages, /whisper/i, filenames)
      : findInSubdirsShallow(wingetPackages, /ffmpeg/i, filenames);
    if (pkgMatch) return { path: pkgMatch, source: "system" };
  }

  return { path: null, source: null };
}

export function detectMediaToolsStatus(
  dataDirectory: string,
  preferredWhisperModel: WhisperModelId | null = null
): MediaToolsStatus {
  const ffmpeg = resolveMediaToolBinary("ffmpeg", dataDirectory);
  const ffprobe = resolveMediaToolBinary("ffprobe", dataDirectory);
  const whisper = resolveMediaToolBinary("whisper", dataDirectory);
  const installedWhisperModels = dataDirectory ? listInstalledWhisperModels(dataDirectory) : [];
  const activeWhisperModel = preferredWhisperModel ?? "large-v3-turbo-q5_0";
  const whisperModelInstalled = installedWhisperModels.includes(activeWhisperModel);
  return {
    ffmpeg: ffmpeg.path,
    ffprobe: ffprobe.path,
    whisper: whisper.path,
    ffmpegAvailable: Boolean(ffmpeg.path),
    ffprobeAvailable: Boolean(ffprobe.path),
    whisperAvailable: Boolean(whisper.path),
    ffmpegSource: ffmpeg.source,
    ffprobeSource: ffprobe.source,
    whisperSource: whisper.source,
    whisperModel: activeWhisperModel,
    whisperModelInstalled,
    installedWhisperModels
  };
}

export class WorkspaceManager {
  private ffprobePath: string | null = null;
  private ffmpegPath: string | null = null;

  constructor(private readonly store: V2Store, toolPaths: { ffmpegPath?: string | null | undefined; ffprobePath?: string | null | undefined } = {}) {
    this.ffmpegPath = toolPaths.ffmpegPath ?? null;
    this.ffprobePath = toolPaths.ffprobePath ?? null;
  }

  getDataDirectory(): string {
    return this.store.getDataDirectory();
  }

  getMediaToolsStatus(): MediaToolsStatus {
    return detectMediaToolsStatus(this.store.getDataDirectory(), this.store.getSettings().whisperModel);
  }

  getFfmpegBin(): string {
    if (this.ffmpegPath && isRegularFile(this.ffmpegPath)) return this.ffmpegPath;
    const resolved = resolveMediaToolBinary("ffmpeg", this.store.getDataDirectory());
    if (resolved.path) {
      this.ffmpegPath = resolved.path;
      return resolved.path;
    }
    return this.ffmpegPath || "ffmpeg";
  }

  getFfprobeBin(): string {
    if (this.ffprobePath && isRegularFile(this.ffprobePath)) return this.ffprobePath;
    const resolved = resolveMediaToolBinary("ffprobe", this.store.getDataDirectory());
    if (resolved.path) {
      this.ffprobePath = resolved.path;
      return resolved.path;
    }
    return this.ffprobePath || "ffprobe";
  }

  getWhisperBin(): string | null {
    return resolveMediaToolBinary("whisper", this.store.getDataDirectory()).path;
  }

  getProjectDirs(projectId: string): ProjectDirs {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(projectId)) {
      throw new WorkspaceError(400, "invalid_project_id");
    }
    const workspaceRoot = resolve(this.store.getSettings().workspaceRoot);
    const root = join(workspaceRoot, "projects", projectId);
    return {
      root,
      source: join(root, "source"),
      exports: join(root, "exports"),
      thumbs: join(root, "thumbs")
    };
  }

  getThumbPath(projectId: string, mediaId: string): string {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(mediaId)) {
      throw new WorkspaceError(400, "invalid_media_id");
    }
    return join(this.getProjectDirs(projectId).thumbs, `${mediaId}.jpg`);
  }

  getSegmentThumbPath(projectId: string, segmentId: string, seekSec?: number): string {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(segmentId)) {
      throw new WorkspaceError(400, "invalid_segment_id");
    }
    const suffix = seekSec !== undefined && Number.isFinite(seekSec)
      ? `-${Math.round(Math.max(0, seekSec) * 10)}`
      : "";
    return join(this.getProjectDirs(projectId).thumbs, `seg-${segmentId}${suffix}.jpg`);
  }

  private runFfmpegThumbnail(inputPath: string, outputPath: string, seekSec: number): Promise<boolean> {
    return new Promise(resolveThumb => {
      const args = [
        "-y",
        "-ss", String(seekSec),
        "-i", inputPath,
        "-vframes", "1",
        "-vf", "scale=480:-2",
        "-q:v", "4",
        outputPath
      ];
      let child;
      try {
        child = spawn(this.getFfmpegBin(), args, { windowsHide: true, stdio: "ignore" });
      } catch {
        resolveThumb(false);
        return;
      }
      const timer = setTimeout(() => {
        child.kill();
        resolveThumb(false);
      }, 10_000);
      child.on("error", () => {
        clearTimeout(timer);
        resolveThumb(false);
      });
      child.on("close", code => {
        clearTimeout(timer);
        if (code !== 0) {
          resolveThumb(false);
          return;
        }
        try {
          resolveThumb(existsSync(outputPath) && statSync(outputPath).size > 0);
        } catch {
          resolveThumb(false);
        }
      });
    });
  }

  async extractThumbnail(projectId: string, sourceFilePath: string, mediaId: string): Promise<string | null> {
    const thumbPath = this.getThumbPath(projectId, mediaId);
    const okAtHalf = await this.runFfmpegThumbnail(sourceFilePath, thumbPath, 0.5);
    if (okAtHalf) return thumbPath;

    const okAtStart = await this.runFfmpegThumbnail(sourceFilePath, thumbPath, 0);
    if (okAtStart) return thumbPath;

    await this.removeMediaFile(thumbPath);
    return null;
  }

  async extractSegmentThumbnail(
    projectId: string,
    segmentId: string,
    sourceFilePath: string,
    seekSec: number
  ): Promise<string | null> {
    const dirs = this.getProjectDirs(projectId);
    await mkdir(dirs.thumbs, { recursive: true });
    const safeSeek = Math.max(0, Number.isFinite(seekSec) ? seekSec : 0);
    const thumbPath = this.getSegmentThumbPath(projectId, segmentId, safeSeek);
    if (existsSync(thumbPath) && statSync(thumbPath).size > 0) return thumbPath;

    const okAtSeek = await this.runFfmpegThumbnail(sourceFilePath, thumbPath, safeSeek);
    if (okAtSeek) return thumbPath;

    if (safeSeek > 0) {
      const okAtStart = await this.runFfmpegThumbnail(sourceFilePath, thumbPath, 0);
      if (okAtStart) return thumbPath;
    }

    await this.removeMediaFile(thumbPath);
    return null;
  }

  private appendThumbnailOption(
    project: V2ProjectDetail,
    thumbnail: ThumbnailOption
  ): V2ProjectDetail {
    const currentOpts = project.youtubePackage.thumbnailOptions;
    const nextOpts = currentOpts.length >= 12
      ? [...currentOpts.slice(currentOpts.length - 11), thumbnail]
      : [...currentOpts, thumbnail];
    const nextPkg = {
      ...project.youtubePackage,
      thumbnailOptions: nextOpts,
      thumbnailDataUrl: thumbnail.dataUrl
    };
    return this.store.updateProject(project.id, { youtubePackage: nextPkg })!;
  }

  async compressThumbnailToLimit(
    buf: Buffer,
    workDir: string,
    mimeExt = "jpeg"
  ): Promise<{ buffer: Buffer; mime: string }> {
    const normalizedExt = mimeExt.toLowerCase();
    const originalMime =
      normalizedExt === "png"
        ? "image/png"
        : normalizedExt === "webp"
          ? "image/webp"
          : normalizedExt === "svg+xml"
            ? "image/svg+xml"
            : "image/jpeg";

    if (buf.length <= YOUTUBE_THUMB_TARGET_BYTES && normalizedExt !== "svg+xml") {
      return { buffer: buf, mime: originalMime };
    }

    await mkdir(workDir, { recursive: true });
    const fileExt =
      normalizedExt === "png"
        ? "png"
        : normalizedExt === "webp"
          ? "webp"
          : normalizedExt === "svg+xml"
            ? "svg"
            : "jpg";
    const stamp = randomUUID().slice(0, 8);
    const inPath = join(workDir, `thumb-in-${stamp}.${fileExt}`);
    const outPath = join(workDir, `thumb-out-${stamp}.jpg`);

    try {
      await writeFile(inPath, buf);
      for (const quality of [3, 5, 7, 10, 14]) {
        const ok = await new Promise<boolean>(resolveCompress => {
          const args = [
            "-y",
            "-i", inPath,
            "-vf", "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease",
            "-frames:v", "1",
            "-q:v", String(quality),
            outPath
          ];
          let child;
          try {
            child = spawn(this.getFfmpegBin(), args, { windowsHide: true, stdio: "ignore" });
          } catch {
            resolveCompress(false);
            return;
          }
          const timer = setTimeout(() => {
            child.kill();
            resolveCompress(false);
          }, 15_000);
          child.on("error", () => {
            clearTimeout(timer);
            resolveCompress(false);
          });
          child.on("close", code => {
            clearTimeout(timer);
            if (code !== 0) {
              resolveCompress(false);
              return;
            }
            try {
              resolveCompress(existsSync(outPath) && statSync(outPath).size > 0);
            } catch {
              resolveCompress(false);
            }
          });
        });

        if (!ok) {
          break;
        }
        const compressed = await readFile(outPath);
        if (compressed.length > 0 && compressed.length <= YOUTUBE_THUMB_TARGET_BYTES) {
          return { buffer: compressed, mime: "image/jpeg" };
        }
      }
      return { buffer: buf, mime: originalMime };
    } finally {
      await unlink(inPath).catch(() => undefined);
      await unlink(outPath).catch(() => undefined);
    }
  }

  async saveCustomThumbnail(
    projectId: string,
    dataUrl: string,
    label?: string
  ): Promise<{ thumbnail: ThumbnailOption; project: V2ProjectDetail }> {
    const project = this.store.getProject(projectId);
    if (!project) throw new WorkspaceError(404, "project_not_found");

    const trimmed = dataUrl.trim();
    const match = CUSTOM_THUMB_DATA_URL_RE.exec(trimmed);
    if (!match || !match[1] || !match[2]) {
      throw new WorkspaceError(400, "invalid_thumbnail_data_url");
    }
    const decoded = Buffer.from(match[2], "base64");
    if (decoded.length === 0) {
      throw new WorkspaceError(400, "invalid_thumbnail_data_url");
    }
    if (decoded.length > MAX_CUSTOM_THUMB_BYTES) {
      throw new WorkspaceError(400, "thumbnail_too_large");
    }

    let finalDataUrl = trimmed;
    if (decoded.length > YOUTUBE_THUMB_TARGET_BYTES) {
      const dirs = await this.ensureProjectDirs(projectId);
      const compressed = await this.compressThumbnailToLimit(decoded, dirs.thumbs, match[1]);
      if (compressed.buffer !== decoded) {
        finalDataUrl = `data:${compressed.mime};base64,${compressed.buffer.toString("base64")}`;
      }
    }

    const thumbnail: ThumbnailOption = {
      id: `thumb-${randomUUID().slice(0, 8)}`,
      label: label?.trim().slice(0, 100) || "Custom Thumbnail",
      style: "custom",
      dataUrl: finalDataUrl
    };

    const updated = this.appendThumbnailOption(project, thumbnail);
    return { thumbnail, project: updated };
  }

  async capturePlayheadThumbnail(
    projectId: string,
    mediaId: string,
    timestampSec: number
  ): Promise<{ thumbnail: ThumbnailOption; project: V2ProjectDetail }> {
    const project = this.store.getProject(projectId);
    if (!project) throw new WorkspaceError(404, "project_not_found");

    const media = this.store.getMedia(projectId, mediaId);
    if (!media) throw new WorkspaceError(404, "media_not_found");
    if (!existsSync(media.filePath)) throw new WorkspaceError(404, "media_file_missing");

    const dirs = await this.ensureProjectDirs(projectId);
    const safeSec = Math.max(0, Number.isFinite(timestampSec) ? timestampSec : 0);
    const tempOut = join(dirs.thumbs, `capture-${randomUUID().slice(0, 8)}.jpg`);

    try {
      const result = await new Promise<"ok" | "enoent" | "failed">(resolveCapture => {
        const args = [
          "-y",
          "-ss", String(safeSec),
          "-i", media.filePath,
          "-vframes", "1",
          "-vf", "scale=1280:-2",
          "-q:v", "3",
          tempOut
        ];
        let child;
        try {
          child = spawn(this.getFfmpegBin(), args, { windowsHide: true, stdio: "ignore" });
        } catch {
          resolveCapture("enoent");
          return;
        }
        const timer = setTimeout(() => {
          child.kill();
          resolveCapture("failed");
        }, 15_000);
        child.on("error", (err: NodeJS.ErrnoException) => {
          clearTimeout(timer);
          resolveCapture(err.code === "ENOENT" ? "enoent" : "failed");
        });
        child.on("close", code => {
          clearTimeout(timer);
          if (code === 0 && existsSync(tempOut)) {
            try {
              resolveCapture(statSync(tempOut).size > 0 ? "ok" : "failed");
              return;
            } catch {
              resolveCapture("failed");
              return;
            }
          }
          resolveCapture("failed");
        });
      });

      if (result === "enoent") {
        throw new WorkspaceError(500, "ffmpeg_not_installed");
      }
      if (result !== "ok") {
        throw new WorkspaceError(500, "frame_capture_failed");
      }

      const jpegBuf = await readFile(tempOut);
      if (jpegBuf.length > MAX_CUSTOM_THUMB_BYTES) {
        throw new WorkspaceError(400, "thumbnail_too_large");
      }
      const dataUrl = `data:image/jpeg;base64,${jpegBuf.toString("base64")}`;
      const mins = Math.floor(safeSec / 60);
      const secs = Math.floor(safeSec % 60);
      const timeLabel = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

      const thumbnail: ThumbnailOption = {
        id: `thumb-${randomUUID().slice(0, 8)}`,
        label: `Frame ${timeLabel}`,
        style: "frame",
        dataUrl
      };

      const updated = this.appendThumbnailOption(project, thumbnail);
      return { thumbnail, project: updated };
    } finally {
      await unlink(tempOut).catch(() => undefined);
    }
  }

  async ensureProjectDirs(projectId: string): Promise<ProjectDirs> {
    const dirs = this.getProjectDirs(projectId);
    await Promise.all([
      mkdir(dirs.source, { recursive: true }),
      mkdir(dirs.exports, { recursive: true }),
      mkdir(dirs.thumbs, { recursive: true })
    ]);
    return dirs;
  }

  async removeProjectDirs(projectId: string): Promise<void> {
    try {
      const dirs = this.getProjectDirs(projectId);
      if (existsSync(dirs.root)) {
        await rm(dirs.root, { recursive: true, force: true });
      }
    } catch {
      // Best-effort cleanup
    }
  }

  async probeMedia(filePath: string): Promise<ProbeMetadata> {
    const fallback: ProbeMetadata = {
      durationSec: 15,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true
    };
    return new Promise(resolveProbe => {
      const args = [
        "-v", "error",
        "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate",
        "-of", "json",
        filePath
      ];
      let child;
      try {
        child = spawn(this.getFfprobeBin(), args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        resolveProbe(fallback);
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const timer = setTimeout(() => { child.kill(); resolveProbe(fallback); }, 8_000);
      child.on("error", () => { clearTimeout(timer); resolveProbe(fallback); });
      child.stdout.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total < 1024 * 1024) chunks.push(chunk);
      });
      child.on("close", code => {
        clearTimeout(timer);
        if (code !== 0) { resolveProbe(fallback); return; }
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
            format?: { duration?: string };
            streams?: Array<{ codec_type?: string; width?: number; height?: number; r_frame_rate?: string }>;
          };
          const streams = parsed.streams ?? [];
          const video = streams.find(s => s.codec_type === "video");
          const audio = streams.find(s => s.codec_type === "audio");
          const rawDuration = Number(parsed.format?.duration ?? 0);
          let fps = 30;
          if (video?.r_frame_rate) {
            const [num, den] = video.r_frame_rate.split("/").map(Number);
            if (num && den && den > 0) fps = Math.round((num / den) * 100) / 100;
          }
          resolveProbe({
            durationSec: Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration * 100) / 100 : fallback.durationSec,
            width: video?.width && video.width > 0 ? video.width : fallback.width,
            height: video?.height && video.height > 0 ? video.height : fallback.height,
            fps: Number.isFinite(fps) && fps > 0 ? fps : fallback.fps,
            hasAudio: Boolean(audio)
          });
        } catch {
          resolveProbe(fallback);
        }
      });
    });
  }

  async importLocalPaths(projectId: string, paths: string[], modeOverride?: ImportMode): Promise<V2Media[]> {
    if (!this.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    const mode = modeOverride ?? this.store.getSettings().importMode;
    const dirs = await this.ensureProjectDirs(projectId);
    const results: V2Media[] = [];

    for (const rawPath of paths) {
      const sourcePath = resolve(rawPath);
      let info;
      try {
        info = await stat(sourcePath);
      } catch {
        throw new WorkspaceError(400, "source_file_not_found");
      }
      if (!info.isFile()) throw new WorkspaceError(400, "source_not_a_file");

      const originalName = basename(sourcePath);
      const filename = sanitizeFilename(originalName);
      const destPath = join(dirs.source, filename);

      if (mode === "move") {
        try {
          await rename(sourcePath, destPath);
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code === "EXDEV") {
            await copyFile(sourcePath, destPath);
            await unlink(sourcePath);
          } else {
            throw err;
          }
        }
      } else {
        await copyFile(sourcePath, destPath);
      }

      const finalStat = await stat(destPath);
      const probe = await this.probeMedia(destPath);
      const mediaId = randomUUID();
      const thumbPath = await this.extractThumbnail(projectId, destPath, mediaId);
      const media = this.store.addMedia({
        id: mediaId,
        projectId,
        filename,
        originalName,
        filePath: destPath,
        mimeType: mimeTypeForPath(destPath),
        bytes: finalStat.size,
        durationSec: probe.durationSec,
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        hasAudio: probe.hasAudio,
        thumbPath
      });
      results.push(media);
    }

    return results;
  }

  async importRawUpload(projectId: string, rawFilename: string, stream: IncomingMessage): Promise<V2Media> {
    if (!this.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    const declaredLength = Number(stream.headers["content-length"] ?? 0);
    if (declaredLength > MAX_UPLOAD_BYTES) throw new WorkspaceError(413, "body_too_large");

    const dirs = await this.ensureProjectDirs(projectId);
    const originalName = basename(rawFilename || "upload.mp4");
    const filename = sanitizeFilename(originalName);
    const destPath = join(dirs.source, filename);
    const tempPath = `${destPath}.part`;

    let written = 0;
    const out = createWriteStream(tempPath, { flags: "w" });
    try {
      stream.on("data", (chunk: Buffer) => {
        written += chunk.length;
        if (written > MAX_UPLOAD_BYTES) {
          stream.destroy(new WorkspaceError(413, "body_too_large"));
        }
      });
      await pipeline(stream, out);
      await rename(tempPath, destPath);
    } catch (err) {
      await unlink(tempPath).catch(() => undefined);
      if (err instanceof WorkspaceError) throw err;
      throw new WorkspaceError(500, "upload_failed");
    }

    const finalStat = await stat(destPath);
    const probe = await this.probeMedia(destPath);
    const mediaId = randomUUID();
    const thumbPath = await this.extractThumbnail(projectId, destPath, mediaId);
    return this.store.addMedia({
      id: mediaId,
      projectId,
      filename,
      originalName,
      filePath: destPath,
      mimeType: mimeTypeForPath(destPath),
      bytes: finalStat.size,
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      hasAudio: probe.hasAudio,
      thumbPath
    });
  }

  isManagedProjectFile(projectId: string, filePath: string): boolean {
    if (!filePath || !filePath.trim()) return false;
    const dirs = this.getProjectDirs(projectId);
    const normalize = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
    const root = normalize(dirs.root);
    const target = normalize(filePath);
    const rel = relative(root, target);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  }

  async removeMediaFile(
    filePath: string,
    options?: { projectId?: string }
  ): Promise<{ deleted: boolean; skippedUnmanaged?: boolean; error?: string }> {
    if (options?.projectId && !this.isManagedProjectFile(options.projectId, filePath)) {
      return { deleted: false, skippedUnmanaged: true };
    }
    if (!existsSync(filePath)) {
      return { deleted: false };
    }
    const retryableCodes = new Set(["EBUSY", "EPERM", "EACCES"]);
    const backoffs = [80, 160, 320];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        await unlink(filePath);
        return { deleted: true };
      } catch (err) {
        const code = (err as NodeJS.ErrnoException)?.code;
        if (code === "ENOENT") {
          return { deleted: false };
        }
        if (attempt < backoffs.length && code && retryableCodes.has(code)) {
          await new Promise(resolveWait => setTimeout(resolveWait, backoffs[attempt]));
          continue;
        }
        const message = err instanceof Error ? err.message : String(err);
        return { deleted: false, error: message };
      }
    }
    return { deleted: false };
  }
}

export function streamMediaRange(req: IncomingMessage, res: ServerResponse, filePath: string, mimeTypeOverride?: string): void {
  if (!existsSync(filePath)) {
    throw new WorkspaceError(404, "media_file_missing");
  }
  const fileStat = statSync(filePath);
  const fileSize = fileStat.size;
  const contentType = mimeTypeOverride ?? mimeTypeForPath(filePath);
  const range = req.headers.range;

  if (!range) {
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": fileSize,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store"
    });
    createReadStream(filePath).pipe(res);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match) {
    res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
    res.end();
    return;
  }

  const startStr = match[1] ?? "";
  const endStr = match[2] ?? "";
  let start = 0;
  let end = fileSize - 1;

  if (startStr === "" && endStr !== "") {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
      res.end();
      return;
    }
    start = Math.max(0, fileSize - suffix);
  } else {
    start = startStr ? Number(startStr) : 0;
    end = endStr ? Math.min(Number(endStr), fileSize - 1) : fileSize - 1;
  }

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= fileSize) {
    res.writeHead(416, { "Content-Range": `bytes */${fileSize}` });
    res.end();
    return;
  }

  const chunkSize = end - start + 1;
  res.writeHead(206, {
    "Content-Type": contentType,
    "Content-Length": chunkSize,
    "Content-Range": `bytes ${start}-${end}/${fileSize}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store"
  });
  createReadStream(filePath, { start, end }).pipe(res);
}

export function resolveSegmentSourcePath(
  project: Pick<V2ProjectDetail, "media">,
  segment: Pick<V2Segment, "mediaId" | "assetPath">
): string | null {
  const rawAsset = typeof segment.assetPath === "string" ? segment.assetPath.trim() : "";
  if (rawAsset && existsSync(rawAsset)) {
    return rawAsset;
  }
  const media = project.media.find(m => m.id === segment.mediaId);
  if (media && existsSync(media.filePath)) {
    return media.filePath;
  }
  return null;
}
