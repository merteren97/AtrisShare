import { useMemo, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  Clock,
  Flame,
  Laugh,
  Play,
  Scissors,
  Sparkles,
  Zap
} from "lucide-react";
import { clamp, formatDuration } from "../lib/format.ts";
import type {
  Language,
  MediaAnalysisResult,
  MediaMomentCandidate,
  MomentKind,
  TimelineSegment
} from "../lib/types.ts";

export interface ShortlistProps {
  analysis: MediaAnalysisResult;
  mediaId: string;
  language: Language;
  onPreview: (cuts: TimelineSegment[]) => void;
  onApply: (cuts: TimelineSegment[]) => void;
}

interface ShortCandidate {
  id: string;
  momentId: string;
  rank: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  peakSec: number;
  kind: MomentKind;
  score: number;
  lowMotion: boolean;
  hook: string;
  label: string;
  reasons: string[];
  dialogueExpanded: boolean;
}

const MAX_CANDIDATES = 5;
const MIN_SHORT_SEC = 15;
const MAX_SHORT_SEC = 60;
const TURN_LEAD_SEC = 1.0;
const TURN_TAIL_SEC = 3.5;
const OVERLAP_EPS_SEC = 0.05;
const MAX_HOOK_LEN = 120;

const KIND_LABELS: Record<Language, Record<MomentKind, string>> = {
  tr: {
    comedy: "Komedi",
    action: "Aksiyon",
    reaction: "Tepki",
    story: "Hikâye"
  },
  en: {
    comedy: "Comedy",
    action: "Action",
    reaction: "Reaction",
    story: "Story"
  }
};

const KIND_HOOK_FALLBACK: Record<Language, Record<MomentKind, string>> = {
  tr: {
    comedy: "Güçlü komedi anı",
    action: "Yüksek tempolu zirve",
    reaction: "Dikkat çeken tepki anı",
    story: "Öne çıkan hikâye kesiti"
  },
  en: {
    comedy: "Strong comedy beat",
    action: "High-energy action peak",
    reaction: "Standout reaction moment",
    story: "Key story highlight"
  }
};

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function shortenText(raw: string, maxLen = MAX_HOOK_LEN): string {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned;
  const sliced = cleaned.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 40 ? sliced.slice(0, lastSpace) : sliced).trimEnd()}…`;
}

function signalName(reason:string,tr:boolean) {
  const names:Record<string,string>={audio_burst:"Ani ses",audio_peak:"Ses zirvesi",high_motion:"Hareket",dialogue_turn:"Diyalog",whisper_laughter:"Kahkaha",speech_irony:"İroni",context_merged:"Olay akışı",speech_setup:"Giriş",speech_payoff:"Sonuç",laugh_reaction:"Gülüş",speech_comedy:"Mizah",low_motion:"Düşük hareket"};
  return tr ? names[reason] ?? "" : reason.replaceAll("_"," ");
}

function extractHook(moment: MediaMomentCandidate, language: Language): string {
  const firstTurn = moment.turns?.find((t) => t.text.trim().length > 0);
  if (firstTurn) {
    return shortenText(firstTurn.text);
  }
  const transcript = shortenText(moment.transcript);
  if (transcript) {
    return transcript;
  }
  return KIND_HOOK_FALLBACK[language][moment.kind];
}

function fitWindowAround(
  start: number,
  end: number,
  anchor: number,
  totalDuration: number,
  minLen: number,
  maxLen: number
): [number, number] {
  let lo = clamp(start, 0, totalDuration);
  let hi = clamp(end, 0, totalDuration);
  if (hi <= lo) {
    const center = clamp(anchor, 0, totalDuration);
    lo = Math.max(0, center - minLen / 2);
    hi = Math.min(totalDuration, lo + minLen);
    if (hi - lo < minLen) {
      lo = Math.max(0, hi - minLen);
    }
  }

  const len = hi - lo;
  if (len > maxLen) {
    const center = clamp(anchor, lo, hi);
    lo = clamp(center - maxLen / 2, 0, Math.max(0, totalDuration - maxLen));
    hi = Math.min(totalDuration, lo + maxLen);
  } else if (len < minLen && totalDuration >= minLen) {
    const deficit = minLen - len;
    const expandLeft = deficit / 2;
    const expandRight = deficit - expandLeft;
    lo = lo - expandLeft;
    hi = hi + expandRight;
    if (lo < 0) {
      hi = Math.min(totalDuration, hi - lo);
      lo = 0;
    }
    if (hi > totalDuration) {
      lo = Math.max(0, lo - (hi - totalDuration));
      hi = totalDuration;
    }
  }

  return [roundTenth(clamp(lo, 0, totalDuration)), roundTenth(clamp(hi, 0, totalDuration))];
}

function resolveNonOverlappingWindow(
  start: number,
  end: number,
  peak: number,
  totalDuration: number,
  accepted: Array<{ startSec: number; endSec: number }>
): [number, number] | null {
  const minRequired = Math.min(MIN_SHORT_SEC, totalDuration);
  let lo = start;
  let hi = end;

  for (const span of accepted) {
    const overlaps = hi > span.startSec + OVERLAP_EPS_SEC && lo < span.endSec - OVERLAP_EPS_SEC;
    if (!overlaps) continue;
    // Trim around the peak side if possible without crossing the occupied span.
    if (peak <= span.startSec) {
      hi = Math.min(hi, span.startSec);
    } else if (peak >= span.endSec) {
      lo = Math.max(lo, span.endSec);
    } else {
      return null;
    }
  }

  lo = roundTenth(clamp(lo, 0, totalDuration));
  hi = roundTenth(clamp(hi, 0, totalDuration));

  if (hi - lo < minRequired - OVERLAP_EPS_SEC) {
    return null;
  }

  // Re-verify no overlap after rounding.
  for (const span of accepted) {
    if (hi > span.startSec + OVERLAP_EPS_SEC && lo < span.endSec - OVERLAP_EPS_SEC) {
      return null;
    }
  }

  return [lo, hi];
}

function buildShortCandidates(
  analysis: MediaAnalysisResult,
  language: Language
): ShortCandidate[] {
  const moments = analysis.moments.filter(
    (m) =>
      Number.isFinite(m.startSec) &&
      Number.isFinite(m.endSec) &&
      Number.isFinite(m.score)
  );
  if (moments.length === 0) return [];

  const maxMomentEnd = moments.reduce((max, m) => Math.max(max, m.endSec, m.peakSec || 0), 0);
  const rawTotal = analysis.stats.durationSec;
  const totalDuration =
    Number.isFinite(rawTotal) && rawTotal > 0 ? rawTotal : maxMomentEnd;
  if (!(totalDuration > 0)) return [];

  const minLen = Math.min(MIN_SHORT_SEC, totalDuration);
  const maxLen = Math.min(MAX_SHORT_SEC, totalDuration);

  // Strongest local moments first; deprioritize low-motion segments slightly in rank order.
  const ranked = [...moments].sort((a, b) => {
    const rankA = a.score - (a.lowMotion ? 15 : 0);
    const rankB = b.score - (b.lowMotion ? 15 : 0);
    if (rankB !== rankA) return rankB - rankA;
    if (b.score !== a.score) return b.score - a.score;
    return a.startSec - b.startSec;
  });

  const acceptedSpans: Array<{ startSec: number; endSec: number }> = [];
  const results: ShortCandidate[] = [];

  for (const moment of ranked) {
    if (results.length >= MAX_CANDIDATES) break;

    const peak = Number.isFinite(moment.peakSec)
      ? clamp(moment.peakSec, 0, totalDuration)
      : clamp((moment.startSec + moment.endSec) / 2, 0, totalDuration);

    let winStart = clamp(moment.startSec, 0, totalDuration);
    let winEnd = clamp(moment.endSec, 0, totalDuration);
    let dialogueExpanded = false;

    const validTurns = (moment.turns ?? []).filter(
      (t) => Number.isFinite(t.startSec) && t.text.trim().length > 0
    );
    if (validTurns.length > 0) {
      const turnStart = Math.min(...validTurns.map((t) => t.startSec)) - TURN_LEAD_SEC;
      const turnEnd = Math.max(...validTurns.map((t) => t.startSec)) + TURN_TAIL_SEC;
      const expandedStart = Math.min(winStart, clamp(turnStart, 0, totalDuration));
      const expandedEnd = Math.max(winEnd, clamp(turnEnd, 0, totalDuration));
      if (expandedStart < winStart - 0.1 || expandedEnd > winEnd + 0.1) {
        dialogueExpanded = true;
      }
      winStart = expandedStart;
      winEnd = expandedEnd;
    }

    const [fittedStart, fittedEnd] = fitWindowAround(
      winStart,
      winEnd,
      peak,
      totalDuration,
      minLen,
      maxLen
    );

    const resolved = resolveNonOverlappingWindow(
      fittedStart,
      fittedEnd,
      peak,
      totalDuration,
      acceptedSpans
    );
    if (!resolved) continue;

    const [finalStart, finalEnd] = resolved;
    acceptedSpans.push({ startSec: finalStart, endSec: finalEnd });

    const rank = results.length + 1;
    const score = Math.round(clamp(moment.score, 0, 100));
    const hook = extractHook(moment, language);
    const kindLabel = KIND_LABELS[language][moment.kind];
    const label = `${kindLabel} #${rank}`;

    results.push({
      id: `${moment.id}:${finalStart.toFixed(1)}-${finalEnd.toFixed(1)}`,
      momentId: moment.id,
      rank,
      startSec: finalStart,
      endSec: finalEnd,
      durationSec: roundTenth(finalEnd - finalStart),
      peakSec: roundTenth(peak),
      kind: moment.kind,
      score,
      lowMotion: moment.lowMotion,
      hook,
      label,
      reasons: moment.reasons.filter((r) => r.trim().length > 0).slice(0, 3),
      dialogueExpanded
    });
  }

  return results;
}

function toTimelineSegment(
  candidate: ShortCandidate,
  mediaId: string,
  orderIndex: number,
  prefix: string
): TimelineSegment {
  return {
    id: `${prefix}:${mediaId}:${candidate.momentId}:${orderIndex}`,
    mediaId,
    label: candidate.label,
    startSec: candidate.startSec,
    endSec: candidate.endSec,
    aspectRatio: "9:16",
    hookScore: candidate.score,
    included: true,
    orderIndex,
    parentMediaId: mediaId
  };
}

function KindIcon({ kind }: { kind: MomentKind }) {
  switch (kind) {
    case "comedy":
      return <Laugh className="size-3.5 shrink-0" aria-hidden="true" />;
    case "action":
      return <Zap className="size-3.5 shrink-0" aria-hidden="true" />;
    case "reaction":
      return <Flame className="size-3.5 shrink-0" aria-hidden="true" />;
    case "story":
      return <BookOpen className="size-3.5 shrink-0" aria-hidden="true" />;
  }
}

export function Shortlist({
  analysis,
  mediaId,
  language,
  onPreview,
  onApply
}: ShortlistProps) {
  const tr = language === "tr";
  const sourceKey = `${mediaId}:${analysis.analyzedAt}:${analysis.moments.length}`;

  const candidates = useMemo(
    () => buildShortCandidates(analysis, language),
    [analysis, language]
  );

  const [selectionState, setSelectionState] = useState<{
    key: string;
    excluded: Set<string>;
  }>(() => ({ key: sourceKey, excluded: new Set<string>() }));

  const excludedIds =
    selectionState.key === sourceKey ? selectionState.excluded : new Set<string>();

  const selectedCandidates = useMemo(
    () => candidates.filter((c) => !excludedIds.has(c.id)),
    [candidates, excludedIds]
  );

  const selectedDuration = useMemo(
    () => selectedCandidates.reduce((sum, c) => sum + c.durationSec, 0),
    [selectedCandidates]
  );

  function toggleCandidate(id: string) {
    setSelectionState((prev) => {
      const next = new Set(prev.key === sourceKey ? prev.excluded : []);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return { key: sourceKey, excluded: next };
    });
  }

  function toggleAll() {
    setSelectionState(() => {
      if (selectedCandidates.length === candidates.length) {
        return { key: sourceKey, excluded: new Set(candidates.map((c) => c.id)) };
      }
      return { key: sourceKey, excluded: new Set<string>() };
    });
  }

  function buildChronologicalCuts(list: ShortCandidate[], prefix: string): TimelineSegment[] {
    return [...list]
      .sort((a, b) => a.startSec - b.startSec)
      .map((candidate, index) => toTimelineSegment(candidate, mediaId, index, prefix));
  }

  function handlePreviewSingle(candidate: ShortCandidate) {
    onPreview([toTimelineSegment(candidate, mediaId, 0, "shortlist-preview")]);
  }

  function handlePreviewSelected() {
    if (selectedCandidates.length === 0) return;
    onPreview(buildChronologicalCuts(selectedCandidates, "shortlist-preview"));
  }

  function handleApplySelected() {
    if (selectedCandidates.length === 0) return;
    onApply(buildChronologicalCuts(selectedCandidates, "shortlist"));
  }

  const allSelected = candidates.length > 0 && selectedCandidates.length === candidates.length;

  return (
    <details
      open
      className="group studio-island min-w-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] text-[var(--text-secondary)]"
    >
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 p-3 select-none">
        <Sparkles className="size-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span className="font-semibold text-[var(--text-primary)]">
          {tr ? "Shorts Adayları" : "Shorts Shortlist"}
        </span>
        <span className="rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums">
          9:16
        </span>
        <span className="ml-auto flex items-center gap-1.5 tabular-nums text-[10px]">
          {candidates.length > 0
            ? tr
              ? `${selectedCandidates.length}/${candidates.length} seçili`
              : `${selectedCandidates.length}/${candidates.length} selected`
            : tr
              ? "0 aday"
              : "0 clips"}
          <ChevronDown
            className="size-3.5 shrink-0 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="space-y-2 border-t border-[var(--border-subtle)] p-3 pt-2.5">
        {candidates.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--border-subtle)] p-3 text-center text-[11px]">
            {tr
              ? "Yerel analizde 9:16 Shorts adayı üretilebilecek uygun an bulunamadı."
              : "No suitable local moments found to build 9:16 Shorts candidates."}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span>
                {tr
                  ? "Çakışmayan 15–60 sn dikey kesitler (yerel analiz)"
                  : "Non-overlapping 15–60s vertical clips (local analysis)"}
              </span>
              <button
                type="button"
                onClick={toggleAll}
                className="font-medium text-[var(--accent)] hover:underline"
              >
                {allSelected
                  ? tr
                    ? "Tümünü kaldır"
                    : "Clear all"
                  : tr
                    ? "Tümünü seç"
                    : "Select all"}
              </button>
            </div>

            <ul className="space-y-2" aria-label={tr ? "Shorts aday listesi" : "Shorts candidates"}>
              {candidates.map((candidate) => {
                const selected = !excludedIds.has(candidate.id);
                const kindText = KIND_LABELS[language][candidate.kind];

                return (
                  <li
                    key={candidate.id}
                    className={`min-w-0 rounded-lg border p-2.5 transition-colors ${
                      selected
                        ? "border-[var(--accent)]/50 bg-[var(--accent-soft)]/30"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 opacity-80"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <label className="mt-0.5 flex shrink-0 cursor-pointer items-center">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleCandidate(candidate.id)}
                          aria-label={
                            tr
                              ? `${candidate.label} adayını seç`
                              : `Select ${candidate.label}`
                          }
                          className="size-3.5 cursor-pointer accent-[var(--accent)]"
                        />
                      </label>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)]">
                            <KindIcon kind={candidate.kind} />
                            <span>
                              #{candidate.rank} {kindText}
                            </span>
                          </span>
                          <span
                            className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--accent)]"
                            title={tr ? "Kanca skoru" : "Hook score"}
                          >
                            {candidate.score}
                          </span>
                          <span className="ml-auto inline-flex items-center gap-1 text-[10px] tabular-nums">
                            <Clock className="size-3 shrink-0" aria-hidden="true" />
                            <span>
                              {formatDuration(candidate.startSec)}–{formatDuration(candidate.endSec)}
                            </span>
                            <span>· {Math.round(candidate.durationSec)}{tr ? "sn" : "s"}</span>
                          </span>
                        </div>

                        <p className="break-words text-[11px] leading-snug text-[var(--text-primary)]">
                          “{candidate.hook}”
                        </p>

                        {(candidate.reasons.length > 0 ||
                          candidate.dialogueExpanded ||
                          candidate.lowMotion) && (
                          <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[10px]">
                            {candidate.dialogueExpanded && (
                              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5">
                                {tr ? "Diyalog dahil" : "Dialogue fitted"}
                              </span>
                            )}
                            {candidate.lowMotion && (
                              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5">
                                {tr ? "Düşük hareket" : "Low motion"}
                              </span>
                            )}
                            {candidate.reasons.map(r=>signalName(r,tr)).filter(Boolean).map((reason, idx) => (
                              <span
                                key={`${candidate.id}:r:${idx}`}
                                className="max-w-full truncate rounded bg-[var(--bg-surface)] px-1.5 py-0.5"
                              >
                                {reason}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handlePreviewSingle(candidate)}
                        aria-label={
                          tr
                            ? `${candidate.label} önizle`
                            : `Preview ${candidate.label}`
                        }
                        title={tr ? "Bu adayı önizle" : "Preview this clip"}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)]/60 hover:text-[var(--accent)]"
                      >
                        <Play className="size-3 shrink-0" aria-hidden="true" />
                        <span className="hidden sm:inline">{tr ? "İzle" : "Preview"}</span>
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-2.5">
              <span className="inline-flex items-center gap-1 text-[10px] tabular-nums">
                <Scissors className="size-3 shrink-0" aria-hidden="true" />
                {tr
                  ? `${selectedCandidates.length} kesit · ${formatDuration(selectedDuration)}`
                  : `${selectedCandidates.length} clips · ${formatDuration(selectedDuration)}`}
              </span>

              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={selectedCandidates.length === 0}
                  onClick={handlePreviewSelected}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Play className="size-3.5 shrink-0" aria-hidden="true" />
                  {tr ? "Seçili önizle" : "Preview selected"}
                </button>
                <button
                  type="button"
                  disabled={selectedCandidates.length === 0}
                  onClick={handleApplySelected}
                  className="btn-crimson inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Check className="size-3.5 shrink-0" aria-hidden="true" />
                  {tr ? "Taslağa uygula" : "Apply to draft"}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
