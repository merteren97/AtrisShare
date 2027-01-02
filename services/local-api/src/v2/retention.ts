import type { V2ChannelVideo } from "./types.js";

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

export type RetentionStatus = "ok" | "empty" | "insufficient_data";

export interface YouTubeRetentionCurve {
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
  status: RetentionStatus;
  dropOffs: RetentionDropOff[];
  fetchedAt: string;
  startDate: string;
  endDate: string;
}

export interface RawYouTubeAnalyticsReport {
  columnHeaders?: Array<{ name?: string; columnType?: string; dataType?: string }>;
  rows?: Array<Array<string | number | null | undefined>>;
}

const MIN_RETENTION_DATE = "2005-02-14";
const LOW_SAMPLE_VIEWS_THRESHOLD = 100;
const LOW_SAMPLE_POINTS_THRESHOLD = 5;
const INSUFFICIENT_POINTS_THRESHOLD = 3;
const DROP_OFF_THRESHOLD = -0.02;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function resolveRetentionDateRange(
  publishedAt: string | null | undefined,
  nowMs: number = Date.now()
): { startDate: string; endDate: string } {
  const endDate = toIsoDate(nowMs);
  const fallbackStartMs = nowMs - 365 * 86_400_000;

  let startDate = toIsoDate(fallbackStartMs);
  if (publishedAt) {
    const parsed = Date.parse(publishedAt);
    if (Number.isFinite(parsed) && parsed <= nowMs) {
      const candidate = toIsoDate(parsed);
      startDate = candidate < MIN_RETENTION_DATE ? MIN_RETENTION_DATE : candidate;
    }
  }

  if (startDate > endDate) {
    startDate = endDate;
  }
  return { startDate, endDate };
}

export function buildRetentionReportUrl(
  videoId: string,
  startDate: string,
  endDate: string
): string {
  const params = new URLSearchParams({
    ids: "channel==MINE",
    startDate,
    endDate,
    metrics: "audienceWatchRatio,relativeRetentionPerformance",
    dimensions: "elapsedVideoTimeRatio",
    filters: `video==${videoId}`,
    sort: "elapsedVideoTimeRatio"
  });
  return `https://youtubeanalytics.googleapis.com/v2/reports?${params.toString()}`;
}

export function detectRetentionDropOffs(points: RetentionPoint[], limit = 3): RetentionDropOff[] {
  const drops: RetentionDropOff[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    if (!prev || !curr) continue;
    const delta = round4(curr.audienceWatchRatio - prev.audienceWatchRatio);
    if (delta <= DROP_OFF_THRESHOLD) {
      drops.push({
        fromRatio: prev.elapsedVideoTimeRatio,
        toRatio: curr.elapsedVideoTimeRatio,
        fromSec: prev.timeSec,
        toSec: curr.timeSec,
        deltaRatio: delta
      });
    }
  }
  return drops
    .sort((a, b) => a.deltaRatio - b.deltaRatio)
    .slice(0, Math.max(0, limit));
}

export function parseRetentionReport(
  report: RawYouTubeAnalyticsReport,
  meta: {
    channelId: string;
    video: Pick<
      V2ChannelVideo,
      "youtubeVideoId" | "title" | "durationSec" | "isShort" | "views" | "avgViewPercentage" | "avgViewDurationSec"
    >;
    startDate: string;
    endDate: string;
    fetchedAt?: string;
  }
): YouTubeRetentionCurve {
  const headers = (report.columnHeaders ?? []).map(h => h.name ?? "");
  const elapsedIdx = headers.indexOf("elapsedVideoTimeRatio");
  const watchIdx = headers.indexOf("audienceWatchRatio");
  const relativeIdx = headers.indexOf("relativeRetentionPerformance");

  const durationSec = Math.max(0, Number.isFinite(meta.video.durationSec) ? meta.video.durationSec : 0);
  const points: RetentionPoint[] = [];

  if (elapsedIdx >= 0 && watchIdx >= 0 && Array.isArray(report.rows)) {
    for (const row of report.rows) {
      if (!Array.isArray(row)) continue;
      const rawElapsed = Number(row[elapsedIdx]);
      const rawWatch = Number(row[watchIdx]);
      if (!Number.isFinite(rawElapsed) || !Number.isFinite(rawWatch)) continue;

      const elapsedVideoTimeRatio = round4(clamp01(rawElapsed));
      const audienceWatchRatio = round4(Math.max(0, rawWatch));

      let relativeRetentionPerformance: number | null = null;
      if (relativeIdx >= 0) {
        const cell = row[relativeIdx];
        if (cell !== null && cell !== undefined && cell !== "") {
          const parsedRel = Number(cell);
          if (Number.isFinite(parsedRel)) {
            relativeRetentionPerformance = round4(clamp01(parsedRel));
          }
        }
      }

      points.push({
        elapsedVideoTimeRatio,
        timeSec: round1(elapsedVideoTimeRatio * durationSec),
        audienceWatchRatio,
        relativeRetentionPerformance
      });
    }
  }

  points.sort((a, b) => a.elapsedVideoTimeRatio - b.elapsedVideoTimeRatio);

  // Deduplicate identical elapsed ratios keeping the last valid row
  const deduped: RetentionPoint[] = [];
  for (const pt of points) {
    const last = deduped[deduped.length - 1];
    if (last && Math.abs(last.elapsedVideoTimeRatio - pt.elapsedVideoTimeRatio) < 0.00001) {
      deduped[deduped.length - 1] = pt;
    } else {
      deduped.push(pt);
    }
  }

  const views = Number.isFinite(meta.video.views) ? meta.video.views : 0;
  const lowSample = views < LOW_SAMPLE_VIEWS_THRESHOLD || deduped.length < LOW_SAMPLE_POINTS_THRESHOLD;
  const status: RetentionStatus = deduped.length === 0
    ? "empty"
    : deduped.length < INSUFFICIENT_POINTS_THRESHOLD
      ? "insufficient_data"
      : "ok";

  return {
    channelId: meta.channelId,
    videoId: meta.video.youtubeVideoId,
    title: meta.video.title,
    durationSec,
    isShort: meta.video.isShort,
    views,
    avgViewPercentage: meta.video.avgViewPercentage ?? null,
    avgViewDurationSec: meta.video.avgViewDurationSec ?? null,
    points: deduped,
    lowSample,
    status,
    dropOffs: detectRetentionDropOffs(deduped, 3),
    fetchedAt: meta.fetchedAt ?? new Date().toISOString(),
    startDate: meta.startDate,
    endDate: meta.endDate
  };
}
