import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  Clock,
  Eye,
  Film,
  Flame,
  Gauge,
  Hash,
  Heart,
  Loader2,
  Pencil,
  RefreshCw,
  Scissors,
  Sparkles,
  TrendingUp,
  Video
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import { getChannelAnalytics, syncChannelAnalytics } from "../lib/api.ts";
import { formatCount, formatDuration, formatRelativeDate } from "../lib/format.ts";
import type {
  ChannelAnalyticsResponse,
  ChannelStrategyProfile,
  ChannelVideo,
  Language,
  LiveYouTubeVideoDetail,
  YouTubeChannel
} from "../lib/types.ts";
import { ChannelVideoEditorModal } from "./ChannelVideoEditorModal.tsx";

interface ChannelAnalyticsViewProps {
  dict: Dictionary;
  language: Language;
  channel: YouTubeChannel | null;
  syncJobActive: boolean;
  onSyncStarted: () => void;
  onStartShortWithStrategy: (strategy: ChannelStrategyProfile) => void;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
}

type VideoFilter = "all" | "shorts" | "longform" | "unlisted_private";
type VideoSort = "views" | "retention" | "date";

function computeEngagementPct(video: ChannelVideo): number {
  if (!video.views || video.views <= 0) return 0;
  return ((video.likes + video.comments + video.shares) / video.views) * 100;
}

export function ChannelAnalyticsView({
  dict,
  language,
  channel,
  syncJobActive,
  onSyncStarted,
  onStartShortWithStrategy,
  onNotify
}: ChannelAnalyticsViewProps) {
  const [data, setData] = useState<ChannelAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncRequesting, setSyncRequesting] = useState(false);
  const [videoFilter, setVideoFilter] = useState<VideoFilter>("all");
  const [videoSort, setVideoSort] = useState<VideoSort>("views");
  const [editingVideo, setEditingVideo] = useState<ChannelVideo | null>(null);
  const prevSyncActiveRef = useRef(false);

  const loadAnalytics = useCallback(async () => {
    if (!channel?.id) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      const res = await getChannelAnalytics(channel.id);
      setData(res);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setLoading(false);
    }
  }, [channel?.id, dict.errors.generic, onNotify]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    const wasActive = prevSyncActiveRef.current;
    prevSyncActiveRef.current = syncJobActive;
    if (wasActive && !syncJobActive && channel?.id) {
      void loadAnalytics();
      onNotify("success", dict.analytics.syncComplete);
    }
  }, [syncJobActive, channel?.id, dict.analytics.syncComplete, loadAnalytics, onNotify]);

  const handleSync = async () => {
    if (!channel?.id || syncRequesting || syncJobActive) return;
    setSyncRequesting(true);
    try {
      await syncChannelAnalytics(channel.id);
      onSyncStarted();
      onNotify("info", dict.analytics.syncQueued);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setSyncRequesting(false);
    }
  };

  const isLocalOnly = !channel || Boolean(channel.isLocal) || channel.status !== "connected";
  const isSyncing = syncRequesting || syncJobActive;

  const filteredVideos = useMemo(() => {
    const list = data?.videos ?? [];
    const byType = list.filter((v) => {
      if (videoFilter === "shorts") return v.isShort;
      if (videoFilter === "longform") return !v.isShort;
      if (videoFilter === "unlisted_private") {
        return (
          v.privacyStatus === "unlisted" ||
          v.privacyStatus === "private" ||
          v.privacyStatus === "scheduled"
        );
      }
      return true;
    });
    return [...byType].sort((a, b) => {
      if (videoSort === "retention") {
        return (b.avgViewPercentage ?? -1) - (a.avgViewPercentage ?? -1);
      }
      if (videoSort === "date") {
        const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
        const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
        return tb - ta;
      }
      return b.views - a.views;
    });
  }, [data?.videos, videoFilter, videoSort]);

  const topViewsThreshold = useMemo(() => {
    const list = data?.videos ?? [];
    if (list.length < 3) return Infinity;
    const sorted = [...list].map((v) => v.views).sort((a, b) => b - a);
    return sorted[Math.max(0, Math.floor(sorted.length * 0.25) - 1)] ?? Infinity;
  }, [data?.videos]);

  const handleVideoSaved = useCallback((updated: LiveYouTubeVideoDetail) => {
    setData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        videos: prev.videos.map((v) =>
          v.youtubeVideoId === updated.youtubeVideoId
            ? {
                ...v,
                title: updated.title,
                privacyStatus: updated.privacyStatus,
                publishAt: updated.publishAt,
                thumbnailUrl: updated.thumbnailUrl ?? v.thumbnailUrl
              }
            : v
        )
      };
    });
  }, []);

  if (!channel) {
    return (
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-8 sm:px-6 md:px-8">
          <div className="studio-island flex flex-col items-center justify-center px-6 py-16 text-center">
            <BarChart3 className="h-9 w-9 text-[var(--text-muted)]/70" />
            <h3 className="mt-3 text-[15.5px] font-semibold text-[var(--text-primary)]">
              {dict.analytics.title}
            </h3>
            <p className="mt-1 max-w-md text-[12.5px] text-[var(--text-secondary)]">
              {dict.analytics.localChannelNotice}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const summary = data?.summary;
  const strategy = data?.strategy;

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-5 sm:px-6 md:px-8">
        {/* Header Island */}
        <section className="studio-island flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_0_20px_-6px_rgba(244,63,94,0.45)]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[15.5px] font-semibold text-[var(--text-primary)]">
                {dict.analytics.title}
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                {dict.analytics.subtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <span className="flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
              <Clock className="h-3.5 w-3.5" />
              {summary?.lastSyncedAt
                ? `${dict.analytics.lastSynced}: ${formatRelativeDate(summary.lastSyncedAt, language)}`
                : dict.analytics.neverSynced}
            </span>
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void handleSync()}
              className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold disabled:opacity-60"
            >
              {isSyncing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4" />
              )}
              {isSyncing ? dict.analytics.syncing : dict.analytics.syncButton}
            </button>
          </div>
        </section>

        {isLocalOnly && (data?.videos.length ?? 0) === 0 && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-700 dark:text-amber-300">
            {dict.analytics.localChannelNotice}
          </div>
        )}

        {loading && !data ? (
          <div className="studio-island flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
          </div>
        ) : (
          <>
            {/* 4 KPI Islands */}
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="studio-island p-4">
                <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span>{dict.analytics.kpiTotalViews}</span>
                  <Eye className="h-4 w-4 text-[var(--accent)]" />
                </div>
                <div className="mt-2 text-[24px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                  {formatCount(summary?.totalViews ?? 0, language)}
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-[var(--text-muted)]">
                  {summary?.totalVideos ?? 0} {dict.hub.videos.toLowerCase()} ·{" "}
                  {summary?.shortsCount ?? 0} {dict.analytics.kpiShortsShort}
                </div>
              </div>

              <div className="studio-island p-4">
                <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span>{dict.analytics.kpiAvgRetention}</span>
                  <TrendingUp className="h-4 w-4 text-emerald-500" />
                </div>
                <div className="mt-2 text-[24px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                  {summary?.avgRetentionPct !== null && summary?.avgRetentionPct !== undefined
                    ? `${summary.avgRetentionPct.toFixed(1)}%`
                    : "—"}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {strategy?.shortsAvgRetentionPct !== null &&
                  strategy?.shortsAvgRetentionPct !== undefined
                    ? `${dict.analytics.kpiShortsShort}: ${strategy.shortsAvgRetentionPct.toFixed(1)}%`
                    : dict.analytics.badgeShort}
                </div>
              </div>

              <div className="studio-island p-4">
                <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span>{dict.analytics.kpiAvgEngagement}</span>
                  <Heart className="h-4 w-4 text-rose-500" />
                </div>
                <div className="mt-2 text-[24px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                  {summary?.avgEngagementPct !== null && summary?.avgEngagementPct !== undefined
                    ? `${summary.avgEngagementPct.toFixed(1)}%`
                    : "—"}
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {dict.analytics.engagementLabel}
                </div>
              </div>

              <div className="studio-island p-4">
                <div className="flex items-center justify-between text-[11.5px] font-medium text-[var(--text-muted)]">
                  <span>{dict.analytics.kpiShortsVsLong}</span>
                  <Film className="h-4 w-4 text-amber-500" />
                </div>
                <div className="mt-2 flex items-baseline gap-2 tabular-nums">
                  <span className="text-[20px] font-bold text-[var(--text-primary)]">
                    {formatCount(strategy?.shortsAvgViews ?? 0, language)}
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--accent)]">
                    {dict.analytics.kpiShortsShort}
                  </span>
                  <span className="text-[var(--text-muted)]">/</span>
                  <span className="text-[20px] font-bold text-[var(--text-primary)]">
                    {formatCount(strategy?.longformAvgViews ?? 0, language)}
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                    {dict.analytics.kpiLongShort}
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                  {summary?.shortsCount ?? 0} Shorts · {summary?.longformCount ?? 0} Video
                </div>
              </div>
            </section>

            {/* Dynamic AI Shorts Strategy Card */}
            {strategy && (
              <section className="studio-island relative overflow-hidden border-[var(--accent)]/30 p-5">
                <div className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-[var(--accent)]/10 blur-3xl" />

                <div className="relative flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Sparkles className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                          {dict.analytics.strategyTitle}
                        </h3>
                        <span className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                          {dict.analytics.strategyBadge}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
                        {dict.analytics.subtitle}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onStartShortWithStrategy(strategy)}
                    className="btn-crimson flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                  >
                    <Scissors className="h-4 w-4" />
                    {dict.analytics.startShortCta}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>

                {/* Optimal Metrics + Keywords */}
                <div className="relative mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {dict.analytics.optimalDuration}
                    </div>
                    <div className="mt-1.5 text-[24px] font-bold tabular-nums text-[var(--text-primary)]">
                      {strategy.optimalShortDurationSec} {dict.analytics.secUnit}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <Gauge className="h-3.5 w-3.5 text-emerald-500" />
                      {dict.analytics.recommendedPace}
                    </div>
                    <div className="mt-1.5 text-[22px] font-bold text-[var(--text-primary)]">
                      {dict.pace[strategy.recommendedPacing]}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      <Hash className="h-3.5 w-3.5 text-amber-500" />
                      {dict.analytics.topKeywords}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {strategy.topKeywords.length > 0 ? (
                        strategy.topKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-primary)]"
                          >
                            #{kw}
                          </span>
                        ))
                      ) : (
                        <span className="text-[11.5px] text-[var(--text-muted)]">
                          {dict.analytics.noKeywords}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Insights + Top Clip Candidates */}
                {(strategy.insights.length > 0 || strategy.topClipCandidates.length > 0) && (
                  <div className="relative mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {strategy.insights.length > 0 && (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5">
                        <h4 className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                          {dict.analytics.insightsTitle}
                        </h4>
                        <ul className="space-y-1.5">
                          {strategy.insights.map((ins, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-[12.5px] text-[var(--text-secondary)]"
                            >
                              <Flame className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
                              <span>{language === "tr" ? ins.tr : ins.en}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5">
                      <h4 className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                        {dict.analytics.clipCandidatesTitle}
                      </h4>
                      {strategy.topClipCandidates.length === 0 ? (
                        <p className="text-[12px] text-[var(--text-muted)]">
                          {dict.analytics.clipCandidatesEmpty}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {strategy.topClipCandidates.slice(0, 4).map((cand) => (
                            <div
                              key={cand.id}
                              className="flex items-center gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 p-1.5"
                            >
                              <div className="poster-fallback relative h-10 w-16 shrink-0 overflow-hidden rounded-md">
                                {cand.thumbnailUrl ? (
                                  <img
                                    src={cand.thumbnailUrl}
                                    alt={cand.title}
                                    className="h-full w-full object-cover"
                                    loading="lazy"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center">
                                    <Video className="h-4 w-4 text-white/40" />
                                  </div>
                                )}
                                <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 font-mono text-[9px] font-semibold text-white">
                                  {formatDuration(cand.durationSec)}
                                </span>
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                  {cand.title}
                                </p>
                                <p className="text-[10.5px] tabular-nums text-[var(--text-muted)]">
                                  {formatCount(cand.views, language)} {dict.analytics.viewsLabel}
                                  {cand.avgViewPercentage !== null
                                    ? ` · ${cand.avgViewPercentage.toFixed(1)}% ${dict.analytics.retentionLabel}`
                                    : ""}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Published Videos & Shorts List */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {dict.analytics.videosTitle}{" "}
                  <span className="ml-1 text-[12px] font-normal tabular-nums text-[var(--text-muted)]">
                    ({filteredVideos.length})
                  </span>
                </h3>

                <div className="flex flex-wrap items-center gap-2">
                  {/* Type Filter */}
                  <div className="flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
                    {(
                      [
                        ["all", dict.analytics.filterAll],
                        ["shorts", dict.analytics.filterShorts],
                        ["longform", dict.analytics.filterLongform],
                        ["unlisted_private", dict.analytics.filterUnlistedPrivate]
                      ] as const
                    ).map(([id, label]) => {
                      const active = videoFilter === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setVideoFilter(id)}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-transparent"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Sort Selector */}
                  <select
                    value={videoSort}
                    onChange={(e) => setVideoSort(e.target.value as VideoSort)}
                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[11.5px] font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="views">{dict.analytics.sortViews}</option>
                    <option value="retention">{dict.analytics.sortRetention}</option>
                    <option value="date">{dict.analytics.sortDate}</option>
                  </select>
                </div>
              </div>

              {filteredVideos.length === 0 ? (
                <div className="studio-island flex flex-col items-center justify-center px-6 py-14 text-center">
                  <Film className="h-8 w-8 text-[var(--text-muted)]/70" />
                  <h4 className="mt-3 text-[14.5px] font-semibold text-[var(--text-primary)]">
                    {dict.analytics.emptyTitle}
                  </h4>
                  <p className="mt-1 max-w-md text-[12px] text-[var(--text-secondary)]">
                    {dict.analytics.emptyDesc}
                  </p>
                </div>
              ) : (
                <div className="drafts-grid">
                  {filteredVideos.map((video, idx) => {
                    const eng = computeEngagementPct(video);
                    const highRetention = (video.avgViewPercentage ?? 0) >= 65;
                    const topPerformer = video.views >= topViewsThreshold && video.views > 0;
                    return (
                      <motion.article
                        key={video.id}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.16, delay: Math.min(idx * 0.02, 0.16) }}
                        className="studio-island flex flex-col overflow-hidden"
                      >
                        <div className="poster-fallback relative aspect-video w-full overflow-hidden border-b border-[var(--border-subtle)]">
                          {video.thumbnailUrl ? (
                            <img
                              src={video.thumbnailUrl}
                              alt={video.title}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Video className="h-8 w-8 text-white/25" />
                            </div>
                          )}

                          <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1">
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md ${
                                video.isShort
                                  ? "border-[var(--accent)]/40 bg-[var(--accent)]/85 text-white"
                                  : "border-white/15 bg-black/65 text-white"
                              }`}
                            >
                              {video.isShort ? dict.analytics.badgeShort : dict.analytics.badgeLongform}
                            </span>
                            {video.privacyStatus === "unlisted" && (
                              <span className="rounded-md border border-amber-400/40 bg-amber-500/90 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                                {dict.analytics.privacyUnlisted}
                              </span>
                            )}
                            {video.privacyStatus === "private" && (
                              <span className="rounded-md border border-zinc-400/40 bg-zinc-700/90 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                                {dict.analytics.privacyPrivate}
                              </span>
                            )}
                            {video.privacyStatus === "scheduled" && (
                              <span className="rounded-md border border-sky-400/40 bg-sky-600/90 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                                {dict.analytics.privacyScheduled}
                              </span>
                            )}
                            {topPerformer && (
                              <span className="rounded-md border border-amber-400/40 bg-amber-500/85 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                                {dict.analytics.badgeTopPerformer}
                              </span>
                            )}
                            {highRetention && (
                              <span className="rounded-md border border-emerald-400/40 bg-emerald-600/85 px-2 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                                {dict.analytics.badgeHighRetention}
                              </span>
                            )}
                          </div>

                          <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-white backdrop-blur-md">
                            {formatDuration(video.durationSec)}
                          </span>
                        </div>

                        <div className="flex flex-1 flex-col justify-between p-3.5">
                          <div>
                            <h4 className="line-clamp-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                              {video.title}
                            </h4>
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <p className="text-[11px] text-[var(--text-muted)]">
                                {video.publishedAt
                                  ? formatRelativeDate(video.publishedAt, language)
                                  : "—"}
                              </p>
                              {!channel.isLocal && (
                                <button
                                  type="button"
                                  onClick={() => setEditingVideo(video)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                >
                                  <Pencil className="h-3 w-3" />
                                  {dict.analytics.editVideoButton}
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border-subtle)] pt-2.5 text-center tabular-nums">
                            <div>
                              <div className="text-[12.5px] font-bold text-[var(--text-primary)]">
                                {formatCount(video.views, language)}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {dict.analytics.viewsLabel}
                              </div>
                            </div>
                            <div>
                              <div className="text-[12.5px] font-bold text-[var(--text-primary)]">
                                {video.avgViewPercentage !== null
                                  ? `${video.avgViewPercentage.toFixed(0)}%`
                                  : "—"}
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {dict.analytics.retentionLabel}
                              </div>
                            </div>
                            <div>
                              <div className="text-[12.5px] font-bold text-[var(--text-primary)]">
                                {eng.toFixed(1)}%
                              </div>
                              <div className="text-[10px] text-[var(--text-muted)]">
                                {dict.analytics.engagementLabel}
                              </div>
                            </div>
                          </div>
                        </div>
                      </motion.article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      <ChannelVideoEditorModal
        open={Boolean(editingVideo)}
        channel={channel}
        video={editingVideo}
        dict={dict}
        language={language}
        onClose={() => setEditingVideo(null)}
        onSaved={handleVideoSaved}
        onNotify={onNotify}
      />
    </div>
  );
}
