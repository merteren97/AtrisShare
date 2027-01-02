/**
 * Shorts Director 3.0 — Single-Pass GPU 60 FPS Render Engine, Isolated Mic/Discord Whisper STT,
 * AI Turkish/English Context Proofreader, Dynamic Content-Aware Framing & Static-Tail Trimmer.
 *
 * Works dynamically for ANY creator/channel (zero channel-specific hardcoding).
 */

import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { extractJsonObject, invokeAiCli, type CliProviderId } from "./ai-cli.js";
import {
  buildAnimatedAss,
  customWordsToAnimatedCues,
  parseWhisperJsonCues,
  selectSfxCuts,
  type AnimatedAssOptions
} from "./edit-finishing.js";
import type {
  AudioProfile,
  Language,
  ShortCaptionWord,
  ShortStoryClip,
  V2ShortDraft
} from "./types.js";
import {
  buildFramingGraph,
  type FocusKeyframe,
  type VerticalFramingMode
} from "./visual-edit.js";

const execFileAsync = promisify(execFile);

const HALLUCINATION_PATTERNS = [
  "altyazı",
  "abone ol",
  "izlediğiniz için",
  "teşekkür ederim",
  "teşekkürler",
  "beğenmeyi unutmayın",
  "kanalıma abone",
  "amara.org",
  "subtitles by",
  "thank you for watching",
  "www.",
  "http",
  "[müzik]",
  "(müzik)",
  "♪"
];

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clampNum(v: number, min: number, max: number, fb: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fb;
}

function isHallucinatedWord(text: string): boolean {
  const low = text.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase().trim();
  if (!low || low.length <= 0) return true;
  return HALLUCINATION_PATTERNS.some((p) => low.includes(p));
}

function scopeLabels(graph: string, prefix: string): string {
  return graph
    .replace(/\[bg_src\]/g, `[${prefix}_bg_src]`)
    .replace(/\[fg_src\]/g, `[${prefix}_fg_src]`)
    .replace(/\[bg\]/g, `[${prefix}_bg]`)
    .replace(/\[fg\]/g, `[${prefix}_fg]`)
    .replace(/\[bgf\]/g, `[${prefix}_bgf]`)
    .replace(/\[fgf\]/g, `[${prefix}_fgf]`)
    .replace(/\[top\]/g, `[${prefix}_top]`)
    .replace(/\[bot\]/g, `[${prefix}_bot]`)
    .replace(/\[topf\]/g, `[${prefix}_topf]`)
    .replace(/\[botf\]/g, `[${prefix}_botf]`);
}

function buildAtempoChain(speed: number): string {
  const parts: string[] = [];
  let rem = clampNum(speed, 0.5, 4, 1);
  while (rem > 2.0 + 1e-4) {
    parts.push("atempo=2.0");
    rem /= 2.0;
  }
  while (rem < 0.5 - 1e-4) {
    parts.push("atempo=0.5");
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 1e-3 || parts.length === 0) {
    parts.push(`atempo=${rem.toFixed(3)}`);
  }
  return parts.join(",");
}

function buildCleanObsAudioFilter(
  inIdx: number,
  audioProfile: AudioProfile,
  audioStreamCount: number,
  outLabel: string
): string {
  const resample = "aresample=48000,aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo";
  const speechChain = "highpass=f=80,acompressor=threshold=-22dB:ratio=3:attack=15:release=180:makeup=4dB";
  const limiter = "alimiter=limit=0.84:level=disabled:attack=5:release=50";

  if (audioStreamCount <= 0) {
    return `aevalsrc=0:channel_layout=stereo:sample_rate=48000:d=0.5[${outLabel}]`;
  }

  const use4Track =
    audioStreamCount >= 4 &&
    (audioProfile === "obs_game_discord_mic" ||
      audioProfile === "obs_discord_game_mic" ||
      audioProfile === "auto");

  if (!use4Track) {
    return `[${inIdx}:a:0]${resample},highpass=f=60,acompressor=threshold=-24dB:ratio=2.5:attack=20:release=200:makeup=3dB,${limiter}[${outLabel}]`;
  }

  const gameIdx = audioProfile === "obs_discord_game_mic" ? 2 : 1;
  const discordIdx = audioProfile === "obs_discord_game_mic" ? 1 : 2;
  const micIdx = 3;
  return (
    `[${inIdx}:a:${gameIdx}]${resample},volume=0.50[${outLabel}_g];` +
    `[${inIdx}:a:${discordIdx}]${resample},${speechChain}[${outLabel}_d];` +
    `[${inIdx}:a:${micIdx}]${resample},${speechChain}[${outLabel}_m];` +
    `[${outLabel}_g][${outLabel}_d][${outLabel}_m]amix=inputs=3:duration=first:dropout_transition=0:normalize=0,${limiter}[${outLabel}]`
  );
}

function buildSynthesizedShortSfx(kind: "whoosh" | "impact", level: "subtle" | "punchy"): string {
  if (kind === "whoosh") {
    const vol = level === "punchy" ? "0.34" : "0.22";
    return `anoisesrc=color=white:amplitude=0.7:duration=0.30:sample_rate=48000,highpass=f=380,lowpass=f=2400,afade=t=in:st=0:d=0.12,afade=t=out:st=0.14:d=0.16,volume=${vol}`;
  }
  const vol = level === "punchy" ? "0.48" : "0.30";
  return `aevalsrc='0.78*sin(2*PI*(118-78*t/0.38)*t)*exp(-6.5*t)':d=0.38:s=48000[bm];anoisesrc=color=white:amplitude=0.55:duration=0.07:sample_rate=48000,highpass=f=200,afade=t=out:st=0:d=0.07[ht];[bm][ht]amix=inputs=2:duration=first:normalize=0,volume=${vol}`;
}

/**
 * Dynamically chooses optimal 9:16 framing based on scene kind/content
 * (FPS/action/reaction single-subject -> action_crop 9:10; wide co-op/strategy/story -> roomy_crop 4:3).
 */
export function pickDynamicFramingForShort(input: {
  kind: string;
  goalNote?: string;
  title?: string;
  transcript?: string;
}): VerticalFramingMode {
  const hay = `${input.goalNote ?? ""} ${input.title ?? ""} ${input.transcript ?? ""}`.toLocaleLowerCase("tr-TR");
  if (/(tam\s*oyun|geniş|harita|strateji|masa|mutfak|co-op|coop|plateup|age of empires|civilization|factorio|4:3|yan\s*kırp)/.test(hay)) {
    return "roomy_crop";
  }
  if (/(fps|nişan|headshot|vuruş|aksiyon|clutch|boss|dövüş|korku|9:10|dikey\s*kutu)/.test(hay)) {
    return "action_crop";
  }
  if (input.kind === "action" || input.kind === "reaction") {
    return "action_crop";
  }
  return "roomy_crop";
}

/**
 * Detects static/frozen end menus (e.g. game-over screens, newspaper overlays, pause screens)
 * in the last 6 seconds of a Short window via low-res L1 frame diff and trims them cleanly.
 */
export async function trimStaticTailFromShort(input: {
  ffmpegBin: string;
  filePath: string;
  startSec: number;
  endSec: number;
  signal?: AbortSignal;
}): Promise<{ endSec: number; trimmedSec: number }> {
  const dur = input.endSec - input.startSec;
  if (dur < 8 || !existsSync(input.filePath)) {
    return { endSec: input.endSec, trimmedSec: 0 };
  }
  const scanDur = Math.min(6, dur - 4);
  const scanStart = Math.max(input.startSec + 4, input.endSec - scanDur);
  const W = 64;
  const H = 36;
  const frameSize = W * H;

  let raw: Buffer;
  try {
    const res = await execFileAsync(
      input.ffmpegBin,
      [
        "-nostdin", "-v", "error",
        "-ss", String(round2(scanStart)),
        "-t", String(round2(scanDur)),
        "-i", input.filePath,
        "-an", "-sn", "-dn",
        "-vf", `fps=2,scale=${W}:${H}:flags=fast_bilinear,format=gray`,
        "-f", "rawvideo", "-pix_fmt", "gray",
        "pipe:1"
      ],
      { encoding: "buffer", maxBuffer: 2 * 1024 * 1024, timeout: 10_000, windowsHide: true, signal: input.signal }
    );
    raw = res.stdout;
  } catch {
    return { endSec: input.endSec, trimmedSec: 0 };
  }

  const count = Math.floor(raw.length / frameSize);
  if (count < 4) return { endSec: input.endSec, trimmedSec: 0 };

  // Walk backwards from end of clip; count consecutive nearly-static frames (L1 diff < 2.2)
  let staticTailFrames = 0;
  for (let f = count - 1; f >= 1; f -= 1) {
    const prevOff = (f - 1) * frameSize;
    const currOff = f * frameSize;
    let sum = 0;
    for (let i = 0; i < frameSize; i += 1) {
      sum += Math.abs(raw[currOff + i]! - raw[prevOff + i]!);
    }
    const meanDiff = sum / frameSize;
    if (meanDiff < 2.2) {
      staticTailFrames += 1;
    } else {
      break;
    }
  }

  // Only trim if >= 1.5s (3 half-second steps) of static screen at the very end
  if (staticTailFrames < 3) {
    return { endSec: input.endSec, trimmedSec: 0 };
  }
  const trimAmount = round2(Math.min(scanDur - 0.5, (staticTailFrames - 1) * 0.5));
  const nextEnd = round2(Math.max(input.startSec + 4, input.endSec - trimAmount));
  return { endSec: nextEnd, trimmedSec: round2(input.endSec - nextEnd) };
}

/**
 * Extracts word-level timestamps from isolated OBS voice stems (Mic + Discord separately!)
 * so game music/SFX never corrupts Turkish/English Whisper recognition, and each word gets
 * accurate speaker color coding ("mic" vs "discord"). Falls back cleanly to track 0 on 1-track files.
 */
export async function extractIsolatedShortWords(input: {
  ffmpegBin: string;
  whisperBin: string | null;
  whisperModelPath: string | null;
  filePath: string;
  startSec: number;
  endSec: number;
  audioProfile: AudioProfile;
  audioStreamCount: number;
  language: Language;
  vocabulary?: string;
  signal?: AbortSignal;
}): Promise<ShortCaptionWord[]> {
  if (!input.whisperBin || !input.whisperModelPath || !existsSync(input.whisperModelPath)) {
    return [];
  }
  const dur = Math.max(0.5, input.endSec - input.startSec);
  const use4Track =
    input.audioStreamCount >= 4 &&
    (input.audioProfile === "obs_game_discord_mic" ||
      input.audioProfile === "obs_discord_game_mic" ||
      input.audioProfile === "auto");

  const tracks: Array<{ streamIndex: number; speaker: "mic" | "discord" }> = use4Track
    ? [
        { streamIndex: 3, speaker: "mic" },
        { streamIndex: input.audioProfile === "obs_discord_game_mic" ? 1 : 2, speaker: "discord" }
      ]
    : [{ streamIndex: 0, speaker: "mic" }];

  const tempDir = await mkdtemp(join(tmpdir(), "atris-short-iso-stt-"));
  const threads = String(Math.min(8, Math.max(2, cpus().length)));
  const collected: ShortCaptionWord[] = [];

  try {
    for (const tr of tracks) {
      if (input.signal?.aborted) break;
      const wavPath = join(tempDir, `track-${tr.speaker}.wav`);
      const outBase = join(tempDir, `out-${tr.speaker}`);
      const ext = await execFileAsync(
        input.ffmpegBin,
        [
          "-y", "-hide_banner", "-nostdin", "-v", "error",
          "-ss", String(input.startSec),
          "-to", String(input.endSec),
          "-i", input.filePath,
          "-map", `0:a:${tr.streamIndex}`,
          "-vn", "-ac", "1", "-ar", "16000",
          "-af", "highpass=f=80",
          "-c:a", "pcm_s16le",
          wavPath
        ],
        { timeout: 30_000, windowsHide: true, signal: input.signal }
      ).then(() => true).catch(() => false);
      if (!ext || !existsSync(wavPath)) continue;

      const wOk = await execFileAsync(
        input.whisperBin,
        [
          "-m", input.whisperModelPath,
          "-f", wavPath,
          "-l", input.language,
          "-t", threads,
          ...(input.vocabulary ? ["--prompt", input.vocabulary] : []),
          "-ojf",
          "-of", outBase,
          "-np"
        ],
        { timeout: 90_000, windowsHide: true, signal: input.signal }
      ).then(() => true).catch(() => false);

      const jsonPath = `${outBase}.json`;
      if (!wOk || !existsSync(jsonPath)) continue;

      const rawJson = await readFile(jsonPath, "utf8");
      const cues = parseWhisperJsonCues(rawJson);
      for (const cue of cues) {
        const cueText = cue.words.map((w) => w.text).join(" ");
        if (isHallucinatedWord(cueText)) continue;
        for (const w of cue.words) {
          if (isHallucinatedWord(w.text)) continue;
          const s = round2(clampNum(w.startSec, 0, dur, 0));
          const e = round2(clampNum(Math.max(s + 0.08, w.endSec), s + 0.08, dur + 0.1, s + 0.25));
          collected.push({
            startSec: s,
            endSec: e,
            text: w.text.slice(0, 80),
            speaker: tr.speaker
          });
        }
      }
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }

  return collected
    .sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec)
    .slice(0, 400);
}

/**
 * Uses the active AI CLI to proofread misheard Turkish/English Whisper words in context,
 * remove filler hallucinations, and mark genuine punchline/climax words for red emphasis.
 */
export async function proofreadShortWordsWithAi(input: {
  words: ShortCaptionWord[];
  provider: CliProviderId | null;
  model: string | null;
  cwd: string;
  language: Language;
  contextTitle: string;
  hookText?: string;
  signal?: AbortSignal;
}): Promise<ShortCaptionWord[]> {
  if (!input.provider || input.words.length === 0 || input.signal?.aborted) {
    return input.words;
  }
  const indexed = input.words.map((w, i) => ({
    i,
    s: w.speaker === "discord" ? "D" : "M",
    t: w.text
  }));
  const prompt = [
    `You are a ${input.language === "tr" ? "Turkish" : "English"} subtitle editor for viral YouTube Shorts.`,
    `Fix ONLY clearly misheard ASR words using context (for example Turkish ASR errors like "yemin yerleştir" -> "yemeği yerleştir", "kim ki" -> "kimçi", wrong suffixes), mute clear hallucinations/noise, and mark at most 4 genuine climax/funny punchline words with emphasize:true.`,
    `Keep word count aligned by index. Context: "${input.contextTitle}"${input.hookText ? ` | Hook: "${input.hookText}"` : ""}.`,
    `Return ONLY valid JSON: {"fixes":[{"i":0,"text":"corrected","emphasize":false,"mute":false}]} (include only changed indices; return {"fixes":[]} if already accurate).`,
    `Words: ${JSON.stringify(indexed)}`
  ].join("\n");

  const res = await invokeAiCli({
    provider: input.provider,
    model: input.model,
    prompt,
    cwd: input.cwd,
    timeoutMs: 35_000,
    ...(input.signal ? { signal: input.signal } : {})
  }).catch(() => null);

  if (!res?.ok || !res.text) return input.words;
  const obj = extractJsonObject(res.text);
  const fixes = obj && typeof obj === "object" && Array.isArray((obj as Record<string, unknown>).fixes)
    ? ((obj as Record<string, unknown>).fixes as unknown[])
    : [];
  if (fixes.length === 0) return input.words;

  const updated = input.words.map((w) => ({ ...w }));
  for (const item of fixes) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const idx = Number(rec.i);
    if (!Number.isInteger(idx) || idx < 0 || idx >= updated.length) continue;
    const target = updated[idx]!;
    if (typeof rec.text === "string" && rec.text.trim()) {
      target.text = rec.text.trim().slice(0, 80);
    }
    if (typeof rec.emphasize === "boolean") {
      target.emphasize = rec.emphasize;
    }
    if (typeof rec.mute === "boolean") {
      target.muted = rec.mute;
    }
  }
  return updated;
}

export interface RenderShortSinglePassInput {
  short: V2ShortDraft;
  sourceFilePath: string;
  outputPath: string;
  ffmpegBin: string;
  audioProfile: AudioProfile;
  audioStreamCount: number;
  hardwareNvenc: boolean;
  language: Language;
  customSoundPath?: string | null;
  overlayFilePath?: string | null;
  fps?: 30 | 60;
  fastPreviewWindow?: { startSec: number; endSec: number } | null;
  signal: AbortSignal;
}

function runFfmpegSinglePass(
  ffmpegBin: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv | undefined,
  signal: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("cancelled"));
      return;
    }
    const child = spawn(ffmpegBin, args, {
      cwd,
      ...(env ? { env } : {}),
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"]
    });
    let stderr = "";
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => {
      try { child.kill("SIGKILL"); } catch {}
      finish(new Error("cancelled"));
    };
    const timer = setTimeout(() => {
      try { child.kill("SIGKILL"); } catch {}
      finish(new Error("ffmpeg_timeout"));
    }, 5 * 60_000);
    signal.addEventListener("abort", onAbort, { once: true });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-8192);
    });
    child.on("error", (e) => finish(e));
    child.on("close", (code) => {
      if (code === 0) finish();
      else finish(new Error(`ffmpeg_exit_${code}: ${stderr.trim().slice(-500)}`));
    });
  });
}

/**
 * SINGLE-PASS 60 FPS GPU (NVENC) Short Renderer:
 * Combines framing + bokeh + zero-drift zoom + character tracking + HUD PiP + freeze-frame +
 * ASS kinetic subtitles + HookHeader + clean 4-track broadcast audio + timed SFX in ONE FFmpeg call!
 */
export async function renderShortSinglePass(input: RenderShortSinglePassInput): Promise<{ durationSec: number }> {
  const { short, sourceFilePath, outputPath, ffmpegBin, signal } = input;
  const targetFps: 30 | 60 = input.fps ?? 60;
  const isPreview = Boolean(input.fastPreviewWindow);

  // Determine ordered clip slices (preview window, storyClips, or single range + optional autoReplay)
  interface RenderSlice {
    startSec: number;
    endSec: number;
    speed: number;
    zoomAtSec: number | null;
  }
  const slices: RenderSlice[] = [];
  if (input.fastPreviewWindow) {
    const pStart = round2(Math.max(0, input.fastPreviewWindow.startSec));
    const pEnd = round2(Math.max(pStart + 0.5, input.fastPreviewWindow.endSec));
    const zAt = short.zoomStyle !== "off" && short.zoomAtSec != null && short.zoomAtSec >= pStart + 0.15 && short.zoomAtSec <= pEnd - 0.15
      ? short.zoomAtSec
      : (short.zoomStyle !== "off" ? round2(pStart + (pEnd - pStart) * 0.42) : null);
    slices.push({ startSec: pStart, endSec: pEnd, speed: 1, zoomAtSec: zAt });
  } else if (short.storyClips && short.storyClips.length > 0) {
    for (const clip of short.storyClips as ShortStoryClip[]) {
      const s = round2(Math.max(0, clip.startSec));
      const e = round2(Math.max(s + 0.3, clip.endSec));
      const sp = clampNum(clip.speed ?? 1, 0.5, 4, 1);
      const isHighlight = clip.role === "payoff" || clip.role === "hook_preview";
      const zAt = isHighlight && short.zoomStyle !== "off" && short.zoomAtSec != null && short.zoomAtSec >= s + 0.15 && short.zoomAtSec <= e - 0.15
        ? short.zoomAtSec
        : null;
      slices.push({ startSec: s, endSec: e, speed: sp, zoomAtSec: zAt });
    }
  } else {
    const s = round2(Math.max(0, short.startSec));
    const e = round2(Math.max(s + 0.5, short.endSec));
    const zAt = short.zoomStyle !== "off" && short.zoomAtSec != null && short.zoomAtSec >= s + 0.15 && short.zoomAtSec <= e - 0.15
      ? short.zoomAtSec
      : null;
    slices.push({ startSec: s, endSec: e, speed: 1, zoomAtSec: zAt });
    if (short.autoReplay && e - s >= 8) {
      const peak = zAt ?? (s + (e - s) * 0.45);
      const rStart = round2(Math.max(s, peak - 1.2));
      const rEnd = round2(Math.min(e, rStart + 2.1));
      if (rEnd - rStart >= 0.8) {
        slices.push({ startSec: rStart, endSec: rEnd, speed: 1, zoomAtSec: null });
      }
    }
  }

  const totalDuration = round2(
    slices.reduce((acc, sl) => acc + Math.max(0.1, (sl.endSec - sl.startSec) / sl.speed), 0)
  );

  const tempDir = await mkdtemp(join(dirname(outputPath), ".atris-short1p-"));
  const assPath = join(tempDir, "captions.ass");
  const fontsConfPath = join(tempDir, "fonts.conf");

  try {
    // 1. Build ASS subtitles (AI-proofread words + HookHeader + theme + custom Y)
    const relShift = input.fastPreviewWindow ? Math.max(0, input.fastPreviewWindow.startSec - short.startSec) : 0;
    const activeWords: ShortCaptionWord[] = (short.captionWords ?? [])
      .filter((w) => !w.muted && w.text.trim().length > 0)
      .filter((w) => !isPreview || (w.endSec > relShift && w.startSec < relShift + totalDuration))
      .map((w) => ({
        ...w,
        startSec: round2(Math.max(0, w.startSec - relShift)),
        endSec: round2(Math.min(totalDuration, Math.max(0.08, w.endSec - relShift)))
      }));

    const wantsHook = short.showHookBanner !== false && short.hookText.trim().length > 0;
    const wantsCaptions = short.captions !== "off" && activeWords.length > 0;
    const cues = wantsCaptions ? customWordsToAnimatedCues(activeWords) : [];
    const hasAss = cues.length > 0 || wantsHook;

    if (hasAss) {
      const assOpts: AnimatedAssOptions = {
        ...(wantsHook ? { hookText: short.hookText.trim(), hookDurationSec: Math.min(4.0, Math.max(1.8, totalDuration * 0.45)) } : {}),
        captionY: short.captionY ?? 0.76,
        hookY: short.hookY ?? 0.20,
        captionTheme: short.captionTheme ?? "viral_yellow"
      };
      await writeFile(assPath, buildAnimatedAss(cues, true, assOpts), "utf8");
    }

    let ffmpegEnv: NodeJS.ProcessEnv | undefined;
    if (hasAss && process.platform === "win32") {
      await writeFile(
        fontsConfPath,
        '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>C:/Windows/Fonts</dir></fontconfig>\n',
        "utf8"
      );
      ffmpegEnv = { ...process.env, FONTCONFIG_FILE: fontsConfPath };
    }

    // 2. Determine SFX cues & freeze-frame timing
    const zoomOffsetsSec: number[] = [];
    let tlCursor = 0;
    const finishingSpans = slices.map((sl) => {
      const d = (sl.endSec - sl.startSec) / sl.speed;
      if (sl.zoomAtSec != null) {
        zoomOffsetsSec.push(round2(tlCursor + (sl.zoomAtSec - sl.startSec) / sl.speed));
      }
      const sp = { tlStart: tlCursor, tlEnd: tlCursor + d, duration: d, hookScore: short.score };
      tlCursor += d;
      return sp;
    });

    const wantsFreeze = short.freezeEffect && short.freezeEffect !== "off" && totalDuration >= 1.5;
    const freezeAt = wantsFreeze
      ? Math.min(totalDuration - 0.85, Math.max(0.25, zoomOffsetsSec[0] ?? totalDuration * 0.42))
      : null;
    const sfxOffsets = freezeAt !== null ? [...zoomOffsetsSec, freezeAt] : zoomOffsetsSec;
    const wantsSfx = short.sfx !== "off" || Boolean(input.customSoundPath) || freezeAt !== null;
    const sfxLevel: "subtle" | "punchy" = short.sfx === "punchy" || freezeAt !== null ? "punchy" : "subtle";
    const sfxCuts = wantsSfx
      ? selectSfxCuts(finishingSpans, { sfxLevel, totalDurationSec: totalDuration, zoomOffsetsSec: sfxOffsets })
      : [];

    // 3. Build ONE unified filter_complex
    const ffArgs: string[] = ["-y", "-hide_banner", "-nostdin", "-nostats", "-v", "error"];
    const filterParts: string[] = [];
    const concatV: string[] = [];
    const concatA: string[] = [];

    const kfs: FocusKeyframe[] | undefined =
      short.trackWaypoints && short.trackWaypoints.length > 0
        ? short.trackWaypoints
            .map((w) => ({ timeSec: round2(Math.max(0, w.timeSec - relShift)), x: w.x, y: w.y }))
            .filter((w) => w.timeSec <= totalDuration + 0.5)
        : undefined;

    for (let i = 0; i < slices.length; i += 1) {
      const sl = slices[i]!;
      ffArgs.push("-ss", String(sl.startSec), "-to", String(sl.endSec), "-i", sourceFilePath);

      const hasSpeed = Math.abs(sl.speed - 1) > 0.05;
      const vDst = hasSpeed ? `vs${i}` : `v${i}`;
      const graph = buildFramingGraph(`${i}:v:0`, vDst, {
        aspect: "9:16",
        framingMode: short.framingMode,
        ...(kfs && kfs.length > 0 ? { keyframes: kfs } : {}),
        focus: { x: short.zoomFocusX, y: short.zoomFocusY },
        ...(sl.zoomAtSec != null
          ? {
              zoom: {
                cut: { startSec: sl.startSec, endSec: sl.endSec, zoomAtSec: sl.zoomAtSec },
                config: {
                  style: short.zoomStyle,
                  strength: short.zoomStrength,
                  holdSec: short.zoomHoldSec,
                  focusX: short.zoomFocusX,
                  focusY: short.zoomFocusY
                }
              }
            }
          : {}),
        ...(short.hudPip?.enabled ? { hudPip: short.hudPip } : {}),
        fps: targetFps
      });
      filterParts.push(scopeLabels(graph, vDst));
      if (hasSpeed) {
        filterParts.push(`[${vDst}]setpts=PTS/${sl.speed.toFixed(3)},fps=${targetFps},format=yuv420p[v${i}]`);
      }

      const aDst = hasSpeed ? `as${i}` : `a${i}`;
      filterParts.push(buildCleanObsAudioFilter(i, input.audioProfile, input.audioStreamCount, aDst));
      if (hasSpeed) {
        filterParts.push(`[${aDst}]${buildAtempoChain(sl.speed)},aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[a${i}]`);
      }

      concatV.push(`[v${i}]`);
      concatA.push(`[a${i}]`);
    }

    let vCur = "v0";
    let aCur = "a0";
    if (slices.length > 1) {
      filterParts.push(`${concatV.join("")}concat=n=${slices.length}:v=1:a=0[vcat]`);
      filterParts.push(`${concatA.join("")}concat=n=${slices.length}:v=0:a=1[acat]`);
      vCur = "vcat";
      aCur = "acat";
    }

    // Freeze-frame / panic flash (duration-preserving: zero lip-sync drift!)
    if (freezeAt !== null && short.freezeEffect === "bw_boom") {
      const fDur = Math.min(0.75, Math.max(0.35, totalDuration - freezeAt - 0.15));
      const fStart = freezeAt.toFixed(3);
      const fSnapEnd = (freezeAt + 0.05).toFixed(3);
      const fHoldEnd = (freezeAt + fDur).toFixed(3);
      filterParts.push(
        `[${vCur}]split=3[fz_pre][fz_mid][fz_post];` +
        `[fz_pre]trim=start=0:end=${fStart},setpts=PTS-STARTPTS[fz_p1];` +
        `[fz_mid]trim=start=${fStart}:end=${fSnapEnd},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${fDur.toFixed(3)},trim=duration=${fDur.toFixed(3)},hue=s=0,eq=contrast=1.18:brightness=-0.03[fz_p2];` +
        `[fz_post]trim=start=${fHoldEnd},setpts=PTS-STARTPTS[fz_p3];` +
        `[fz_p1][fz_p2][fz_p3]concat=n=3:v=1:a=0,setpts=PTS-STARTPTS[vfrz]`
      );
      vCur = "vfrz";
    } else if (freezeAt !== null && short.freezeEffect === "red_flash") {
      const fStart = freezeAt.toFixed(3);
      const fEnd = (freezeAt + 0.42).toFixed(3);
      filterParts.push(
        `[${vCur}]colorbalance=rs=0.28:gs=-0.09:bs=-0.09:enable='between(t,${fStart},${fEnd})',eq=contrast=1.15:enable='between(t,${fStart},${fEnd})'[vfrz]`
      );
      vCur = "vfrz";
    }

    // Single-pass ASS kinetic subtitle + HookHeader burn-in
    if (hasAss) {
      filterParts.push(`[${vCur}]ass=captions.ass[vsub]`);
      vCur = "vsub";
    }

    // Optional sticker overlay
    const sfxInputStartIdx = slices.length;
    for (let i = 0; i < sfxCuts.length; i += 1) {
      if (input.customSoundPath && existsSync(input.customSoundPath)) {
        ffArgs.push("-protocol_whitelist", "file", "-i", input.customSoundPath);
      } else {
        const kind = sfxCuts[i]?.kind ?? (i === 0 ? "whoosh" : "impact");
        ffArgs.push("-f", "lavfi", "-i", buildSynthesizedShortSfx(kind, sfxLevel));
      }
    }

    if (input.overlayFilePath && existsSync(input.overlayFilePath)) {
      const ovIdx = sfxInputStartIdx + sfxCuts.length;
      const ovAt = Math.max(0, (zoomOffsetsSec[0] ?? totalDuration * 0.4) - 0.3);
      ffArgs.push("-protocol_whitelist", "file", "-i", input.overlayFilePath);
      filterParts.push(`[${ovIdx}:v]scale=320:-2,setpts=PTS-STARTPTS+${ovAt.toFixed(3)}/TB[ov_st]`);
      filterParts.push(`[${vCur}][ov_st]overlay=x=W-w-36:y=H*0.14:repeatlast=1:enable='between(t,${ovAt.toFixed(3)},${(ovAt + 1.5).toFixed(3)})'[vov]`);
      vCur = "vov";
    }

    // Mix SFX into clean audio in the SAME single pass
    if (sfxCuts.length > 0) {
      const mixLabels = [`[${aCur}]`];
      for (let i = 0; i < sfxCuts.length; i += 1) {
        const cut = sfxCuts[i]!;
        const offsetSec = i === 0 ? Math.max(0, cut.timeSec - 0.1) : cut.timeSec;
        const delayMs = Math.max(0, Math.round(offsetSec * 1000));
        const inIdx = sfxInputStartIdx + i;
        if (input.customSoundPath && existsSync(input.customSoundPath)) {
          filterParts.push(`[${inIdx}:a]atrim=0:1.6,asetpts=PTS-STARTPTS,volume=0.40,aformat=sample_rates=48000:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[sfx${i}]`);
        } else {
          filterParts.push(`[${inIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,adelay=${delayMs}|${delayMs}[sfx${i}]`);
        }
        mixLabels.push(`[sfx${i}]`);
      }
      filterParts.push(
        `${mixLabels.join("")}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.88:level=disabled,apad,atrim=duration=${totalDuration.toFixed(4)}[afinal]`
      );
      aCur = "afinal";
    }

    const encoderArgs = input.hardwareNvenc
      ? ["-c:v", "h264_nvenc", "-preset", isPreview ? "p2" : "p4", "-rc", "vbr", "-cq", isPreview ? "24" : "20", "-b:v", isPreview ? "5M" : "8M"]
      : ["-c:v", "libx264", "-preset", isPreview ? "ultrafast" : "veryfast", "-crf", isPreview ? "25" : "20"];

    ffArgs.push(
      "-filter_complex", filterParts.join(";"),
      "-map", `[${vCur}]`,
      "-map", `[${aCur}]`,
      ...encoderArgs,
      "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
      "-movflags", "+faststart",
      outputPath
    );

    await runFfmpegSinglePass(ffmpegBin, ffArgs, tempDir, ffmpegEnv, signal);

    const outStat = await stat(outputPath).catch(() => null);
    if (!outStat || !outStat.isFile() || outStat.size === 0) {
      throw new Error("short_single_pass_output_empty");
    }
    return { durationSec: totalDuration };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
