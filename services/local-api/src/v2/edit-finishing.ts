import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { dirname, extname, isAbsolute, join } from "node:path";

export type FinishingCaptions = "off" | "important" | "all";
export type FinishingSfx = "off" | "subtle";

export interface FinishingSegment {
  startSec: number;
  endSec: number;
  hookScore: number;
  assetPath?: string | null | undefined;
}

export interface FinishEditInput {
  vocabulary?:string;
  outputPath: string;
  ffmpeg: string;
  whisper: string | null;
  model: string | null;
  language: "tr" | "en";
  captions: FinishingCaptions;
  sfx: FinishingSfx;
  customSoundId?: string;
  customSoundPath?: string;
  customSoundGain?: number;
  segments: FinishingSegment[];
  signal: AbortSignal;
}

export interface FinishingOptions {
  vocabulary?:string;
  captions: FinishingCaptions;
  sfx: FinishingSfx;
  customSoundId?: string;
  customSoundGain?: number;
}

interface SrtCue {
  startSec: number;
  endSec: number;
  text: string;
}

interface TimelineSpan {
  tlStart: number;
  tlEnd: number;
  duration: number;
  hookScore: number;
}

interface CutPoint {
  timeSec: number;
  score: number;
}

const CAPTIONS_RE = /^\s*\[Captions\]\s*(.+)$/i;
const SFX_RE = /^\s*\[SFX\]\s*(.+)$/i;
const CUSTOM_SFX_RE = /^\s*\[Custom SFX\]\s*(.+)$/i;
const CUSTOM_SOUND_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;
const URL_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]+:/;
const ALLOWED_AUDIO_EXTENSIONS = new Set([".wav", ".mp3", ".ogg", ".m4a", ".aac", ".flac"]);
const DEFAULT_CUSTOM_SFX_GAIN = 0.35;
const MIN_CUSTOM_SFX_GAIN = 0.05;
const MAX_CUSTOM_SFX_GAIN = 1.0;
const MAX_CUSTOM_SFX_DURATION_SEC = 2.0;

const EXTRACT_TIMEOUT_MS = 5 * 60 * 1000;
const WHISPER_TIMEOUT_MS = 10 * 60 * 1000;
const RENDER_TIMEOUT_MS = 10 * 60 * 1000;
const MAX_STDERR_CHARS = 16 * 1024;
const MAX_SRT_CUES = 4000;
const MAX_SFX_CUTS = 2;
const MIN_SFX_SPACING_SEC = 2.5;
const IMPORTANT_OVERLAP_TOLERANCE_SEC = 0.15;

export function isValidCustomSoundId(value: string): boolean {
  return CUSTOM_SOUND_ID_RE.test(value.trim());
}

export function clampCustomSoundGain(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_CUSTOM_SFX_GAIN;
  return Math.round(Math.min(MAX_CUSTOM_SFX_GAIN, Math.max(MIN_CUSTOM_SFX_GAIN, value)) * 100) / 100;
}

/**
 * Validates an approved local sound effect file path resolved by the caller's allowlist.
 * Rejects URLs, relative paths, unsupported extensions, null bytes, and missing/non-file paths.
 */
export function validateCustomSoundPath(filePath: string): string {
  const trimmed = filePath.trim();
  if (!trimmed) {
    throw new Error("Custom sound path is empty.");
  }
  if (trimmed.includes("\0")) {
    throw new Error("Custom sound path contains invalid null byte.");
  }
  if (trimmed.includes("://") || URL_SCHEME_RE.test(trimmed)) {
    throw new Error("Custom sound path must be a local file path, not a URL.");
  }
  if (!isAbsolute(trimmed)) {
    throw new Error("Custom sound path must be an absolute local file path.");
  }
  const ext = extname(trimmed).toLowerCase();
  if (!ALLOWED_AUDIO_EXTENSIONS.has(ext)) {
    throw new Error(`Unsupported custom sound file extension: ${ext || "(none)"}`);
  }
  if (!existsSync(trimmed) || !statSync(trimmed).isFile()) {
    throw new Error("Custom sound file was not found.");
  }
  return trimmed;
}

function matchCaptions(body: string): FinishingCaptions | null {
  if (/^\s*off\b/i.test(body)) return "off";
  if (/^\s*important\b/i.test(body)) return "important";
  if (/^\s*(all|full)\b/i.test(body)) return "all";
  return null;
}

function matchSfx(body: string): FinishingSfx | null {
  if (/^\s*off\b/i.test(body)) return "off";
  if (/^\s*subtle\b/i.test(body)) return "subtle";
  return null;
}

function parseCustomSfxLine(body: string): { id?: string; gain?: number } {
  if (!/^(?:id=)?[\w-]+(?:\s+gain=\d+(?:\.\d+)?)?$/i.test(body.trim())) return {};
  const idMatch = /\bid=([^\s;]+)/i.exec(body);
  const gainMatch = /\bgain=([0-9]+(?:\.[0-9]+)?)/i.exec(body);
  const rawId = idMatch ? idMatch[1] ?? "" : body.trim();
  if (!isValidCustomSoundId(rawId)) {
    return {};
  }
  const result: { id: string; gain?: number } = { id: rawId.trim() };
  if (gainMatch) {
    result.gain = clampCustomSoundGain(Number(gainMatch[1]));
  }
  return result;
}

/**
 * Parses `[Captions]`, `[SFX]`, and `[Custom SFX]` instruction lines matching
 * `apps/desktop/src/lib/editPreferences.ts`. Defaults captions and sfx to `"off"`.
 * Only accepts opaque allowlist IDs for custom SFX; never extracts raw file paths.
 */
export function parseFinishing(rulesText: string): FinishingOptions {
  const result: FinishingOptions = {
    captions: "off",
    sfx: "off"
  };
  if (!rulesText) return result;

  for (const line of rulesText.split(/\r?\n/)) {
    const captionsMatch = CAPTIONS_RE.exec(line);
    if (captionsMatch) {
      const value = matchCaptions(captionsMatch[1] ?? "");
      if (value) result.captions = value;
      continue;
    }
    const sfxMatch = SFX_RE.exec(line);
    if (sfxMatch) {
      const value = matchSfx(sfxMatch[1] ?? "");
      if (value) result.sfx = value;
      continue;
    }
    const customSfxMatch = CUSTOM_SFX_RE.exec(line);
    if (customSfxMatch) {
      const parsed = parseCustomSfxLine(customSfxMatch[1] ?? "");
      if (parsed.id) {
        result.customSoundId = parsed.id;
        if (parsed.gain !== undefined) {
          result.customSoundGain = parsed.gain;
        }
      }
    }
  }
  return result;
}

function createAbortError(message = "Edit finishing aborted."): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw createAbortError();
  }
}

function appendCapped(current: string, chunk: string, limit: number): string {
  const combined = current + chunk;
  return combined.length > limit ? combined.slice(combined.length - limit) : combined;
}

function runCommand(
  bin: string,
  args: string[],
  timeoutMs: number,
  signal: AbortSignal,
  label: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }

    const child = spawn(bin, args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true
    });

    let stderr = "";
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onAbort = () => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore kill failures on already-exited processes.
      }
      fail(createAbortError(`${label} aborted.`));
    };

    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Ignore kill failures on already-exited processes.
      }
      fail(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);

    signal.addEventListener("abort", onAbort, { once: true });

    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = appendCapped(stderr, chunk, MAX_STDERR_CHARS);
    });

    child.on("error", (err) => {
      fail(new Error(`${label} failed to start: ${err.message}`));
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (code === 0) {
        resolve();
        return;
      }
      const detail = stderr.trim().slice(-600);
      reject(new Error(detail ? `${label} failed (code ${code}): ${detail}` : `${label} failed (code ${code}).`));
    });
  });
}

function parseTimestampSec(raw: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*$/.exec(raw);
  if (!m) return null;
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  const seconds = Number(m[3]);
  const msRaw = (m[4] ?? "0").padEnd(3, "0");
  const millis = Number(msRaw);
  if (![hours, minutes, seconds, millis].every(Number.isFinite)) return null;
  return hours * 3600 + minutes * 60 + seconds + millis / 1000;
}

function formatSrtTimestamp(sec: number): string {
  const clampedMs = Math.max(0, Math.round(sec * 1000));
  const hours = Math.floor(clampedMs / 3_600_000);
  const remH = clampedMs % 3_600_000;
  const minutes = Math.floor(remH / 60_000);
  const remM = remH % 60_000;
  const seconds = Math.floor(remM / 1000);
  const millis = remM % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

function parseSrt(content: string): SrtCue[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  if (!normalized) return [];

  const blocks = normalized.split(/\n{2,}/);
  const cues: SrtCue[] = [];

  for (const block of blocks) {
    if (cues.length >= MAX_SRT_CUES) break;
    const lines = block.split("\n").map((l) => l.trimEnd());
    if (lines.length < 2) continue;

    let timeLineIdx = 0;
    if (/^\s*\d+\s*$/.test(lines[0] ?? "") && lines.length >= 3) {
      timeLineIdx = 1;
    }
    const timeLine = lines[timeLineIdx] ?? "";
    const arrowIdx = timeLine.indexOf("-->");
    if (arrowIdx === -1) continue;

    const startSec = parseTimestampSec(timeLine.slice(0, arrowIdx));
    const endSec = parseTimestampSec(timeLine.slice(arrowIdx + 3));
    if (startSec === null || endSec === null || endSec <= startSec) continue;

    const text = lines.slice(timeLineIdx + 1).join("\n").trim();
    if (!text) continue;

    cues.push({ startSec, endSec, text });
  }

  return cues;
}

function formatSrt(cues: SrtCue[]): string {
  return cues
    .map((cue, index) => `${index + 1}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text}\n`)
    .join("\n");
}

function buildTimeline(segments: FinishingSegment[]): { spans: TimelineSpan[]; totalDuration: number } {
  const spans: TimelineSpan[] = [];
  let cursor = 0;

  for (const seg of segments) {
    const duration = seg.endSec - seg.startSec;
    if (!Number.isFinite(duration) || duration <= 0) continue;
    const hookScore = Number.isFinite(seg.hookScore) ? Math.max(0, seg.hookScore) : 0;
    spans.push({
      tlStart: cursor,
      tlEnd: cursor + duration,
      duration,
      hookScore
    });
    cursor += duration;
  }

  return { spans, totalDuration: cursor };
}

function selectImportantSpans(spans: TimelineSpan[]): TimelineSpan[] {
  if (spans.length === 0) return [];
  const maxScore = Math.max(...spans.map((s) => s.hookScore));
  if (maxScore <= 0) return [];

  const isUnitScale = maxScore <= 1;
  const highThreshold = isUnitScale ? 0.75 : 75;
  const mediumThreshold = isUnitScale ? 0.6 : 60;

  const high = spans.filter((s) => s.hookScore >= highThreshold);
  if (high.length > 0) return high;

  const medium = spans.filter((s) => s.hookScore >= mediumThreshold);
  if (medium.length > 0) return medium;

  const targetCount = Math.max(1, Math.ceil(spans.length * 0.4));
  const sorted = spans
    .filter((s) => s.hookScore > 0)
    .slice()
    .sort((a, b) => b.hookScore - a.hookScore);
  return sorted.slice(0, targetCount).sort((a, b) => a.tlStart - b.tlStart);
}

function filterImportantCues(cues: SrtCue[], importantSpans: TimelineSpan[]): SrtCue[] {
  if (cues.length === 0 || importantSpans.length === 0) return [];
  return cues.filter((cue) =>
    importantSpans.some(
      (span) =>
        cue.endSec > span.tlStart - IMPORTANT_OVERLAP_TOLERANCE_SEC &&
        cue.startSec < span.tlEnd + IMPORTANT_OVERLAP_TOLERANCE_SEC
    )
  );
}

function selectSfxCuts(spans: TimelineSpan[], totalDuration: number): CutPoint[] {
  if (spans.length < 2 || totalDuration <= 0.6) return [];

  const candidates: CutPoint[] = [];
  for (let i = 1; i < spans.length; i += 1) {
    const prev = spans[i - 1];
    const curr = spans[i];
    if (!prev || !curr) continue;
    const timeSec = curr.tlStart;
    if (timeSec < 0.25 || timeSec > totalDuration - 0.35) continue;

    const jumpBonus = Math.max(0, curr.hookScore - prev.hookScore) * 0.25;
    const score = Math.max(prev.hookScore, curr.hookScore) + jumpBonus;
    candidates.push({ timeSec, score });
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => b.score - a.score || a.timeSec - b.timeSec);
  const picked: CutPoint[] = [];
  for (const cand of candidates) {
    if (picked.some((existing) => Math.abs(existing.timeSec - cand.timeSec) < MIN_SFX_SPACING_SEC)) {
      continue;
    }
    picked.push(cand);
    if (picked.length >= MAX_SFX_CUTS) break;
  }

  return picked.sort((a, b) => a.timeSec - b.timeSec);
}

function escapeFfmpegFilterPath(filePath: string): string {
  return filePath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function buildSynthesizedSfxSource(kind: "whoosh" | "impact"): string {
  if (kind === "whoosh") {
    return "anoisesrc=color=pink:amplitude=0.45:duration=0.26:sample_rate=48000,highpass=f=240,lowpass=f=1700,afade=t=in:st=0:d=0.09,afade=t=out:st=0.14:d=0.12,volume=0.08";
  }
  return "anoisesrc=color=brown:amplitude=0.55:duration=0.22:sample_rate=48000,highpass=f=45,lowpass=f=180,afade=t=in:st=0:d=0.015,afade=t=out:st=0.04:d=0.18,volume=0.12";
}

function assertValidOptions(input: FinishEditInput): string | null {
  if (input.captions !== "off" && input.captions !== "important" && input.captions !== "all") {
    throw new Error(`Unsupported captions mode: ${String(input.captions)}`);
  }
  if (input.sfx !== "off" && input.sfx !== "subtle") {
    throw new Error(`Unsupported SFX mode: ${String(input.sfx)}`);
  }
  if (!input.ffmpeg || !input.ffmpeg.trim()) {
    throw new Error("ffmpeg binary path is required for edit finishing.");
  }
  if (!input.outputPath || !input.outputPath.trim()) {
    throw new Error("outputPath is required for edit finishing.");
  }
  if (input.language !== "tr" && input.language !== "en") {
    throw new Error(`Unsupported finishing language: ${String(input.language)}`);
  }
  if (input.customSoundId !== undefined && input.customSoundId !== "") {
    if (!isValidCustomSoundId(input.customSoundId)) {
      throw new Error("Invalid custom sound ID format.");
    }
  }
  let validatedCustomSoundPath: string | null = null;
  if (input.customSoundPath !== undefined && input.customSoundPath.trim() !== "") {
    validatedCustomSoundPath = validateCustomSoundPath(input.customSoundPath);
  }
  if (input.captions !== "off") {
    if (!input.whisper || !input.whisper.trim()) {
      throw new Error("Local Whisper CLI is required for captions but is not configured.");
    }
    if (!input.model || !input.model.trim() || !existsSync(input.model)) {
      throw new Error("Local Whisper model file is required for captions but was not found.");
    }
  }
  return validatedCustomSoundPath;
}

/**
 * Postprocesses a rendered temporary MP4 in place (atomically replaced on success only):
 * - Optional local Whisper CLI `-osrt` caption generation + ffmpeg `subtitles` burn-in
 * - Optional subtle synthesized non-musical whoosh/impact SFX or approved local custom SFX at up to 2 important cuts
 * Preserves the original file on any error or abort and cleans up all temporary files.
 */
export async function finishEdit(input: FinishEditInput): Promise<void> {
  throwIfAborted(input.signal);
  const validatedCustomSoundPath = assertValidOptions(input);

  const wantsSfx = input.sfx === "subtle" || validatedCustomSoundPath !== null;
  if (input.captions === "off" && !wantsSfx) {
    return;
  }

  const outputStat = await stat(input.outputPath).catch(() => null);
  if (!outputStat || !outputStat.isFile()) {
    throw new Error(`Rendered output file not found: ${input.outputPath}`);
  }

  const { spans, totalDuration } = buildTimeline(input.segments);
  const sfxCuts = wantsSfx ? selectSfxCuts(spans, totalDuration) : [];
  const customSoundGain = clampCustomSoundGain(input.customSoundGain);

  const needsCaptions = input.captions !== "off";
  if (!needsCaptions && sfxCuts.length === 0) {
    return;
  }

  const tempDir = await mkdtemp(join(dirname(input.outputPath), ".atris-finish-"));
  const wavPath = join(tempDir, "audio.wav");
  const srtBase = join(tempDir, "captions");
  const rawSrtPath = `${srtBase}.srt`;
  const burnSrtCandidate = join(tempDir, "burn.srt");
  const tempOutPath = join(tempDir, "finished.mp4");

  try {
    let burnSrtPath: string | null = null;

    if (needsCaptions) {
      const whisperBin = input.whisper!;
      const modelPath = input.model!;

      await runCommand(
        input.ffmpeg,
        [
          "-hide_banner",
          "-nostdin",
          "-nostats",
          "-v",
          "error",
          "-i",
          input.outputPath,
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          "-c:a",
          "pcm_s16le",
          "-y",
          wavPath
        ],
        EXTRACT_TIMEOUT_MS,
        input.signal,
        "Extract finishing WAV"
      );

      throwIfAborted(input.signal);

      const threads = String(Math.min(8, Math.max(2, cpus().length)));
      await runCommand(
        whisperBin,
        [
          "-m",
          modelPath,
          "-f",
          wavPath,
          "-l",
          input.language,
          "-t",
          threads,
          ...(input.vocabulary ? ["--prompt",input.vocabulary] : []),
          "-osrt",
          "-of",
          srtBase,
          "-np"
        ],
        WHISPER_TIMEOUT_MS,
        input.signal,
        "Whisper SRT transcription"
      );

      throwIfAborted(input.signal);

      if (!existsSync(rawSrtPath)) {
        throw new Error("Whisper CLI did not produce an SRT subtitle file.");
      }

      const rawSrt = await readFile(rawSrtPath, "utf8");
      const allCues = parseSrt(rawSrt);
      const selectedCues =
        input.captions === "important"
          ? filterImportantCues(allCues, selectImportantSpans(spans))
          : allCues;

      if (selectedCues.length > 0) {
        await writeFile(burnSrtCandidate, formatSrt(selectedCues), "utf8");
        burnSrtPath = burnSrtCandidate;
      }
    }

    if (!burnSrtPath && sfxCuts.length === 0) {
      return;
    }

    throwIfAborted(input.signal);

    const ffArgs: string[] = [
      "-hide_banner",
      "-nostdin",
      "-nostats",
      "-v",
      "error",
      "-i",
      input.outputPath
    ];

    for (let i = 0; i < sfxCuts.length; i += 1) {
      if (validatedCustomSoundPath) {
        ffArgs.push("-protocol_whitelist", "file", "-i", validatedCustomSoundPath);
      } else {
        const kind = i === 0 ? "whoosh" : "impact";
        ffArgs.push("-f", "lavfi", "-i", buildSynthesizedSfxSource(kind));
      }
    }

    const subtitleStyle =
      "FontName=Segoe UI,FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=36";
    const subtitleFilter = burnSrtPath
      ? `subtitles='${escapeFfmpegFilterPath(burnSrtPath)}':charenc=UTF-8:force_style='${subtitleStyle}'`
      : null;

    if (sfxCuts.length > 0) {
      const filterParts: string[] = [];
      const mixInputs: string[] = ["[0:a]"];

      for (let i = 0; i < sfxCuts.length; i += 1) {
        const cut = sfxCuts[i];
        if (!cut) continue;
        const offsetSec = i === 0 ? Math.max(0, cut.timeSec - 0.12) : cut.timeSec;
        const delayMs = Math.max(0, Math.round(offsetSec * 1000));
        const label = `sfx${i}`;
        if (validatedCustomSoundPath) {
          filterParts.push(
            `[${i + 1}:a]atrim=0:${MAX_CUSTOM_SFX_DURATION_SEC.toFixed(1)},asetpts=PTS-STARTPTS,volume=${customSoundGain.toFixed(2)},aformat=sample_rates=48000:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[${label}]`
          );
        } else {
          filterParts.push(
            `[${i + 1}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[${label}]`
          );
        }
        mixInputs.push(`[${label}]`);
      }

      filterParts.push(
        `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0[aout]`
      );

      if (subtitleFilter) {
        filterParts.push(`[0:v:0]${subtitleFilter}[vout]`);
        ffArgs.push("-filter_complex", filterParts.join(";"));
        ffArgs.push("-map", "[vout]", "-map", "[aout]");
      } else {
        ffArgs.push("-filter_complex", filterParts.join(";"));
        ffArgs.push("-map", "0:v:0", "-map", "[aout]");
      }
    } else if (subtitleFilter) {
      ffArgs.push("-vf", subtitleFilter);
    }

    if (subtitleFilter) {
      ffArgs.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p");
    } else {
      ffArgs.push("-c:v", "copy");
    }

    if (sfxCuts.length > 0) {
      ffArgs.push("-c:a", "aac", "-b:a", "192k");
    } else {
      ffArgs.push("-c:a", "copy");
    }

    ffArgs.push("-movflags", "+faststart", "-y", tempOutPath);

    await runCommand(input.ffmpeg, ffArgs, RENDER_TIMEOUT_MS, input.signal, "Finish MP4 render");

    throwIfAborted(input.signal);

    const finishedStat = await stat(tempOutPath).catch(() => null);
    if (!finishedStat || !finishedStat.isFile() || finishedStat.size === 0) {
      throw new Error("Finished MP4 output was empty or missing.");
    }

    await rename(tempOutPath, input.outputPath);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
