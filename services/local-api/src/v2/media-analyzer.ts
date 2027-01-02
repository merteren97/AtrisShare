import { spawn } from "node:child_process";
import { createWriteStream, existsSync, readdirSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { WhisperModelId } from "./types.js";
import {
  buildPlainTranscriptFromTurns,
  buildWhisperPrompt,
  diarizeMixedTrackSegments,
  formatTurnsForPrompt,
  mergeAndOrderTurns,
  normalizeVocabulary,
  parseWhisperTimestampedOutput,
  resolveSpeakerTracks,
  type SpeakerSeparationMethod,
  type SpeakerTrackInfo,
  type SpeakerTurn,
  type SpeakerWindowInfo
} from "./speaker-separation.js";

export type {
  SpeakerRole,
  SpeakerSeparationMethod,
  SpeakerTrackInfo,
  SpeakerTurn,
  SpeakerWindowInfo
} from "./speaker-separation.js";
export {
  buildWhisperPrompt,
  diarizeMixedTrackSegments,
  formatTurnsForPrompt,
  mergeAndOrderTurns,
  normalizeVocabulary,
  parseWhisperTimestampedOutput,
  resolveSpeakerTracks
} from "./speaker-separation.js";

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
  turns?: SpeakerTurn[];
  promptTranscript?: string;
  speakerInfo?: SpeakerWindowInfo;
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
  speakerTracks?: SpeakerTrackInfo[];
  speakerSeparationMethod?: SpeakerSeparationMethod;
  whisperCalls?: number;
  whisperWindowsSkippedSilent?: number;
  vocabularyTermsCount?: number;
  diarizeMixedTrack?: boolean;
}

export const ANALYSIS_VERSION = 2;

export interface MediaAnalysisResult {
  schemaVersion: 2;
  analysisVersion?: number;
  mediaId: string;
  fileSize: number;
  mtimeMs: number;
  audioProfile: string;
  language: "tr" | "en";
  whisperModel?: WhisperModelId | null;
  vocabularyKey?: string;
  diarizeMixedTrack?: boolean;
  speakerTracks?: SpeakerTrackInfo[];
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
  vocabulary?: string | undefined;
  diarizeMixedTrack?: boolean | undefined;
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
const MAX_WHISPER_CALLS = 56;
const MAX_WHISPER_CALLS_LONG = 96;
const MAX_FINAL_MOMENTS = 80;
const MAX_FINAL_MOMENTS_LONG = 160;
const LONG_RECORDING_POOL_THRESHOLD_SEC = 5400; // 1.5h+
const INITIAL_POOL_LIMIT = 120;
const INITIAL_POOL_LIMIT_LONG = 240;

const AUDIO_SCAN_TIMEOUT_MS = 10 * 60 * 1000;
const MOTION_SCAN_TIMEOUT_MS = 10 * 60 * 1000;
const WHISPER_DOWNLOAD_TIMEOUT_MS = 15 * 60 * 1000;
const WHISPER_WINDOW_TIMEOUT_MS = 45 * 1000;
const FFPROBE_TIMEOUT_MS = 30 * 1000;

const LAUGHTER_MARKER_PATTERN =
  /\((?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?|chuckles?|giggles?)\)|\[(?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?)\]/iu;

// Unicode-aware Turkish/English patterns (JS \b fails on non-ASCII Turkish letters like ş, ö, ü, ç, ğ, ı).
const FUNNY_STRONG_PATTERN =
  /(?<![\p{L}\p{N}_])(?:gülüşme\p{L}*|gülme\p{L}*|gül\p{L}{0,6}|kahkaha\p{L}*|komik\p{L}*|saçma\p{L}*|rezalet\p{L}*|şaka\p{L}*|espri\p{L}*|patladım|öldüm|yapma|yok artık|nasıl ya|ne alaka|ne yaptın|ne oluyor|tersten|haha\p{L}*|ahah\p{L}*|hehe\p{L}*|sjsj\p{L}*|funny|hilarious|laugh\p{L}*|lol|lmao|wtf|no way|bruh)(?![\p{L}\p{N}_])/gu;
const FUNNY_SOFT_PATTERN =
  /(?<![\p{L}\p{N}_])(?:bana göre|sana göre|oğlum|lan|abi|kanka|valla)(?![\p{L}\p{N}_])/gu;
const ACTION_PATTERN =
  /(?<![\p{L}\p{N}_])(?:koş\p{L}*|kaç\p{L}*|vur\p{L}*|ateş\p{L}*|patla\p{L}*|yandı|yanıyor\p{L}*|ölüyor\p{L}*|öldü\p{L}*|öldük|kurtar\p{L}*|geliyor\p{L}*|saldır\p{L}*|hızlı|acil|panik\p{L}*|kork\p{L}*|dikkat|yetiş\p{L}*|düşüyor\p{L}*|yardım\p{L}*|ödüm|hayır|tehlike\p{L}*|run\p{L}*|shoot\p{L}*|fire|bomb\p{L}*|panic|watch out|help|hurry|attack\p{L}*|kill\p{L}*|clutch|save|boss|dead|burn\p{L}*)(?![\p{L}\p{N}_])/gu;
const STORY_PATTERN =
  /(?<![\p{L}\p{N}_])(?:plan\p{L}*|önce|sonra|çünkü|nedeni|aslında|meğer|sonuç|sonunda|kazand\p{L}*|kaybett\p{L}*|yenild\p{L}*|görev\p{L}*|hedef\p{L}*|seviye|tur|strateji\p{L}*|denedik|başard\p{L}*|başaramad\p{L}*|yapalım|buldu\p{L}*|bitti|tamamland\p{L}*|because|actually|turns out|finally|strategy|mission|level|round|won|lost|remember)(?![\p{L}\p{N}_])/gu;
const REACTION_PATTERN =
  /(?<![\p{L}\p{N}_])(?:oha|vay|eyvah|aman|allah\p{L}*|yemin|inanamıyorum|ciddi misin|ne oldu|lan|oğlum|kanka|whoa|omg|oh my god|what the|insane|crazy|unbelievable|wait what|seriously)(?![\p{L}\p{N}_])/gu;

const OUTCOME_STAGE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:başard\p{L}*|başaramad\p{L}*|kazand\p{L}*|kaybett\p{L}*|yenild\p{L}*|bitti|öldük|sonunda|tamamland\p{L}*|başarısız|victory|defeat|mission failed|mission complete|you died)(?![\p{L}\p{N}_])/gu;
const RETRY_STAGE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:bir daha|tekrar|yeniden|baştan|yine mi|again|retry)(?![\p{L}\p{N}_])/gu;
const SETUP_STAGE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:hedef\p{L}*|plan\p{L}*|başla\p{L}*|hazır|görev\p{L}*|yapalım|önce|strategy|goal)(?![\p{L}\p{N}_])/gu;

export type MomentStage = "setup" | "retry" | "outcome" | "reaction" | "event";

export function normalizeTurkishText(value: string): string {
  return value.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
}

function countPatternHits(normalizedText: string, pattern: RegExp, cap: number): number {
  if (!normalizedText) return 0;
  pattern.lastIndex = 0;
  let count = 0;
  while (pattern.exec(normalizedText) !== null) {
    count += 1;
    if (count >= cap) break;
  }
  return count;
}

export function normalizeTranscriptRepeatKey(text: string): string {
  return normalizeTurkishText(text)
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96);
}

export function classifyMomentStage(
  moment: Pick<MediaMomentCandidate, "kind" | "transcript" | "reasons">
): MomentStage {
  const norm = normalizeTurkishText(moment.transcript ?? "");
  if (countPatternHits(norm, OUTCOME_STAGE_PATTERN, 1) > 0) return "outcome";
  if (countPatternHits(norm, RETRY_STAGE_PATTERN, 1) > 0) return "retry";
  if (countPatternHits(norm, SETUP_STAGE_PATTERN, 1) > 0) return "setup";
  if (moment.kind === "comedy" || moment.reasons.includes("whisper_laughter")) return "reaction";
  return "event";
}

export function applyTranscriptScoring(
  scores: { comedy: number; action: number; reaction: number; story: number },
  reasons: string[],
  transcript: string,
  hasLaughter: boolean
): {
  scores: { comedy: number; action: number; reaction: number; story: number };
  reasons: string[];
  kind: MomentKind;
  score: number;
  penalizedLowMotion: boolean;
} {
  const nextScores = { ...scores };
  const nextReasons = [...reasons];
  const lowMotion = nextReasons.includes("low_motion");
  const norm = normalizeTurkishText(transcript);

  if (hasLaughter) {
    nextScores.comedy = Math.round(clamp(nextScores.comedy + 30, 0, 100));
    if (!nextReasons.includes("whisper_laughter")) nextReasons.push("whisper_laughter");
  }

  const strongFunnyHits = countPatternHits(norm, FUNNY_STRONG_PATTERN, 3);
  if (strongFunnyHits > 0) {
    nextScores.comedy = Math.round(clamp(nextScores.comedy + Math.min(34, 16 + strongFunnyHits * 8), 0, 100));
    if (!nextReasons.includes("speech_funny")) nextReasons.push("speech_funny");
  }

  const softFunnyHits = countPatternHits(norm, FUNNY_SOFT_PATTERN, 2);
  const hasComedyContext =
    hasLaughter ||
    strongFunnyHits > 0 ||
    nextReasons.includes("audio_burst") ||
    nextReasons.includes("speech_overlap") ||
    nextReasons.includes("dialogue_turn");
  if (softFunnyHits > 0 && hasComedyContext) {
    nextScores.comedy = Math.round(clamp(nextScores.comedy + Math.min(10, softFunnyHits * 5), 0, 100));
  }

  const actionHits = countPatternHits(norm, ACTION_PATTERN, 3);
  if (actionHits > 0) {
    nextScores.action = Math.round(clamp(nextScores.action + Math.min(30, 12 + actionHits * 7), 0, 100));
    if (!nextReasons.includes("speech_action")) nextReasons.push("speech_action");
  }

  const storyHits = countPatternHits(norm, STORY_PATTERN, 3);
  if (storyHits > 0) {
    nextScores.story = Math.round(clamp(nextScores.story + Math.min(30, 12 + storyHits * 7), 0, 100));
    if (!nextReasons.includes("speech_story")) nextReasons.push("speech_story");
  }

  if (transcript.length >= 45) {
    nextScores.story = Math.round(clamp(nextScores.story + 12, 0, 100));
  }

  const reactionHits = countPatternHits(norm, REACTION_PATTERN, 2);
  if (reactionHits > 0) {
    nextScores.reaction = Math.round(clamp(nextScores.reaction + Math.min(20, 10 + reactionHits * 5), 0, 100));
    if (!nextReasons.includes("speech_reaction")) nextReasons.push("speech_reaction");
  }

  const kind = pickPrimaryKind(nextScores);
  const rescored = computeBaseScore(nextScores, lowMotion, nextReasons);
  return {
    scores: nextScores,
    reasons: nextReasons,
    kind,
    score: rescored.score,
    penalizedLowMotion: rescored.penalized
  };
}

export interface LongFormSelectionOptions {
  durationSec: number;
  targetSeconds: number;
  intent?: "comedy" | "action" | "reaction" | "story" | "any";
  preferActiveMotion?: boolean;
  minGapSec?: number;
}

const STAGE_BONUS: Record<MomentStage, number> = {
  outcome: 12,
  setup: 5,
  retry: 3,
  reaction: 0,
  event: 0
};

/**
 * Selects chronologically ordered highlights from long recordings (e.g. 3h -> 25-30m)
 * using 8-act coverage, story-stage weighting, nearby setup/outcome links, and
 * repeated-transcript suppression (adapted from Oynexa oynexa_plan.py).
 */
export function selectLongFormHighlights(
  moments: MediaMomentCandidate[],
  options: LongFormSelectionOptions
): MediaMomentCandidate[] {
  if (moments.length === 0 || options.targetSeconds <= 0) return [];
  const intent = options.intent ?? "any";
  const preferActive = options.preferActiveMotion !== false;
  const minGapSec = options.minGapSec ?? 2;
  const budget = options.targetSeconds;
  const durationSec = Math.max(
    options.durationSec,
    ...moments.map((m) => m.endSec)
  );

  const enriched = moments.map((m) => {
    const stage = classifyMomentStage(m);
    const intentBonus =
      intent !== "any"
        ? (m.scores[intent] ?? 0) * 0.25 + (m.kind === intent ? 9 : 0)
        : 0;
    const weight = m.score + STAGE_BONUS[stage] + intentBonus;
    return { moment: m, stage, weight };
  });

  const ordered = enriched.slice().sort((a, b) => a.moment.startSec - b.moment.startSec);
  const ranked = enriched.slice().sort((a, b) => {
    if (preferActive && a.moment.lowMotion !== b.moment.lowMotion) {
      return a.moment.lowMotion ? 1 : -1;
    }
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.moment.startSec - b.moment.startSec;
  });

  const selectedIds = new Set<string>();
  const selected: typeof enriched = [];
  let used = 0;

  const overlapsSelected = (cand: MediaMomentCandidate): boolean =>
    selected.some(
      (item) =>
        cand.startSec < item.moment.endSec + minGapSec &&
        cand.endSec > item.moment.startSec - minGapSec
    );

  const take = (item: (typeof enriched)[number]): boolean => {
    if (selectedIds.has(item.moment.id)) return false;
    const len = Math.max(0, item.moment.endSec - item.moment.startSec);
    if (len <= 0 || used + len > budget) return false;
    if (overlapsSelected(item.moment)) return false;
    selected.push(item);
    selectedIds.add(item.moment.id);
    used += len;
    return true;
  };

  // Phase 1: 8-act chronological coverage across the full recording.
  const seenKeys = new Set<string>();
  const recordKey = (transcript: string): void => {
    const key = normalizeTranscriptRepeatKey(transcript);
    if (key.length > 25) seenKeys.add(key);
  };
  const isSeenRepeat = (transcript: string): boolean => {
    const key = normalizeTranscriptRepeatKey(transcript);
    return key.length > 25 && seenKeys.has(key);
  };

  if (durationSec > 0) {
    const acts = 8;
    const seeds: typeof ranked = [];
    for (let i = 0; i < acts; i += 1) {
      const lo = (durationSec * i) / acts;
      const hi = (durationSec * (i + 1)) / acts;
      const firstUnique = ranked.find(
        (item) =>
          item.moment.peakSec >= lo &&
          item.moment.peakSec < hi &&
          !isSeenRepeat(item.moment.transcript)
      );
      const first =
        firstUnique ??
        ranked.find(
          (item) => item.moment.peakSec >= lo && item.moment.peakSec < hi
        );
      if (first) {
        seeds.push(first);
        recordKey(first.moment.transcript);
      }
    }
    // Resolve overlaps at act boundaries by rank, not by which act ran first.
    seenKeys.clear();
    for (const first of ranked) {
      if (seeds.includes(first) && take(first)) recordKey(first.moment.transcript);
    }
  }

  // Phase 2: Pair nearby setup/retry before or outcome/reaction after seeded highlights.
  // When two tightly related short windows overlap slightly (e.g. peaks 20s apart, 22s windows overlapping 2s),
  // merge them into one bounded chronological clip instead of dropping the setup or punchline.
  const MAX_MERGE_OVERLAP_SEC = 8;
  const MAX_MERGED_SPAN_SEC = 60;
  const MAX_MERGED_TRANSCRIPT_CHARS = 640;
  const mergedIds = new Set<string>();

  const normalizeWordToken = (word: string): string =>
    normalizeTurkishText(word).replace(/[^\p{L}\p{N}]+/gu, "");

  const isDuplicateTranscriptPair = (a: string, b: string): boolean => {
    const keyA = normalizeTranscriptRepeatKey(a);
    const keyB = normalizeTranscriptRepeatKey(b);
    return keyA.length > 15 && keyA === keyB;
  };

  const mergeTranscripts = (firstText: string, secondText: string): string => {
    const a = firstText.trim();
    const b = secondText.trim();
    if (!a) return b.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
    if (!b) return a.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);

    const keyA = normalizeTranscriptRepeatKey(a);
    const keyB = normalizeTranscriptRepeatKey(b);
    if (keyA && keyB) {
      if (keyA === keyB || keyA.includes(keyB)) return a.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
      if (keyB.includes(keyA)) return b.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
    }

    const wordsA = a.split(/\s+/g);
    const wordsB = b.split(/\s+/g);
    const normA = wordsA.map(normalizeWordToken);
    const normB = wordsB.map(normalizeWordToken);
    const maxOverlap = Math.min(12, normA.length, normB.length);
    let overlapWords = 0;
    for (let k = maxOverlap; k >= 1; k -= 1) {
      let matched = true;
      for (let i = 0; i < k; i += 1) {
        const tokA = normA[normA.length - k + i];
        const tokB = normB[i];
        if (!tokA || !tokB || tokA !== tokB) {
          matched = false;
          break;
        }
      }
      if (matched) {
        overlapWords = k;
        break;
      }
    }

    const tail = wordsB.slice(overlapWords).join(" ").trim();
    const combined = tail ? `${a} ${tail}` : a;
    return combined.slice(0, MAX_MERGED_TRANSCRIPT_CHARS).trim();
  };

  const isTightlyRelatedPair = (
    first: (typeof enriched)[number],
    second: (typeof enriched)[number]
  ): boolean => {
    if (first.stage === "setup" || first.stage === "retry") {
      return (
        second.stage === "outcome" ||
        second.stage === "reaction" ||
        second.stage === "event"
      );
    }
    if (second.stage === "outcome" || second.stage === "reaction") {
      return (
        first.stage === "event" &&
        first.moment.transcript.trim().length > 0 &&
        second.moment.transcript.trim().length > 0
      );
    }
    return false;
  };

  const tryMergePair = (
    target: (typeof enriched)[number],
    partner: (typeof enriched)[number]
  ): boolean => {
    if (selectedIds.has(partner.moment.id)) return false;
    if (mergedIds.has(target.moment.id) || mergedIds.has(partner.moment.id)) return false;
    if (isSeenRepeat(partner.moment.transcript)) return false;
    if (isDuplicateTranscriptPair(target.moment.transcript, partner.moment.transcript)) {
      return false;
    }

    const [first, second] =
      partner.moment.startSec < target.moment.startSec
        ? [partner, target]
        : [target, partner];
    if (!isTightlyRelatedPair(first, second)) return false;
    if (second.moment.endSec <= first.moment.endSec) return false;

    const gap = second.moment.startSec - first.moment.endSec;
    if (gap < -MAX_MERGE_OVERLAP_SEC || gap >= minGapSec) return false;

    const mergedStart = round2(Math.min(first.moment.startSec, second.moment.startSec));
    const mergedEnd = round2(Math.max(first.moment.endSec, second.moment.endSec));
    const mergedLen = mergedEnd - mergedStart;
    if (mergedLen <= 0 || mergedLen > MAX_MERGED_SPAN_SEC) return false;

    const currentLen = Math.max(0, target.moment.endSec - target.moment.startSec);
    const deltaLen = mergedLen - currentLen;
    if (deltaLen <= 0 || used + deltaLen > budget) return false;

    const conflictsOther = selected.some(
      (s) =>
        s.moment.id !== target.moment.id &&
        mergedStart < s.moment.endSec + minGapSec &&
        mergedEnd > s.moment.startSec - minGapSec
    );
    if (conflictsOther) return false;

    const primary = target.moment.score >= partner.moment.score ? target.moment : partner.moment;
    const mergedReasons = Array.from(
      new Set([...first.moment.reasons, ...second.moment.reasons, "context_merged"])
    );
    const mergedTurns =
      first.moment.turns?.length || second.moment.turns?.length
        ? mergeAndOrderTurns([
            ...(first.moment.turns ?? []),
            ...(second.moment.turns ?? [])
          ])
        : undefined;
    const mergedPromptTranscript = mergedTurns
      ? formatTurnsForPrompt(mergedTurns, 900)
      : undefined;
    const mergedSpeakerInfo: SpeakerWindowInfo | undefined = mergedTurns
      ? (() => {
          const infos = [first.moment.speakerInfo, second.moment.speakerInfo].filter(
            (x): x is SpeakerWindowInfo => Boolean(x)
          );
          const hasSeparate = infos.some((x) => x.method === "separate_tracks");
          const hasMixed = infos.some((x) => x.method === "mixed_audio_features");
          const speakerIds = new Set(
            mergedTurns.map((t) => t.speakerId).filter((id) => id !== "unknown")
          );
          return {
            method: hasSeparate
              ? "separate_tracks"
              : hasMixed
                ? "mixed_audio_features"
                : "none",
            speakerCount: speakerIds.size,
            uncertain: hasSeparate ? false : infos.some((x) => x.uncertain)
          };
        })()
      : undefined;
    target.moment = {
      id: target.moment.id,
      startSec: mergedStart,
      endSec: mergedEnd,
      peakSec: primary.peakSec,
      kind: primary.kind,
      score: Math.max(first.moment.score, second.moment.score),
      scores: {
        comedy: Math.max(first.moment.scores.comedy, second.moment.scores.comedy),
        action: Math.max(first.moment.scores.action, second.moment.scores.action),
        reaction: Math.max(first.moment.scores.reaction, second.moment.scores.reaction),
        story: Math.max(first.moment.scores.story, second.moment.scores.story)
      },
      lowMotion: first.moment.lowMotion && second.moment.lowMotion,
      transcript: mergeTranscripts(first.moment.transcript, second.moment.transcript),
      ...(mergedTurns ? { turns: mergedTurns } : {}),
      ...(mergedPromptTranscript ? { promptTranscript: mergedPromptTranscript } : {}),
      ...(mergedSpeakerInfo ? { speakerInfo: mergedSpeakerInfo } : {}),
      reasons: mergedReasons
    };
    target.weight = Math.max(first.weight, second.weight);
    selectedIds.add(partner.moment.id);
    mergedIds.add(target.moment.id);
    mergedIds.add(partner.moment.id);
    used += deltaLen;
    recordKey(partner.moment.transcript);
    return true;
  };

  const seededSnapshot = selected.slice();
  const orderIndex = new Map(ordered.map((item, idx) => [item.moment.id, idx]));
  for (const item of seededSnapshot) {
    const pos = orderIndex.get(item.moment.id);
    if (pos === undefined) continue;
    if (item.stage === "outcome" || item.stage === "reaction" || item.stage === "event") {
      for (let p = pos - 1; p >= Math.max(0, pos - 5); p -= 1) {
        const prev = ordered[p]!;
        const gap = item.moment.startSec - prev.moment.endSec;
        if (
          (prev.stage === "setup" || prev.stage === "retry") &&
          gap >= 0 &&
          gap <= 80
        ) {
          if (take(prev)) {
            recordKey(prev.moment.transcript);
            break;
          }
        }
        if (gap >= -MAX_MERGE_OVERLAP_SEC && gap < minGapSec) {
          if (tryMergePair(item, prev)) {
            break;
          }
        }
      }
    }
    for (let n = pos + 1; n < Math.min(ordered.length, pos + 5); n += 1) {
      const next = ordered[n]!;
      const gap = next.moment.startSec - item.moment.endSec;
      if (
        (next.stage === "outcome" || next.stage === "reaction") &&
        gap >= 0 &&
        gap <= 20
      ) {
        if (take(next)) {
          recordKey(next.moment.transcript);
          break;
        }
      }
      if (gap >= -MAX_MERGE_OVERLAP_SEC && gap < minGapSec) {
        if (tryMergePair(item, next)) {
          break;
        }
      }
    }
  }

  // Phase 3: Fill remaining budget with non-repeated transcripts first.
  const repeats: typeof enriched = [];
  for (const item of ranked) {
    if (selectedIds.has(item.moment.id)) continue;
    if (isSeenRepeat(item.moment.transcript)) {
      repeats.push(item);
      continue;
    }
    if (take(item)) {
      recordKey(item.moment.transcript);
    }
  }

  // Phase 4: Backfill from repeated lines only if budget remains.
  for (const item of repeats) {
    take(item);
  }

  return selected
    .map((item) => item.moment)
    .sort((a, b) => a.startSec - b.startSec);
}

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
  whisperModel?: string | null,
  options?: { vocabulary?: string | undefined; diarizeMixedTrack?: boolean | undefined }
): Promise<MediaAnalysisResult | null> {
  try {
    const cacheFile = analysisCachePath(projectDir, media.id);
    const [fileStat, raw] = await Promise.all([
      stat(media.filePath),
      readFile(cacheFile, "utf8")
    ]);
    const parsed = JSON.parse(raw) as Partial<MediaAnalysisResult>;
    const expectedVocabKey = normalizeVocabulary(options?.vocabulary).key;
    const expectedDiarizeMixed = Boolean(options?.diarizeMixedTrack);
    if (
      parsed.schemaVersion !== 2 ||
      parsed.analysisVersion !== ANALYSIS_VERSION ||
      parsed.mediaId !== media.id ||
      parsed.fileSize !== fileStat.size ||
      parsed.mtimeMs !== fileStat.mtimeMs ||
      parsed.audioProfile !== audioProfile ||
      parsed.language !== language ||
      (options && ((parsed.vocabularyKey ?? "") !== expectedVocabKey ||
      Boolean(parsed.diarizeMixedTrack) !== expectedDiarizeMixed)) ||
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

function isTrackActiveInWindow(
  trackStats: TrackEnergyStats | undefined,
  startSec: number,
  endSec: number
): boolean {
  if (!trackStats) return true;
  const lo = Math.max(0, Math.floor(startSec));
  const hi = Math.min(trackStats.active.length, Math.ceil(endSec));
  if (hi <= lo) return true;
  for (let s = lo; s < hi; s += 1) {
    if (
      trackStats.active[s] ||
      (trackStats.rmsNorm[s] ?? 0) >= 0.16 ||
      (trackStats.peakNorm[s] ?? 0) >= 0.35
    ) {
      return true;
    }
  }
  return false;
}

interface TranscribeWindowResult {
  text: string;
  hasLaughter: boolean;
  turns: SpeakerTurn[];
  promptTranscript: string;
  speakerInfo: SpeakerWindowInfo;
  whisperCalls: number;
  skippedSilent: number;
}

async function transcribeSingleTrackToSegments(
  ffmpegBin: string,
  whisperBin: string,
  modelPath: string,
  filePath: string,
  trackIndex: number,
  language: "tr" | "en",
  promptText: string,
  startSec: number,
  endSec: number,
  wavPath: string,
  readWavForDiarization: boolean,
  signal?: AbortSignal
): Promise<{
  segments: ReturnType<typeof parseWhisperTimestampedOutput>;
  wavBuffer: Buffer | null;
  called: boolean;
}> {
  const windowDur = Math.max(1, endSec - startSec);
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
    filePath,
    "-map",
    `0:a:${trackIndex}`,
    "-af",
    "dynaudnorm=f=150:g=15",
    "-ac",
    "1",
    "-ar",
    "16000",
    "-c:a",
    "pcm_s16le",
    "-y",
    wavPath
  ];

  const extract = await runCommandCapture(
    ffmpegBin,
    ffArgs,
    WHISPER_WINDOW_TIMEOUT_MS,
    signal
  );
  if (extract.code !== 0 || signal?.aborted) {
    return { segments: [], wavBuffer: null, called: false };
  }

  let wavBuffer: Buffer | null = null;
  if (readWavForDiarization) {
    wavBuffer = await readFile(wavPath).catch(() => null);
  }

  const threads = String(Math.min(8, Math.max(2, cpus().length)));
  // Omit -nt so whisper.cpp emits timestamped [HH:MM:SS.mmm --> HH:MM:SS.mmm] lines.
  const whisper = await runCommandCapture(
    whisperBin,
    ["-m", modelPath, "-f", wavPath, "-l", language, "-t", threads, "--prompt", promptText, "-ml", "60", "-sow", "-np"],
    WHISPER_WINDOW_TIMEOUT_MS,
    signal
  );
  if (whisper.code !== 0) {
    return { segments: [], wavBuffer, called: true };
  }
  const segments = parseWhisperTimestampedOutput(
    whisper.stdout,
    startSec,
    endSec,
    cleanWhisperTranscript
  );
  return { segments, wavBuffer, called: true };
}

async function transcribeWindow(
  ffmpegBin: string,
  whisperBin: string,
  modelPath: string,
  filePath: string,
  speakerTracks: SpeakerTrackInfo[],
  trackResultsByIndex: Map<number, TrackEnergyStats>,
  language: "tr" | "en",
  promptText: string,
  diarizeMixedTrack: boolean,
  startSec: number,
  endSec: number,
  remainingCalls: number,
  signal?: AbortSignal
): Promise<TranscribeWindowResult> {
  const emptyResult: TranscribeWindowResult = {
    text: "",
    hasLaughter: false,
    turns: [],
    promptTranscript: "",
    speakerInfo: { method: "none", speakerCount: 0, uncertain: true, reason: "empty" },
    whisperCalls: 0,
    skippedSilent: 0
  };
  if (speakerTracks.length === 0 || remainingCalls <= 0 || signal?.aborted) {
    return emptyResult;
  }

  const tempDir = await mkdtemp(join(tmpdir(), "atris-whisper-"));
  let whisperCalls = 0;
  let skippedSilent = 0;

  try {
    const isSeparateTracks =
      speakerTracks.length >= 2 &&
      speakerTracks.some((t) => t.role === "mic") &&
      speakerTracks.some((t) => t.role === "discord");

    if (isSeparateTracks) {
      const collectedTurns: SpeakerTurn[] = [];
      let hasLaughter = false;

      for (const trackInfo of speakerTracks) {
        if (signal?.aborted || whisperCalls >= remainingCalls) break;
        const trackStats = trackResultsByIndex.get(trackInfo.trackIndex);
        if (!isTrackActiveInWindow(trackStats, startSec, endSec)) {
          skippedSilent += 1;
          continue;
        }
        const wavPath = join(tempDir, `track-${trackInfo.trackIndex}.wav`);
        const { segments, called } = await transcribeSingleTrackToSegments(
          ffmpegBin,
          whisperBin,
          modelPath,
          filePath,
          trackInfo.trackIndex,
          language,
          promptText,
          startSec,
          endSec,
          wavPath,
          false,
          signal
        );
        if (called) whisperCalls += 1;
        for (const seg of segments) {
          if (seg.hasLaughter) hasLaughter = true;
          collectedTurns.push({
            startSec: seg.startSec,
            endSec: seg.endSec,
            speakerId: trackInfo.speakerId,
            speakerLabel: trackInfo.label,
            role: trackInfo.role,
            trackIndex: trackInfo.trackIndex,
            text: seg.text,
            ...(seg.hasLaughter ? { hasLaughter: true } : {}),
            confidence: 0.92,
            uncertain: false,
            source: "separate_tracks"
          });
        }
      }

      const orderedTurns = mergeAndOrderTurns(collectedTurns);
      const speakerIds = new Set(orderedTurns.map((t) => t.speakerId));
      const text = buildPlainTranscriptFromTurns(orderedTurns, 420);
      const promptTranscript = formatTurnsForPrompt(orderedTurns, 900, language);
      return {
        text,
        hasLaughter,
        turns: orderedTurns,
        promptTranscript,
        speakerInfo: {
          method: orderedTurns.length > 0 ? "separate_tracks" : "none",
          speakerCount: speakerIds.size,
          uncertain: false,
          ...(orderedTurns.length === 0 ? { reason: skippedSilent > 0 ? "silent_window" : "no_speech" } : {})
        },
        whisperCalls,
        skippedSilent
      };
    }

    // Single / mixed track
    const primary = speakerTracks[0]!;
    const trackStats = trackResultsByIndex.get(primary.trackIndex);
    if (!isTrackActiveInWindow(trackStats, startSec, endSec)) {
      return {
        ...emptyResult,
        speakerInfo: { method: "none", speakerCount: 0, uncertain: true, reason: "silent_window" },
        skippedSilent: 1
      };
    }

    const wavPath = join(tempDir, `track-${primary.trackIndex}.wav`);
    const { segments, wavBuffer, called } = await transcribeSingleTrackToSegments(
      ffmpegBin,
      whisperBin,
      modelPath,
      filePath,
      primary.trackIndex,
      language,
      promptText,
      startSec,
      endSec,
      wavPath,
      diarizeMixedTrack,
      signal
    );
    if (called) whisperCalls += 1;
    if (segments.length === 0) {
      return {
        ...emptyResult,
        speakerInfo: { method: "none", speakerCount: 0, uncertain: true, reason: "no_speech" },
        whisperCalls
      };
    }

    const hasLaughter = segments.some((s) => s.hasLaughter);
    let turns: SpeakerTurn[];
    let speakerInfo: SpeakerWindowInfo;

    if (diarizeMixedTrack) {
      const diarized = diarizeMixedTrackSegments(
        segments,
        wavBuffer,
        startSec,
        language,
        primary.trackIndex
      );
      turns = mergeAndOrderTurns(diarized.turns);
      speakerInfo = {
        method: diarized.method,
        speakerCount: diarized.speakerCount,
        uncertain: diarized.uncertain,
        ...(diarized.reason ? { reason: diarized.reason } : {})
      };
    } else {
      const unknownLabel = language === "tr" ? "Bilinmiyor" : "Unknown";
      turns = mergeAndOrderTurns(
        segments.map((seg) => ({
          startSec: seg.startSec,
          endSec: seg.endSec,
          speakerId: "unknown",
          speakerLabel: unknownLabel,
          role: "mixed",
          trackIndex: primary.trackIndex,
          text: seg.text,
          ...(seg.hasLaughter ? { hasLaughter: true } : {}),
          confidence: 0.4,
          uncertain: true,
          source: "none"
        }))
      );
      speakerInfo = {
        method: "none",
        speakerCount: 0,
        uncertain: true,
        reason: "mixed_track_no_diarization"
      };
    }

    const text = buildPlainTranscriptFromTurns(turns, 420);
    const promptTranscript = formatTurnsForPrompt(turns, 900, language);
    return {
      text,
      hasLaughter,
      turns,
      promptTranscript,
      speakerInfo,
      whisperCalls,
      skippedSilent
    };
  } catch {
    return { ...emptyResult, whisperCalls, skippedSilent };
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
    vocabulary,
    diarizeMixedTrack = false,
    ffmpegBin,
    ffprobeBin,
    whisperBin,
    dataDirectory,
    force = false,
    signal,
    onProgress
  } = options;

  const preferredWhisperModel: WhisperModelId = whisperModel ?? DEFAULT_WHISPER_MODEL;
  const vocabInfo = normalizeVocabulary(vocabulary);
  const whisperPrompt = buildWhisperPrompt(language, vocabulary);

  if (!force) {
    const cached = await loadCachedAnalysis(
      projectDir,
      media,
      audioProfile,
      language,
      preferredWhisperModel,
      { vocabulary, diarizeMixedTrack }
    );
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
  const speakerTracks = resolveSpeakerTracks(tracksAnalyzed, audioProfile, language);

  onProgress?.(15, "audio_scan");
  const trackResults: TrackEnergyStats[] = [];
  const trackResultsByIndex = new Map<number, TrackEnergyStats>();
  for (let i = 0; i < tracksAnalyzed.length; i += 1) {
    const trackIdx = tracksAnalyzed[i];
    if (trackIdx === undefined) continue;
    const scanned = await scanAudioTrack(ffmpegBin, media.filePath, trackIdx, signal);
    if (scanned) {
      trackResults.push(scanned);
      trackResultsByIndex.set(trackIdx, scanned);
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

  // Pick initial pool (>= 20s apart); scale up for long recordings (1.5h+) so 3h -> 25-30m edits have headroom.
  const isLongRecording = durationSec >= LONG_RECORDING_POOL_THRESHOLD_SEC;
  const initialPoolLimit = isLongRecording ? INITIAL_POOL_LIMIT_LONG : INITIAL_POOL_LIMIT;
  const maxFinalMoments = isLongRecording ? MAX_FINAL_MOMENTS_LONG : MAX_FINAL_MOMENTS;

  rawCandidates.sort((a, b) => b.prePenaltyScore - a.prePenaltyScore);
  const initialPool: InternalCandidate[] = [];
  for (const cand of rawCandidates) {
    if (initialPool.some((existing) => Math.abs(existing.peakSec - cand.peakSec) < 20)) {
      continue;
    }
    initialPool.push(cand);
    if (initialPool.length >= initialPoolLimit) break;
  }

  // Spread transcription across the recording before filling by score.
  let modelPath: string | null = null;
  if (whisperBin && process.env.ATRIS_V2_DISABLE_WHISPER !== "1" && tracksAnalyzed.length > 0) {
    modelPath = resolveWhisperModelPath(dataDirectory, preferredWhisperModel);
    if (!modelPath && !signal?.aborted) {
      onProgress?.(74, "whisper_model_download");
      modelPath = await ensureWhisperModel(dataDirectory, preferredWhisperModel, signal);
    }
  }
  let whisperUsed = false;
  let totalWhisperCalls = 0;
  let totalSkippedSilent = 0;
  const maxWhisperCalls = isLongRecording ? MAX_WHISPER_CALLS_LONG : MAX_WHISPER_CALLS;
  let observedSpeakerMethod: SpeakerSeparationMethod =
    speakerTracks.length >= 2 &&
    speakerTracks.some((t) => t.role === "mic") &&
    speakerTracks.some((t) => t.role === "discord")
      ? "separate_tracks"
      : "none";

  if (whisperBin && modelPath && initialPool.length > 0) {
    onProgress?.(75, "whisper_transcribe");
    const selected = new Map<string, InternalCandidate>();
    const slices = isLongRecording ? 24 : 12;
    const windowLimit = isLongRecording ? MAX_WHISPER_WINDOWS * 2 : MAX_WHISPER_WINDOWS;

    // Ensure coverage across the whole recording (1 per slice when available)
    for (let e = 0; e < slices; e += 1) {
      const lo = (durationSec * e) / slices;
      const hi = (durationSec * (e + 1)) / slices;
      const inSlice = initialPool.find(
        (c) => c.peakSec >= lo && c.peakSec < hi && !selected.has(c.id)
      );
      if (inSlice) {
        selected.set(inSlice.id, inSlice);
      }
    }

    // Fill remaining slots up to the window limit by score
    for (const c of initialPool) {
      if (selected.size >= windowLimit) break;
      if (!selected.has(c.id)) {
        selected.set(c.id, c);
      }
    }

    const targets = Array.from(selected.values());
    for (let i = 0; i < targets.length; i += 1) {
      const cand = targets[i];
      if (!cand) continue;
      if (signal?.aborted || totalWhisperCalls >= maxWhisperCalls) break;

      const wStart = Math.max(0, cand.peakSec - 8);
      const wEnd = Math.min(durationSec, cand.peakSec + 10);
      const winResult = await transcribeWindow(
        ffmpegBin,
        whisperBin,
        modelPath,
        media.filePath,
        speakerTracks,
        trackResultsByIndex,
        language,
        whisperPrompt,
        diarizeMixedTrack,
        wStart,
        wEnd,
        maxWhisperCalls - totalWhisperCalls,
        signal
      );

      totalWhisperCalls += winResult.whisperCalls;
      totalSkippedSilent += winResult.skippedSilent;

      if (winResult.turns.length > 0) {
        cand.turns = winResult.turns;
        cand.promptTranscript = winResult.promptTranscript;
        cand.speakerInfo = winResult.speakerInfo;
        if (winResult.speakerInfo.method === "mixed_audio_features" && observedSpeakerMethod === "none") {
          observedSpeakerMethod = "mixed_audio_features";
        }
      }

      if (winResult.text.length > 0 || winResult.hasLaughter) {
        whisperUsed = true;
        if (winResult.text.length > 0) {
          cand.transcript = winResult.text;
        }
        const updated = applyTranscriptScoring(
          cand.scores,
          cand.reasons,
          winResult.text,
          winResult.hasLaughter
        );
        cand.scores = updated.scores;
        cand.reasons = updated.reasons;
        cand.kind = updated.kind;
        cand.score = updated.score;
        cand.penalizedLowMotion = updated.penalizedLowMotion;
      }

      const pct = 75 + Math.round(((i + 1) / Math.max(1, targets.length)) * 20);
      onProgress?.(pct, "whisper_transcribe");
    }
  }

  // Final ranking & dedupe (>= 18s apart)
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
      ...(cand.turns ? { turns: cand.turns } : {}),
      ...(cand.promptTranscript ? { promptTranscript: cand.promptTranscript } : {}),
      ...(cand.speakerInfo ? { speakerInfo: cand.speakerInfo } : {}),
      reasons: cand.reasons
    });
    if (finalMoments.length >= maxFinalMoments) break;
  }

  const result: MediaAnalysisResult = {
    schemaVersion: 2,
    analysisVersion: ANALYSIS_VERSION,
    mediaId: media.id,
    fileSize: fileStat.size,
    mtimeMs: fileStat.mtimeMs,
    audioProfile,
    language,
    whisperModel: preferredWhisperModel,
    vocabularyKey: vocabInfo.key,
    diarizeMixedTrack,
    speakerTracks,
    waveform,
    moments: finalMoments,
    stats: {
      durationSec: round2(durationSec),
      tracksAnalyzed,
      motionScanned: motion.scanned,
      whisperUsed,
      whisperModelPath: modelPath,
      lowMotionFilteredCount,
      candidateCount: finalMoments.length,
      speakerTracks,
      speakerSeparationMethod: observedSpeakerMethod,
      whisperCalls: totalWhisperCalls,
      whisperWindowsSkippedSilent: totalSkippedSilent,
      vocabularyTermsCount: vocabInfo.terms.length,
      diarizeMixedTrack
    },
    analyzedAt: new Date().toISOString()
  };

  await atomicWriteJson(analysisCachePath(projectDir, media.id), result);
  onProgress?.(100, "done");
  return result;
}
