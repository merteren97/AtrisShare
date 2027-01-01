import { spawn } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { WhisperModelId } from "./types.js";

export type MomentKind = "comedy" | "action" | "reaction" | "story";

export interface MediaMomentCandidate {
  id: string;
  startSec: number;
  endSec: number;
  peakSec: number;
  kind: MomentKind;
  score: number; // 0..100
  scores: { comedy: number; action: number; reaction: number; story: number };
  lowMotion: boolean;
  transcript: string;
  reasons: string[];
}

export interface MediaAnalysisStats {
  durationSec: number;
  tracksAnalyzed: number[];
  motionScanned: boolean;
  whisperUsed: boolean;
  whisperModelPath: string | null;
  lowMotionFilteredCount: number;
  candidateCount: number;
}

export interface MediaAnalysisResult {
  schemaVersion: 2;
  mediaId: string;
  fileSize: number;
  mtimeMs: number;
  audioProfile: string;
  language: "tr" | "en";
  whisperModel?: WhisperModelId | null;
  waveform: number[]; // up to 240 normalized ints 0..100
  moments: MediaMomentCandidate[]; // up to 80 ranked moments (score desc)
  stats: MediaAnalysisStats;
  analyzedAt: string;
}

export interface AnalyzeMediaOptions {
  projectDir: string;
  media: {
    id: string;
    filePath: string;
    durationSec: number;
    hasAudio: boolean;
  };
  audioProfile: string;
  language: "tr" | "en";
  whisperModel?: WhisperModelId | null | undefined;
  ffmpegBin: string;
  ffprobeBin: string;
  whisperBin: string | null;
  dataDirectory: string;
  force?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: number, stage: string) => void;
}

const MIN_WHISPER_MODEL_BYTES = 10 * 1024 * 1024;
const DEFAULT_WHISPER_MODEL: WhisperModelId = "large-v3-turbo-q5_0";
const WHISPER_MODEL_FILES: Record<WhisperModelId, { filename: string; url: string }> = {
  "large-v3-turbo-q5_0": {
    filename: "ggml-large-v3-turbo-q5_0.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin"
  },
  small: {
    filename: "ggml-small.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin"
  },
  base: {
    filename: "ggml-base.bin",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin"
  }
};
const WHISPER_MODEL_PRIORITY = [
  "ggml-large-v3-turbo-q5_0.bin",
  "ggml-small.bin",
  "ggml-base.bin",
  "ggml-tiny.bin"
];

const AUDIO_SAMPLE_RATE = 8000;
const AUDIO_FRAME_SAMPLES = 800; // 100ms at 8 kHz
const FRAMES_PER_SECOND = 10;
const MOTION_WIDTH = 160;
const MOTION_HEIGHT = 90;
const MOTION_FRAME_BYTES = MOTION_WIDTH * MOTION_HEIGHT; // 14,400 bytes
const LOW_MOTION_DIFF_THRESHOLD = 2.6;
const WAVEFORM_MAX_BUCKETS = 240;
const MAX_WHISPER_WINDOWS = 36;
const MAX_FINAL_MOMENTS = 80;

const AUDIO_SCAN_TIMEOUT_MS = 10 * 60 * 1000;
const MOTION_SCAN_TIMEOUT_MS = 10 * 60 * 1000;
const WHISPER_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const WHISPER_WINDOW_TIMEOUT_MS = 45 * 1000;
const FFPROBE_TIMEOUT_MS = 30 * 1000;

const LAUGHTER_MARKER_PATTERN =
  /\((?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?|chuckles?|giggles?)\)|\[(?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?)\]/iu;

const FUNNY_PATTERN =
  /\b(gülüşme\w*|kahkaha\w*|komik|güldüm|gülüyor|saçma|rezalet|şaka|espri|patladım|öldüm|yapma|yok artık|nasıl ya|ne alaka|ne yaptın|tersten|oğlum|lan|abi|haha+|hehe+|sjsj+|funny|hilarious|laugh|lol|lmao|wtf|no way|bruh)\b/iu;
const ACTION_PATTERN =
  /\b(koş|kaç|vur|ateş|patla|yandı|yanıyor|ölüyor|öldü|kurtar|geliyor|saldır|hızlı|acil|panik|yetiş|düşüyor|run|shoot|fire|bomb|panic|watch out|help|hurry|attack|kill|clutch|save|boss|dead|burn)\b/iu;
const STORY_PATTERN =
  /\b(plan|önce|sonra|çünkü|nedeni|aslında|meğer|sonuç|kazandık|kaybettik|görev|seviye|tur|strateji|denedik|başardık|because|actually|turns out|finally|plan|strategy|mission|level|round|won|lost|remember)\b/iu;
const REACTION_PATTERN =
  /\b(oha|vay|eyvah|aman|allah|yemin|inanamıyorum|ciddi misin|ne oldu|lan|oğlum|kanka|whoa|omg|oh my god|what the|insane|crazy|unbelievable|wait what|seriously)\b/iu;

const HALLUCINATION_PATTERNS: RegExp[] = [
  /altyazı\s*m\.?k\.?/iu,
  /altyazı\s*hazırlayan/iu,
  /abone\s*olmay[ıi]\s*unutmay[ıi]n/iu,
  /izledi[ğg]iniz\s*i[çc]in\s*te[şs]ekk[üu]r/iu,
  /thanks?\s+for\s+watching/iu,
  /subscribe\s+to/iu,
  /^\s*\[[^\]]*\]\s*$/u,
  /^\s*\([^)]*\)\s*$/u,
  /^\s*[♪♫.*\-_,!?\s]+\s*$/u
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function computePercentile(values: number[], percentile: number): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const idx = clamp(Math.floor((sorted.length - 1) * percentile), 0, sorted.length - 1);
  return sorted[idx] ?? 0;
}

function analysisCachePath(projectDir: string, mediaId: string): string {
  return join(projectDir, "metadata", `analysis-${mediaId}.json`);
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const dir = join(filePath, "..");
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  await writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
  await rename(tmpPath, filePath);
}

export function cleanWhisperTranscript(raw: string): { text: string; hasLaughter: boolean } {
  const hasLaughter = LAUGHTER_MARKER_PATTERN.test(raw);
  const lines = raw
    .split(/\r?\n/g)
    .map((line) =>
      line
        .replace(/\[[^\]]*\]/g, " ")
        .replace(/\([^)]*\)/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter((line) => line.length > 0);
  const kept = lines.filter((line) => {
    if (line.length < 2) return false;
    return !HALLUCINATION_PATTERNS.some((pattern) => pattern.test(line));
  });
  const joined = kept.join(" ").replace(/\s+/g, " ").trim();
  if (joined.length < 2) return { text: "", hasLaughter };
  if (HALLUCINATION_PATTERNS.some((pattern) => pattern.test(joined))) {
    return { text: "", hasLaughter };
  }
  return { text: joined.slice(0, 420), hasLaughter };
}

function whisperCandidateDirs(dataDirectory: string): string[] {
  return [
    join(dataDirectory, "tools", "whisper", "models"),
    join(dataDirectory, "tools", "whisper")
  ];
}

function isValidWhisperModelFile(fullPath: string): boolean {
  try {
    const st = statSync(fullPath);
    return st.isFile() && st.size > MIN_WHISPER_MODEL_BYTES;
  } catch {
    return false;
  }
}

export function listInstalledWhisperModels(dataDirectory: string): WhisperModelId[] {
  const dirs = whisperCandidateDirs(dataDirectory);
  const installed: WhisperModelId[] = [];
  const ids: WhisperModelId[] = ["large-v3-turbo-q5_0", "small", "base"];
  for (const id of ids) {
    const filename = WHISPER_MODEL_FILES[id].filename;
    if (dirs.some((dir) => existsSync(dir) && isValidWhisperModelFile(join(dir, filename)))) {
      installed.push(id);
    }
  }
  return installed;
}

export function resolveWhisperModelPath(
  dataDirectory: string,
  preferredModel?: WhisperModelId | null
): string | null {
  const candidateDirs = whisperCandidateDirs(dataDirectory);

  if (preferredModel && WHISPER_MODEL_FILES[preferredModel]) {
    const preferredFilename = WHISPER_MODEL_FILES[preferredModel].filename;
    for (const dir of candidateDirs) {
      if (!existsSync(dir)) continue;
      const fullPath = join(dir, preferredFilename);
      if (isValidWhisperModelFile(fullPath)) {
        return fullPath;
      }
    }
  }

  for (const dir of candidateDirs) {
    if (!existsSync(dir)) continue;
    for (const name of WHISPER_MODEL_PRIORITY) {
      const fullPath = join(dir, name);
      if (isValidWhisperModelFile(fullPath)) {
        return fullPath;
      }
    }
    try {
      const entries = readdirSync(dir);
      const fallback = entries
        .filter((entry) => /^ggml-.*\.bin$/i.test(entry))
        .sort();
      for (const entry of fallback) {
        const fullPath = join(dir, entry);
        if (isValidWhisperModelFile(fullPath)) {
          return fullPath;
        }
      }
    } catch {
      // ignore unreadable directory
    }
  }

  return null;
}

export async function ensureWhisperModel(
  dataDirectory: string,
  preferredModel: WhisperModelId = DEFAULT_WHISPER_MODEL,
  signal?: AbortSignal
): Promise<string | null> {
  const modelMeta = WHISPER_MODEL_FILES[preferredModel] ?? WHISPER_MODEL_FILES[DEFAULT_WHISPER_MODEL];
  const candidateDirs = whisperCandidateDirs(dataDirectory);
  for (const dir of candidateDirs) {
    const exact = join(dir, modelMeta.filename);
    if (existsSync(dir) && isValidWhisperModelFile(exact)) {
      return exact;
    }
  }

  const modelsDir = join(dataDirectory, "tools", "whisper", "models");
  const targetPath = join(modelsDir, modelMeta.filename);
  const partPath = `${targetPath}.part`;

  const timeoutController = new AbortController();
  const timer = setTimeout(() => timeoutController.abort(), WHISPER_DOWNLOAD_TIMEOUT_MS);
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutController.signal])
    : timeoutController.signal;

  try {
    await mkdir(modelsDir, { recursive: true });
    const response = await fetch(modelMeta.url, {
      redirect: "follow",
      signal: combinedSignal
    });
    if (!response.ok || !response.body) {
      return resolveWhisperModelPath(dataDirectory, preferredModel);
    }

    const webStream = response.body as unknown as import("node:stream/web").ReadableStream<Uint8Array>;
    const nodeStream = Readable.fromWeb(webStream);
    const out = createWriteStream(partPath);
    await pipeline(nodeStream, out);

    const st = await stat(partPath);
    if (!st.isFile() || st.size <= MIN_WHISPER_MODEL_BYTES) {
      await unlink(partPath).catch(() => {});
      return resolveWhisperModelPath(dataDirectory, preferredModel);
    }

    await rename(partPath, targetPath);
    return targetPath;
  } catch {
    await unlink(partPath).catch(() => {});
    return resolveWhisperModelPath(dataDirectory, preferredModel);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadCachedAnalysis(
  projectDir: string,
  media: { id: string; filePath: string },
  audioProfile: string,
  language: "tr" | "en",
  whisperModel?: string | null
): Promise<MediaAnalysisResult | null> {
  try {
    const cacheFile = analysisCachePath(projectDir, media.id);
    const [fileStat, raw] = await Promise.all([
      stat(media.filePath),
      readFile(cacheFile, "utf8")
    ]);
    const parsed = JSON.parse(raw) as Partial<MediaAnalysisResult>;
    if (
      parsed.schemaVersion !== 2 ||
      parsed.mediaId !== media.id ||
      parsed.fileSize !== fileStat.size ||
      parsed.mtimeMs !== fileStat.mtimeMs ||
      parsed.audioProfile !== audioProfile ||
      parsed.language !== language ||
      (whisperModel && parsed.whisperModel && parsed.whisperModel !== whisperModel) ||
      !Array.isArray(parsed.waveform) ||
      !Array.isArray(parsed.moments) ||
      !parsed.stats
    ) {
      return null;
    }
    return parsed as MediaAnalysisResult;
  } catch {
    return null;
  }
}

function runCommandCapture(
  bin: string,
  args: string[],
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr });
    };

    const onAbort = () => {
      child.kill("SIGKILL");
      finish(-1);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(-1);
    }, timeoutMs);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (chunk: Buffer) => {
      if (stdout.length < 2 * 1024 * 1024) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 512 * 1024) stderr += chunk.toString("utf8");
    });
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code ?? -1));
  });
}

async function probeAudioStreamCount(
  ffprobeBin: string,
  filePath: string,
  signal?: AbortSignal
): Promise<number> {
  const result = await runCommandCapture(
    ffprobeBin,
    ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", filePath],
    FFPROBE_TIMEOUT_MS,
    signal
  );
  if (result.code !== 0) return 0;
  return result.stdout
    .split(/\r?\n/g)
    .map((line) => line.trim())
    .filter((line) => line.length > 0).length;
}

async function probeDurationSec(
  ffprobeBin: string,
  filePath: string,
  signal?: AbortSignal
): Promise<number> {
  const result = await runCommandCapture(
    ffprobeBin,
    ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", filePath],
    FFPROBE_TIMEOUT_MS,
    signal
  );
  if (result.code !== 0) return 0;
  const parsed = Number.parseFloat(result.stdout.trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function selectTracksForProfile(audioStreamCount: number, audioProfile: string): number[] {
  if (
    audioStreamCount >= 4 &&
    (audioProfile === "obs_game_discord_mic" || audioProfile === "auto")
  ) {
    return [3, 2];
  }
  if (audioStreamCount >= 4 && audioProfile === "obs_discord_game_mic") {
    return [3, 1];
  }
  if (audioStreamCount >= 1) {
    return [0];
  }
  return [];
}

interface TrackEnergyStats {
  rms: number[];
  peak: number[];
  burst: number[];
  rmsNorm: number[];
  burstNorm: number[];
  peakNorm: number[];
  active: boolean[];
}

function normalizeTrackEnergy(
  rms: number[],
  peak: number[],
  burst: number[]
): TrackEnergyStats {
  const positiveRms = rms.filter((v) => v > 0.0001);
  const positiveBurst = burst.filter((v) => v > 0.00005);
  const positivePeak = peak.filter((v) => v > 0.0001);

  const rmsP95 = Math.max(computePercentile(positiveRms, 0.95), 0.0015);
  const burstP95 = Math.max(computePercentile(positiveBurst, 0.95), 0.0008);
  const peakP95 = Math.max(computePercentile(positivePeak, 0.95), 0.005);

  const rmsNorm = rms.map((v) => clamp(v / rmsP95, 0, 1.0));
  const burstNorm = burst.map((v) => clamp(v / burstP95, 0, 1.0));
  const peakNorm = peak.map((v) => clamp(v / peakP95, 0, 1.0));

  const activeThreshold = Math.max(rmsP95 * 0.22, 0.0018);
  const active = rms.map((v) => v >= activeThreshold);

  return { rms, peak, burst, rmsNorm, burstNorm, peakNorm, active };
}

function scanAudioTrack(
  ffmpegBin: string,
  filePath: string,
  trackIndex: number,
  signal?: AbortSignal
): Promise<TrackEnergyStats | null> {
  return new Promise((resolve) => {
    const child = spawn(
      ffmpegBin,
      [
        "-hide_banner",
        "-nostdin",
        "-nostats",
        "-v",
        "error",
        "-i",
        filePath,
        "-map",
        `0:a:${trackIndex}`,
        "-ac",
        "1",
        "-ar",
        String(AUDIO_SAMPLE_RATE),
        "-f",
        "f32le",
        "pipe:1"
      ],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
    );

    const rms: number[] = [];
    const peak: number[] = [];
    const burst: number[] = [];

    let remainder: Buffer = Buffer.alloc(0);
    let frameSumSq = 0;
    let frameCount = 0;
    let secondPeak = 0;
    let secondFrames: number[] = [];
    let settled = false;

    const flushSecond = () => {
      if (secondFrames.length === 0) return;
      let sumSq = 0;
      let sumRms = 0;
      for (const f of secondFrames) {
        sumSq += f * f;
        sumRms += f;
      }
      const secRms = Math.sqrt(sumSq / secondFrames.length);
      const meanRms = sumRms / secondFrames.length;
      let varSum = 0;
      for (const f of secondFrames) {
        const diff = f - meanRms;
        varSum += diff * diff;
      }
      const secBurst = Math.sqrt(varSum / secondFrames.length);
      rms.push(secRms);
      peak.push(secondPeak);
      burst.push(secBurst);
      secondFrames = [];
      secondPeak = 0;
    };

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      if (!ok || rms.length === 0) {
        resolve(null);
      } else {
        resolve(normalizeTrackEnergy(rms, peak, burst));
      }
    };

    const onAbort = () => {
      child.kill("SIGKILL");
      finish(false);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(false);
    }, AUDIO_SCAN_TIMEOUT_MS);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (chunk: Buffer) => {
      const data = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
      const sampleCount = Math.floor(data.length / 4);
      const consumedBytes = sampleCount * 4;
      remainder = consumedBytes < data.length ? data.subarray(consumedBytes) : Buffer.alloc(0);

      for (let i = 0; i < sampleCount; i += 1) {
        const sample = data.readFloatLE(i * 4);
        if (!Number.isFinite(sample)) continue;
        const abs = Math.abs(sample);
        if (abs > secondPeak) secondPeak = abs;
        frameSumSq += sample * sample;
        frameCount += 1;

        if (frameCount >= AUDIO_FRAME_SAMPLES) {
          const frameRms = Math.sqrt(frameSumSq / frameCount);
          secondFrames.push(frameRms);
          frameSumSq = 0;
          frameCount = 0;
          if (secondFrames.length >= FRAMES_PER_SECOND) {
            flushSecond();
          }
        }
      }
    });

    child.stderr.on("data", () => {
      // drain stderr to prevent pipe backpressure
    });

    child.on("error", () => finish(false));
    child.on("close", (code) => {
      if (frameCount > 0) {
        secondFrames.push(Math.sqrt(frameSumSq / frameCount));
        frameSumSq = 0;
        frameCount = 0;
      }
      flushSecond();
      finish(code === 0);
    });
  });
}

function scanVisualMotion(
  ffmpegBin: string,
  filePath: string,
  durationSec: number,
  signal?: AbortSignal
): Promise<{ motionBySec: number[]; scanned: boolean }> {
  const fps = durationSec > 5400 ? 0.5 : 1;
  const secPerFrame = fps === 0.5 ? 2 : 1;

  return new Promise((resolve) => {
    const child = spawn(
      ffmpegBin,
      [
        "-hide_banner",
        "-nostdin",
        "-nostats",
        "-v",
        "error",
        "-i",
        filePath,
        "-map",
        "0:v:0",
        "-an",
        "-vf",
        `fps=${fps},scale=${MOTION_WIDTH}:${MOTION_HEIGHT}:flags=area,format=gray`,
        "-f",
        "rawvideo",
        "pipe:1"
      ],
      { stdio: ["ignore", "pipe", "pipe"], windowsHide: true }
    );

    const motionBySec: number[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let prevFrame: Uint8Array | null = null;
    let frameIndex = 0;
    let settled = false;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve({
        motionBySec,
        scanned: ok && frameIndex > 0
      });
    };

    const onAbort = () => {
      child.kill("SIGKILL");
      finish(false);
    };

    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(false);
    }, MOTION_SCAN_TIMEOUT_MS);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (chunk: Buffer) => {
      pending = pending.length > 0 ? Buffer.concat([pending, chunk]) : chunk;
      let offset = 0;
      while (pending.length - offset >= MOTION_FRAME_BYTES) {
        const frame = new Uint8Array(MOTION_FRAME_BYTES);
        pending.copy(frame, 0, offset, offset + MOTION_FRAME_BYTES);
        offset += MOTION_FRAME_BYTES;

        let diff = 0;
        if (prevFrame !== null) {
          let sum = 0;
          for (let i = 0; i < MOTION_FRAME_BYTES; i += 1) {
            const curVal = frame[i] ?? 0;
            const prevVal = prevFrame[i] ?? 0;
            sum += Math.abs(curVal - prevVal);
          }
          diff = sum / MOTION_FRAME_BYTES;
        }
        prevFrame = frame;

        for (let s = 0; s < secPerFrame; s += 1) {
          motionBySec[frameIndex * secPerFrame + s] = diff;
        }
        frameIndex += 1;
      }
      if (offset > 0) {
        pending = pending.subarray(offset);
      }
    });

    child.stderr.on("data", () => {
      // drain stderr
    });

    child.on("error", () => finish(false));
    child.on("close", (code) => finish(code === 0));
  });
}

function buildWaveform(
  durationSec: number,
  combinedRmsNorm: number[]
): number[] {
  const totalSec = Math.max(1, Math.round(durationSec));
  const len = combinedRmsNorm.length > 0 ? combinedRmsNorm.length : totalSec;
  const buckets = Math.min(WAVEFORM_MAX_BUCKETS, Math.max(1, len));
  const result: number[] = [];

  for (let b = 0; b < buckets; b += 1) {
    const start = Math.floor((b * len) / buckets);
    const end = Math.max(start + 1, Math.floor(((b + 1) * len) / buckets));
    let sum = 0;
    let count = 0;
    for (let i = start; i < end && i < combinedRmsNorm.length; i += 1) {
      sum += combinedRmsNorm[i] ?? 0;
      count += 1;
    }
    const avg = count > 0 ? sum / count : 0;
    result.push(Math.round(clamp(avg * 78, 0, 100)));
  }

  return result;
}

export function pickPrimaryKind(scores: {
  comedy: number;
  action: number;
  reaction: number;
  story: number;
}): MomentKind {
  // Tie-break priority: comedy > action > story > reaction
  const entries: Array<[MomentKind, number]> = [
    ["comedy", scores.comedy],
    ["action", scores.action],
    ["story", scores.story],
    ["reaction", scores.reaction]
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0]?.[0] ?? "reaction";
}

export function computeBaseScore(
  scores: { comedy: number; action: number; reaction: number; story: number },
  lowMotion: boolean,
  reasons: string[] = []
): { score: number; penalized: boolean } {
  const top = Math.max(scores.comedy, scores.action, scores.reaction, scores.story);
  const avgTopTwo = (() => {
    const vals = [scores.comedy, scores.action, scores.reaction, scores.story].sort(
      (a, b) => b - a
    );
    return ((vals[0] ?? 0) + (vals[1] ?? 0)) / 2;
  })();
  let score = top * 0.72 + avgTopTwo * 0.28;
  let penalized = false;
  if (lowMotion) {
    const isStrongComedy =
      scores.comedy >= 75 &&
      (reasons.includes("whisper_laughter") || reasons.includes("speech_funny"));
    score -= isStrongComedy ? 8 : 26;
    penalized = true;
  }
  return { score: Math.round(clamp(score, 0, 100)), penalized };
}

async function transcribeWindow(
  ffmpegBin: string,
  whisperBin: string,
  modelPath: string,
  filePath: string,
  tracks: number[],
  language: "tr" | "en",
  startSec: number,
  endSec: number,
  signal?: AbortSignal
): Promise<{ text: string; hasLaughter: boolean }> {
  const windowDur = Math.max(1, endSec - startSec);
  const tempDir = await mkdtemp(join(tmpdir(), "atris-whisper-"));
  const wavPath = join(tempDir, "window.wav");

  try {
    const ffArgs: string[] = [
      "-hide_banner",
      "-nostdin",
      "-nostats",
      "-v",
      "error",
      "-ss",
      startSec.toFixed(2),
      "-t",
      windowDur.toFixed(2),
      "-i",
      filePath
    ];

    if (tracks.length >= 2) {
      const t0 = tracks[0] ?? 0;
      const t1 = tracks[1] ?? 1;
      ffArgs.push(
        "-filter_complex",
        `[0:a:${t0}][0:a:${t1}]amix=inputs=2:duration=longest:normalize=0,dynaudnorm=f=150:g=15[aout]`,
        "-map",
        "[aout]"
      );
    } else {
      const t0 = tracks[0] ?? 0;
      ffArgs.push("-map", `0:a:${t0}`, "-af", "dynaudnorm=f=150:g=15");
    }

    ffArgs.push("-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "-y", wavPath);

    const extract = await runCommandCapture(
      ffmpegBin,
      ffArgs,
      WHISPER_WINDOW_TIMEOUT_MS,
      signal
    );
    if (extract.code !== 0) return { text: "", hasLaughter: false };

    const threads = String(Math.min(8, Math.max(2, cpus().length)));
    const promptText = language === "tr"
      ? "Türkçe oyun videosu konuşmaları, sohbet, şakalar, gülüşmeler, takım oyunu."
      : "Gaming commentary, jokes, laughter, reactions, co-op banter.";

    const whisper = await runCommandCapture(
      whisperBin,
      ["-m", modelPath, "-f", wavPath, "-l", language, "-t", threads, "--prompt", promptText, "-nt", "-np"],
      WHISPER_WINDOW_TIMEOUT_MS,
      signal
    );
    if (whisper.code !== 0) return { text: "", hasLaughter: false };
    return cleanWhisperTranscript(whisper.stdout);
  } catch {
    return { text: "", hasLaughter: false };
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function analyzeMedia(
  options: AnalyzeMediaOptions
): Promise<MediaAnalysisResult> {
  const {
    projectDir,
    media,
    audioProfile,
    language,
    whisperModel = DEFAULT_WHISPER_MODEL,
    ffmpegBin,
    ffprobeBin,
    whisperBin,
    dataDirectory,
    force = false,
    signal,
    onProgress
  } = options;

  const preferredWhisperModel: WhisperModelId = whisperModel ?? DEFAULT_WHISPER_MODEL;

  if (!force) {
    const cached = await loadCachedAnalysis(projectDir, media, audioProfile, language, preferredWhisperModel);
    if (cached) {
      onProgress?.(100, "cache_hit");
      return cached;
    }
  }

  onProgress?.(5, "probe");
  const fileStat = await stat(media.filePath);

  let durationSec = Number.isFinite(media.durationSec) && media.durationSec > 0
    ? media.durationSec
    : await probeDurationSec(ffprobeBin, media.filePath, signal);
  if (durationSec <= 0) {
    durationSec = 1;
  }

  const audioStreamCount = media.hasAudio
    ? await probeAudioStreamCount(ffprobeBin, media.filePath, signal)
    : 0;
  const tracksAnalyzed = selectTracksForProfile(audioStreamCount, audioProfile);

  onProgress?.(15, "audio_scan");
  const trackResults: TrackEnergyStats[] = [];
  for (let i = 0; i < tracksAnalyzed.length; i += 1) {
    const trackIdx = tracksAnalyzed[i];
    if (trackIdx === undefined) continue;
    const scanned = await scanAudioTrack(ffmpegBin, media.filePath, trackIdx, signal);
    if (scanned) {
      trackResults.push(scanned);
    }
    const pct = 15 + Math.round(((i + 1) / Math.max(1, tracksAnalyzed.length)) * 35);
    onProgress?.(pct, "audio_scan");
  }

  onProgress?.(52, "motion_scan");
  const motion = await scanVisualMotion(ffmpegBin, media.filePath, durationSec, signal);
  onProgress?.(72, "scoring");

  const totalSec = Math.max(1, Math.ceil(durationSec));
  const combinedRmsNorm: number[] = new Array<number>(totalSec).fill(0);
  const combinedBurstNorm: number[] = new Array<number>(totalSec).fill(0);
  const combinedPeakNorm: number[] = new Array<number>(totalSec).fill(0);
  const dialogueTurnAtSec: number[] = new Array<number>(totalSec).fill(0);
  const overlapAtSec: number[] = new Array<number>(totalSec).fill(0);

  let lastActiveTrack = -1;
  for (let s = 0; s < totalSec; s += 1) {
    let maxRms = 0;
    let maxBurst = 0;
    let maxPeak = 0;
    let activeCount = 0;
    let firstActiveTrack = -1;

    for (let t = 0; t < trackResults.length; t += 1) {
      const tr = trackResults[t];
      if (!tr) continue;
      const r = tr.rmsNorm[s] ?? 0;
      const b = tr.burstNorm[s] ?? 0;
      const p = tr.peakNorm[s] ?? 0;
      if (r > maxRms) maxRms = r;
      if (b > maxBurst) maxBurst = b;
      if (p > maxPeak) maxPeak = p;
      if (tr.active[s]) {
        activeCount += 1;
        if (firstActiveTrack === -1) firstActiveTrack = t;
      }
    }

    combinedRmsNorm[s] = maxRms;
    combinedBurstNorm[s] = maxBurst;
    combinedPeakNorm[s] = maxPeak;

    if (trackResults.length >= 2) {
      if (activeCount >= 2) {
        overlapAtSec[s] = 1;
      }
      if (firstActiveTrack !== -1 && lastActiveTrack !== -1 && firstActiveTrack !== lastActiveTrack) {
        dialogueTurnAtSec[s] = 1;
      }
      if (firstActiveTrack !== -1) {
        lastActiveTrack = firstActiveTrack;
      }
    }
  }

  const waveform = buildWaveform(durationSec, combinedRmsNorm);

  // Adaptive motion normalization (p95, clamped to [0, 1.0])
  const positiveMotion = motion.motionBySec.filter((v) => v > 0.1);
  const motionP95 = Math.max(computePercentile(positiveMotion, 0.95), 8.0);

  // Scan every 3 seconds for candidate windows
  interface InternalCandidate extends MediaMomentCandidate {
    prePenaltyScore: number;
    penalizedLowMotion: boolean;
  }

  const rawCandidates: InternalCandidate[] = [];
  const stepSec = 3;

  for (let center = 0; center < durationSec; center += stepSec) {
    const winStart = Math.max(0, Math.floor(center - 6));
    const winEnd = Math.min(totalSec, Math.ceil(center + 9));
    const span = Math.max(1, winEnd - winStart);

    let sumRms = 0;
    let maxRms = 0;
    let sumBurst = 0;
    let maxBurst = 0;
    let maxPeak = 0;
    let peakSec = Math.round(center);
    let peakEnergy = -1;
    let turns = 0;
    let overlaps = 0;
    let activeSecs = 0;

    let sumMotion = 0;
    let maxMotion = 0;
    let motionSamples = 0;

    for (let s = winStart; s < winEnd; s += 1) {
      const r = combinedRmsNorm[s] ?? 0;
      const b = combinedBurstNorm[s] ?? 0;
      const p = combinedPeakNorm[s] ?? 0;
      const energy = r * 0.45 + b * 0.4 + p * 0.15;
      if (energy > peakEnergy) {
        peakEnergy = energy;
        peakSec = s;
      }
      sumRms += r;
      if (r > maxRms) maxRms = r;
      sumBurst += b;
      if (b > maxBurst) maxBurst = b;
      if (p > maxPeak) maxPeak = p;
      if (r > 0.25 || b > 0.3) activeSecs += 1;
      turns += dialogueTurnAtSec[s] ?? 0;
      overlaps += overlapAtSec[s] ?? 0;

      if (motion.scanned) {
        const m = motion.motionBySec[s];
        if (m !== undefined) {
          sumMotion += m;
          if (m > maxMotion) maxMotion = m;
          motionSamples += 1;
        }
      }
    }

    const avgRms = sumRms / span;
    const avgBurst = sumBurst / span;
    const avgMotion = motionSamples > 0 ? sumMotion / motionSamples : 0;
    const motionNormAvg = motion.scanned ? clamp(avgMotion / motionP95, 0, 1.0) : 0.45;
    const motionNormMax = motion.scanned ? clamp(maxMotion / motionP95, 0, 1.0) : 0.45;
    const speechRatio = activeSecs / span;
    const turnRatio = clamp(turns / 4, 0, 1);
    const overlapRatio = clamp(overlaps / 3, 0, 1);
    const lowMotion = motion.scanned && motionSamples > 0 && avgMotion < LOW_MOTION_DIFF_THRESHOLD;

    const reasons: string[] = [];
    if (maxBurst >= 0.85 || avgBurst >= 0.55) reasons.push("audio_burst");
    if (maxPeak >= 0.95) reasons.push("audio_peak");
    if (turns >= 2) reasons.push("dialogue_turn");
    if (overlaps >= 1) reasons.push("speech_overlap");
    if (motion.scanned && (motionNormMax >= 0.8 || motionNormAvg >= 0.65)) {
      reasons.push("high_motion");
    }
    if (lowMotion) reasons.push("low_motion");

    const rawAction = motionNormMax * 38 + motionNormAvg * 26 + maxPeak * 16 + maxBurst * 12;
    const scores = {
      reaction: Math.round(
        clamp(
          maxBurst * 32 + maxPeak * 28 + maxRms * 18 + overlapRatio * 14,
          0,
          100
        )
      ),
      action: Math.round(
        clamp(lowMotion ? Math.min(rawAction, 32) : rawAction, 0, 100)
      ),
      comedy: Math.round(
        clamp(
          overlapRatio * 28 + turnRatio * 24 + avgBurst * 22 + (speechRatio > 0.35 ? 12 : 0),
          0,
          100
        )
      ),
      story: Math.round(
        clamp(
          speechRatio * 42 + turnRatio * 20 + (avgRms > 0.25 && maxBurst < 0.7 ? 16 : 6) + (lowMotion ? 0 : 8),
          0,
          100
        )
      )
    };

    const { score, penalized } = computeBaseScore(scores, lowMotion, reasons);
    const startSec = round2(Math.max(0, peakSec - 10));
    const endSec = round2(Math.min(durationSec, peakSec + 12));

    rawCandidates.push({
      id: `moment-${media.id}-${peakSec}`,
      startSec,
      endSec: endSec > startSec ? endSec : round2(Math.min(durationSec, startSec + 1)),
      peakSec: round2(peakSec),
      kind: pickPrimaryKind(scores),
      score,
      prePenaltyScore: Math.round(
        Math.max(scores.comedy, scores.action, scores.reaction, scores.story)
      ),
      penalizedLowMotion: penalized,
      scores,
      lowMotion,
      transcript: "",
      reasons
    });
  }

  // Pick initial pool (>= 20s apart)
  rawCandidates.sort((a, b) => b.prePenaltyScore - a.prePenaltyScore);
  const initialPool: InternalCandidate[] = [];
  for (const cand of rawCandidates) {
    if (initialPool.some((existing) => Math.abs(existing.peakSec - cand.peakSec) < 20)) {
      continue;
    }
    initialPool.push(cand);
    if (initialPool.length >= 120) break;
  }

  // Optional real Whisper pass on up to 36 distributed peaks
  let modelPath: string | null = null;
  if (whisperBin && process.env.ATRIS_V2_DISABLE_WHISPER !== "1" && tracksAnalyzed.length > 0) {
    modelPath = resolveWhisperModelPath(dataDirectory, preferredWhisperModel);
    if (!modelPath && !signal?.aborted) {
      onProgress?.(74, "whisper_model_download");
      modelPath = await ensureWhisperModel(dataDirectory, preferredWhisperModel, signal);
    }
  }
  let whisperUsed = false;

  if (whisperBin && modelPath && initialPool.length > 0) {
    onProgress?.(75, "whisper_transcribe");
    const selected = new Map<string, InternalCandidate>();
    const twelfths = 12;

    // Ensure coverage across the whole recording (1 per 12th when available)
    for (let e = 0; e < twelfths; e += 1) {
      const lo = (durationSec * e) / twelfths;
      const hi = (durationSec * (e + 1)) / twelfths;
      const inSlice = initialPool.find(
        (c) => c.peakSec >= lo && c.peakSec < hi && !selected.has(c.id)
      );
      if (inSlice) {
        selected.set(inSlice.id, inSlice);
      }
    }

    // Fill remaining slots up to MAX_WHISPER_WINDOWS by score
    for (const c of initialPool) {
      if (selected.size >= MAX_WHISPER_WINDOWS) break;
      if (!selected.has(c.id)) {
        selected.set(c.id, c);
      }
    }

    const targets = Array.from(selected.values());
    for (let i = 0; i < targets.length; i += 1) {
      const cand = targets[i];
      if (!cand) continue;
      if (signal?.aborted) break;

      const wStart = Math.max(0, cand.peakSec - 8);
      const wEnd = Math.min(durationSec, cand.peakSec + 10);
      const { text: transcript, hasLaughter } = await transcribeWindow(
        ffmpegBin,
        whisperBin,
        modelPath,
        media.filePath,
        tracksAnalyzed,
        language,
        wStart,
        wEnd,
        signal
      );

      if (transcript.length > 0 || hasLaughter) {
        whisperUsed = true;
        if (transcript.length > 0) {
          cand.transcript = transcript;
        }
        if (hasLaughter) {
          cand.scores.comedy = Math.round(clamp(cand.scores.comedy + 30, 0, 100));
          if (!cand.reasons.includes("whisper_laughter")) cand.reasons.push("whisper_laughter");
        }
        if (transcript.length > 0 && FUNNY_PATTERN.test(transcript)) {
          cand.scores.comedy = Math.round(clamp(cand.scores.comedy + 22, 0, 100));
          if (!cand.reasons.includes("speech_funny")) cand.reasons.push("speech_funny");
        }
        if (transcript.length > 0 && ACTION_PATTERN.test(transcript)) {
          cand.scores.action = Math.round(clamp(cand.scores.action + 18, 0, 100));
          if (!cand.reasons.includes("speech_action")) cand.reasons.push("speech_action");
        }
        if (transcript.length > 0 && STORY_PATTERN.test(transcript)) {
          cand.scores.story = Math.round(clamp(cand.scores.story + 24, 0, 100));
          if (!cand.reasons.includes("speech_story")) cand.reasons.push("speech_story");
        }
        if (transcript.length >= 45) {
          cand.scores.story = Math.round(clamp(cand.scores.story + 12, 0, 100));
        }
        if (transcript.length > 0 && REACTION_PATTERN.test(transcript)) {
          cand.scores.reaction = Math.round(clamp(cand.scores.reaction + 14, 0, 100));
          if (!cand.reasons.includes("speech_reaction")) cand.reasons.push("speech_reaction");
        }

        cand.kind = pickPrimaryKind(cand.scores);
        const rescored = computeBaseScore(cand.scores, cand.lowMotion, cand.reasons);
        cand.score = rescored.score;
        cand.penalizedLowMotion = rescored.penalized;
      }

      const pct = 75 + Math.round(((i + 1) / Math.max(1, targets.length)) * 20);
      onProgress?.(pct, "whisper_transcribe");
    }
  }

  // Final ranking & dedupe (>= 18s apart), up to 80 moments
  initialPool.sort((a, b) => b.score - a.score);
  const finalMoments: MediaMomentCandidate[] = [];
  let lowMotionFilteredCount = 0;

  for (const cand of initialPool) {
    if (finalMoments.some((existing) => Math.abs(existing.peakSec - cand.peakSec) < 18)) {
      continue;
    }
    if (cand.penalizedLowMotion) {
      lowMotionFilteredCount += 1;
    }
    finalMoments.push({
      id: cand.id,
      startSec: cand.startSec,
      endSec: cand.endSec,
      peakSec: cand.peakSec,
      kind: cand.kind,
      score: cand.score,
      scores: cand.scores,
      lowMotion: cand.lowMotion,
      transcript: cand.transcript,
      reasons: cand.reasons
    });
    if (finalMoments.length >= MAX_FINAL_MOMENTS) break;
  }

  const result: MediaAnalysisResult = {
    schemaVersion: 2,
    mediaId: media.id,
    fileSize: fileStat.size,
    mtimeMs: fileStat.mtimeMs,
    audioProfile,
    language,
    whisperModel: preferredWhisperModel,
    waveform,
    moments: finalMoments,
    stats: {
      durationSec: round2(durationSec),
      tracksAnalyzed,
      motionScanned: motion.scanned,
      whisperUsed,
      whisperModelPath: modelPath,
      lowMotionFilteredCount,
      candidateCount: finalMoments.length
    },
    analyzedAt: new Date().toISOString()
  };

  await atomicWriteJson(analysisCachePath(projectDir, media.id), result);
  onProgress?.(100, "done");
  return result;
}
