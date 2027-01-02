import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Link2,
  Loader2,
  Play,
  Repeat,
  TrendingDown,
  Unlink,
  ZoomIn
} from "lucide-react";
import { apiRequest } from "../lib/api.ts";
import { formatDuration } from "../lib/format.ts";
import type { ExportItem, Language, ProjectDetail, TimelineSegment } from "../lib/types.ts";
import type { RetentionCurveResponse } from "./RetentionPanel.tsx";

export interface ExportInsightsProps {
  project: ProjectDetail;
  language: Language;
  curve: RetentionCurveResponse;
  onSeek: (timeSec: number) => void;
  segments: TimelineSegment[];
}

export interface LinkedTimelineSpan {
  sourceStartSec?:number;
  sourceEndSec?:number;
  startSec: number;
  endSec: number;
  label: string;
  zoom: boolean;
  replay: boolean;
  segmentId: string;
}

export interface RetentionLinkResponse {
  exportId: string | null;
  spans: LinkedTimelineSpan[];
}

type ExportWithTimeline = ExportItem & { hasTimeline?: boolean };

interface InsightItem {
  key: string;
  kind: "dip" | "peak";
  startSec: number;
  endSec: number;
  targetSec: number;
  deltaRatio: number;
  watchRatio?: number;
  overlappingSpans: LinkedTimelineSpan[];
}

const DURATION_TOLERANCE_MIN_SEC = 2;
const DURATION_TOLERANCE_RATIO = 0.005;
const SPAN_DURATION_EPS_SEC = 0.05;
const REWATCH_MIN_DELTA = 0.015;
const MAX_ITEMS_PER_GROUP = 4;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fmtPct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

function formatSignedPct(ratio: number): string {
  const pct = Math.round(ratio * 100);
  return pct > 0 ? `+${pct}%` : `${pct}%`;
}

function findOverlappingSpans(
  spans: LinkedTimelineSpan[],
  startSec: number,
  endSec: number
): LinkedTimelineSpan[] {
  if (spans.length === 0) return [];
  const lo = Math.min(startSec, endSec);
  const hi = Math.max(startSec, endSec);
  const isRange = hi - lo > 0.01;
  const matches = spans.filter(span =>
    isRange
      ? span.endSec > lo && span.startSec < hi
      : span.startSec <= lo && lo <= span.endSec
  );
  if (matches.length > 0) return matches;
  // Fall back to nearest span when point lands slightly past rounding edge.
  const mid = (lo + hi) / 2;
  let nearest: LinkedTimelineSpan | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const span of spans) {
    const dist = mid < span.startSec ? span.startSec - mid : mid > span.endSec ? mid - span.endSec : 0;
    if (dist < bestDist) {
      bestDist = dist;
      nearest = span;
    }
  }
  return nearest && bestDist <= 1 ? [nearest] : [];
}

function detectRewatchPeaks(
  curve: RetentionCurveResponse,
  refDurationSec: number
): Array<{ timeSec: number; deltaRatio: number; watchRatio: number }> {
  const points = curve.points;
  if (points.length < 2) return [];
  const peaks: Array<{ timeSec: number; deltaRatio: number; watchRatio: number }> = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = i + 1 < points.length ? points[i + 1]! : null;
    const rise = curr.audienceWatchRatio - prev.audienceWatchRatio;
    const isLocalPeak = next === null || curr.audienceWatchRatio >= next.audienceWatchRatio;
    if (rise >= REWATCH_MIN_DELTA && isLocalPeak) {
      const timeSec =
        Number.isFinite(curr.timeSec) && curr.timeSec > 0
          ? curr.timeSec
          : clamp(curr.elapsedVideoTimeRatio, 0, 1) * refDurationSec;
      peaks.push({
        timeSec,
        deltaRatio: rise,
        watchRatio: curr.audienceWatchRatio
      });
    }
  }
  return peaks
    .sort((a, b) => b.deltaRatio - a.deltaRatio)
    .slice(0, MAX_ITEMS_PER_GROUP)
    .sort((a, b) => a.timeSec - b.timeSec);
}

export function ExportInsights({
  project,
  language,
  curve,
  onSeek,
  segments
}: ExportInsightsProps) {
  const tr = language === "tr";

  const [linkedExportId, setLinkedExportId] = useState<string | null>(null);
  const [linkedSpans, setLinkedSpans] = useState<LinkedTimelineSpan[]>([]);
  const [selectedExportId, setSelectedExportId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const linkPath = useMemo(
    () =>
      `/api/v2/projects/${encodeURIComponent(project.id)}/retention-link/${encodeURIComponent(curve.videoId)}`,
    [project.id, curve.videoId]
  );

  const toleranceSec = useMemo(() => {
    const dur = Number.isFinite(curve.durationSec) && curve.durationSec > 0 ? curve.durationSec : 0;
    return Math.max(DURATION_TOLERANCE_MIN_SEC, dur * DURATION_TOLERANCE_RATIO);
  }, [curve.durationSec]);

  const eligibleExports = useMemo(() => {
    const targetDur = curve.durationSec;
    if (!Number.isFinite(targetDur) || targetDur <= 0) return [];
    return project.exports.filter(exp => {
      const candidate = exp as ExportWithTimeline;
      if (candidate.status !== "ready") return false;
      if (candidate.hasTimeline !== true) return false;
      if (!Number.isFinite(candidate.durationSec) || candidate.durationSec <= 0) return false;
      return Math.abs(candidate.durationSec - targetDur) <= toleranceSec;
    });
  }, [project.exports, curve.durationSec, toleranceSec]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setLinkedExportId(null);
    setLinkedSpans([]);
    setSelectedExportId("");

    void apiRequest<RetentionLinkResponse>(linkPath)
      .then(res => {
        if (!active) return;
        const nextExportId = res?.exportId ?? null;
        const nextSpans = Array.isArray(res?.spans) ? res.spans : [];
        setLinkedExportId(nextExportId);
        setLinkedSpans(nextSpans);
        setSelectedExportId(nextExportId ?? "");
      })
      .catch(err => {
        if (!active) return;
        const message = err instanceof Error ? err.message : String(err ?? "");
        setError(
          tr
            ? `Bağlantı durumu alınamadı: ${message || "bilinmeyen hata"}`
            : `Failed to load export link: ${message || "unknown error"}`
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [linkPath, tr]);

  const linkedExport = useMemo(() => {
    if (!linkedExportId) return null;
    return project.exports.find(exp => exp.id === linkedExportId) ?? null;
  }, [linkedExportId, project.exports]);

  const linkedTotalSec = useMemo(() => {
    if (linkedSpans.length === 0) return 0;
    return linkedSpans.reduce((max, span) => Math.max(max, span.endSec), 0);
  }, [linkedSpans]);

  // Only permit seeking when current included segments match linked span ids, order, and durations.
  const canSeek = useMemo(() => {
    if (!linkedExportId || linkedSpans.length === 0) return false;
    const activeSegments = segments
      .filter(seg => seg.included && seg.endSec - seg.startSec > 0)
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex);
    if (activeSegments.length !== linkedSpans.length) return false;
    for (let i = 0; i < activeSegments.length; i += 1) {
      const seg = activeSegments[i]!;
      const span = linkedSpans[i]!;
      if (seg.id !== span.segmentId || (span.sourceStartSec!=null && span.sourceStartSec!==seg.startSec)
          || (span.sourceEndSec!=null && span.sourceEndSec!==seg.endSec)) return false;
      const segDur = seg.endSec - seg.startSec;
      const spanDur = span.endSec - span.startSec;
      if (Math.abs(segDur - spanDur) > SPAN_DURATION_EPS_SEC) return false;
    }
    return true;
  }, [linkedExportId, linkedSpans, segments]);

  const refDurationSec = useMemo(() => {
    if (linkedTotalSec > 0) return linkedTotalSec;
    if (Number.isFinite(curve.durationSec) && curve.durationSec > 0) return curve.durationSec;
    return 0;
  }, [linkedTotalSec, curve.durationSec]);

  const dips = useMemo<InsightItem[]>(() => {
    if (!linkedExportId || linkedSpans.length === 0) return [];
    return curve.dropOffs
      .slice()
      .sort((a, b) => a.deltaRatio - b.deltaRatio)
      .slice(0, MAX_ITEMS_PER_GROUP)
      .map((drop, idx) => {
        const startSec =
          Number.isFinite(drop.fromSec) && drop.fromSec >= 0
            ? drop.fromSec
            : clamp(drop.fromRatio, 0, 1) * refDurationSec;
        const endSec =
          Number.isFinite(drop.toSec) && drop.toSec >= 0
            ? drop.toSec
            : clamp(drop.toRatio, 0, 1) * refDurationSec;
        const targetSec = clamp(endSec, 0, refDurationSec || endSec);
        return {
          key: `dip-${drop.fromRatio}-${drop.toRatio}-${idx}`,
          kind: "dip",
          startSec,
          endSec,
          targetSec,
          deltaRatio: drop.deltaRatio,
          overlappingSpans: findOverlappingSpans(linkedSpans, startSec, endSec)
        };
      });
  }, [linkedExportId, linkedSpans, curve.dropOffs, refDurationSec]);

  const rewatchPeaks = useMemo<InsightItem[]>(() => {
    if (!linkedExportId || linkedSpans.length === 0) return [];
    return detectRewatchPeaks(curve, refDurationSec).map((peak, idx) => ({
      key: `peak-${peak.timeSec.toFixed(2)}-${idx}`,
      kind: "peak",
      startSec: peak.timeSec,
      endSec: peak.timeSec,
      targetSec: clamp(peak.timeSec, 0, refDurationSec || peak.timeSec),
      deltaRatio: peak.deltaRatio,
      watchRatio: peak.watchRatio,
      overlappingSpans: findOverlappingSpans(linkedSpans, peak.timeSec, peak.timeSec)
    }));
  }, [linkedExportId, linkedSpans, curve, refDurationSec]);

  const submitLink = useCallback(
    async (exportId: string | null) => {
      setSaving(true);
      setError(null);
      try {
        const res = await apiRequest<RetentionLinkResponse>(linkPath, {
          method: "POST",
          body: JSON.stringify({ exportId })
        });
        const nextExportId = res?.exportId ?? null;
        const nextSpans = Array.isArray(res?.spans) ? res.spans : [];
        setLinkedExportId(nextExportId);
        setLinkedSpans(nextSpans);
        setSelectedExportId(nextExportId ?? "");
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err ?? "");
        setError(
          tr
            ? `Bağlantı güncellenemedi: ${message || "bilinmeyen hata"}`
            : `Failed to update link: ${message || "unknown error"}`
        );
      } finally {
        setSaving(false);
      }
    },
    [linkPath, tr]
  );

  const handleLinkClick = useCallback(() => {
    if (!selectedExportId || saving || selectedExportId === linkedExportId) return;
    void submitLink(selectedExportId);
  }, [selectedExportId, saving, linkedExportId, submitLink]);

  const handleUnlinkClick = useCallback(() => {
    if (!linkedExportId || saving) return;
    void submitLink(null);
  }, [linkedExportId, saving, submitLink]);

  const handleSeek = useCallback(
    (timeSec: number) => {
      if (!canSeek) return;
      onSeek(Math.round(clamp(timeSec, 0, linkedTotalSec) * 100) / 100);
    },
    [canSeek, linkedTotalSec, onSeek]
  );

  const renderItem = (item: InsightItem) => {
    const isDip = item.kind === "dip";
    const badgeClass = isDip
      ? "border-rose-500/30 bg-rose-500/10 text-rose-200"
      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
    const timeLabel =
      isDip && item.endSec - item.startSec > 0.5
        ? `${formatDuration(item.startSec)}–${formatDuration(item.endSec)}`
        : formatDuration(item.targetSec);

    return (
      <div
        key={item.key}
        className="flex flex-col gap-1.5 rounded-md border border-[var(--border-subtle)] bg-black/15 p-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${badgeClass}`}
            >
              {isDip ? (
                <TrendingDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <Repeat className="h-3 w-3" aria-hidden="true" />
              )}
              {formatSignedPct(item.deltaRatio)}
            </span>
            <span className="truncate text-[10px] font-medium tabular-nums text-[var(--text-primary)]">
              {timeLabel}
            </span>
            {item.watchRatio !== undefined && (
              <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                ({fmtPct(item.watchRatio)})
              </span>
            )}
          </div>
          {canSeek && (
            <button
              type="button"
              onClick={() => handleSeek(item.targetSec)}
              className="inline-flex shrink-0 items-center gap-1 rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] hover:bg-white/10"
              title={tr ? "Zaman çizelgesinde git" : "Seek on timeline"}
            >
              <Play className="h-2.5 w-2.5" aria-hidden="true" />
              {tr ? "Git" : "Seek"}
            </button>
          )}
        </div>

        {item.overlappingSpans.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {item.overlappingSpans.map((span, idx) => (
              <span
                key={`${span.segmentId}-${idx}`}
                className="inline-flex max-w-full flex-wrap items-center gap-1 rounded border border-[var(--border-subtle)] bg-white/5 px-1.5 py-0.5 text-[10px] text-[var(--text-primary)]"
              >
                <span className="truncate" title={span.label}>
                  {formatDuration(span.startSec)} · {span.label}
                </span>
                {span.zoom && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-sky-500/20 px-1 py-0 text-[9px] font-medium text-sky-200">
                    <ZoomIn className="h-2.5 w-2.5" aria-hidden="true" />
                    {tr ? "Zoom" : "Zoom"}
                  </span>
                )}
                {span.replay && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1 py-0 text-[9px] font-medium text-amber-200">
                    <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                    {tr ? "Tekrar" : "Replay"}
                  </span>
                )}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-[var(--text-muted)]">
            {tr ? "Eşleşen sahne etiketi bulunamadı." : "No matching scene label."}
          </p>
        )}
      </div>
    );
  };

  return (
    <section className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface-panel)] p-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span className="truncate">
            {tr ? "Yerel Dışa Aktarım Eşleştirmesi" : "Local Export Link"}
          </span>
        </div>
        <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
          {tr ? "Süre toleransı" : "Tolerance"}: ±{toleranceSec.toFixed(1)}s
        </span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-2 text-[11px] text-[var(--text-muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {tr ? "Eşleşme kontrol ediliyor…" : "Checking export link…"}
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
            <select
              value={selectedExportId}
              onChange={e => setSelectedExportId(e.target.value)}
              disabled={saving}
              aria-label={tr ? "Eşleştirilecek yerel dışa aktarım" : "Local export to link"}
              className="min-w-0 flex-1 rounded-md border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-[11px] text-[var(--text-primary)] disabled:opacity-50"
            >
              <option value="">
                {tr ? "Dışa aktarım seçin…" : "Select an export…"}
              </option>
              {linkedExportId && !eligibleExports.some(e => e.id === linkedExportId) && (
                <option value={linkedExportId}>
                  {(linkedExport?.label ?? linkedExportId) +
                    (tr ? " (bağlı)" : " (linked)")}
                </option>
              )}
              {eligibleExports.map(exp => (
                <option key={exp.id} value={exp.id}>
                  {exp.label} ({formatDuration(exp.durationSec)})
                </option>
              ))}
            </select>

            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleLinkClick}
                disabled={saving || !selectedExportId || selectedExportId === linkedExportId}
                className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-40"
              >
                {saving ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                )}
                {tr ? "Bağla" : "Link"}
              </button>

              {linkedExportId && (
                <button
                  type="button"
                  onClick={handleUnlinkClick}
                  disabled={saving}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] text-[var(--text-primary)] hover:bg-white/5 disabled:opacity-40"
                >
                  <Unlink className="h-3 w-3" aria-hidden="true" />
                  {tr ? "Kaldır" : "Unlink"}
                </button>
              )}
            </div>
          </div>

          {eligibleExports.length === 0 && !linkedExportId && (
            <p className="text-[11px] text-[var(--text-muted)]">
              {tr
                ? `Zaman çizelgesi kaydı olan ve ${formatDuration(curve.durationSec)} (±${toleranceSec.toFixed(1)}s) süresine uyan hazır bir dışa aktarım bulunamadı.`
                : `No ready export with timeline metadata matches ${formatDuration(curve.durationSec)} (±${toleranceSec.toFixed(1)}s).`}
            </p>
          )}

          {error && (
            <div className="flex items-start gap-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1.5 text-[11px] text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {linkedExportId && (
            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[var(--text-muted)]">
                <span>
                  {tr ? "Bağlı:" : "Linked:"}{" "}
                  <strong className="font-medium text-[var(--text-primary)]">
                    {linkedExport?.label ?? linkedExportId}
                  </strong>
                </span>
                {!canSeek && linkedSpans.length > 0 && (
                  <span className="text-amber-300">
                    {tr
                      ? "Mevcut kurgu dışa aktarımla farklı; atlama devre dışı."
                      : "Current timeline differs from linked export; seeking disabled."}
                  </span>
                )}
              </div>

              {linkedSpans.length === 0 ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  {tr
                    ? "Bu dışa aktarım için sahne zaman aralığı bulunamadı."
                    : "No timeline spans available for this export."}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      {tr ? "Tutma Düşüşleri" : "Retention Dips"}
                    </div>
                    {dips.length > 0 ? (
                      dips.map(renderItem)
                    ) : (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {tr ? "Belirgin düşüş yok." : "No notable dips."}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      {tr ? "Yeniden İzleme Zirveleri" : "Rewatch Peaks"}
                    </div>
                    {rewatchPeaks.length > 0 ? (
                      rewatchPeaks.map(renderItem)
                    ) : (
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {tr ? "Belirgin zirve yok." : "No notable peaks."}
                      </p>
                    )}
                  </div>
                </div>
              )}

              <p className="text-[10px] text-[var(--text-muted)]">
                {tr
                  ? "Bu anlar izleyici davranışıyla aynı zamana denk geliyor. Nedeni tek başına göstermez."
                  : "Note: Time overlaps are observational only and do not imply causality."}
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}
