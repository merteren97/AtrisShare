import { createHash } from "node:crypto";

export type SpeakerRole = "mic" | "discord" | "mixed" | "anonymous" | "unknown";
export type SpeakerSeparationMethod = "separate_tracks" | "mixed_audio_features" | "none";

export interface SpeakerTrackInfo {
  trackIndex: number;
  role: "mic" | "discord" | "mixed";
  speakerId: string;
  label: string;
}

export interface SpeakerTurn {
  startSec: number;
  endSec: number;
  speakerId: string;
  speakerLabel: string;
  role: SpeakerRole;
  trackIndex: number | null;
  text: string;
  hasLaughter?: boolean;
  confidence: number;
  uncertain: boolean;
  source: SpeakerSeparationMethod;
}

export interface SpeakerWindowInfo {
  method: SpeakerSeparationMethod;
  speakerCount: number;
  uncertain: boolean;
  reason?: string;
}

export interface WhisperTimestampedSegment {
  startSec: number;
  endSec: number;
  text: string;
  hasLaughter: boolean;
}

export interface AcousticFeatures {
  durationSec: number;
  rms: number;
  zcr: number;
  spectralTilt: number;
  pitchHz: number | null;
  voicedRatio: number;
}

export interface DiarizationResult {
  turns: SpeakerTurn[];
  method: SpeakerSeparationMethod;
  speakerCount: number;
  uncertain: boolean;
  reason?: string;
}

const MAX_VOCAB_TERMS = 24;
const MAX_VOCAB_CHARS = 260;
const MAX_FEATURE_SECONDS = 12;
const MIN_SEPARATION_RATIO = 1.15;
const MIN_VOICED_RATIO = 0.12;
const WHISPER_TIMESTAMP_LINE_RE =
  /^\s*\[(\d{2}:\d{2}:\d{2}\.\d{1,3})\s*-->\s*(\d{2}:\d{2}:\d{2}\.\d{1,3})\]\s*(.*)$/;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseTimestampToSec(ts: string): number {
  const parts = ts.split(":");
  if (parts.length !== 3) return 0;
  const h = Number.parseFloat(parts[0] ?? "0");
  const m = Number.parseFloat(parts[1] ?? "0");
  const s = Number.parseFloat(parts[2] ?? "0");
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return 0;
  return h * 3600 + m * 60 + s;
}

function normalizeTermKey(value: string): string {
  return value.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
}

export function resolveSpeakerTracks(
  tracksAnalyzed: number[],
  audioProfile: string,
  language: "tr" | "en"
): SpeakerTrackInfo[] {
  const isSeparateObs =
    tracksAnalyzed.length >= 2 &&
    (audioProfile === "obs_game_discord_mic" ||
      audioProfile === "obs_discord_game_mic" ||
      audioProfile === "auto");

  if (isSeparateObs) {
    const micLabel = language === "tr" ? "Sen" : "You";
    return tracksAnalyzed.map((trackIndex, idx) => {
      if (idx === 0) {
        return {
          trackIndex,
          role: "mic",
          speakerId: "mic",
          label: micLabel
        };
      }
      if (idx === 1) {
        return {
          trackIndex,
          role: "discord",
          speakerId: "discord",
          label: "Discord"
        };
      }
      return {
        trackIndex,
        role: "mixed",
        speakerId: `track_${trackIndex}`,
        label: `Track ${trackIndex + 1}`
      };
    });
  }

  return tracksAnalyzed.map((trackIndex) => ({
    trackIndex,
    role: "mixed",
    speakerId: "unknown",
    label: language === "tr" ? "Bilinmiyor" : "Unknown"
  }));
}

export function normalizeVocabulary(vocabulary?: string): {
  terms: string[];
  text: string;
  key: string;
} {
  if (typeof vocabulary !== "string") {
    return { terms: [], text: "", key: "" };
  }
  const cleaned = vocabulary
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[<>`]/g, " ");
  const rawParts = cleaned.split(/[,;|\r\n]+/g);
  const seen = new Set<string>();
  const terms: string[] = [];
  let totalLen = 0;

  for (const part of rawParts) {
    const term = part.replace(/\s+/g, " ").trim().slice(0, 48);
    if (term.length < 2) continue;
    const dedupeKey = normalizeTermKey(term);
    if (seen.has(dedupeKey)) continue;
    const addedLen = terms.length === 0 ? term.length : term.length + 2;
    if (totalLen + addedLen > MAX_VOCAB_CHARS) break;
    seen.add(dedupeKey);
    terms.push(term);
    totalLen += addedLen;
    if (terms.length >= MAX_VOCAB_TERMS) break;
  }

  if (terms.length === 0) {
    return { terms: [], text: "", key: "" };
  }
  const text = terms.join(", ");
  const canonical = terms.map((t) => normalizeTermKey(t)).sort().join("|");
  const key = createHash("sha256").update(canonical).digest("hex").slice(0, 12);
  return { terms, text, key };
}

export function buildWhisperPrompt(language: "tr" | "en", vocabulary?: string): string {
  const base =
    language === "tr"
      ? "Türkçe oyun videosu konuşmaları, sohbet, şakalar, gülüşmeler, takım oyunu."
      : "Gaming commentary, jokes, laughter, reactions, co-op banter.";
  const vocab = normalizeVocabulary(vocabulary);
  if (!vocab.text) return base;
  const suffix = language === "tr" ? ` Terimler: ${vocab.text}.` : ` Terms: ${vocab.text}.`;
  return `${base}${suffix}`;
}

export function parseWhisperTimestampedOutput(
  raw: string,
  windowStartSec: number,
  windowEndSec: number,
  cleanFn: (input: string) => { text: string; hasLaughter: boolean }
): WhisperTimestampedSegment[] {
  const lines = raw.split(/\r?\n/g);
  const segments: WhisperTimestampedSegment[] = [];
  let sawTimestampLine = false;

  for (const line of lines) {
    const match = WHISPER_TIMESTAMP_LINE_RE.exec(line);
    if (!match) continue;
    sawTimestampLine = true;
    const relStart = parseTimestampToSec(match[1] ?? "0");
    const relEnd = parseTimestampToSec(match[2] ?? "0");
    const rawText = match[3] ?? "";
    const cleaned = cleanFn(rawText);
    if (!cleaned.text && !cleaned.hasLaughter) continue;

    const absStart = round2(clamp(windowStartSec + relStart, windowStartSec, windowEndSec));
    const absEnd = round2(
      clamp(
        windowStartSec + Math.max(relEnd, relStart + 0.1),
        absStart,
        windowEndSec
      )
    );
    segments.push({
      startSec: absStart,
      endSec: absEnd,
      text: cleaned.text,
      hasLaughter: cleaned.hasLaughter
    });
  }

  if (sawTimestampLine) {
    return segments;
  }

  // Fallback for plain (non-timestamped) output
  const fallback = cleanFn(raw);
  if (!fallback.text && !fallback.hasLaughter) return [];
  return [
    {
      startSec: round2(windowStartSec),
      endSec: round2(Math.max(windowStartSec, windowEndSec)),
      text: fallback.text,
      hasLaughter: fallback.hasLaughter
    }
  ];
}

export function readPcm16WavSamples(
  buffer: Buffer
): { samples: Float32Array; sampleRate: number } | null {
  if (buffer.length < 44) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString("ascii", offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (bodyStart > buffer.length) break;

    if (chunkId === "fmt " && chunkSize >= 16 && bodyStart + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(bodyStart);
      channels = buffer.readUInt16LE(bodyStart + 2);
      sampleRate = buffer.readUInt32LE(bodyStart + 4);
      bitsPerSample = buffer.readUInt16LE(bodyStart + 14);
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = Math.min(chunkSize, buffer.length - bodyStart);
      break;
    }

    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (
    audioFormat !== 1 ||
    bitsPerSample !== 16 ||
    channels < 1 ||
    sampleRate < 8000 ||
    dataOffset < 0 ||
    dataSize < 2
  ) {
    return null;
  }

  const frameCount = Math.floor(dataSize / (2 * channels));
  if (frameCount <= 0) return null;

  const samples = new Float32Array(frameCount);
  const stride = 2 * channels;
  for (let i = 0; i < frameCount; i += 1) {
    let sum = 0;
    const framePos = dataOffset + i * stride;
    for (let ch = 0; ch < channels; ch += 1) {
      sum += buffer.readInt16LE(framePos + ch * 2) / 32768;
    }
    samples[i] = sum / channels;
  }

  return { samples, sampleRate };
}

function estimatePitchAutocorr(
  frame: Float32Array,
  start: number,
  length: number,
  sampleRate: number
): number | null {
  const minLag = Math.floor(sampleRate / 350);
  const maxLag = Math.min(Math.floor(sampleRate / 80), length - 1);
  if (maxLag <= minLag) return null;

  let energy = 0;
  for (let i = 0; i < length; i += 1) {
    const s = frame[start + i] ?? 0;
    energy += s * s;
  }
  if (energy < 1e-5) return null;

  let bestLag = -1;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let corr = 0;
    const limit = length - lag;
    for (let i = 0; i < limit; i += 1) {
      corr += (frame[start + i] ?? 0) * (frame[start + i + lag] ?? 0);
    }
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  if (bestLag <= 0 || bestCorr / energy < 0.35) return null;
  return sampleRate / bestLag;
}

export function extractSegmentAcousticFeatures(
  samples: Float32Array,
  sampleRate: number,
  relStartSec: number,
  relEndSec: number
): AcousticFeatures | null {
  const startIdx = Math.max(0, Math.floor(relStartSec * sampleRate));
  const rawEndIdx = Math.min(samples.length, Math.ceil(relEndSec * sampleRate));
  const maxLen = Math.floor(MAX_FEATURE_SECONDS * sampleRate);
  const endIdx = Math.min(rawEndIdx, startIdx + maxLen);
  const len = endIdx - startIdx;
  if (len < Math.floor(sampleRate * 0.15)) return null;

  let sumSq = 0;
  let absSum = 0;
  let diffSum = 0;
  let zcrCount = 0;
  let prev = samples[startIdx] ?? 0;

  for (let i = startIdx; i < endIdx; i += 1) {
    const s = samples[i] ?? 0;
    sumSq += s * s;
    absSum += Math.abs(s);
    if (i > startIdx) {
      diffSum += Math.abs(s - prev);
      if ((s >= 0 && prev < 0) || (s < 0 && prev >= 0)) zcrCount += 1;
    }
    prev = s;
  }

  const rms = Math.sqrt(sumSq / len);
  const zcr = zcrCount / Math.max(1, len - 1);
  const spectralTilt = diffSum / (absSum + 1e-6);

  const frameSize = Math.floor(sampleRate * 0.03); // 30ms
  const totalFrames = Math.floor(len / frameSize);
  let voicedFrames = 0;
  const pitches: number[] = [];
  const pitchStride = Math.max(1, Math.floor(totalFrames / 16));

  for (let f = 0; f < totalFrames; f += 1) {
    const fStart = startIdx + f * frameSize;
    let fSumSq = 0;
    let fZcr = 0;
    for (let i = 0; i < frameSize; i += 1) {
      const s = samples[fStart + i] ?? 0;
      fSumSq += s * s;
      if (i > 0) {
        const p = samples[fStart + i - 1] ?? 0;
        if ((s >= 0 && p < 0) || (s < 0 && p >= 0)) fZcr += 1;
      }
    }
    const fRms = Math.sqrt(fSumSq / frameSize);
    const fZcrRate = fZcr / Math.max(1, frameSize - 1);
    const isVoiced = fRms > Math.max(0.008, rms * 0.35) && fZcrRate > 0.005 && fZcrRate < 0.35;
    if (isVoiced) {
      voicedFrames += 1;
      if (f % pitchStride === 0 && pitches.length < 16) {
        const pitch = estimatePitchAutocorr(samples, fStart, frameSize, sampleRate);
        if (pitch !== null) pitches.push(pitch);
      }
    }
  }

  let pitchHz: number | null = null;
  if (pitches.length > 0) {
    pitches.sort((a, b) => a - b);
    pitchHz = pitches[Math.floor(pitches.length / 2)] ?? null;
  }

  return {
    durationSec: len / sampleRate,
    rms,
    zcr,
    spectralTilt,
    pitchHz,
    voicedRatio: totalFrames > 0 ? voicedFrames / totalFrames : 0
  };
}

function vectorDistance(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    sum += d * d;
  }
  return Math.sqrt(sum);
}

function makeUnknownTurns(
  segments: WhisperTimestampedSegment[],
  language: "tr" | "en",
  confidence: number
): SpeakerTurn[] {
  const label = language === "tr" ? "Bilinmiyor" : "Unknown";
  return segments.map((seg) => ({
    startSec: seg.startSec,
    endSec: seg.endSec,
    speakerId: "unknown",
    speakerLabel: label,
    role: "unknown",
    trackIndex: 0,
    text: seg.text,
    ...(seg.hasLaughter ? { hasLaughter: true } : {}),
    confidence: round2(clamp(confidence, 0, 1)),
    uncertain: true,
    source: "none"
  }));
}

export function diarizeMixedTrackSegments(
  segments: WhisperTimestampedSegment[],
  wavBuffer: Buffer | null,
  windowStartSec: number,
  language: "tr" | "en",
  trackIndex = 0
): DiarizationResult {
  if (segments.length === 0) {
    return { turns: [], method: "none", speakerCount: 0, uncertain: true, reason: "no_segments" };
  }
  if (segments.length < 2) {
    return {
      turns: makeUnknownTurns(segments, language, 0.25).map((t) => ({ ...t, trackIndex })),
      method: "none",
      speakerCount: 1,
      uncertain: true,
      reason: "single_segment"
    };
  }
  if (!wavBuffer) {
    return {
      turns: makeUnknownTurns(segments, language, 0.2).map((t) => ({ ...t, trackIndex })),
      method: "none",
      speakerCount: 0,
      uncertain: true,
      reason: "missing_audio_features"
    };
  }

  const wav = readPcm16WavSamples(wavBuffer);
  if (!wav) {
    return {
      turns: makeUnknownTurns(segments, language, 0.2).map((t) => ({ ...t, trackIndex })),
      method: "none",
      speakerCount: 0,
      uncertain: true,
      reason: "unsupported_wav_format"
    };
  }

  const features = segments.map((seg) =>
    extractSegmentAcousticFeatures(
      wav.samples,
      wav.sampleRate,
      Math.max(0, seg.startSec - windowStartSec),
      Math.max(0, seg.endSec - windowStartSec)
    )
  );
  const validIndices = features
    .map((f, idx) => (f && f.voicedRatio >= MIN_VOICED_RATIO ? idx : -1))
    .filter((idx) => idx >= 0);

  if (validIndices.length < 2) {
    return {
      turns: makeUnknownTurns(segments, language, 0.2).map((t) => ({ ...t, trackIndex })),
      method: "none",
      speakerCount: 0,
      uncertain: true,
      reason: "insufficient_voiced_audio"
    };
  }

  const validFeatures = validIndices.map((idx) => features[idx]!);
  const usePitch = validFeatures.filter((f) => f.pitchHz !== null).length >= validFeatures.length * 0.7;
  const meanPitch = usePitch
    ? validFeatures.reduce((s, f) => s + (f.pitchHz ?? 0), 0) /
      Math.max(1, validFeatures.filter((f) => f.pitchHz !== null).length)
    : 0;

  // Build raw vectors: [zcr, spectralTilt, logRms, optional pitchHz]
  const rawVectors = validFeatures.map((f) => {
    const v = [f.zcr, f.spectralTilt, Math.log1p(f.rms * 100) * 0.4];
    if (usePitch) v.push(f.pitchHz ?? meanPitch);
    return v;
  });

  const dims = rawVectors[0]!.length;
  const means = new Array<number>(dims).fill(0);
  const stds = new Array<number>(dims).fill(0);

  for (const vec of rawVectors) {
    for (let d = 0; d < dims; d += 1) means[d] = (means[d] ?? 0) + (vec[d] ?? 0);
  }
  for (let d = 0; d < dims; d += 1) means[d] = (means[d] ?? 0) / rawVectors.length;

  for (const vec of rawVectors) {
    for (let d = 0; d < dims; d += 1) {
      const diff = (vec[d] ?? 0) - (means[d] ?? 0);
      stds[d] = (stds[d] ?? 0) + diff * diff;
    }
  }
  for (let d = 0; d < dims; d += 1) {
    stds[d] = Math.sqrt((stds[d] ?? 0) / rawVectors.length);
  }

  // Only keep dimensions with real variance so noise doesn't dominate
  const weights = dims === 4 ? [1.0, 1.0, 0.5, 1.6] : [1.0, 1.0, 0.5];
  const normVectors = rawVectors.map((vec) =>
    vec.map((val, d) => {
      const s = stds[d] ?? 0;
      return s > 1e-4 ? ((val - (means[d] ?? 0)) / s) * (weights[d] ?? 1) : 0;
    })
  );

  // Farthest-pair deterministic seeding for 2-cluster k-means
  let seedA = 0;
  let seedB = 1;
  let maxDist = -1;
  for (let i = 0; i < normVectors.length; i += 1) {
    for (let j = i + 1; j < normVectors.length; j += 1) {
      const d = vectorDistance(normVectors[i]!, normVectors[j]!);
      if (d > maxDist) {
        maxDist = d;
        seedA = i;
        seedB = j;
      }
    }
  }

  let centroidA = normVectors[seedA]!.slice();
  let centroidB = normVectors[seedB]!.slice();
  const assignments = new Array<number>(normVectors.length).fill(0);

  for (let iter = 0; iter < 5; iter += 1) {
    for (let i = 0; i < normVectors.length; i += 1) {
      const dA = vectorDistance(normVectors[i]!, centroidA);
      const dB = vectorDistance(normVectors[i]!, centroidB);
      assignments[i] = dA <= dB ? 0 : 1;
    }
    const nextA = new Array<number>(dims).fill(0);
    const nextB = new Array<number>(dims).fill(0);
    let countA = 0;
    let countB = 0;
    for (let i = 0; i < normVectors.length; i += 1) {
      const target = assignments[i] === 0 ? nextA : nextB;
      if (assignments[i] === 0) countA += 1;
      else countB += 1;
      for (let d = 0; d < dims; d += 1) target[d] = (target[d] ?? 0) + (normVectors[i]![d] ?? 0);
    }
    if (countA === 0 || countB === 0) break;
    centroidA = nextA.map((v) => v / countA);
    centroidB = nextB.map((v) => v / countB);
  }

  const countA = assignments.filter((a) => a === 0).length;
  const countB = assignments.filter((a) => a === 1).length;
  if (countA === 0 || countB === 0) {
    return {
      turns: makeUnknownTurns(segments, language, 0.3).map((t) => ({ ...t, trackIndex })),
      method: "none",
      speakerCount: 1,
      uncertain: true,
      reason: "single_cluster"
    };
  }

  const betweenDist = vectorDistance(centroidA, centroidB);
  let withinSum = 0;
  for (let i = 0; i < normVectors.length; i += 1) {
    const c = assignments[i] === 0 ? centroidA : centroidB;
    withinSum += vectorDistance(normVectors[i]!, c);
  }
  const avgWithin = withinSum / normVectors.length;
  const separationRatio = avgWithin > 1e-4 ? betweenDist / avgWithin : betweenDist * 2;

  if (separationRatio < MIN_SEPARATION_RATIO) {
    return {
      turns: makeUnknownTurns(segments, language, clamp(separationRatio / 3, 0.15, 0.35)).map(
        (t) => ({ ...t, trackIndex })
      ),
      method: "none",
      speakerCount: 0,
      uncertain: true,
      reason: "insufficient_acoustic_separation"
    };
  }

  // Canonicalize cluster labels by order of first appearance
  const firstCluster = assignments[0] ?? 0;
  const clusterToSpeakerNum = (cluster: number) => (cluster === firstCluster ? 1 : 2);
  const baseLabel = language === "tr" ? "Konuşmacı" : "Speaker";
  const unknownLabel = language === "tr" ? "Bilinmiyor" : "Unknown";
  const validPosMap = new Map<number, number>();
  validIndices.forEach((segIdx, pos) => validPosMap.set(segIdx, pos));

  const overallConfidence = round2(clamp(0.35 + (separationRatio - MIN_SEPARATION_RATIO) * 0.18, 0.35, 0.72));

  const turns: SpeakerTurn[] = segments.map((seg, idx) => {
    const pos = validPosMap.get(idx);
    if (pos === undefined) {
      return {
        startSec: seg.startSec,
        endSec: seg.endSec,
        speakerId: "unknown",
        speakerLabel: unknownLabel,
        role: "unknown",
        trackIndex,
        text: seg.text,
        ...(seg.hasLaughter ? { hasLaughter: true } : {}),
        confidence: 0.2,
        uncertain: true,
        source: "mixed_audio_features"
      };
    }
    const cluster = assignments[pos] ?? 0;
    const spkNum = clusterToSpeakerNum(cluster);
    return {
      startSec: seg.startSec,
      endSec: seg.endSec,
      speakerId: `speaker_${spkNum}`,
      speakerLabel: `${baseLabel} ${spkNum}`,
      role: "anonymous",
      trackIndex,
      text: seg.text,
      ...(seg.hasLaughter ? { hasLaughter: true } : {}),
      confidence: overallConfidence,
      uncertain: true,
      source: "mixed_audio_features"
    };
  });

  return {
    turns,
    method: "mixed_audio_features",
    speakerCount: 2,
    uncertain: true
  };
}

export function mergeAndOrderTurns(turns: SpeakerTurn[]): SpeakerTurn[] {
  const ordered = turns.slice().sort((a, b) => {
    if (a.startSec !== b.startSec) return a.startSec - b.startSec;
    if (a.endSec !== b.endSec) return a.endSec - b.endSec;
    return (a.trackIndex ?? 99) - (b.trackIndex ?? 99);
  });

  const deduped: SpeakerTurn[] = [];
  for (const turn of ordered) {
    const prev = deduped[deduped.length - 1];
    if (
      prev &&
      prev.speakerId === turn.speakerId &&
      Math.abs(prev.startSec - turn.startSec) < 0.25 &&
      normalizeTermKey(prev.text) === normalizeTermKey(turn.text)
    ) {
      continue;
    }
    deduped.push(turn);
  }
  return deduped;
}

export function formatTurnsForPrompt(
  turns: SpeakerTurn[],
  maxChars = 900,
  language: "tr" | "en" = "tr"
): string {
  if (turns.length === 0) return "";
  const lines: string[] = [];
  let used = 0;

  for (const turn of turns) {
    const text = turn.text.trim();
    const laughTag = turn.hasLaughter
      ? language === "tr"
        ? " (gülüşme)"
        : " (laughter)"
      : "";
    const content = text ? `${text}${laughTag}` : laughTag.trim();
    if (!content) continue;
    const labelSuffix = turn.uncertain && turn.role === "anonymous" ? "?" : "";
    const line = `[${turn.startSec.toFixed(1)}-${turn.endSec.toFixed(1)}] ${turn.speakerLabel}${labelSuffix}: ${content}`;
    const nextLen = lines.length === 0 ? line.length : line.length + 1;
    if (used + nextLen > maxChars) {
      if (lines.length === 0) {
        lines.push(line.slice(0, maxChars).trim());
      }
      break;
    }
    lines.push(line);
    used += nextLen;
  }

  return lines.join("\n");
}

export function buildPlainTranscriptFromTurns(turns: SpeakerTurn[], maxChars = 420): string {
  const joined = turns
    .map((t) => t.text.trim())
    .filter((t) => t.length > 0)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return joined.slice(0, maxChars);
}
