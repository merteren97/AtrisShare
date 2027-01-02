import { ExportInsights } from "./ExportInsights.tsx";
import { useCallback, useEffect, useMemo, useState, type MouseEvent } from "react";
import { AlertTriangle, ChevronDown, Loader2, RefreshCw, TrendingDown } from "lucide-react";
import { apiRequest, getChannelAnalytics } from "../lib/api.ts";
import { formatDuration } from "../lib/format.ts";
import type { ChannelVideo, Language, TimelineSegment } from "../lib/types.ts";

export interface RetentionPoint {
  elapsedVideoTimeRatio: number;
  timeSec: number;
  audienceWatchRatio: number;
  relativeRetentionPerformance: number | null;
}

export interface RetentionDropOff {
  fromRatio: number;
  toRatio: number;
  fromSec: number;
  toSec: number;
  deltaRatio: number;
}

export interface RetentionCurveResponse {
  channelId: string;
  videoId: string;
  title: string;
  durationSec: number;
  isShort: boolean;
  views: number;
  avgViewPercentage: number | null;
  avgViewDurationSec: number | null;
  points: RetentionPoint[];
  lowSample: boolean;
  status: "ok" | "empty" | "insufficient_data";
  dropOffs: RetentionDropOff[];
  fetchedAt: string;
  startDate: string;
  endDate: string;
}

export interface RetentionPanelProps {
  project:import("../lib/types.ts").ProjectDetail;
  channelId: string;
  language: Language;
  segments: TimelineSegment[];
  onSeek: (timeSec: number) => void;
}

interface EditSpan {
  id: string;
  label: string;
  editStartSec: number;
  editEndSec: number;
  durationSec: number;
}

const CHART_W = 328;
const CHART_H = 138;
const PAD_L = 38;
const PAD_R = 14;
const PAD_T = 14;
const PAD_B = 24;
const PLOT_W = CHART_W - PAD_L - PAD_R;
const PLOT_H = CHART_H - PAD_T - PAD_B;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function classifyError(err: unknown, tr: boolean): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const code = raw.toLowerCase();
  if (code.includes("oauth_token_expired") || code.includes("oauth_token_refresh_failed") || code.includes("http 401")) {
    return tr
      ? "OAuth oturumu sona erdi. Tutma eğrisini almak için kanalı yeniden bağlayın."
      : "OAuth session expired. Reconnect the channel to load retention data.";
  }
  if (code.includes("missing_analytics_permission") || code.includes("http 403")) {
    return tr
      ? "YouTube Analytics okuma izni eksik. Kanalı Analytics izniyle yeniden bağlayın."
      : "Missing YouTube Analytics permission. Reconnect with Analytics scope.";
  }
  if (code.includes("missing_oauth_token")) {
    return tr
      ? "Bu kanal için aktif OAuth bağlantısı yok."
      : "No active OAuth connection for this channel.";
  }
  if (code.includes("video_not_found") || code.includes("retention_unavailable") || code.includes("http 404")) {
    return tr
      ? "Bu video için tutma verisi bulunamadı veya kanala ait değil."
      : "Retention data is unavailable for this video or it does not belong to this channel.";
  }
  return tr
    ? `Tutma eğrisi alınamadı: ${raw || "bilinmeyen hata"}`
    : `Failed to load retention curve: ${raw || "unknown error"}`;
}

function fmtPct(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

export function RetentionPanel({ project, channelId, language, segments, onSeek }: RetentionPanelProps) {
  const tr = language === "tr";

  const [videos, setVideos] = useState<ChannelVideo[]>([]);
  const [videosLoading, setVideosLoading] = useState(false);
  const [videosError, setVideosError] = useState<string | null>(null);

  const [selectedVideoId, setSelectedVideoId] = useState<string>("");
  const [curve, setCurve] = useState<RetentionCurveResponse | null>(null);
  const [curveLoading, setCurveLoading] = useState(false);
  const [curveError, setCurveError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const [hoverRatio, setHoverRatio] = useState<number | null>(null);

  // Build absolute EDIT timeline spans from included segments in orderIndex order.
  const { spans, totalEditSec } = useMemo(() => {
    const included = segments
      .filter(s => s.included)
      .slice()
      .sort((a, b) => a.orderIndex - b.orderIndex);
    const list: EditSpan[] = [];
    let cursor = 0;
    for (const seg of included) {
      const dur = Math.max(0, seg.endSec - seg.startSec);
      if (dur <= 0) continue;
      list.push({
        id: seg.id,
        label: seg.label,
        editStartSec: cursor,
        editEndSec: cursor + dur,
        durationSec: dur
      });
      cursor += dur;
    }
    return { spans: list, totalEditSec: cursor };
  }, [segments]);

  useEffect(() => {
    let active = true;
    setSelectedVideoId("");
    setCurve(null);
    setCurveError(null);
    if (!channelId) {
      setVideos([]);
      setVideosError(null);
      setVideosLoading(false);
      return;
    }
    setVideosLoading(true);
    setVideosError(null);
    void getChannelAnalytics(channelId)
      .then(result => {
        if (!active) return;
        setVideos(result.videos ?? []);
      })
      .catch(err => {
        if (!active) return;
        setVideos([]);
        setVideosError(classifyError(err, tr));
      })
      .finally(() => {
        if (active) setVideosLoading(false);
      });
    return () => {
      active = false;
    };
  }, [channelId, tr]);

  useEffect(() => {
    let active = true;
    if (!channelId || !selectedVideoId) {
      setCurve(null);
      setCurveError(null);
      setCurveLoading(false);
      return;
    }
    setCurveLoading(true);
    setCurveError(null);
    setCurve(null);
    void apiRequest<RetentionCurveResponse>(
      `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/retention/${encodeURIComponent(selectedVideoId)}`
    )
      .then(result => {
        if (!active) return;
        setCurve(result);
      })
      .catch(err => {
        if (!active) return;
        setCurve(null);
        setCurveError(classifyError(err, tr));
      })
      .finally(() => {
        if (active) setCurveLoading(false);
      });
    return () => {
      active = false;
    };
  }, [channelId, selectedVideoId, reloadNonce, tr]);

  const seekByRatio = useCallback(
    (ratio: number) => {
      if (totalEditSec <= 0) return;
      const editSec = clamp01(ratio) * totalEditSec;
      onSeek(Math.round(editSec * 100) / 100);
    },
    [totalEditSec, onSeek]
  );

  const selectedVideo = useMemo(
    () => videos.find(v => v.youtubeVideoId === selectedVideoId) ?? null,
    [videos, selectedVideoId]
  );

  const maxY = useMemo(() => {
    if (!curve || curve.points.length === 0) return 1;
    const peak = curve.points.reduce((m, p) => Math.max(m, p.audienceWatchRatio), 1);
    return peak > 1 ? Math.ceil(peak * 10) / 10 : 1;
  }, [curve]);

  const xFor = useCallback((ratio: number) => PAD_L + clamp01(ratio) * PLOT_W, []);
  const yFor = useCallback((watchRatio: number) => PAD_T + PLOT_H - Math.min(maxY, Math.max(0, watchRatio)) / maxY * PLOT_H, [maxY]);

  const watchPath = useMemo(() => {
    if (!curve || curve.points.length === 0) return "";
    return curve.points
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(p.elapsedVideoTimeRatio).toFixed(1)},${yFor(p.audienceWatchRatio).toFixed(1)}`)
      .join(" ");
  }, [curve, xFor, yFor]);

  const areaPath = useMemo(() => {
    if (!curve || curve.points.length === 0 || !watchPath) return "";
    const first = curve.points[0]!;
    const last = curve.points[curve.points.length - 1]!;
    const baseline = (PAD_T + PLOT_H).toFixed(1);
    return `${watchPath} L${xFor(last.elapsedVideoTimeRatio).toFixed(1)},${baseline} L${xFor(first.elapsedVideoTimeRatio).toFixed(1)},${baseline} Z`;
  }, [curve, watchPath, xFor]);

  const relativePath = useMemo(() => {
    if (!curve) return "";
    const withRel = curve.points.filter(
      (p): p is RetentionPoint & { relativeRetentionPerformance: number } =>
        p.relativeRetentionPerformance !== null && Number.isFinite(p.relativeRetentionPerformance)
    );
    if (withRel.length < 2) return "";
    return withRel
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${xFor(p.elapsedVideoTimeRatio).toFixed(1)},${yFor(p.relativeRetentionPerformance).toFixed(1)}`)
      .join(" ");
  }, [curve, xFor, yFor]);

  const hoverPoint = useMemo(() => {
    if (hoverRatio === null || !curve || curve.points.length === 0) return null;
    let best = curve.points[0]!;
    let bestDist = Math.abs(best.elapsedVideoTimeRatio - hoverRatio);
    for (let i = 1; i < curve.points.length; i += 1) {
      const candidate = curve.points[i]!;
      const dist = Math.abs(candidate.elapsedVideoTimeRatio - hoverRatio);
      if (dist < bestDist) {
        best = candidate;
        bestDist = dist;
      }
    }
    return best;
  }, [hoverRatio, curve]);

  const durationDeltaPct = useMemo(() => {
    if (!curve || curve.durationSec <= 0 || totalEditSec <= 0) return null;
    const denom = Math.max(curve.durationSec, totalEditSec);
    return Math.round((Math.abs(curve.durationSec - totalEditSec) / denom) * 100);
  }, [curve, totalEditSec]);

  const handleSvgPointer = (e: MouseEvent<SVGSVGElement>, commit: boolean) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * CHART_W;
    const ratio = clamp01((svgX - PAD_L) / PLOT_W);
    setHoverRatio(ratio);
    if (commit) {
      seekByRatio(ratio);
    }
  };

  const summaryBadge = curve
    ? curve.status === "empty"
      ? (tr ? "Veri yok" : "No data")
      : curve.lowSample
        ? (tr ? "Düşük örneklem" : "Low sample")
        : `${curve.points.length} ${tr ? "nokta" : "pts"}`
    : selectedVideo
      ? formatDuration(selectedVideo.durationSec)
      : (tr ? "Karşılaştır" : "Compare");

  return (
    <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[11px] text-[var(--text-secondary)]">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-[var(--text-primary)]">
        <TrendingDown className="size-4 shrink-0 text-[var(--accent)]" />
        <span className="truncate">{tr ? "Tutma eğrisi karşılaştırması" : "Retention curve comparison"}</span>
        <span className="ml-auto shrink-0 rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] tabular-nums text-[var(--text-secondary)]">
          {summaryBadge}
        </span>
        <ChevronDown className="size-3.5 shrink-0 transition-transform group-open:rotate-180" />
      </summary>

      <div className="mt-2.5 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <label htmlFor="retention-video-select" className="sr-only">
            {tr ? "Karşılaştırılacak YouTube videosu" : "Comparison YouTube video"}
          </label>
          <select
            id="retention-video-select"
            value={selectedVideoId}
            disabled={videosLoading || videos.length === 0}
            onChange={e => setSelectedVideoId(e.target.value)}
            className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none disabled:opacity-60"
          >
            <option value="">
              {videosLoading
                ? (tr ? "Videolar yükleniyor..." : "Loading videos...")
                : videos.length === 0
                  ? (tr ? "Senkronize edilmiş video yok" : "No synced videos")
                  : (tr ? "Karşılaştırmak için video seçin..." : "Select a video to compare...")}
            </option>
            {videos.map(video => {
              const kind = video.isShort ? "Short" : (tr ? "Uzun" : "Long");
              const ret = video.avgViewPercentage != null ? ` • %${Math.round(video.avgViewPercentage)}` : "";
              return (
                <option key={video.youtubeVideoId} value={video.youtubeVideoId}>
                  {`${video.title} (${kind}, ${formatDuration(video.durationSec)}${ret})`}
                </option>
              );
            })}
          </select>
          {selectedVideoId && (
            <button
              type="button"
              onClick={() => setReloadNonce(n => n + 1)}
              disabled={curveLoading}
              title={tr ? "Yenile" : "Refresh"}
              aria-label={tr ? "Tutma eğrisini yenile" : "Refresh retention curve"}
              className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${curveLoading ? "animate-spin" : ""}`} />
            </button>
          )}
        </div>

        {videosError && (
          <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-200">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <span>{videosError}</span>
          </div>
        )}

        {!selectedVideoId && !videosError && videos.length > 0 && (
          <p className="text-[10px] text-[var(--text-secondary)]">
            {tr
              ? "Gerçek izleyici tutma eğrisini zaman çizelgesiyle karşılaştırmak için listeden bir video seçin."
              : "Pick a synced video above to overlay its real audience retention curve against your edit timeline."}
          </p>
        )}

        {curveLoading && (
          <div className="flex items-center justify-center gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] py-5 text-[11px]">
            <Loader2 className="size-4 animate-spin text-[var(--accent)]" />
            <span>{tr ? "Tutma eğrisi getiriliyor..." : "Fetching retention curve..."}</span>
          </div>
        )}

        {curveError && !curveLoading && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-200">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
            <div className="min-w-0 flex-1 space-y-1">
              <p>{curveError}</p>
              <button
                type="button"
                onClick={() => setReloadNonce(n => n + 1)}
                className="font-semibold text-[var(--accent)] underline-offset-2 hover:underline"
              >
                {tr ? "Tekrar dene" : "Retry"}
              </button>
            </div>
          </div>
        )}

        {curve && !curveLoading && !curveError && (
          <div className="space-y-2">
            {/* Alignment disclosure */}
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[10px] leading-relaxed">
              <span className="font-semibold text-[var(--text-primary)]">
                {tr ? "Oransal eşleme · " : "Approximate alignment: "}
              </span>
              {totalEditSec > 0 ? (
                tr
                  ? `Eğriye tıklayarak kurguda aynı yüzdeye git.`
                  : `YouTube elapsed ratio (0–100%) is scaled onto your edit duration (${formatDuration(totalEditSec)}); clicking seeks the edit timeline directly.`
              ) : (
                tr
                  ? "Zaman çizelgesinde dahil edilen segment yok; grafik yalnızca inceleme içindir."
                  : "No included timeline segments yet; chart is view-only until segments are added."
              )}
              {durationDeltaPct !== null && durationDeltaPct > 15 && (
                <span className="ml-1 font-medium text-amber-400">
                  {tr
                    ? ` YouTube ${formatDuration(curve.durationSec)} · Kurgu ${formatDuration(totalEditSec)}`
                    : `(Duration diff ~${durationDeltaPct}%: ref ${formatDuration(curve.durationSec)} vs edit ${formatDuration(totalEditSec)})`}
                </span>
              )}
            </div>

            {curve.lowSample && (
              <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[10px] text-amber-200">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  {tr
                    ? `Düşük örneklem (${curve.views.toLocaleString("tr-TR")} izlenme, ${curve.points.length} nokta). Eğri erken ve gürültülü olabilir.`
                    : `Small sample (${curve.views.toLocaleString("en-US")} views, ${curve.points.length} points). Curve may be noisy.`}
                </span>
              </div>
            )}

            {curve.points.length === 0 ? (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-center text-[11px]">
                {tr
                  ? "YouTube Analytics bu video için henüz tutma eğrisi noktası döndürmedi."
                  : "YouTube Analytics returned no retention points for this video yet."}
              </div>
            ) : (
              <>
                <div className="relative overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1">
                  <svg
                    viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                    role="img"
                    aria-label={tr ? "YouTube izleyici tutma eğrisi" : "YouTube audience retention curve"}
                    onMouseMove={e => handleSvgPointer(e, false)}
                    onMouseLeave={() => setHoverRatio(null)}
                    onClick={e => handleSvgPointer(e, true)}
                    className={`block h-auto w-full select-none ${totalEditSec > 0 ? "cursor-crosshair" : "cursor-default"}`}
                  >
                    {/* Subtle edit segment bands */}
                    {totalEditSec > 0 && spans.map((span, idx) => {
                      const sx = xFor(span.editStartSec / totalEditSec);
                      const sw = Math.max(0, xFor(span.editEndSec / totalEditSec) - sx);
                      return (
                        <g key={span.id}>
                          {idx % 2 === 1 && (
                            <rect
                              x={sx}
                              y={PAD_T}
                              width={sw}
                              height={PLOT_H}
                              fill="currentColor"
                              opacity="0.04"
                            />
                          )}
                          {idx > 0 && (
                            <line
                              x1={sx}
                              y1={PAD_T}
                              x2={sx}
                              y2={PAD_T + PLOT_H}
                              stroke="currentColor"
                              strokeOpacity="0.12"
                              strokeDasharray="2 3"
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Horizontal gridlines */}
                    {[0, 0.5, 1].map(tick => {
                      const val = tick * maxY;
                      const y = yFor(val);
                      return (
                        <g key={tick}>
                          <line
                            x1={PAD_L}
                            y1={y}
                            x2={PAD_L + PLOT_W}
                            y2={y}
                            stroke="currentColor"
                            strokeOpacity="0.12"
                          />
                          <text
                            x={PAD_L - 6}
                            y={y + 3}
                            textAnchor="end"
                            fontSize="9"
                            fill="currentColor"
                            opacity="0.65"
                          >
                            {Math.round(val * 100)}%
                          </text>
                        </g>
                      );
                    })}

                    {/* X axis labels (edit timeline seconds when available) */}
                    {[0, 0.25, 0.5, 0.75, 1].map(ratio => (
                      <text
                        key={ratio}
                        x={xFor(ratio)}
                        y={CHART_H - 6}
                        textAnchor={ratio === 0 ? "start" : ratio === 1 ? "end" : "middle"}
                        fontSize="9"
                        fill="currentColor"
                        opacity="0.65"
                      >
                        {totalEditSec > 0
                          ? formatDuration(ratio * totalEditSec)
                          : `${Math.round(ratio * 100)}%`}
                      </text>
                    ))}

                    {/* Relative retention baseline */}
                    {relativePath && (
                      <path
                        d={relativePath}
                        fill="none"
                        stroke="#94a3b8"
                        strokeWidth="1.25"
                        strokeDasharray="4 3"
                        opacity="0.8"
                      />
                    )}

                    {/* Audience watch ratio fill + line */}
                    {areaPath && (
                      <path d={areaPath} fill="var(--accent)" opacity="0.14" />
                    )}
                    <path
                      d={watchPath}
                      fill="none"
                      stroke="var(--accent)"
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />

                    {/* Drop-off markers */}
                    {curve.dropOffs.map((d, i) => {
                      const pt = curve.points.find(p => Math.abs(p.elapsedVideoTimeRatio - d.toRatio) < 0.001);
                      if (!pt) return null;
                      return (
                        <circle
                          key={`${d.toRatio}-${i}`}
                          cx={xFor(pt.elapsedVideoTimeRatio)}
                          cy={yFor(pt.audienceWatchRatio)}
                          r="3.2"
                          fill="#f43f5e"
                          stroke="#0f172a"
                          strokeWidth="1"
                        />
                      );
                    })}

                    {/* Hover crosshair */}
                    {hoverPoint && (
                      <g>
                        <line
                          x1={xFor(hoverPoint.elapsedVideoTimeRatio)}
                          y1={PAD_T}
                          x2={xFor(hoverPoint.elapsedVideoTimeRatio)}
                          y2={PAD_T + PLOT_H}
                          stroke="var(--accent)"
                          strokeWidth="1"
                          strokeOpacity="0.6"
                        />
                        <circle
                          cx={xFor(hoverPoint.elapsedVideoTimeRatio)}
                          cy={yFor(hoverPoint.audienceWatchRatio)}
                          r="4"
                          fill="var(--accent)"
                          stroke="#fff"
                          strokeWidth="1.2"
                        />
                      </g>
                    )}
                  </svg>

                  {hoverPoint && (
                    <div className="pointer-events-none flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-2 py-1 text-[10px] tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {fmtPct(hoverPoint.audienceWatchRatio)} {tr ? "izlenme" : "retention"}
                      </span>
                      <span>
                        {tr ? "Ref" : "Ref"}: {formatDuration(hoverPoint.timeSec)} ({Math.round(hoverPoint.elapsedVideoTimeRatio * 100)}%)
                      </span>
                      {totalEditSec > 0 && (
                        <span className="text-[var(--accent)]">
                          {tr ? "Kurgu" : "Edit"}: {formatDuration(hoverPoint.elapsedVideoTimeRatio * totalEditSec)}
                        </span>
                      )}
                      {hoverPoint.relativeRetentionPerformance !== null && (
                        <span className="text-slate-400">
                          {tr ? "Göreli" : "Rel"}: {fmtPct(hoverPoint.relativeRetentionPerformance)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Legend + quick jump drop-offs */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10px]">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <span className="inline-block h-0.5 w-3 rounded bg-[var(--accent)]" />
                      {tr ? "İzleyici tutma" : "Watch ratio"}
                    </span>
                    {relativePath && (
                      <span className="flex items-center gap-1 text-slate-400">
                        <span className="inline-block h-0.5 w-3 border-t border-dashed border-slate-400" />
                        {tr ? "Göreli performans" : "Relative"}
                      </span>
                    )}
                  </div>
                  <span className="tabular-nums opacity-75">
                    {curve.startDate} → {curve.endDate}
                  </span>
                </div>

                <ExportInsights key={project.id+":"+curve.videoId} project={project} language={language} segments={segments} curve={curve} onSeek={onSeek}/>
                {curve.dropOffs.length > 0 && totalEditSec > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-medium">
                      {tr ? "En büyük düşüşler" : "Steepest drops:"}
                    </span>
                    {curve.dropOffs.map((drop, idx) => {
                      const editTarget = Math.round(clamp01(drop.toRatio) * totalEditSec * 100) / 100;
                      return (
                        <button
                          key={`${drop.fromRatio}-${drop.toRatio}-${idx}`}
                          type="button"
                          onClick={() => onSeek(editTarget)}
                          className="rounded-md border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-rose-200 hover:bg-rose-500/20"
                        >
                          {formatDuration(editTarget)} ({Math.round(drop.deltaRatio * 100)}%)
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </details>
  );
}
