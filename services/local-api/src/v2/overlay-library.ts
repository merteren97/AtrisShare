import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { z } from "zod";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { V2Store } from "./store.js";

export const OVERLAY_DIR_NAME = "overlay-library";
export const OVERLAY_OUTPUT_EXT = ".gif";
export const OVERLAY_OUTPUT_FORMAT = "gif";
export const OVERLAY_OUTPUT_MIME = "image/gif";
export const MAX_OVERLAY_BYTES = 8 * 1024 * 1024;
export const MAX_OVERLAY_DURATION_SEC = 2;
export const MAX_OVERLAY_DIMENSION_PX = 480;
export const BUILTIN_OVERLAY_PRESETS = ["wow", "oops"] as const;

const MAX_BASE64_LENGTH = Math.ceil(MAX_OVERLAY_BYTES / 3) * 4;
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const INDEX_FILE_NAME = "index.json";

export interface OverlayEntry {
  id: string;
  name: string;
}

const uploadSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[^\\/\x00-\x1f]+\.(png|jpe?g|gif|webp)$/i),
  data: z
    .string()
    .min(8)
    .max(MAX_BASE64_LENGTH)
    .regex(/^[a-zA-Z0-9+/]+={0,2}$/)
}).strict();

function getOverlayDir(store: V2Store): string {
  return join(store.getDataDirectory(), OVERLAY_DIR_NAME);
}

function getIndexPath(store: V2Store): string {
  return join(getOverlayDir(store), INDEX_FILE_NAME);
}

function resolveSafeOverlayFile(folder: string, id: string): string {
  const base = resolve(folder);
  const target = resolve(base, `${id}${OVERLAY_OUTPUT_EXT}`);
  if (!target.startsWith(`${base}${sep}`)) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  return target;
}

function isSupportedImageHeader(buf: Buffer): boolean {
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return true;
  }
  if (buf.length >= 6) {
    const header = buf.subarray(0, 6).toString("ascii");
    if (header === "GIF87a" || header === "GIF89a") {
      return true;
    }
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return true;
  }
  return false;
}

async function readIndex(store: V2Store): Promise<OverlayEntry[]> {
  try {
    const raw = await readFile(getIndexPath(store), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const entries: OverlayEntry[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === "object" &&
        typeof (item as OverlayEntry).id === "string" &&
        typeof (item as OverlayEntry).name === "string" &&
        UUID_RE.test((item as OverlayEntry).id)
      ) {
        entries.push({
          id: (item as OverlayEntry).id,
          name: (item as OverlayEntry).name
        });
      }
    }
    return entries;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") {
      return [];
    }
    throw err;
  }
}

async function writeIndex(store: V2Store, entries: OverlayEntry[]): Promise<void> {
  const folder = getOverlayDir(store);
  await mkdir(folder, { recursive: true });
  const target = getIndexPath(store);
  const tmp = join(folder, `.index.${randomUUID()}.tmp`);
  await writeFile(tmp, JSON.stringify(entries, null, 2), "utf8");
  try {
    await rename(tmp, target);
  } catch (err) {
    await unlink(tmp).catch(() => undefined);
    throw err;
  }
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

export async function overlayList(store: V2Store): Promise<OverlayEntry[]> {
  const folder = getOverlayDir(store);
  const entries = await readIndex(store);
  const available: OverlayEntry[] = [];
  for (const entry of entries) {
    const file = resolveSafeOverlayFile(folder, entry.id);
    if (await fileExists(file)) {
      available.push(entry);
    }
  }
  return available;
}

export async function overlayPath(store: V2Store, id: string): Promise<string> {
  if (!UUID_RE.test(id)) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  const entries = await readIndex(store);
  if (!entries.some((entry) => entry.id === id)) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  const file = resolveSafeOverlayFile(getOverlayDir(store), id);
  if (!(await fileExists(file))) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  return file;
}

export async function overlayImport(
  store: V2Store,
  ffmpeg: string,
  body: unknown
): Promise<OverlayEntry> {
  const { name, data } = uploadSchema.parse(body);
  const bytes = Buffer.from(data, "base64");
  if (bytes.length === 0 || bytes.length > MAX_OVERLAY_BYTES || !isSupportedImageHeader(bytes)) {
    throw new WorkspaceError(400, "invalid_overlay");
  }

  const id = randomUUID();
  const folder = getOverlayDir(store);
  await mkdir(folder, { recursive: true });
  const outputPath = resolveSafeOverlayFile(folder, id);

  try {
    // Decode only the supplied bytes from stdin so playlists/files/network cannot be opened.
    await new Promise<void>((resolvePromise, reject) => {
      const proc = spawn(
        ffmpeg,
        [
          "-nostdin",
          "-v", "error",
          "-protocol_whitelist", "pipe",
          "-i", "pipe:0",
          "-map", "0:v:0",
          "-an", "-sn", "-dn",
          "-t", String(MAX_OVERLAY_DURATION_SEC),
          "-vf", `fps=15,scale='min(${MAX_OVERLAY_DIMENSION_PX},iw)':'min(${MAX_OVERLAY_DIMENSION_PX},ih)':force_original_aspect_ratio=decrease`,
          "-loop", "0",
          "-f", OVERLAY_OUTPUT_FORMAT,
          "-n",
          outputPath
        ],
        { windowsHide: true, timeout: 30000, stdio: ["pipe", "ignore", "ignore"] }
      );
      proc.on("error", () => reject(new WorkspaceError(503, "ffmpeg_not_installed")));
      proc.stdin.on("error", () => {}); // Decoder can exit early at the duration limit.
      proc.on("close", (code) => {
        if (code === 0) resolvePromise();
        else reject(new WorkspaceError(400, "invalid_overlay"));
      });
      proc.stdin.end(bytes);
    });

    const entries = await readIndex(store);
    const created: OverlayEntry = { id, name };
    entries.push(created);
    await writeIndex(store, entries);
    return created;
  } catch (err) {
    await unlink(outputPath).catch(() => undefined);
    throw err;
  }
}

export async function overlayDelete(store: V2Store, id: string): Promise<void> {
  if (!UUID_RE.test(id)) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  const entries = await readIndex(store);
  const next = entries.filter((entry) => entry.id !== id);
  if (next.length === entries.length) {
    throw new WorkspaceError(404, "overlay_not_found");
  }
  const file = resolveSafeOverlayFile(getOverlayDir(store), id);
  await unlink(file).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
  });
  await writeIndex(store, next);
}
