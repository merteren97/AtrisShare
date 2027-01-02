import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { cpus } from "node:os";
import { dirname, extname, isAbsolute, join } from "node:path";

import type { VerticalFramingMode, ZoomStyle } from "./visual-edit.js";
import type { CaptionTheme, FreezeEffectMode, ShortCaptionWord } from "./types.js";

export type FinishingCaptions = "off" | "important" | "all";
export type FinishingSfx = "off" | "subtle" | "punchy";

export interface FinishingSegment {
  startSec: number;
  endSec: number;
  hookScore: number;
  assetPath?: string | null | undefined;
}

export interface SpeakerColorSpan {
  startSec: number;
  endSec: number;
  role: "mic" | "discord" | "other";
}

export interface FinishEditInput {
  portrait?:boolean;
  overlayId?:string;
  overlayFile?:string;
  vocabulary?:string;
  hookText?: string;
  hookDurationSec?: number;
  hookY?: number;
  captionY?: number;
  captionTheme?: CaptionTheme;
  customWords?: ShortCaptionWord[];
  freezeEffect?: FreezeEffectMode;
  freezeAtSec?: number;
  speakerSpans?: SpeakerColorSpan[];
  highlightWords?: string[];
  outputPath: string;
  ffmpeg: string;
  whisper: string | null;
  model: string | null;
  language: "tr" | "en";
  captions: FinishingCaptions;
  animatedCaptions?: boolean;
  sfx: FinishingSfx;
  customSoundId?: string;
  customSoundPath?: string;
  customSoundGain?: number;
  zoomOffsetsSec?: number[];
  segments: FinishingSegment[];
  signal: AbortSignal;
}

export interface FinishingOptions {
  overlayId?:string;
  vocabulary?:string;
  showHookBanner?: boolean;
  captionY?: number;
  hookY?: number;
  captionTheme?: CaptionTheme;
  freezeEffect?: FreezeEffectMode;
  captions: FinishingCaptions;
  animatedCaptions?: boolean;
  sfx: FinishingSfx;
  customSoundId?: string;
  customSoundGain?: number;
  framingMode?: VerticalFramingMode;
  zoomStyle?: ZoomStyle;
  zoomStrength?: number;
  shortsCount?: number;
}

export interface TimedWord {
  startSec: number;
  endSec: number;
  text: string;
  emphasize?: boolean;
  speaker?: "mic" | "discord" | "other";
}

export interface AnimatedCue {
  startSec: number;
  endSec: number;
  words: TimedWord[];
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

export interface CutPoint {
  timeSec: number;
  score: number;
  kind?: "whoosh" | "impact";
}

const CAPTIONS_RE = /^\s*\[Captions\]\s*(.+)$/i;
const ANIMATED_CAPTIONS_RE = /^\s*\[Animated Captions\]\s*(.+)$/i;
const SFX_RE = /^\s*\[SFX\]\s*(.+)$/i;
const CUSTOM_SFX_RE = /^\s*\[Custom SFX\]\s*(.+)$/i;
const FRAMING_RE = /^\s*\[Framing\]\s*(.+)$/i;
const ZOOM_STYLE_RE = /^\s*\[Zoom Style\]\s*(.+)$/i;
const ZOOM_STRENGTH_RE = /^\s*\[Zoom Strength\]\s*(.+)$/i;
const SHORTS_COUNT_RE = /^\s*\[Shorts Count\]\s*(.+)$/i;
const HOOK_BANNER_RE = /^\s*\[Hook Banner\]\s*(.+)$/i;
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
const MAX_SFX_CUTS_SUBTLE = 4;
const MAX_SFX_CUTS_PUNCHY = 7;
const MIN_SFX_SPACING_SUBTLE_SEC = 2.2;
const MIN_SFX_SPACING_PUNCHY_SEC = 1.5;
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

function matchToggle(body: string): boolean | null {
  if (/^\s*(on|true|yes|1)\b/i.test(body)) return true;
  if (/^\s*(off|false|no|0)\b/i.test(body)) return false;
  return null;
}

function matchSfx(body: string): FinishingSfx | null {
  if (/^\s*off(?=$|[\s,.;:—–-])/i.test(body)) return "off";
  if (/^\s*(punchy|strong|güçlü|guclu)(?=$|[\s,.;:—–-])/i.test(body)) return "punchy";
  if (/^\s*(subtle|hafif)(?=$|[\s,.;:—–-])/i.test(body)) return "subtle";
  return null;
}

function matchFramingMode(body: string): VerticalFramingMode | null {
  const m = /^\s*(smart_follow|blur_bg|roomy_crop|action_crop|center_crop|full_fit|split_zoom)\b/i.exec(body);
  return m ? (m[1]!.toLowerCase() as VerticalFramingMode) : null;
}

function matchZoomStyle(body: string): ZoomStyle | null {
  const m = /^\s*(off|punch|dramatic|smooth_hold|crash)\b/i.exec(body);
  return m ? (m[1]!.toLowerCase() as ZoomStyle) : null;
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
  const overlayId=rulesText.match(/^\[Overlay\] (wow|oops|[a-f0-9-]{36})\s*$/m)?.[1];
  if(overlayId) result.overlayId=overlayId;

  for (const line of rulesText.split(/\r?\n/)) {
    const captionsMatch = CAPTIONS_RE.exec(line);
    if (captionsMatch) {
      const value = matchCaptions(captionsMatch[1] ?? "");
      if (value) result.captions = value;
      continue;
    }
    const animatedMatch = ANIMATED_CAPTIONS_RE.exec(line);
    if (animatedMatch) {
      const value = matchToggle(animatedMatch[1] ?? "");
      if (value !== null) result.animatedCaptions = value;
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
      continue;
    }
    const framingMatch = FRAMING_RE.exec(line);
    if (framingMatch) {
      const value = matchFramingMode(framingMatch[1] ?? "");
      if (value) result.framingMode = value;
      continue;
    }
    const zoomStyleMatch = ZOOM_STYLE_RE.exec(line);
    if (zoomStyleMatch) {
      const value = matchZoomStyle(zoomStyleMatch[1] ?? "");
      if (value) result.zoomStyle = value;
      continue;
    }
    const zoomStrengthMatch = ZOOM_STRENGTH_RE.exec(line);
    if (zoomStrengthMatch) {
      const raw = Number((zoomStrengthMatch[1] ?? "").trim().match(/^\d+(?:\.\d+)?/)?.[0]);
      if (Number.isFinite(raw)) {
        result.zoomStrength = Math.round(Math.min(1.65, Math.max(1.10, raw)) * 100) / 100;
      }
      continue;
    }
    const shortsCountMatch = SHORTS_COUNT_RE.exec(line);
    if (shortsCountMatch) {
      const raw = Number((shortsCountMatch[1] ?? "").trim().match(/^\d+/)?.[0]);
      if (Number.isFinite(raw) && raw >= 1) {
        result.shortsCount = Math.min(20, Math.round(raw));
      }
      continue;
    }
    const hookBannerMatch = HOOK_BANNER_RE.exec(line);
    if (hookBannerMatch) {
      const value = matchToggle(hookBannerMatch[1] ?? "");
      if (value !== null) result.showHookBanner = value;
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
  label: string,
  options?: { cwd?: string; env?: NodeJS.ProcessEnv }
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(createAbortError());
      return;
    }

    const child = spawn(bin, args, {
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
      ...(options?.cwd ? { cwd: options.cwd } : {}),
      ...(options?.env ? { env: options.env } : {})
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

const MAX_ANIMATED_WORDS_PER_CUE = 3;
const MAX_ANIMATED_CHARS_PER_CUE = 22;
const ANIMATED_PHRASE_GAP_SEC = 0.35;
const WHISPER_SPECIAL_TOKEN_RE = /^\[.*\]$/;
const APOSTROPHE_SUFFIX_RE = /^['’`]/;
const PUNCTUATION_ONLY_RE = /^[,.;:!?…%)]+$/;

export function toTurkishUpper(text: string): string {
  return text.replace(/i/g, "İ").replace(/ı/g, "I").toUpperCase();
}

export function customWordsToAnimatedCues(words: ShortCaptionWord[]): AnimatedCue[] {
  const timed: TimedWord[] = [];
  for (const w of words) {
    if (w.muted) continue;
    const text = escapeAssText(w.text);
    if (!text) continue;
    const startSec = Math.max(0, Number.isFinite(w.startSec) ? w.startSec : 0);
    const endSec = Math.max(startSec + 0.08, Number.isFinite(w.endSec) ? w.endSec : startSec + 0.3);
    timed.push({
      startSec,
      endSec,
      text,
      ...(w.emphasize ? { emphasize: true } : {}),
      ...(w.speaker ? { speaker: w.speaker } : {})
    });
  }
  return groupWordsIntoCues(timed);
}

function distributeWordsWeighted(words: TimedWord[], startSec: number, endSec: number): TimedWord[] {
  const safeStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const minDur = Math.max(0.08, words.length * 0.04);
  const safeEnd = Math.max(safeStart + minDur, Number.isFinite(endSec) ? endSec : safeStart + minDur);
  const duration = safeEnd - safeStart;
  const totalWeight = words.reduce((acc, w) => acc + Math.max(1, w.text.length), 0);
  let cursor = safeStart;
  return words.map((word, idx) => {
    const share = (Math.max(1, word.text.length) / totalWeight) * duration;
    const wStart = cursor;
    const wEnd = idx === words.length - 1 ? safeEnd : Math.min(safeEnd, cursor + share);
    cursor = wEnd;
    return {
      startSec: wStart,
      endSec: Math.max(wStart + 0.01, wEnd),
      text: word.text,
      ...(word.emphasize ? { emphasize: true } : {}),
      ...(word.speaker ? { speaker: word.speaker } : {})
    };
  });
}

/**
 * Ensures word timings are strictly monotonic, non-zero-width, and non-overlapping
 * inside `[cueStartSec, cueEndSec]`. When Whisper `-ojf` emits missing, collapsed,
 * or overlapping token offsets, gracefully redistributes windows by character length.
 */
export function normalizeTimedWords(
  words: TimedWord[],
  cueStartSec: number,
  cueEndSec: number
): TimedWord[] {
  if (words.length === 0) return [];
  const cleaned = words
    .map((w) => ({
      startSec: Number.isFinite(w.startSec) ? Math.max(0, w.startSec) : Number.NaN,
      endSec: Number.isFinite(w.endSec) ? Math.max(0, w.endSec) : Number.NaN,
      text: escapeAssText(w.text),
      ...(w.emphasize ? { emphasize: true } : {}),
      ...(w.speaker ? { speaker: w.speaker } : {})
    }))
    .filter((w) => w.text.length > 0);
  if (cleaned.length === 0) return [];

  const firstStart = Number.isFinite(cleaned[0]!.startSec) ? cleaned[0]!.startSec : 0;
  const lastEnd = Number.isFinite(cleaned[cleaned.length - 1]!.endSec) ? cleaned[cleaned.length - 1]!.endSec : firstStart + 0.2;
  const rangeStart = Number.isFinite(cueStartSec) ? Math.max(0, cueStartSec) : firstStart;
  const rangeEnd = Number.isFinite(cueEndSec) && cueEndSec > rangeStart ? cueEndSec : Math.max(rangeStart + 0.08, lastEnd);

  let valid = true;
  let prevEnd = -1;
  for (const w of cleaned) {
    if (!Number.isFinite(w.startSec) || !Number.isFinite(w.endSec)) {
      valid = false;
      break;
    }
    if (w.endSec <= w.startSec + 0.005) {
      valid = false;
      break;
    }
    if (prevEnd >= 0 && w.startSec < prevEnd - 0.005) {
      valid = false;
      break;
    }
    prevEnd = w.endSec;
  }

  if (!valid) {
    return distributeWordsWeighted(cleaned, rangeStart, rangeEnd);
  }

  return cleaned.map((w, idx) => {
    const startSec = idx === 0 ? w.startSec : Math.max(w.startSec, cleaned[idx - 1]!.endSec);
    const endSec = Math.max(startSec + 0.01, w.endSec);
    return {
      startSec,
      endSec,
      text: w.text,
      ...(w.emphasize ? { emphasize: true } : {}),
      ...(w.speaker ? { speaker: w.speaker } : {})
    };
  });
}

export function escapeAssText(text: string): string {
  return text
    .replace(/[\0-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    .replace(/\r?\n/g, " ")
    .replace(/\\/g, "/")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatAssTimestamp(sec: number): string {
  const clampedCs = Math.max(0, Math.round((Number.isFinite(sec) ? sec : 0) * 100));
  const hours = Math.floor(clampedCs / 360_000);
  const remH = clampedCs % 360_000;
  const minutes = Math.floor(remH / 6_000);
  const remM = remH % 6_000;
  const seconds = Math.floor(remM / 100);
  const cs = remM % 100;
  return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function groupWordsIntoCues(words: TimedWord[]): AnimatedCue[] {
  if (words.length === 0) return [];
  const cues: AnimatedCue[] = [];
  let bucket: TimedWord[] = [];
  let bucketChars = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    const first = bucket[0]!;
    const last = bucket[bucket.length - 1]!;
    cues.push({
      startSec: first.startSec,
      endSec: Math.max(last.endSec, first.startSec + 0.05),
      words: bucket
    });
    bucket = [];
    bucketChars = 0;
  };

  for (const word of words) {
    if (cues.length >= MAX_SRT_CUES) break;
    const cleaned = escapeAssText(word.text);
    if (!cleaned) continue;
    const safeWord: TimedWord = {
      startSec: Math.max(0, word.startSec),
      endSec: Math.max(word.startSec, word.endSec),
      text: cleaned,
      ...(word.emphasize ? { emphasize: true } : {}),
      ...(word.speaker ? { speaker: word.speaker } : {})
    };

    const prev = bucket[bucket.length - 1];
    const gap = prev ? safeWord.startSec - prev.endSec : 0;
    const endsSentence = prev ? /[.!?…]$/.test(prev.text) : false;
    const projectedChars = bucketChars + (bucket.length > 0 ? 1 : 0) + safeWord.text.length;

    if (
      bucket.length > 0 &&
      (gap > ANIMATED_PHRASE_GAP_SEC ||
        endsSentence ||
        bucket.length >= MAX_ANIMATED_WORDS_PER_CUE ||
        projectedChars > MAX_ANIMATED_CHARS_PER_CUE)
    ) {
      flush();
    }

    bucket.push(safeWord);
    bucketChars += (bucket.length > 1 ? 1 : 0) + safeWord.text.length;
  }

  flush();
  return cues;
}

/**
 * Parses whisper.cpp `-ojf` full JSON output into real timed word-level phrase cues.
 * Merges subword continuation tokens and ignores bracketed special tokens (`[_BEG_]`, `[BLANK_AUDIO]`, etc.).
 */
export function parseWhisperJsonCues(rawJson: string): AnimatedCue[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson.replace(/^\uFEFF/, ""));
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const transcription = (parsed as { transcription?: unknown }).transcription;
  if (!Array.isArray(transcription)) return [];

  const allWords: TimedWord[] = [];

  for (const seg of transcription) {
    if (!seg || typeof seg !== "object") continue;
    const segObj = seg as {
      offsets?: { from?: unknown; to?: unknown };
      tokens?: unknown;
      text?: unknown;
    };
    const tokens = Array.isArray(segObj.tokens) ? segObj.tokens : [];
    const segWords: TimedWord[] = [];

    for (const tok of tokens) {
      if (!tok || typeof tok !== "object") continue;
      const tokObj = tok as { text?: unknown; offsets?: { from?: unknown; to?: unknown } };
      if (typeof tokObj.text !== "string") continue;
      const rawText = tokObj.text;
      const trimmed = rawText.trim();
      if (!trimmed || WHISPER_SPECIAL_TOKEN_RE.test(trimmed)) continue;

      const fromMs = typeof tokObj.offsets?.from === "number" && Number.isFinite(tokObj.offsets.from)
        ? tokObj.offsets.from
        : null;
      const toMs = typeof tokObj.offsets?.to === "number" && Number.isFinite(tokObj.offsets.to)
        ? tokObj.offsets.to
        : null;
      if (fromMs === null || toMs === null) continue;

      const startSec = Math.max(0, fromMs / 1000);
      const endSec = Math.max(startSec, toMs / 1000);
      const attachesToPrev =
        segWords.length > 0 &&
        (!/^\s/.test(rawText) || APOSTROPHE_SUFFIX_RE.test(trimmed) || PUNCTUATION_ONLY_RE.test(trimmed));

      if (!attachesToPrev) {
        segWords.push({ startSec, endSec, text: trimmed });
      } else {
        const last = segWords[segWords.length - 1]!;
        last.text = `${last.text}${trimmed}`;
        last.endSec = Math.max(last.endSec, endSec);
      }
    }

    if (segWords.length > 0) {
      const segStart = typeof segObj.offsets?.from === "number" && Number.isFinite(segObj.offsets.from)
        ? Math.max(0, segObj.offsets.from / 1000)
        : segWords[0]!.startSec;
      const segEnd = typeof segObj.offsets?.to === "number" && Number.isFinite(segObj.offsets.to)
        ? Math.max(segStart + 0.08, segObj.offsets.to / 1000)
        : segWords[segWords.length - 1]!.endSec;
      allWords.push(...normalizeTimedWords(segWords, segStart, segEnd));
    } else if (
      typeof segObj.text === "string" &&
      typeof segObj.offsets?.from === "number" &&
      typeof segObj.offsets?.to === "number" &&
      segObj.offsets.to > segObj.offsets.from
    ) {
      const fallback = srtCuesToAnimatedCues([
        {
          startSec: Math.max(0, segObj.offsets.from / 1000),
          endSec: Math.max(0, segObj.offsets.to / 1000),
          text: segObj.text
        }
      ]);
      for (const c of fallback) {
        allWords.push(...c.words);
      }
    }
  }

  return groupWordsIntoCues(allWords);
}

/**
 * Fallback adapter converting real timed SRT cues into phrase-level AnimatedCues
 * with character-weighted word timings strictly bounded within each cue.
 */
export function srtCuesToAnimatedCues(cues: SrtCue[]): AnimatedCue[] {
  const result: AnimatedCue[] = [];
  for (const cue of cues) {
    if (result.length >= MAX_SRT_CUES) break;
    const cleaned = escapeAssText(cue.text);
    if (!cleaned) continue;
    const parts = cleaned.split(" ").filter(Boolean);
    if (parts.length === 0) continue;

    const duration = Math.max(0.1, cue.endSec - cue.startSec);
    const totalWeight = parts.reduce((acc, w) => acc + Math.max(1, w.length), 0);
    let cursor = cue.startSec;
    const words: TimedWord[] = parts.map((text, idx) => {
      const share = (Math.max(1, text.length) / totalWeight) * duration;
      const startSec = cursor;
      const endSec = idx === parts.length - 1 ? cue.endSec : Math.min(cue.endSec, cursor + share);
      cursor = endSec;
      return { startSec, endSec, text };
    });

    result.push(...groupWordsIntoCues(words));
  }
  return result;
}

const DEFAULT_DANGER_HIGHLIGHT_WORDS = new Set([
  "öldüm", "ölüyorum", "öldü", "öleceğim", "vuruldum", "vurdum", "vurdu",
  "bomba", "patladı", "patlayacak", "kaç", "kaçın", "dikkat", "tehlike",
  "bitti", "kaybettik", "yandık", "yandı", "imdat", "düştüm", "düştü",
  "eyvah", "hayır", "sakın", "dead", "boom", "run", "panic", "fail", "watch", "stop"
]);

function normalizeMatchToken(word: string): string {
  return word
    .replace(/İ/g, "i")
    .replace(/I/g, "ı")
    .toLowerCase()
    .replace(/[^a-z0-9çğıöşü]+/g, "");
}

function resolveWordSpeakerRole(
  startSec: number,
  endSec: number,
  speakerSpans?: SpeakerColorSpan[]
): "mic" | "discord" | "other" {
  if (!speakerSpans || speakerSpans.length === 0) return "mic";
  const mid = (startSec + endSec) / 2;
  let bestRole: "mic" | "discord" | "other" = "mic";
  let bestOverlap = 0;
  for (const span of speakerSpans) {
    const overlap = Math.min(endSec, span.endSec) - Math.max(startSec, span.startSec);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestRole = span.role;
    } else if (bestOverlap === 0 && mid >= span.startSec - 0.15 && mid <= span.endSec + 0.15) {
      bestRole = span.role;
    }
  }
  return bestRole;
}

export interface AnimatedAssOptions {
  hookText?: string;
  hookDurationSec?: number;
  hookY?: number;
  captionY?: number;
  captionTheme?: CaptionTheme;
  speakerSpans?: SpeakerColorSpan[];
  highlightWords?: string[];
}

interface ThemePalette {
  inactiveColor: string;
  micColor: string;
  discordColor: string;
  dangerColor: string;
  hookColor: string;
  borderStyle: 1 | 3;
  outline: number;
  shadow: number;
  backColor: string;
  popScale: number;
}

const CAPTION_THEME_PALETTES: Record<CaptionTheme, ThemePalette> = {
  viral_yellow: {
    inactiveColor: "&H00FFFFFF&",
    micColor: "&H0000FFFF&",
    discordColor: "&H00FFFF00&",
    dangerColor: "&H000000FF&",
    hookColor: "&H0000FFFF",
    borderStyle: 1,
    outline: 4,
    shadow: 2,
    backColor: "&H80000000",
    popScale: 125
  },
  neon_cyber: {
    inactiveColor: "&H00FFFFFF&",
    micColor: "&H00FFFF00&",
    discordColor: "&H00FF66FF&",
    dangerColor: "&H004433FF&",
    hookColor: "&H00FFFF00",
    borderStyle: 1,
    outline: 4,
    shadow: 2,
    backColor: "&H80000000",
    popScale: 126
  },
  cinematic_clean: {
    inactiveColor: "&H00F2F2F2&",
    micColor: "&H0066E0FF&",
    discordColor: "&H00FFE088&",
    dangerColor: "&H003344FF&",
    hookColor: "&H00FFFFFF",
    borderStyle: 1,
    outline: 2,
    shadow: 3,
    backColor: "&H90000000",
    popScale: 112
  },
  pop_box: {
    inactiveColor: "&H00FFFFFF&",
    micColor: "&H0000FFFF&",
    discordColor: "&H00FFFF00&",
    dangerColor: "&H003333FF&",
    hookColor: "&H0000FFFF",
    borderStyle: 3,
    outline: 6,
    shadow: 0,
    backColor: "&HC814101C",
    popScale: 120
  }
};

/**
 * Builds a punchy per-active-word Kinetic Pop ASS subtitle script (NO `\k`/`\kf` tags).
 * Emits one `Dialogue:` event per word with Turkish-safe uppercase, spring scale pop,
 * customizable vertical placement (defaults to lower bokeh shelf MarginV=461 on 1920p),
 * 4 typography themes, speaker colors (no `[Name]:` tags), semantic/manual red emphasis,
 * and an optional top `HookHeader` banner.
 */
export function buildAnimatedAss(
  cues: AnimatedCue[],
  portrait = false,
  options?: AnimatedAssOptions
): string {
  const playResX = portrait ? 1080 : 1920;
  const playResY = portrait ? 1920 : 1080;
  const fontSize = portrait ? 64 : 54;
  // Default captionY = 0.76 -> MarginV = 461px on 1920p: sits cleanly on the lower bokeh shelf
  // right below the roomy_crop gameplay window and safely above YouTube's bottom title UI.
  const captionY = portrait
    ? Math.min(0.88, Math.max(0.40, Number.isFinite(options?.captionY) ? options!.captionY! : 0.76))
    : 0.93;
  const hookY = portrait
    ? Math.min(0.40, Math.max(0.08, Number.isFinite(options?.hookY) ? options!.hookY! : 0.20))
    : 0.05;
  const marginL = portrait ? 120 : 120;
  const marginR = portrait ? 160 : 120;
  const marginV = portrait ? Math.round((1 - captionY) * playResY) : 75;
  const hookFontSize = portrait ? 52 : 44;
  const hookMarginV = portrait ? Math.round(hookY * playResY) : 54;
  const theme: CaptionTheme = options?.captionTheme ?? "viral_yellow";
  const pal = CAPTION_THEME_PALETTES[theme] ?? CAPTION_THEME_PALETTES.viral_yellow;
  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${playResX}`,
    `PlayResY: ${playResY}`,
    "WrapStyle: 0",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Karaoke,Arial,${fontSize},&H00FFFFFF,&H0000FFFF,&H00000000,${pal.backColor},-1,0,0,0,100,100,0,0,${pal.borderStyle},${pal.outline},${pal.shadow},2,${marginL},${marginR},${marginV},1`,
    `Style: HookHeader,Arial,${hookFontSize},${pal.hookColor},&H000000FF,&H00000000,${pal.backColor},-1,0,0,0,100,100,1,0,${pal.borderStyle},${pal.outline},${pal.shadow},8,${marginL},${marginR},${hookMarginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text"
  ];

  const highlightSet = new Set(DEFAULT_DANGER_HIGHLIGHT_WORDS);
  for (const w of options?.highlightWords ?? []) {
    const clean = normalizeMatchToken(w);
    if (clean) highlightSet.add(clean);
  }

  const lines: string[] = [];

  const rawHook = options?.hookText ? escapeAssText(options.hookText).trim() : "";
  if (rawHook) {
    const conciseHook = rawHook.length > 48 ? `${rawHook.slice(0, 45).trim()}...` : rawHook;
    const hookDur = Math.min(6.0, Math.max(1.5, Number.isFinite(options?.hookDurationSec) ? options!.hookDurationSec! : 4.0));
    lines.push(
      `Dialogue: 1,0:00:00.00,${formatAssTimestamp(hookDur)},HookHeader,,0,0,0,,{\\fad(150,250)}${toTurkishUpper(conciseHook)}`
    );
  }

  for (const cue of cues) {
    if (cue.words.length === 0) continue;
    const words = normalizeTimedWords(cue.words, cue.startSec, cue.endSec);
    if (words.length === 0) continue;

    const upperWords = words.map((w) => toTurkishUpper(escapeAssText(w.text)));
    for (let i = 0; i < words.length; i += 1) {
      const active = words[i]!;
      const next = words[i + 1];
      const eventStart = Math.max(0, active.startSec);
      const rawEnd = next ? Math.min(next.startSec, Math.max(active.endSec, eventStart + 0.04)) : Math.max(active.endSec, eventStart + 0.04);
      const eventEnd = next && rawEnd <= eventStart ? next.startSec : Math.max(eventStart + 0.04, rawEnd);
      if (eventEnd <= eventStart) continue;

      const rendered = upperWords
        .map((text, idx) => {
          const wordItem = words[idx]!;
          const role = wordItem.speaker ?? resolveWordSpeakerRole(wordItem.startSec, wordItem.endSec, options?.speakerSpans);
          const isDanger = Boolean(wordItem.emphasize) || highlightSet.has(normalizeMatchToken(wordItem.text));
          const activeColor = isDanger
            ? pal.dangerColor
            : role === "discord"
              ? pal.discordColor
              : pal.micColor;
          return idx === i
            ? `{\\1c${activeColor}\\fscx${pal.popScale}\\fscy${pal.popScale}\\t(0,90,1,\\fscx100\\fscy100)}${text}{\\r}`
            : `{\\1c${pal.inactiveColor}}${text}{\\r}`;
        })
        .join(" ");

      lines.push(
        `Dialogue: 0,${formatAssTimestamp(eventStart)},${formatAssTimestamp(eventEnd)},Karaoke,,0,0,0,,${rendered}`
      );
    }
  }

  return `${header.join("\n")}\n${lines.join("\n")}\n`;
}

function filterImportantGeneric<T extends { startSec: number; endSec: number }>(
  cues: T[],
  importantSpans: TimelineSpan[]
): T[] {
  if (cues.length === 0 || importantSpans.length === 0) return [];
  return cues.filter((cue) =>
    importantSpans.some(
      (span) =>
        cue.endSec > span.tlStart - IMPORTANT_OVERLAP_TOLERANCE_SEC &&
        cue.startSec < span.tlEnd + IMPORTANT_OVERLAP_TOLERANCE_SEC
    )
  );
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

export interface SelectSfxCutsOptions {
  sfxLevel?: "subtle" | "punchy";
  zoomOffsetsSec?: number[];
  totalDurationSec?: number;
}

export function selectSfxCuts(
  spans: TimelineSpan[],
  totalDurationOrOptions?: number | SelectSfxCutsOptions,
  extraOptions?: SelectSfxCutsOptions
): CutPoint[] {
  const opts: SelectSfxCutsOptions =
    typeof totalDurationOrOptions === "object" && totalDurationOrOptions !== null
      ? totalDurationOrOptions
      : extraOptions ?? {};
  const totalDuration =
    typeof totalDurationOrOptions === "number"
      ? totalDurationOrOptions
      : opts.totalDurationSec ?? (spans.length > 0 ? spans[spans.length - 1]!.tlEnd : 0);

  if (spans.length === 0 || totalDuration <= 0.6) return [];

  const level = opts.sfxLevel ?? "subtle";
  const maxCues = level === "punchy" ? MAX_SFX_CUTS_PUNCHY : MAX_SFX_CUTS_SUBTLE;
  const minSpacing = level === "punchy" ? MIN_SFX_SPACING_PUNCHY_SEC : MIN_SFX_SPACING_SUBTLE_SEC;

  const candidates: CutPoint[] = [];
  if (spans.length === 1) {
    const only = spans[0]!;
    if (totalDuration >= 4) {
      candidates.push({
        timeSec: 0.18,
        score: Math.max(100, only.hookScore + 10),
        kind: "whoosh"
      });
    }
    for (const z of opts.zoomOffsetsSec ?? []) {
      if (!Number.isFinite(z) || z < 0.35 || z > totalDuration - 0.35) continue;
      candidates.push({
        timeSec: z,
        score: Math.max(95, only.hookScore + 5),
        kind: "impact"
      });
    }
  } else {
    for (let i = 1; i < spans.length; i += 1) {
      const prev = spans[i - 1];
      const curr = spans[i];
      if (!prev || !curr) continue;
      const timeSec = curr.tlStart;
      if (timeSec < 0.25 || timeSec > totalDuration - 0.35) continue;

      const jumpBonus = Math.max(0, curr.hookScore - prev.hookScore) * 0.25;
      const score = Math.max(prev.hookScore, curr.hookScore) + jumpBonus;
      candidates.push({ timeSec, score, kind: i === 1 ? "whoosh" : "impact" });
    }
    for (const z of opts.zoomOffsetsSec ?? []) {
      if (!Number.isFinite(z) || z < 0.35 || z > totalDuration - 0.35) continue;
      candidates.push({
        timeSec: z,
        score: Math.max(90, ...spans.map((s) => s.hookScore)),
        kind: "impact"
      });
    }
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => b.score - a.score || a.timeSec - b.timeSec);
  const picked: CutPoint[] = [];
  for (const cand of candidates) {
    if (picked.some((existing) => Math.abs(existing.timeSec - cand.timeSec) < minSpacing)) {
      continue;
    }
    picked.push(cand);
    if (picked.length >= maxCues) break;
  }

  return picked.sort((a, b) => a.timeSec - b.timeSec);
}

function buildSynthesizedSfxSource(kind: "whoosh" | "impact", level: "subtle" | "punchy" = "subtle"): string {
  if (kind === "whoosh") {
    const vol = level === "punchy" ? "0.38" : "0.26";
    return `anoisesrc=color=white:amplitude=0.7:duration=0.34:sample_rate=48000,highpass=f=350,lowpass=f=2400,afade=t=in:st=0:d=0.14,afade=t=out:st=0.16:d=0.18,volume=${vol}`;
  }
  const vol = level === "punchy" ? "0.52" : "0.34";
  return `aevalsrc='0.75*sin(2*PI*(120-80*t/0.35)*t)*exp(-7*t)':d=0.35:s=48000[boom];anoisesrc=color=white:amplitude=0.6:duration=0.08:sample_rate=48000,highpass=f=200,afade=t=out:st=0:d=0.08[hit];[boom][hit]amix=inputs=2:duration=first:normalize=0,volume=${vol}`;
}

function assertValidOptions(input: FinishEditInput): string | null {
  if (input.captions !== "off" && input.captions !== "important" && input.captions !== "all") {
    throw new Error(`Unsupported captions mode: ${String(input.captions)}`);
  }
  if (input.sfx !== "off" && input.sfx !== "subtle" && input.sfx !== "punchy") {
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
  const hasCustomWords = Array.isArray(input.customWords) && input.customWords.some((w) => !w.muted && w.text.trim().length > 0);
  if (input.captions !== "off" && !hasCustomWords) {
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

  const wantsSfx = input.sfx === "subtle" || input.sfx === "punchy" || validatedCustomSoundPath !== null;
  const wantsHookBanner = Boolean(input.hookText && input.hookText.trim().length > 0);
  const wantsFreeze = Boolean(input.freezeEffect && input.freezeEffect !== "off");
  if (input.captions === "off" && !wantsSfx && !input.overlayId && !wantsHookBanner && !wantsFreeze) {
    return;
  }

  const outputStat = await stat(input.outputPath).catch(() => null);
  if (!outputStat || !outputStat.isFile()) {
    throw new Error(`Rendered output file not found: ${input.outputPath}`);
  }

  const sfxLevel: "subtle" | "punchy" = input.sfx === "punchy" || wantsFreeze ? "punchy" : "subtle";
  const { spans, totalDuration } = buildTimeline(input.segments);
  const effectiveFreezeAt = wantsFreeze && totalDuration >= 1.5
    ? Math.min(totalDuration - 0.85, Math.max(0.25, Number.isFinite(input.freezeAtSec) ? input.freezeAtSec! : totalDuration * 0.42))
    : null;
  const combinedZoomOffsets = [
    ...(input.zoomOffsetsSec ?? []),
    ...(effectiveFreezeAt !== null ? [effectiveFreezeAt] : [])
  ];
  const sfxCuts = (wantsSfx || effectiveFreezeAt !== null)
    ? selectSfxCuts(spans, {
        sfxLevel,
        totalDurationSec: totalDuration,
        ...(combinedZoomOffsets.length > 0 ? { zoomOffsetsSec: combinedZoomOffsets } : {})
      })
    : [];
  const rawGain = clampCustomSoundGain(input.customSoundGain);
  const customSoundGain =
    input.sfx === "punchy" ? Math.round(Math.min(0.9, rawGain * 1.15) * 100) / 100 : rawGain;

  const needsCaptions = input.captions !== "off";
  if (!needsCaptions && !wantsHookBanner && !wantsFreeze && !input.overlayId && sfxCuts.length === 0) {
    return;
  }

  const tempDir = await mkdtemp(join(dirname(input.outputPath), ".atris-finish-"));
  const wavPath = join(tempDir, "audio.wav");
  const srtBase = join(tempDir, "captions");
  const rawSrtPath = `${srtBase}.srt`;
  const rawJsonPath = `${srtBase}.json`;
  const burnSrtCandidate = join(tempDir, "burn.srt");
  const burnAssCandidate = join(tempDir, "captions.ass");
  const fontsConfPath = join(tempDir, "fonts.conf");
  const tempOutPath = join(tempDir, "finished.mp4");

  try {
    let burnSrtPath: string | null = null;
    let burnAssPath: string | null = null;
    const wantsAnimatedCaptions = Boolean(input.animatedCaptions) && needsCaptions;

    const assOptions: AnimatedAssOptions = {
      ...(wantsHookBanner ? { hookText: input.hookText!, hookDurationSec: Math.min(input.hookDurationSec ?? 4.0, Math.max(1.5, totalDuration)) } : {}),
      ...(input.hookY !== undefined ? { hookY: input.hookY } : {}),
      ...(input.captionY !== undefined ? { captionY: input.captionY } : {}),
      ...(input.captionTheme ? { captionTheme: input.captionTheme } : {}),
      ...(input.speakerSpans ? { speakerSpans: input.speakerSpans } : {}),
      ...(input.highlightWords ? { highlightWords: input.highlightWords } : {})
    };
    const customCues = Array.isArray(input.customWords) && input.customWords.length > 0
      ? customWordsToAnimatedCues(input.customWords)
      : [];

    if (needsCaptions && customCues.length > 0) {
      await writeFile(burnAssCandidate, buildAnimatedAss(customCues, input.portrait, assOptions), "utf8");
      burnAssPath = burnAssCandidate;
    } else if (needsCaptions) {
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
          ...(wantsAnimatedCaptions ? ["-ojf"] : []),
          "-of",
          srtBase,
          "-np"
        ],
        WHISPER_TIMEOUT_MS,
        input.signal,
        "Whisper SRT transcription"
      );

      throwIfAborted(input.signal);

      if (!existsSync(rawSrtPath) && !(wantsAnimatedCaptions && existsSync(rawJsonPath))) {
        throw new Error("Whisper CLI did not produce an SRT subtitle file.");
      }

      const importantSpans = input.captions === "important" ? selectImportantSpans(spans) : [];

      if (wantsAnimatedCaptions) {
        let animatedCues: AnimatedCue[] = [];
        if (existsSync(rawJsonPath)) {
          const rawJson = await readFile(rawJsonPath, "utf8");
          animatedCues = parseWhisperJsonCues(rawJson);
        }
        if (animatedCues.length === 0 && existsSync(rawSrtPath)) {
          const rawSrt = await readFile(rawSrtPath, "utf8");
          animatedCues = srtCuesToAnimatedCues(parseSrt(rawSrt));
        }
        const selectedAnimated =
          input.captions === "important"
            ? filterImportantGeneric(animatedCues, importantSpans)
            : animatedCues;
        if (selectedAnimated.length > 0 || wantsHookBanner) {
          await writeFile(
            burnAssCandidate,
            buildAnimatedAss(selectedAnimated, input.portrait, assOptions),
            "utf8"
          );
          burnAssPath = burnAssCandidate;
        }
      } else {
        const rawSrt = await readFile(rawSrtPath, "utf8");
        const allCues = parseSrt(rawSrt);
        const selectedCues =
          input.captions === "important"
            ? filterImportantCues(allCues, importantSpans)
            : allCues;

        if (selectedCues.length > 0) {
          if (wantsHookBanner) {
            await writeFile(
              burnAssCandidate,
              buildAnimatedAss(srtCuesToAnimatedCues(selectedCues), input.portrait, assOptions),
              "utf8"
            );
            burnAssPath = burnAssCandidate;
          } else {
            await writeFile(burnSrtCandidate, formatSrt(selectedCues), "utf8");
            burnSrtPath = burnSrtCandidate;
          }
        } else if (wantsHookBanner) {
          await writeFile(
            burnAssCandidate,
            buildAnimatedAss([], input.portrait, assOptions),
            "utf8"
          );
          burnAssPath = burnAssCandidate;
        }
      }
    } else if (wantsHookBanner) {
      await writeFile(
        burnAssCandidate,
        buildAnimatedAss([], input.portrait, assOptions),
        "utf8"
      );
      burnAssPath = burnAssCandidate;
    }

    if (!burnAssPath && !burnSrtPath && !wantsFreeze && !input.overlayId && sfxCuts.length === 0) {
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
        const kind = sfxCuts[i]?.kind ?? (i === 0 ? "whoosh" : "impact");
        ffArgs.push("-f", "lavfi", "-i", buildSynthesizedSfxSource(kind, sfxLevel));
      }
    }

    const subtitleStyle =
      "FontName=Arial,FontSize=20,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=1,Outline=2,Shadow=1,Alignment=2,MarginV=36";
    // Use relative filenames inside tempDir (cwd) to avoid Windows C:\ escaping bugs in libass.
    const subtitleFilter = burnAssPath
      ? "ass=captions.ass"
      : burnSrtPath
        ? `subtitles=burn.srt:charenc=UTF-8:force_style='${subtitleStyle}'`
        : null;

    const filterParts:string[]=[];
    const focus=spans.slice().sort((a,b)=>b.hookScore-a.hookScore)[0];
    const at=focus ? Math.max(0,focus.tlStart+focus.duration/2-0.5) : 0;
    const enabled="enable='between(t,"+at.toFixed(3)+","+(at+1.5).toFixed(3)+")'";
    const badge=input.overlayId==="wow" ? "WOW!" : input.overlayId==="oops" ? "OOPS!" : null;

    // On Windows, both libass (ass/subtitles) and drawtext need a valid FONTCONFIG_FILE.
    let ffmpegEnv: NodeJS.ProcessEnv | undefined;
    if ((subtitleFilter || badge) && process.platform === "win32") {
      await writeFile(
        fontsConfPath,
        '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>C:/Windows/Fonts</dir></fontconfig>\n',
        "utf8"
      );
      ffmpegEnv = { ...process.env, FONTCONFIG_FILE: fontsConfPath };
    }
    let videoInputLabel = "0:v:0";
    if (effectiveFreezeAt !== null && input.freezeEffect === "bw_boom") {
      const fDur = Math.min(0.75, Math.max(0.35, totalDuration - effectiveFreezeAt - 0.15));
      const fStart = effectiveFreezeAt.toFixed(3);
      const fHoldEnd = (effectiveFreezeAt + fDur).toFixed(3);
      const fSnapEnd = (effectiveFreezeAt + 0.05).toFixed(3);
      filterParts.push(
        `[0:v:0]split=3[fz_pre][fz_mid][fz_post];` +
        `[fz_pre]trim=start=0:end=${fStart},setpts=PTS-STARTPTS[fz_p1];` +
        `[fz_mid]trim=start=${fStart}:end=${fSnapEnd},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${fDur.toFixed(3)},trim=duration=${fDur.toFixed(3)},hue=s=0,eq=contrast=1.18:brightness=-0.03[fz_p2];` +
        `[fz_post]trim=start=${fHoldEnd},setpts=PTS-STARTPTS[fz_p3];` +
        `[fz_p1][fz_p2][fz_p3]concat=n=3:v=1:a=0,setpts=PTS-STARTPTS[vfrz]`
      );
      videoInputLabel = "vfrz";
    } else if (effectiveFreezeAt !== null && input.freezeEffect === "red_flash") {
      const fStart = effectiveFreezeAt.toFixed(3);
      const fEnd = (effectiveFreezeAt + 0.42).toFixed(3);
      filterParts.push(
        `[0:v:0]colorbalance=rs=0.28:gs=-0.09:bs=-0.09:enable='between(t,${fStart},${fEnd})',eq=contrast=1.15:enable='between(t,${fStart},${fEnd})'[vfrz]`
      );
      videoInputLabel = "vfrz";
    }

    const layers=subtitleFilter ? [subtitleFilter] : [];
    if (badge) {
      let fontOpt = "";
      if (process.platform === "win32") {
        const winFont = [
          "C:/Windows/Fonts/arialbd.ttf",
          "C:/Windows/Fonts/arial.ttf",
          "C:/Windows/Fonts/segoeuib.ttf",
          "C:/Windows/Fonts/segoeui.ttf"
        ].find((p) => existsSync(p));
        if (winFont) fontOpt = `fontfile='${winFont.replace(/:/g, "\\:")}':`;
      }
      layers.push("drawtext="+fontOpt+"text='"+badge+"':fontsize=h/13:fontcolor=white:box=1:boxcolor=0xe83e62@0.9:boxborderw=16:x=(w-tw)/2:y=h*0.16:"+enabled);
    }
    if (input.overlayFile) {
      ffArgs.push("-protocol_whitelist","file","-i",input.overlayFile);
      filterParts.push("["+(sfxCuts.length+1)+":v]scale=320:-2,setpts=PTS-STARTPTS+"+at.toFixed(3)+"/TB[sticker]");
      layers.push("overlay=x=W-w-36:y=H*0.12:repeatlast=1:"+enabled);
    }
    if (layers.length) {
      if (input.overlayFile) {
        const last=layers.pop()!;
        if(layers.length)filterParts.push("["+videoInputLabel+"]"+layers.join(",")+"[base]");
        filterParts.push((layers.length?"[base]":"["+videoInputLabel+"]")+"[sticker]"+last+"[vout]");
      } else filterParts.push("["+videoInputLabel+"]"+layers.join(",")+"[vout]");
    } else if (videoInputLabel !== "0:v:0") {
      filterParts.push("["+videoInputLabel+"]null[vout]");
    }
    const videoEffect=filterParts.length>0;
    if (sfxCuts.length > 0) {
      // Keep the dialogue on the video clock across independently encoded AAC batches.
      filterParts.push("[0:a:0]aresample=48000:async=1000[dialogue]");
      const mixInputs: string[] = ["[dialogue]"];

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
        `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95,apad,atrim=duration=${totalDuration.toFixed(4)}[aout]`
      );

      if (videoEffect) {
        ffArgs.push("-filter_complex", filterParts.join(";"));
        ffArgs.push("-map", "[vout]", "-map", "[aout]");
      } else {
        ffArgs.push("-filter_complex", filterParts.join(";"));
        ffArgs.push("-map", "0:v:0", "-map", "[aout]");
      }
    } else if (videoEffect) {
      ffArgs.push("-filter_complex",filterParts.join(";"),"-map","[vout]","-map","0:a?");
    }

    if (videoEffect) {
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

    await runCommand(
      input.ffmpeg,
      ffArgs,
      RENDER_TIMEOUT_MS,
      input.signal,
      "Finish MP4 render",
      (subtitleFilter || badge) ? { ...(subtitleFilter ? { cwd: tempDir } : {}), ...(ffmpegEnv ? { env: ffmpegEnv } : {}) } : undefined
    );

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
