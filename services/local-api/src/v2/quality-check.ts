import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

export type QualitySeverity = "error" | "warn" | "info";
export type QualityStatus = "pass" | "warn" | "fail";

export interface QualityIssue {
  id: string;
  severity: QualitySeverity;
  code: string;
  labelTr: string;
  labelEn: string;
  atSec: number;
}

export interface QualityReport {
  status: QualityStatus;
  mediaId: string | null;
  width: number;
  height: number;
  fps: number | null;
  durationSec: number;
  sampleRate: number | null;
  lufs: number | null;
  peakDbfs: number | null;
  issues: QualityIssue[];
  checkedAt: string;
}

export interface TimelineLintResult {
  status: QualityStatus;
  issues: QualityIssue[];
  checkedAt: string;
}

interface ProbeStream {
  codec_type?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  start_time?: string | number;
  duration?: string | number;
  sample_rate?: string | number;
}

interface ProbeFormat {
  duration?: string | number;
}

interface ProbeInfo {
  streams?: ProbeStream[];
  format?: ProbeFormat;
}

interface CachedQualityEntry {
  cacheKey: string;
  expectedDurationSec: number | null;
  report: QualityReport;
}

const FFPROBE_TIMEOUT_MS = 30 * 1000;
const FFMPEG_QC_TIMEOUT_MS = 5 * 60 * 1000;

function parseNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function parseFrameRate(value: unknown): number | null {
  if (typeof value !== "string" || value.trim().length === 0) return null;
  const parts = value.split("/");
  if (parts.length === 2) {
    const num = Number.parseFloat(parts[0] ?? "");
    const den = Number.parseFloat(parts[1] ?? "");
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Math.round((num / den) * 1000) / 1000;
    }
    return null;
  }
  const direct = Number.parseFloat(value);
  return Number.isFinite(direct) && direct > 0 ? Math.round(direct * 1000) / 1000 : null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function computeStatus(issues: QualityIssue[]): QualityStatus {
  if (issues.some((issue) => issue.severity === "error")) return "fail";
  if (issues.some((issue) => issue.severity === "warn")) return "warn";
  return "pass";
}

function qcCachePath(projectDir: string, mediaId: string): string {
  return join(projectDir, "metadata", `qc-${mediaId}.json`);
}

async function atomicWriteJson(filePath: string, data: unknown): Promise<void> {
  const dir = join(filePath, "..");
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  await writeFile(tmpPath, JSON.stringify(data, null, 2), "utf8");
  await rename(tmpPath, filePath);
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
      if (stdout.length < 4 * 1024 * 1024) stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (stderr.length < 4 * 1024 * 1024) stderr += chunk.toString("utf8");
    });
    child.on("error", () => finish(-1));
    child.on("close", (code) => finish(code ?? -1));
  });
}

export function parseQualityOutput(
  probeInfo: unknown,
  ffmpegStderr: string,
  expectedDurationSec?: number | null,
  mediaId?: string | null
): QualityReport {
  const probe = (probeInfo && typeof probeInfo === "object" ? probeInfo : {}) as ProbeInfo;
  const streams = Array.isArray(probe.streams) ? probe.streams : [];
  const videoStream = streams.find((s) => s.codec_type === "video") ?? null;
  const audioStream = streams.find((s) => s.codec_type === "audio") ?? null;

  const width = videoStream && typeof videoStream.width === "number" ? videoStream.width : 0;
  const height = videoStream && typeof videoStream.height === "number" ? videoStream.height : 0;
  const fps = videoStream
    ? parseFrameRate(videoStream.avg_frame_rate) ?? parseFrameRate(videoStream.r_frame_rate)
    : null;
  const sampleRateRaw = audioStream ? parseNumber(audioStream.sample_rate) : null;
  const sampleRate = sampleRateRaw !== null ? Math.round(sampleRateRaw) : null;

  const formatDuration = parseNumber(probe.format?.duration);
  const videoDuration = videoStream ? parseNumber(videoStream.duration) : null;
  const audioDuration = audioStream ? parseNumber(audioStream.duration) : null;
  const durationSec = round2(formatDuration ?? videoDuration ?? audioDuration ?? 0);

  const issues: QualityIssue[] = [];
  let seq = 0;
  const pushIssue = (
    severity: QualitySeverity,
    code: string,
    labelTr: string,
    labelEn: string,
    atSec: number
  ) => {
    seq += 1;
    issues.push({
      id: `qc-${code}-${seq}`,
      severity,
      code,
      labelTr,
      labelEn,
      atSec: round2(Math.max(0, atSec))
    });
  };

  if (!audioStream) {
    pushIssue(
      "error",
      "missing_audio",
      "Ses akışı bulunamadı.",
      "Audio stream is missing.",
      0
    );
  } else {
    const vStart = parseNumber(videoStream?.start_time) ?? 0;
    const aStart = parseNumber(audioStream.start_time) ?? 0;
    const startDrift = Math.abs(vStart - aStart);
    if (startDrift > 0.12) {
      pushIssue(
        "warn",
        "av_start_drift",
        `Ses ve görüntü başlangıç kayması tespit edildi (${round2(startDrift)}s).`,
        `Audio/video start time drift detected (${round2(startDrift)}s).`,
        0
      );
    }

    if (videoDuration !== null && audioDuration !== null) {
      const vEnd = vStart + videoDuration;
      const aEnd = aStart + audioDuration;
      const endMismatch = Math.abs(vEnd - aEnd);
      const durMismatch = Math.abs(videoDuration - audioDuration);
      const maxMismatch = Math.max(endMismatch, durMismatch);
      if (maxMismatch > 0.35) {
        pushIssue(
          "error",
          "av_duration_mismatch",
          `Ses ve görüntü süre uyuşmazlığı (${round2(maxMismatch)}s).`,
          `Audio/video duration mismatch (${round2(maxMismatch)}s).`,
          Math.min(videoDuration, audioDuration)
        );
      }
    }

    if (sampleRate !== null && sampleRate !== 48000) {
      pushIssue(
        "warn",
        "sample_rate_mismatch",
        `Ses örnekleme hızı ${sampleRate} Hz (önerilen: 48000 Hz).`,
        `Audio sample rate is ${sampleRate} Hz (recommended: 48000 Hz).`,
        0
      );
    }
  }

  if (fps !== null && fps < 24) {
    pushIssue(
      "warn",
      "low_fps",
      `Kare hızı düşük (${fps} fps).`,
      `Frame rate is low (${fps} fps).`,
      0
    );
  }

  if (
    expectedDurationSec !== null &&
    expectedDurationSec !== undefined &&
    Number.isFinite(expectedDurationSec) &&
    expectedDurationSec > 0
  ) {
    const delta = Math.abs(durationSec - expectedDurationSec);
    if (delta > 1.5) {
      pushIssue(
        "warn",
        "duration_mismatch",
        `Çıktı süresi beklenenden ${round2(delta)}s sapıyor.`,
        `Output duration differs from expected by ${round2(delta)}s.`,
        durationSec
      );
    }
  }

  const stderrText = typeof ffmpegStderr === "string" ? ffmpegStderr : "";

  for (const match of stderrText.matchAll(/black_start:\s*([0-9.]+)/gi)) {
    const at = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(at)) {
      pushIssue(
        "warn",
        "black_frame",
        `Siyah ekran tespit edildi (${round2(at)}s).`,
        `Black frame segment detected (${round2(at)}s).`,
        at
      );
    }
  }

  for (const match of stderrText.matchAll(/freeze_start:\s*([0-9.]+)/gi)) {
    const at = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(at)) {
      pushIssue(
        "warn",
        "freeze_frame",
        `Donmuş görüntü tespit edildi (${round2(at)}s).`,
        `Frozen frame detected (${round2(at)}s).`,
        at
      );
    }
  }

  for (const match of stderrText.matchAll(/silence_start:\s*([0-9.]+)/gi)) {
    const at = Number.parseFloat(match[1] ?? "");
    if (Number.isFinite(at)) {
      pushIssue(
        "warn",
        "silence_gap",
        `Uzun sessizlik tespit edildi (${round2(at)}s).`,
        `Extended silence detected (${round2(at)}s).`,
        at
      );
    }
  }

  let lufs: number | null = null;
  const lufsMatches = Array.from(stderrText.matchAll(/\bI:\s*(-?[0-9.]+)\s*LUFS\b/gi));
  const lastLufs = lufsMatches[lufsMatches.length - 1];
  if (lastLufs && lastLufs[1] !== undefined) {
    const parsed = Number.parseFloat(lastLufs[1]);
    if (Number.isFinite(parsed)) {
      lufs = round2(parsed);
      if (lufs < -21 || lufs > -10) {
        pushIssue(
          "warn",
          "loudness_out_of_range",
          `Ses yüksekliği önerilen aralık dışında (${lufs} LUFS, hedef -21..-10).`,
          `Loudness is outside target range (${lufs} LUFS, target -21..-10).`,
          0
        );
      }
    }
  }

  let peakDbfs: number | null = null;
  const peakMatches = Array.from(stderrText.matchAll(/\bPeak:\s*(-?[0-9.]+)\s*dBFS\b/gi));
  const lastPeak = peakMatches[peakMatches.length - 1];
  if (lastPeak && lastPeak[1] !== undefined) {
    const parsed = Number.parseFloat(lastPeak[1]);
    if (Number.isFinite(parsed)) {
      peakDbfs = round2(parsed);
      if (peakDbfs > -0.5) {
        pushIssue(
          "warn",
          "true_peak_high",
          `Tepe ses seviyesi çok yüksek (${peakDbfs} dBFS > -0.5 dBFS).`,
          `True peak level is too high (${peakDbfs} dBFS > -0.5 dBFS).`,
          0
        );
      }
    }
  }

  return {
    status: computeStatus(issues),
    mediaId: mediaId ?? null,
    width,
    height,
    fps,
    durationSec,
    sampleRate,
    lufs,
    peakDbfs,
    issues,
    checkedAt: new Date().toISOString()
  };
}

export async function inspectRenderedMedia(options: {
  projectDir: string;
  mediaId: string;
  filePath: string;
  ffmpegBin: string;
  ffprobeBin: string;
  expectedDurationSec?: number | null;
  force?: boolean;
  signal?: AbortSignal;
}): Promise<QualityReport> {
  const {
    projectDir,
    mediaId,
    filePath,
    ffmpegBin,
    ffprobeBin,
    expectedDurationSec = null,
    force = false,
    signal
  } = options;

  const fileStat = await stat(filePath);
  const cacheKey = `${fileStat.size}-${Math.trunc(fileStat.mtimeMs)}`;
  const cacheFile = qcCachePath(projectDir, mediaId);

  if (!force) {
    try {
      const raw = await readFile(cacheFile, "utf8");
      const parsed = JSON.parse(raw) as Partial<CachedQualityEntry>;
      if (
        parsed.cacheKey === cacheKey &&
        (parsed.expectedDurationSec ?? null) === (expectedDurationSec ?? null) &&
        parsed.report &&
        typeof parsed.report.status === "string"
      ) {
        return parsed.report;
      }
    } catch {
      // cache miss
    }
  }

  const probeRes = await runCommandCapture(
    ffprobeBin,
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", filePath],
    FFPROBE_TIMEOUT_MS,
    signal
  );

  let probeInfo: ProbeInfo = {};
  if (probeRes.code === 0 && probeRes.stdout.trim().length > 0) {
    try {
      probeInfo = JSON.parse(probeRes.stdout) as ProbeInfo;
    } catch {
      probeInfo = {};
    }
  }

  const hasAudio = Array.isArray(probeInfo.streams)
    ? probeInfo.streams.some((stream) => stream.codec_type === "audio")
    : false;

  const ffArgs: string[] = [
    "-nostdin",
    "-hide_banner",
    "-nostats",
    "-v",
    "info",
    "-i",
    filePath,
    "-map",
    "0:v:0",
    "-vf",
    "fps=4,scale=320:-2,blackdetect=d=0.75:pix_th=0.08,freezedetect=n=-55dB:d=3"
  ];

  if (hasAudio) {
    ffArgs.push(
      "-map",
      "0:a:0",
      "-af",
      "silencedetect=n=-48dB:d=3,ebur128=framelog=verbose:peak=true"
    );
  }

  ffArgs.push("-f", "null", "-");

  const ffRes = await runCommandCapture(ffmpegBin, ffArgs, FFMPEG_QC_TIMEOUT_MS, signal);
  const report = parseQualityOutput(probeInfo, ffRes.stderr, expectedDurationSec, mediaId);

  const entry: CachedQualityEntry = {
    cacheKey,
    expectedDurationSec: expectedDurationSec ?? null,
    report
  };
  await atomicWriteJson(cacheFile, entry);

  return report;
}

export function lintTimelineSegments(input: {
  format: string;
  aspectRatio: string;
  media: Array<{ id: string; durationSec: number; filePath: string }>;
  segments: Array<{
    id: string;
    mediaId: string;
    assetPath?: string | null;
    label: string;
    startSec: number;
    endSec: number;
    aspectRatio: string;
    included: boolean;
  }>;
}): TimelineLintResult {
  const issues: QualityIssue[] = [];
  let seq = 0;
  const pushIssue = (
    severity: QualitySeverity,
    code: string,
    labelTr: string,
    labelEn: string,
    atSec: number
  ) => {
    seq += 1;
    issues.push({
      id: `lint-${code}-${seq}`,
      severity,
      code,
      labelTr,
      labelEn,
      atSec: round2(Math.max(0, atSec))
    });
  };

  const mediaMap = new Map(input.media.map((m) => [m.id, m]));
  const included = input.segments.filter((seg) => seg.included);

  if (included.length === 0) {
    pushIssue(
      "error",
      "no_included_segments",
      "Zaman çizelgesinde dahil edilmiş segment yok.",
      "Timeline has no included segments.",
      0
    );
  }

  const byMedia = new Map<string, Array<{ startSec: number; endSec: number; label: string }>>();
  let totalIncludedDuration = 0;

  for (const seg of included) {
    const isAsset = typeof seg.assetPath === "string" && seg.assetPath.trim().length > 0;
    if (isAsset) {
      if (!existsSync(seg.assetPath!.trim())) {
        pushIssue(
          "error",
          "missing_asset",
          `Varlık dosyası bulunamadı: ${seg.label}`,
          `Asset file not found: ${seg.label}`,
          seg.startSec
        );
      }
    } else {
      const source = mediaMap.get(seg.mediaId);
      if (!source) {
        pushIssue(
          "error",
          "missing_media",
          `Kaynak medya bulunamadı: ${seg.label}`,
          `Source media not found: ${seg.label}`,
          seg.startSec
        );
      } else if (seg.endSec > source.durationSec + 0.5) {
        pushIssue(
          "warn",
          "segment_out_of_bounds",
          `Segment kaynak süresini aşıyor: ${seg.label}`,
          `Segment exceeds source media duration: ${seg.label}`,
          seg.endSec
        );
      }
    }

    if (!Number.isFinite(seg.startSec) || !Number.isFinite(seg.endSec) || seg.endSec <= seg.startSec) {
      pushIssue(
        "error",
        "invalid_segment_range",
        `Geçersiz segment aralığı: ${seg.label}`,
        `Invalid segment range: ${seg.label}`,
        seg.startSec
      );
    } else {
      totalIncludedDuration += seg.endSec - seg.startSec;
      if (!isAsset && seg.mediaId) {
        const list = byMedia.get(seg.mediaId) ?? [];
        list.push({ startSec: seg.startSec, endSec: seg.endSec, label: seg.label });
        byMedia.set(seg.mediaId, list);
      }
    }
  }

  for (const list of byMedia.values()) {
    list.sort((a, b) => a.startSec - b.startSec);
    for (let i = 1; i < list.length; i += 1) {
      const prev = list[i - 1];
      const cur = list[i];
      if (prev && cur && cur.startSec < prev.endSec - 0.05) {
        pushIssue(
          "warn",
          "overlapping_segments",
          `Çakışan segmentler: "${prev.label}" ve "${cur.label}"`,
          `Overlapping segments: "${prev.label}" and "${cur.label}"`,
          cur.startSec
        );
      }
    }
  }

  const isShorts = input.format.toLowerCase().includes("short");
  if (isShorts && totalIncludedDuration > 60) {
    pushIssue(
      "warn",
      "shorts_too_long",
      `Shorts toplam süresi 60s sınırını aşıyor (${round2(totalIncludedDuration)}s).`,
      `Shorts total duration exceeds 60s limit (${round2(totalIncludedDuration)}s).`,
      60
    );
  }

  return {
    status: computeStatus(issues),
    issues,
    checkedAt: new Date().toISOString()
  };
}
