import { spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { CredentialVault } from "../../../../packages/storage/src/vault.js";
import { getQueueForStore, type JobExecutionContext, type SmartJobQueue } from "./queue.js";
import { resolveMediaToolBinary } from "./workspace.js";
import {
  buildRetentionReportUrl,
  parseRetentionReport,
  resolveRetentionDateRange,
  type RawYouTubeAnalyticsReport,
  type YouTubeRetentionCurve
} from "./retention.js";
import type { V2Store } from "./store.js";
import type {
  ChannelAnalyticsResponse,
  ChannelAnalyticsSummary,
  ChannelPlaylistPrivacy,
  ChannelStrategyInsight,
  ChannelStrategyProfile,
  LiveYouTubeVideoDetail,
  Pacing,
  PrivacyStatus,
  UpdateLiveVideoInput,
  V2ChannelPlaylist,
  V2ChannelVideo,
  V2Job,
  V2YouTubeChannel,
  V2YouTubeHub,
  YouTubePermissions
} from "./types.js";

/** Fixed UUID matching CredentialVault's `^account:[0-9a-f-]{36}$` contract. */
const CLIENT_VAULT_REF = "account:00000000-0000-4000-8000-000000000201";

const V2_YOUTUBE_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.force-ssl"
] as const;

interface StoredOAuthClient {
  clientId: string;
  clientSecret?: string;
}

interface StoredChannelTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt: string;
  scopes: string[];
}

interface PendingOAuthSession {
  state: string;
  codeVerifier: string;
  redirectUri: string;
  createdAt: number;
}

function base64Url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function permissionsFromScopes(scopes: string[]): YouTubePermissions {
  const has = (s: string) => scopes.includes(s);
  const forceSsl = has("https://www.googleapis.com/auth/youtube.force-ssl");
  return {
    read: has("https://www.googleapis.com/auth/youtube.readonly") || forceSsl,
    analytics: has("https://www.googleapis.com/auth/yt-analytics.readonly"),
    upload: has("https://www.googleapis.com/auth/youtube.upload") || forceSsl,
    thumbnails: has("https://www.googleapis.com/auth/youtube.upload") || forceSsl
  };
}

const KEYWORD_STOPWORDS = new Set([
  "the", "and", "for", "with", "this", "that", "from", "your", "you", "are", "was", "were",
  "how", "why", "what", "when", "where", "who", "into", "about", "after", "before", "over",
  "shorts", "short", "video", "videos", "youtube", "official", "full", "new", "best", "top",
  "bir", "ve", "ile", "için", "icin", "bu", "şu", "su", "da", "de", "ki", "mi", "mı", "mu",
  "mü", "en", "çok", "cok", "gibi", "olan", "olarak", "nasıl", "nasil", "nedir", "neden",
  "daha", "her", "ama", "fakat", "kadar", "son", "ilk", "yeni", "ile", "bölüm", "bolum",
  "part", "episode", "vs", "hd", "4k"
]);

export function parseIsoDurationSec(iso: string | null | undefined): number {
  if (!iso || typeof iso !== "string") return 0;
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i.exec(iso.trim());
  if (!match) return 0;
  const hours = match[1] ? Number(match[1]) : 0;
  const mins = match[2] ? Number(match[2]) : 0;
  const secs = match[3] ? Number(match[3]) : 0;
  if (![hours, mins, secs].every(Number.isFinite)) return 0;
  return Math.round(hours * 3600 + mins * 60 + secs);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function videoPerfScore(video: V2ChannelVideo): number {
  const retentionMultiplier = video.avgViewPercentage !== null && Number.isFinite(video.avgViewPercentage)
    ? 0.5 + video.avgViewPercentage / 100
    : 1;
  return video.views * retentionMultiplier;
}

export function buildChannelStrategy(videos: V2ChannelVideo[]): ChannelStrategyProfile {
  const shorts = videos.filter(v => v.isShort);
  const longform = videos.filter(v => !v.isShort);

  const shortsAvgViews = shorts.length > 0
    ? Math.round(shorts.reduce((acc, v) => acc + v.views, 0) / shorts.length)
    : 0;
  const longformAvgViews = longform.length > 0
    ? Math.round(longform.reduce((acc, v) => acc + v.views, 0) / longform.length)
    : 0;

  const avgRetention = (list: V2ChannelVideo[]): number | null => {
    const withRet = list.filter(v => v.avgViewPercentage !== null && Number.isFinite(v.avgViewPercentage));
    if (withRet.length === 0) return null;
    const sum = withRet.reduce((acc, v) => acc + (v.avgViewPercentage ?? 0), 0);
    return round1(sum / withRet.length);
  };

  const shortsAvgRetentionPct = avgRetention(shorts);
  const longformAvgRetentionPct = avgRetention(longform);

  // Optimal short duration: weighted average of top-half performing Shorts with duration > 0, bounded 18-55s
  const shortsWithDuration = shorts
    .filter(v => v.durationSec > 0)
    .sort((a, b) => videoPerfScore(b) - videoPerfScore(a));

  let optimalShortDurationSec = 28;
  if (shortsWithDuration.length > 0) {
    const topHalf = shortsWithDuration.slice(0, Math.max(1, Math.ceil(shortsWithDuration.length / 2)));
    let weightedSum = 0;
    let totalWeight = 0;
    for (const v of topHalf) {
      const weight = Math.max(1, v.views);
      weightedSum += v.durationSec * weight;
      totalWeight += weight;
    }
    if (totalWeight > 0) {
      optimalShortDurationSec = Math.min(55, Math.max(18, Math.round(weightedSum / totalWeight)));
    }
  }

  const recommendedPacing: Pacing = optimalShortDurationSec <= 28
    ? "fast"
    : optimalShortDurationSec <= 42
      ? "balanced"
      : "story";

  // Top keywords from top-performing video titles
  const keywordScores = new Map<string, number>();
  const topVideos = [...videos]
    .sort((a, b) => videoPerfScore(b) - videoPerfScore(a))
    .slice(0, 20);

  for (const video of topVideos) {
    const cleaned = video.title
      .replace(/#shorts/gi, " ")
      .toLowerCase()
      .replace(/[^a-z0-9ğüşıöç\s]/gi, " ");
    const seen = new Set<string>();
    const weight = Math.log10(Math.max(10, video.views));
    for (const rawWord of cleaned.split(/\s+/)) {
      const word = rawWord.trim();
      if (word.length < 3 || /^\d+$/.test(word) || KEYWORD_STOPWORDS.has(word) || seen.has(word)) {
        continue;
      }
      seen.add(word);
      keywordScores.set(word, (keywordScores.get(word) ?? 0) + weight);
    }
  }

  const topKeywords = [...keywordScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([word]) => word);

  // Top 5 normal videos sorted by views/retention as clip candidates for Shorts
  const topClipCandidates = [...longform]
    .sort((a, b) => videoPerfScore(b) - videoPerfScore(a))
    .slice(0, 5);

  // 3-4 concise TR/EN data-backed insights
  const insights: ChannelStrategyInsight[] = [];

  if (videos.length === 0) {
    insights.push(
      {
        tr: "Henüz senkronize edilmiş video yok. Strateji önerileri için kanalı senkronize edin.",
        en: "No synced videos yet. Sync the channel to unlock data-backed strategy recommendations."
      },
      {
        tr: "Varsayılan hedef Short süresi 28 sn (hızlı tempo) olarak ayarlandı.",
        en: "Default target Short duration is set to 28s (fast pacing)."
      },
      {
        tr: "Uzun videolar eklendiğinde en iyi klip adayları burada listelenir.",
        en: "Once long-form videos are synced, your top Short clip candidates will appear here."
      }
    );
  } else {
    insights.push({
      tr: `En iyi Shorts videolarınız ortalama ~${optimalShortDurationSec} sn; önerilen tempo: ${recommendedPacing === "fast" ? "Hızlı" : recommendedPacing === "balanced" ? "Dengeli" : "Hikaye"}.`,
      en: `Top-performing Shorts average ~${optimalShortDurationSec}s; recommended pacing: ${recommendedPacing}.`
    });

    if (shorts.length > 0 && longform.length > 0) {
      if (shortsAvgViews >= longformAvgViews) {
        insights.push({
          tr: `Shorts ort. ${shortsAvgViews.toLocaleString("tr-TR")} izlenme ile uzun videolardan (${longformAvgViews.toLocaleString("tr-TR")}) daha yüksek erişim sağlıyor.`,
          en: `Shorts average ${shortsAvgViews.toLocaleString("en-US")} views, outpacing long-form (${longformAvgViews.toLocaleString("en-US")}).`
        });
      } else {
        insights.push({
          tr: `Uzun videolar ort. ${longformAvgViews.toLocaleString("tr-TR")} izlenme ile önde; Shorts (${shortsAvgViews.toLocaleString("tr-TR")}) ile keşfi büyütmek için kesit üretin.`,
          en: `Long-form averages ${longformAvgViews.toLocaleString("en-US")} views; clip highlights into Shorts (${shortsAvgViews.toLocaleString("en-US")}) to boost discovery.`
        });
      }
    } else if (shortsAvgRetentionPct !== null) {
      insights.push({
        tr: `Shorts ortalama izleyici tutma oranı %${shortsAvgRetentionPct}. İlk 3 saniyeyi daha sıkı tutmak etkiyi artırır.`,
        en: `Shorts average ${shortsAvgRetentionPct}% retention. Tightening the first 3 seconds can lift reach further.`
      });
    } else if (longformAvgRetentionPct !== null) {
      insights.push({
        tr: `Uzun video ortalama izleyici tutma oranı %${longformAvgRetentionPct}.`,
        en: `Long-form videos average ${longformAvgRetentionPct}% retention.`
      });
    }

    if (topKeywords.length > 0) {
      const sample = topKeywords.slice(0, 3).join(", ");
      insights.push({
        tr: `Öne çıkan anahtar kelimeler (${sample}) yeni başlık ve etiket önerilerine otomatik uygulanıyor.`,
        en: `Top keywords (${sample}) are automatically blended into new title and tag suggestions.`
      });
    }

    if (topClipCandidates.length > 0) {
      insights.push({
        tr: `Shorts'a dönüştürmek için ${topClipCandidates.length} yüksek performanslı uzun video adayı tespit edildi.`,
        en: `Identified ${topClipCandidates.length} high-performing long-form videos ideal for clipping into Shorts.`
      });
    }
  }

  return {
    optimalShortDurationSec,
    recommendedPacing,
    topKeywords,
    shortsAvgViews,
    longformAvgViews,
    shortsAvgRetentionPct,
    longformAvgRetentionPct,
    insights: insights.slice(0, 4),
    topClipCandidates
  };
}

export function buildChannelAnalyticsResponse(videos: V2ChannelVideo[]): ChannelAnalyticsResponse {
  const shortsCount = videos.filter(v => v.isShort).length;
  const longformCount = videos.length - shortsCount;
  const totalViews = videos.reduce((acc, v) => acc + v.views, 0);
  const totalEngagements = videos.reduce((acc, v) => acc + v.likes + v.comments + v.shares, 0);

  const withRetention = videos.filter(v => v.avgViewPercentage !== null && Number.isFinite(v.avgViewPercentage));
  const avgRetentionPct = withRetention.length > 0
    ? round1(withRetention.reduce((acc, v) => acc + (v.avgViewPercentage ?? 0), 0) / withRetention.length)
    : null;

  const avgEngagementPct = totalViews > 0
    ? round1((totalEngagements / totalViews) * 100)
    : null;

  const lastSyncedAt = videos.reduce<string | null>((latest, v) => {
    if (!latest || v.syncedAt > latest) return v.syncedAt;
    return latest;
  }, null);

  const summary: ChannelAnalyticsSummary = {
    totalVideos: videos.length,
    shortsCount,
    longformCount,
    totalViews,
    avgRetentionPct,
    avgEngagementPct,
    lastSyncedAt
  };

  return {
    summary,
    videos,
    strategy: buildChannelStrategy(videos)
  };
}

const DEFAULT_UPLOAD_CHUNK_BYTES = 8 * 1024 * 1024;
const MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024;
const YOUTUBE_THUMB_COMPRESS_TARGET_BYTES = 1_950_000;
const YOUTUBE_UPLOAD_SESSION_RE = /^https:\/\/(www|youtube)\.googleapis\.com\/upload\/youtube\/v3\/videos\?/;
const THUMBNAIL_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/i;
const BCP47_LANG_RE = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})?$/;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,32}$/;

function parseYouTubeVideoStatus(
  status?: { privacyStatus?: string; publishAt?: string } | null
): { privacyStatus: PrivacyStatus | undefined; publishAt: string | null } {
  if (status?.publishAt && status?.privacyStatus === "private") {
    return { privacyStatus: "scheduled", publishAt: status.publishAt };
  }
  if (
    status?.privacyStatus === "public" ||
    status?.privacyStatus === "unlisted" ||
    status?.privacyStatus === "private"
  ) {
    return { privacyStatus: status.privacyStatus, publishAt: null };
  }
  return { privacyStatus: undefined, publishAt: null };
}

function pickBestYouTubeThumbnail(
  thumbs?: {
    maxres?: { url?: string };
    standard?: { url?: string };
    high?: { url?: string };
    medium?: { url?: string };
    default?: { url?: string };
  } | null
): string | null {
  return thumbs?.maxres?.url
    ?? thumbs?.standard?.url
    ?? thumbs?.high?.url
    ?? thumbs?.medium?.url
    ?? thumbs?.default?.url
    ?? null;
}

export type ThumbnailCompressor = (buffer: Buffer, ext: string, signal: AbortSignal) => Promise<Buffer | null>;

function runFfmpegOnce(bin: string, args: string[], timeoutMs: number, signal: AbortSignal): Promise<number> {
  if (signal.aborted) return Promise.resolve(-1);
  return new Promise((resolve) => {
    let settled = false;
    let child: ReturnType<typeof spawn> | null = null;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(code);
    };
    const onAbort = () => {
      try { child?.kill("SIGTERM"); } catch { /* ignore */ }
      finish(-1);
    };
    const timer = setTimeout(() => {
      try { child?.kill("SIGTERM"); } catch { /* ignore */ }
      finish(-1);
    }, timeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      child = spawn(bin, args, { windowsHide: true, stdio: "ignore" });
      child.on("error", () => finish(-1));
      child.on("close", (code) => finish(code ?? -1));
    } catch {
      finish(-1);
    }
  });
}

async function compressThumbnailForYouTube(
  thumbBuf: Buffer,
  ext: string,
  ffmpegBin: string,
  signal: AbortSignal
): Promise<Buffer | null> {
  if (signal.aborted) return null;
  const safeExt = ext === "png" || ext === "webp" || ext === "jpeg" ? ext : "png";
  const tmpDir = await mkdtemp(join(tmpdir(), "atris-yt-thumb-"));
  try {
    const inputPath = join(tmpDir, `input.${safeExt}`);
    const outputPath = join(tmpDir, "output.jpg");
    await writeFile(inputPath, thumbBuf);

    for (const qv of ["3", "5", "8", "12"]) {
      if (signal.aborted) return null;
      const code = await runFfmpegOnce(
        ffmpegBin,
        [
          "-y",
          "-i", inputPath,
          "-vf", "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease",
          "-q:v", qv,
          outputPath
        ],
        20_000,
        signal
      );
      if (code === 0 && existsSync(outputPath)) {
        const outBuf = await readFile(outputPath);
        if (outBuf.length > 0 && outBuf.length <= YOUTUBE_THUMB_COMPRESS_TARGET_BYTES) {
          return outBuf;
        }
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function sanitizeYouTubeText(value: string | null | undefined, maxLen: number): string {
  if (!value) return "";
  return value.replace(/[<>]/g, "").trim().slice(0, maxLen);
}

function sanitizeYouTubeTags(rawTags: readonly string[] | undefined): string[] {
  if (!Array.isArray(rawTags) || rawTags.length === 0) return [];
  const result: string[] = [];
  let totalLen = 0;
  for (const raw of rawTags) {
    if (typeof raw !== "string") continue;
    const tag = raw.replace(/[<>]/g, "").trim();
    if (!tag) continue;
    const addedLen = result.length === 0 ? tag.length : tag.length + 1;
    if (totalLen + addedLen > 480) break;
    result.push(tag);
    totalLen += addedLen;
  }
  return result;
}

function parseRangeEnd(header: string | null): number | null {
  if (!header) return null;
  const match = /bytes=\d+-(\d+)/i.exec(header.trim());
  if (!match?.[1]) return null;
  const end = Number(match[1]);
  return Number.isFinite(end) && end >= 0 ? end + 1 : null;
}

function formatUploadMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb.toFixed(bytes >= 10 * 1024 * 1024 ? 1 : 2);
}

function sleepAbortable(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function parseGoogleUploadError(
  res: Response,
  language: "tr" | "en"
): Promise<{ code: string; message: string }> {
  let reason = "";
  let apiMessage = "";
  try {
    const body = (await res.json()) as {
      error?: {
        message?: string;
        errors?: Array<{ reason?: string; message?: string }>;
      };
    };
    reason = body.error?.errors?.[0]?.reason ?? "";
    apiMessage = (body.error?.message ?? body.error?.errors?.[0]?.message ?? "").replace(/Bearer\s+\S+/gi, "Bearer [redacted]").trim();
  } catch {
    // Non-JSON error body
  }

  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
    return {
      code: "youtube_quota_exceeded",
      message: language === "tr"
        ? "YouTube API günlük kotası doldu. Kota sıfırlandığında yeniden deneyin."
        : "YouTube API daily quota exceeded. Please retry after the quota resets."
    };
  }
  if (reason === "uploadLimitExceeded") {
    return {
      code: "youtube_upload_limit_exceeded",
      message: language === "tr"
        ? "Kanalın günlük YouTube yükleme limiti aşıldı."
        : "The channel has reached its daily YouTube upload limit."
    };
  }
  if (reason === "forbidden" || res.status === 403) {
    return {
      code: "youtube_upload_forbidden",
      message: apiMessage
        ? (language === "tr" ? `YouTube yükleme reddedildi: ${apiMessage}` : `YouTube upload forbidden: ${apiMessage}`)
        : (language === "tr" ? "YouTube yükleme izni reddedildi." : "YouTube upload permission denied.")
    };
  }
  if (res.status === 404 || res.status === 410) {
    return {
      code: "youtube_upload_session_expired",
      message: language === "tr"
        ? "YouTube yükleme oturumunun süresi doldu. Lütfen tekrar deneyin."
        : "The YouTube upload session expired. Please retry."
    };
  }
  return {
    code: "youtube_upload_failed",
    message: apiMessage
      ? (language === "tr" ? `YouTube yükleme hatası (HTTP ${res.status}): ${apiMessage}` : `YouTube upload failed (HTTP ${res.status}): ${apiMessage}`)
      : (language === "tr" ? `YouTube yükleme hatası (HTTP ${res.status}).` : `YouTube upload failed (HTTP ${res.status}).`)
  };
}

export class YouTubeHubService {
  private readonly pendingSessions = new Map<string, PendingOAuthSession>();
  private clientConfiguredCache: boolean | null = null;
  private readonly queue: SmartJobQueue;
  private readonly uploadChunkBytes: number;
  private readonly thumbnailCompressor: ThumbnailCompressor | undefined;

  constructor(
    private readonly store: V2Store,
    private readonly vault: CredentialVault,
    private readonly transport: typeof fetch = fetch,
    options?: {
      uploadChunkBytes?: number | undefined;
      thumbnailCompressor?: ThumbnailCompressor | undefined;
    }
  ) {
    this.queue = getQueueForStore(store);
    const rawChunk = options?.uploadChunkBytes;
    this.uploadChunkBytes =
      typeof rawChunk === "number" && Number.isFinite(rawChunk) && rawChunk > 0
        ? Math.floor(rawChunk)
        : DEFAULT_UPLOAD_CHUNK_BYTES;
    this.thumbnailCompressor = options?.thumbnailCompressor;

    this.queue.registerRetryFactory("publish", (job) => {
      if (!job.projectId || !job.payloadJson) return null;
      let payload: { projectId?: string; channelId?: string; exportId?: string };
      try {
        payload = JSON.parse(job.payloadJson) as { projectId?: string; channelId?: string; exportId?: string };
      } catch {
        return null;
      }
      const projectId = payload.projectId ?? job.projectId;
      const channelId = payload.channelId ?? job.channelId ?? undefined;
      const exportId = payload.exportId;
      if (!projectId || !channelId || !exportId) return null;
      return async (ctx) => {
        await this.executeYouTubeUpload(ctx, { projectId, channelId, exportId });
      };
    });

    this.queue.registerRetryFactory("channel_sync", (job) => {
      if (!job.channelId) return null;
      const channelId = job.channelId;
      const language = this.store.getSettings().language;
      return async (ctx) => {
        try {
          const result = await this.performChannelSync(channelId, (progress, stage) => {
            ctx.update({ progress, stage });
          });
          ctx.complete({
            stage: language === "tr" ? "Kanal senkronize edildi" : "Channel synced",
            message: `${result.syncedVideos} video`,
            resultJson: JSON.stringify(result)
          });
        } catch (err) {
          ctx.fail({
            stage: language === "tr" ? "Senkronizasyon hatası" : "Sync failed",
            error: err instanceof Error ? err.message : "channel_sync_failed"
          });
        }
      };
    });
  }

  createLocalChannel(input: { title: string; handle?: string | undefined }): V2YouTubeChannel {
    const cleanTitle = input.title.trim();
    const rawHandle = input.handle?.trim() ?? "";
    const handle = rawHandle
      ? (rawHandle.startsWith("@") ? rawHandle : `@${rawHandle}`)
      : null;

    const channel = this.store.upsertChannel({
      id: `local:${randomUUID().slice(0, 8)}`,
      title: cleanTitle,
      handle,
      avatarUrl: null,
      subscriberCount: null,
      videoCount: null,
      status: "disconnected",
      permissions: { read: false, analytics: false, upload: false, thumbnails: false },
      vaultRef: null,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });

    if (!this.store.getSettings().activeChannelId) {
      this.store.updateSettings({ activeChannelId: channel.id });
    }
    return channel;
  }

  private async isClientConfigured(): Promise<boolean> {
    if (!this.vault.status.available) return false;
    if (this.clientConfiguredCache !== null) return this.clientConfiguredCache;
    try {
      const raw = await this.vault.get(CLIENT_VAULT_REF);
      this.clientConfiguredCache = Boolean(raw);
      return this.clientConfiguredCache;
    } catch {
      return false;
    }
  }

  private async loadClient(): Promise<StoredOAuthClient | null> {
    if (!this.vault.status.available) return null;
    const raw = await this.vault.get(CLIENT_VAULT_REF);
    if (!raw) return null;
    return JSON.parse(raw) as StoredOAuthClient;
  }

  async getHub(): Promise<V2YouTubeHub> {
    const clientConfigured = await this.isClientConfigured();
    const settings = this.store.getSettings();
    const channels = this.store.listChannels();
    return {
      clientConfigured,
      activeChannelId: settings.activeChannelId,
      channels
    };
  }

  async saveClient(input: { clientId: string; clientSecret?: string | undefined } | { installed: { client_id: string; client_secret?: string | undefined } }): Promise<{ clientConfigured: boolean }> {
    if (!this.vault.status.available) {
      throw new WorkspaceError(503, "vault_unavailable");
    }
    const normalized: StoredOAuthClient = "installed" in input
      ? {
          clientId: input.installed.client_id,
          ...(input.installed.client_secret ? { clientSecret: input.installed.client_secret } : {})
        }
      : {
          clientId: input.clientId,
          ...(input.clientSecret ? { clientSecret: input.clientSecret } : {})
        };

    await this.vault.set(CLIENT_VAULT_REF, JSON.stringify(normalized));
    this.clientConfiguredCache = true;
    return { clientConfigured: true };
  }

  ownsOAuthState(state: string | null): boolean {
    if (!state) return false;
    return this.pendingSessions.has(state);
  }

  async startConnect(loopbackOrigin: string): Promise<{ authUrl: string; state: string }> {
    const client = await this.loadClient();
    if (!client) throw new WorkspaceError(400, "youtube_client_not_configured");

    // Prune expired sessions (> 15 min)
    const cutoff = Date.now() - 15 * 60_000;
    for (const [k, v] of this.pendingSessions) {
      if (v.createdAt < cutoff) this.pendingSessions.delete(k);
    }

    const state = base64Url(randomBytes(24));
    const codeVerifier = base64Url(randomBytes(48));
    const codeChallenge = base64Url(createHash("sha256").update(codeVerifier).digest());
    const redirectUri = `${loopbackOrigin}/oauth/youtube/callback`;

    this.pendingSessions.set(state, {
      state,
      codeVerifier,
      redirectUri,
      createdAt: Date.now()
    });

    const params = new URLSearchParams({
      client_id: client.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: V2_YOUTUBE_SCOPES.join(" "),
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      access_type: "offline",
      include_granted_scopes: "true",
      prompt: "consent select_account"
    });

    return {
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state
    };
  }

  async handleCallback(searchParams: URLSearchParams): Promise<V2YouTubeChannel> {
    const state = searchParams.get("state");
    const code = searchParams.get("code");
    if (!state || !this.pendingSessions.has(state)) {
      throw new WorkspaceError(400, "invalid_oauth_state");
    }
    const session = this.pendingSessions.get(state)!;
    this.pendingSessions.delete(state);

    if (searchParams.get("error")) {
      throw new WorkspaceError(400, "oauth_access_denied");
    }
    if (!code) throw new WorkspaceError(400, "missing_oauth_code");

    const client = await this.loadClient();
    if (!client) throw new WorkspaceError(400, "youtube_client_not_configured");

    const tokenRes = await this.transport("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
        code,
        code_verifier: session.codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: session.redirectUri
      })
    });
    if (!tokenRes.ok) throw new WorkspaceError(502, "youtube_token_exchange_failed");

    const tokenData = await tokenRes.json() as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    const scopes = (tokenData.scope ?? "").split(/\s+/).filter(Boolean);
    const permissions = permissionsFromScopes(scopes);
    const expiresAt = new Date(Date.now() + (tokenData.expires_in ?? 3600) * 1000).toISOString();

    const chRes = await this.transport(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=1",
      { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
    );
    if (!chRes.ok) throw new WorkspaceError(502, "youtube_channel_fetch_failed");

    const chData = await chRes.json() as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } };
        statistics?: { subscriberCount?: string; videoCount?: string };
      }>;
    };
    const item = chData.items?.[0];
    if (!item) throw new WorkspaceError(404, "youtube_channel_not_found");

    const existing = this.store.getChannel(item.id);
    let previousRefreshToken: string | undefined;
    if (existing?.vaultRef && this.vault.status.available) {
      try {
        const prevRaw = await this.vault.get(existing.vaultRef);
        if (prevRaw) {
          const prevTokens = JSON.parse(prevRaw) as StoredChannelTokens;
          if (prevTokens.refreshToken) previousRefreshToken = prevTokens.refreshToken;
        }
      } catch {
        // Ignore unreadable legacy vault entry; it will be overwritten cleanly.
      }
    }

    const vaultRef = existing?.vaultRef ?? `account:${randomUUID()}`;
    const mergedRefreshToken = tokenData.refresh_token || previousRefreshToken;
    const tokenPayload: StoredChannelTokens = {
      accessToken: tokenData.access_token,
      ...(mergedRefreshToken ? { refreshToken: mergedRefreshToken } : {}),
      expiresAt,
      scopes
    };
    await this.vault.set(vaultRef, JSON.stringify(tokenPayload));

    const status = permissions.read && permissions.upload ? "connected" : "missing_permissions";
    const channel = this.store.upsertChannel({
      id: item.id,
      title: item.snippet?.title ?? "YouTube Channel",
      handle: item.snippet?.customUrl ?? null,
      avatarUrl: item.snippet?.thumbnails?.default?.url ?? null,
      subscriberCount: item.statistics?.subscriberCount ? Number(item.statistics.subscriberCount) : null,
      videoCount: item.statistics?.videoCount ? Number(item.statistics.videoCount) : null,
      status,
      permissions,
      vaultRef,
      lastCheckedAt: new Date().toISOString(),
      tokenExpiresAt: expiresAt
    });

    this.store.updateSettings({ activeChannelId: channel.id });
    return channel;
  }

  selectChannel(channelId: string): V2YouTubeHub {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    this.store.updateSettings({ activeChannelId: channelId });
    return {
      clientConfigured: Boolean(this.clientConfiguredCache),
      activeChannelId: channelId,
      channels: this.store.listChannels()
    };
  }

  async checkChannel(channelId: string): Promise<V2YouTubeChannel> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    const language = this.store.getSettings().language;
    let updatedChannel: V2YouTubeChannel = channel;
    let resolveDone!: () => void;
    const done = new Promise<void>(resolve => { resolveDone = resolve; });

    this.queue.enqueue(
      {
        projectId: null,
        projectTitle: channel.title,
        channelId: channel.id,
        kind: "channel_check",
        resourceClass: "light",
        conflictKey: `channel:${channel.id}:check`,
        progress: 10,
        stage: language === "tr" ? "Kanal durumu kontrol ediliyor" : "Checking channel status",
        message: channel.title
      },
      async (ctx) => {
        try {
          updatedChannel = await this.performChannelCheck(channelId);
          ctx.complete({
            stage: language === "tr" ? "Kanal kontrol edildi" : "Channel checked",
            message: `${updatedChannel.title} • ${updatedChannel.status}`,
            resultJson: JSON.stringify({ channelId: updatedChannel.id, status: updatedChannel.status })
          });
        } catch (err) {
          ctx.fail({
            stage: language === "tr" ? "Kontrol hatası" : "Check failed",
            error: err instanceof Error ? err.message : "channel_check_failed"
          });
        } finally {
          resolveDone();
        }
      }
    );

    await done;
    return updatedChannel;
  }

  private async performChannelCheck(channelId: string): Promise<V2YouTubeChannel> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    const checkedAt = new Date().toISOString();
    let tokens: StoredChannelTokens;
    try {
      tokens = await this.resolveValidTokens(channel);
    } catch (err) {
      const code = err instanceof WorkspaceError ? err.code : "";
      const latest = this.store.getChannel(channelId) ?? channel;
      if (code === "missing_oauth_token") {
        return this.store.upsertChannel({
          ...latest,
          status: "disconnected",
          lastCheckedAt: checkedAt
        });
      }
      if (code === "oauth_token_expired" || code === "oauth_token_refresh_failed") {
        return this.store.upsertChannel({
          ...latest,
          status: "expired",
          lastCheckedAt: checkedAt
        });
      }
      return this.store.upsertChannel({ ...latest, lastCheckedAt: checkedAt });
    }

    const fetchChannelInfo = (accessToken: string) =>
      this.transport(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=1",
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

    try {
      let res = await fetchChannelInfo(tokens.accessToken);
      if (res.status === 401) {
        const latest = this.store.getChannel(channelId) ?? channel;
        try {
          tokens = await this.resolveValidTokens(latest, { forceRefresh: true });
          res = await fetchChannelInfo(tokens.accessToken);
        } catch (refreshErr) {
          const code = refreshErr instanceof WorkspaceError ? refreshErr.code : "";
          const refreshedLatest = this.store.getChannel(channelId) ?? latest;
          if (code === "missing_oauth_token") {
            return this.store.upsertChannel({
              ...refreshedLatest,
              status: "disconnected",
              lastCheckedAt: checkedAt
            });
          }
          if (code === "oauth_token_expired" || code === "oauth_token_refresh_failed") {
            return this.store.upsertChannel({
              ...refreshedLatest,
              status: "expired",
              lastCheckedAt: checkedAt
            });
          }
          return this.store.upsertChannel({ ...refreshedLatest, lastCheckedAt: checkedAt });
        }
      }

      const latest = this.store.getChannel(channelId) ?? channel;
      const permissions = permissionsFromScopes(tokens.scopes);

      if (res.status === 401) {
        return this.store.upsertChannel({
          ...latest,
          permissions,
          status: "expired",
          lastCheckedAt: checkedAt,
          tokenExpiresAt: tokens.expiresAt
        });
      }
      if (!res.ok) {
        return this.store.upsertChannel({
          ...latest,
          permissions,
          lastCheckedAt: checkedAt,
          tokenExpiresAt: tokens.expiresAt
        });
      }
      const data = await res.json() as {
        items?: Array<{
          snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } };
          statistics?: { subscriberCount?: string; videoCount?: string };
        }>;
      };
      const item = data.items?.[0];
      return this.store.upsertChannel({
        ...latest,
        title: item?.snippet?.title ?? latest.title,
        handle: item?.snippet?.customUrl ?? latest.handle,
        avatarUrl: item?.snippet?.thumbnails?.default?.url ?? latest.avatarUrl,
        subscriberCount: item?.statistics?.subscriberCount ? Number(item.statistics.subscriberCount) : latest.subscriberCount,
        videoCount: item?.statistics?.videoCount ? Number(item.statistics.videoCount) : latest.videoCount,
        permissions,
        status: permissions.read && permissions.upload ? "connected" : "missing_permissions",
        lastCheckedAt: checkedAt,
        tokenExpiresAt: tokens.expiresAt
      });
    } catch {
      const latest = this.store.getChannel(channelId) ?? channel;
      return this.store.upsertChannel({ ...latest, lastCheckedAt: checkedAt });
    }
  }

  async deleteChannel(channelId: string): Promise<boolean> {
    const channel = this.store.getChannel(channelId);
    if (!channel) return false;
    if (channel.vaultRef && this.vault.status.available) {
      await this.vault.delete(channel.vaultRef).catch(() => undefined);
    }
    return this.store.deleteChannel(channelId);
  }

  private async resolveValidTokens(
    channel: V2YouTubeChannel & { vaultRef: string | null },
    options?: { forceRefresh?: boolean }
  ): Promise<StoredChannelTokens> {
    if (!channel.vaultRef || !this.vault.status.available) {
      throw new WorkspaceError(400, "missing_oauth_token");
    }
    let raw: string | null = null;
    try {
      raw = await this.vault.get(channel.vaultRef);
    } catch {
      throw new WorkspaceError(400, "missing_oauth_token");
    }
    if (!raw) throw new WorkspaceError(400, "missing_oauth_token");
    const tokens = JSON.parse(raw) as StoredChannelTokens;

    const expiresMs = tokens.expiresAt ? Date.parse(tokens.expiresAt) : Number.NaN;
    const needsRefresh = Boolean(options?.forceRefresh)
      || !tokens.expiresAt
      || !Number.isFinite(expiresMs)
      || expiresMs <= Date.now() + 60_000;
    if (!needsRefresh) {
      if (channel.status === "expired") {
        const permissions = permissionsFromScopes(tokens.scopes);
        this.store.upsertChannel({
          ...channel,
          permissions,
          status: permissions.read && permissions.upload ? "connected" : "missing_permissions",
          lastCheckedAt: new Date().toISOString(),
          tokenExpiresAt: tokens.expiresAt ?? channel.tokenExpiresAt
        });
      }
      return tokens;
    }

    const now = new Date().toISOString();
    const markExpired = () => {
      const permissions = permissionsFromScopes(tokens.scopes);
      this.store.upsertChannel({
        ...channel,
        permissions,
        status: "expired",
        lastCheckedAt: now,
        tokenExpiresAt: tokens.expiresAt ?? channel.tokenExpiresAt
      });
    };

    if (!tokens.refreshToken) {
      markExpired();
      throw new WorkspaceError(401, "oauth_token_expired");
    }
    const client = await this.loadClient();
    if (!client) {
      throw new WorkspaceError(400, "oauth_client_not_configured");
    }

    const refreshRes = await this.transport("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: client.clientId,
        ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
        refresh_token: tokens.refreshToken,
        grant_type: "refresh_token"
      })
    });
    if (!refreshRes.ok) {
      let detail = "";
      try {
        const errBody = await refreshRes.json() as { error?: string; error_description?: string };
        detail = [errBody.error, errBody.error_description].filter(Boolean).join(": ");
      } catch {
        // Ignore unparseable error body.
      }
      markExpired();
      const err = new WorkspaceError(401, "oauth_token_refresh_failed");
      if (detail) err.message = `oauth_token_refresh_failed: ${detail}`;
      throw err;
    }

    const refreshedData = await refreshRes.json() as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };
    if (!refreshedData.access_token) {
      markExpired();
      const err = new WorkspaceError(401, "oauth_token_refresh_failed");
      err.message = "oauth_token_refresh_failed: missing access_token";
      throw err;
    }

    const nextTokens: StoredChannelTokens = {
      accessToken: refreshedData.access_token,
      refreshToken: refreshedData.refresh_token || tokens.refreshToken,
      expiresAt: new Date(Date.now() + (refreshedData.expires_in ?? 3600) * 1000).toISOString(),
      scopes: refreshedData.scope ? refreshedData.scope.split(/\s+/).filter(Boolean) : tokens.scopes
    };
    await this.vault.set(channel.vaultRef, JSON.stringify(nextTokens));

    const permissions = permissionsFromScopes(nextTokens.scopes);
    const nextStatus = channel.status === "expired"
      ? (permissions.read && permissions.upload ? "connected" : "missing_permissions")
      : channel.status;
    this.store.upsertChannel({
      ...channel,
      permissions,
      status: nextStatus,
      lastCheckedAt: now,
      tokenExpiresAt: nextTokens.expiresAt
    });

    return nextTokens;
  }

  syncChannelAnalytics(channelId: string): V2Job {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    const language = this.store.getSettings().language;

    return this.queue.enqueue(
      {
        projectId: null,
        projectTitle: channel.title,
        channelId: channel.id,
        kind: "channel_sync",
        resourceClass: "light",
        conflictKey: `channel:${channel.id}:sync`,
        progress: 5,
        stage: language === "tr" ? "Kanal verileri senkronize ediliyor" : "Syncing channel analytics",
        message: channel.title,
        payloadJson: JSON.stringify({ channelId: channel.id })
      },
      async (ctx) => {
        try {
          const result = await this.performChannelSync(channel.id, (progress, stage) => {
            ctx.update({ progress, stage });
          });
          if (ctx.isCancelled()) return;
          ctx.complete({
            stage: language === "tr" ? "Kanal senkronize edildi" : "Channel synced",
            message: language === "tr"
              ? `${result.syncedVideos} video güncellendi`
              : `${result.syncedVideos} videos synced`,
            resultJson: JSON.stringify(result)
          });
        } catch (err) {
          if (ctx.isCancelled()) return;
          const code = err instanceof WorkspaceError ? err.code : (err instanceof Error ? err.message : "channel_sync_failed");
          ctx.fail({
            stage: language === "tr" ? "Senkronizasyon hatası" : "Sync failed",
            error: code,
            message: err instanceof Error ? err.message : code
          });
        }
      }
    );
  }

  private async performChannelSync(
    channelId: string,
    onProgress?: (progress: number, stage: string) => void
  ): Promise<{ channelId: string; syncedVideos: number; analyticsMerged: boolean }> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    const language = this.store.getSettings().language;

    const tokens = await this.resolveValidTokens(channel);
    const authHeader = { Authorization: `Bearer ${tokens.accessToken}` };

    onProgress?.(20, language === "tr" ? "Kanal istatistikleri alınıyor" : "Fetching channel statistics");
    const chRes = await this.transport(
      "https://www.googleapis.com/youtube/v3/channels?part=contentDetails,statistics&mine=true",
      { headers: authHeader }
    );
    if (!chRes.ok) {
      throw new WorkspaceError(502, "youtube_channel_fetch_failed");
    }
    const chData = await chRes.json() as {
      items?: Array<{
        id?: string;
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
        statistics?: { subscriberCount?: string; videoCount?: string };
      }>;
    };
    const chItem = chData.items?.[0];
    const checkedAt = new Date().toISOString();
    const permissions = permissionsFromScopes(tokens.scopes);

    this.store.upsertChannel({
      ...channel,
      subscriberCount: chItem?.statistics?.subscriberCount !== undefined
        ? Number(chItem.statistics.subscriberCount)
        : channel.subscriberCount,
      videoCount: chItem?.statistics?.videoCount !== undefined
        ? Number(chItem.statistics.videoCount)
        : channel.videoCount,
      permissions,
      status: permissions.read && permissions.upload ? "connected" : "missing_permissions",
      lastCheckedAt: checkedAt,
      tokenExpiresAt: tokens.expiresAt
    });

    const uploadsPlaylistId = chItem?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsPlaylistId) {
      return { channelId, syncedVideos: 0, analyticsMerged: false };
    }

    onProgress?.(45, language === "tr" ? "Son videolar listeleniyor" : "Fetching recent uploads");
    const plUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsPlaylistId)}&maxResults=40`;
    const plRes = await this.transport(plUrl, { headers: authHeader });
    if (!plRes.ok) {
      throw new WorkspaceError(502, "youtube_uploads_fetch_failed");
    }
    const plData = await plRes.json() as {
      items?: Array<{ contentDetails?: { videoId?: string } }>;
    };
    const videoIds = [...new Set(
      (plData.items ?? [])
        .map(item => item.contentDetails?.videoId)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )].slice(0, 40);

    if (videoIds.length === 0) {
      return { channelId, syncedVideos: 0, analyticsMerged: false };
    }

    onProgress?.(65, language === "tr" ? "Video detayları alınıyor" : "Fetching video details");
    const vidsUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics,status&id=${encodeURIComponent(videoIds.join(","))}`;
    const vidsRes = await this.transport(vidsUrl, { headers: authHeader });
    if (!vidsRes.ok) {
      throw new WorkspaceError(502, "youtube_videos_fetch_failed");
    }
    const vidsData = await vidsRes.json() as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          description?: string;
          publishedAt?: string;
          thumbnails?: {
            medium?: { url?: string };
            high?: { url?: string };
            default?: { url?: string };
          };
        };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
        status?: { privacyStatus?: string; publishAt?: string };
      }>;
    };

    // Attempt YouTube Analytics API v2 — never fail sync if 403/400/unavailable
    onProgress?.(82, language === "tr" ? "Analytics verileri birleştiriliyor" : "Merging Analytics data");
    const analyticsByVideo = new Map<string, {
      views: number;
      avgViewDurationSec: number | null;
      avgViewPercentage: number | null;
      shares: number;
      subscribersGained: number;
    }>();
    let analyticsMerged = false;
    try {
      const endDate = new Date().toISOString().slice(0, 10);
      const startDate = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
      const analyticsUrl =
        `https://youtubeanalytics.googleapis.com/v2/reports?ids=channel==MINE` +
        `&startDate=${startDate}&endDate=${endDate}` +
        `&metrics=views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,shares,subscribersGained` +
        `&dimensions=video&maxResults=50&sort=-views`;
      const analyticsRes = await this.transport(analyticsUrl, { headers: authHeader });
      if (analyticsRes.ok) {
        const report = await analyticsRes.json() as {
          columnHeaders?: Array<{ name?: string }>;
          rows?: Array<Array<string | number>>;
        };
        const headers = (report.columnHeaders ?? []).map(h => h.name ?? "");
        const idx = (name: string) => headers.indexOf(name);
        const videoIdx = idx("video");
        const viewsIdx = idx("views");
        const avgDurIdx = idx("averageViewDuration");
        const avgPctIdx = idx("averageViewPercentage");
        const sharesIdx = idx("shares");
        const subsIdx = idx("subscribersGained");
        if (videoIdx >= 0 && Array.isArray(report.rows)) {
          for (const row of report.rows) {
            const vidId = String(row[videoIdx] ?? "");
            if (!vidId) continue;
            analyticsByVideo.set(vidId, {
              views: viewsIdx >= 0 ? Number(row[viewsIdx] ?? 0) : 0,
              avgViewDurationSec: avgDurIdx >= 0 && row[avgDurIdx] !== undefined ? Number(row[avgDurIdx]) : null,
              avgViewPercentage: avgPctIdx >= 0 && row[avgPctIdx] !== undefined ? Number(row[avgPctIdx]) : null,
              shares: sharesIdx >= 0 ? Math.trunc(Number(row[sharesIdx] ?? 0)) : 0,
              subscribersGained: subsIdx >= 0 ? Math.trunc(Number(row[subsIdx] ?? 0)) : 0
            });
          }
          analyticsMerged = analyticsByVideo.size > 0;
        }
      }
    } catch {
      // Analytics API optional — ignore errors gracefully
    }

    const syncedAt = new Date().toISOString();
    const toUpsert = (vidsData.items ?? [])
      .filter((item): item is NonNullable<typeof item> & { id: string } => typeof item.id === "string" && item.id.length > 0)
      .map(item => {
        const title = item.snippet?.title?.trim() || "Untitled";
        const description = item.snippet?.description ?? "";
        const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
        const isShort = (durationSec > 0 && durationSec <= 65) || /#shorts/i.test(`${title} ${description}`);
        const metric = analyticsByVideo.get(item.id);
        const apiViews = Number(item.statistics?.viewCount ?? 0);
        const parsedStatus = parseYouTubeVideoStatus(item.status);
        return {
          youtubeVideoId: item.id,
          title,
          thumbnailUrl: item.snippet?.thumbnails?.medium?.url
            ?? item.snippet?.thumbnails?.high?.url
            ?? item.snippet?.thumbnails?.default?.url
            ?? null,
          publishedAt: item.snippet?.publishedAt ?? null,
          ...(parsedStatus.privacyStatus ? { privacyStatus: parsedStatus.privacyStatus } : {}),
          publishAt: parsedStatus.publishAt,
          durationSec,
          isShort,
          views: Math.max(apiViews, metric?.views ?? 0),
          likes: Number(item.statistics?.likeCount ?? 0),
          comments: Number(item.statistics?.commentCount ?? 0),
          shares: metric?.shares ?? 0,
          avgViewDurationSec: metric?.avgViewDurationSec ?? null,
          avgViewPercentage: metric?.avgViewPercentage ?? null,
          subscribersGained: metric?.subscribersGained ?? 0,
          syncedAt
        };
      });

    this.store.upsertChannelVideos(channelId, toUpsert);
    return {
      channelId,
      syncedVideos: toUpsert.length,
      analyticsMerged
    };
  }

  getChannelAnalytics(channelId: string): ChannelAnalyticsResponse {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    const videos = this.store.listChannelVideos(channelId);
    return buildChannelAnalyticsResponse(videos);
  }

  async getLiveVideoDetails(channelId: string, videoId: string): Promise<LiveYouTubeVideoDetail> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    const cleanVideoId = typeof videoId === "string" ? videoId.trim() : "";
    if (!YOUTUBE_VIDEO_ID_RE.test(cleanVideoId)) {
      throw new WorkspaceError(400, "invalid_video_id");
    }

    if (channel.id.startsWith("local:")) {
      const cached = this.store
        .listChannelVideos(channelId)
        .find(v => v.youtubeVideoId === cleanVideoId);
      if (!cached) throw new WorkspaceError(404, "video_not_found");
      return {
        youtubeVideoId: cached.youtubeVideoId,
        channelId: channel.id,
        title: cached.title,
        description: "",
        tags: [],
        categoryId: "22",
        defaultLanguage: this.store.getSettings().language,
        privacyStatus: cached.privacyStatus ?? "private",
        publishAt: cached.publishAt ?? null,
        madeForKids: false,
        containsSyntheticMedia: false,
        thumbnailUrl: cached.thumbnailUrl,
        durationSec: cached.durationSec,
        isShort: cached.isShort,
        views: cached.views,
        likes: cached.likes,
        comments: cached.comments,
        publishedAt: cached.publishedAt,
        watchUrl: `https://www.youtube.com/watch?v=${cached.youtubeVideoId}`,
        studioUrl: `https://studio.youtube.com/video/${cached.youtubeVideoId}/edit`
      };
    }

    let tokens = await this.resolveValidTokens(channel);
    const fetchVideo = (accessToken: string) =>
      this.transport(
        `https://www.googleapis.com/youtube/v3/videos?part=snippet,status,statistics,contentDetails&id=${encodeURIComponent(cleanVideoId)}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

    let res = await fetchVideo(tokens.accessToken);
    if (res.status === 401) {
      tokens = await this.resolveValidTokens(channel, { forceRefresh: true });
      res = await fetchVideo(tokens.accessToken);
    }
    if (!res.ok) {
      throw new WorkspaceError(502, "youtube_video_fetch_failed");
    }

    const data = (await res.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          channelId?: string;
          title?: string;
          description?: string;
          tags?: string[];
          categoryId?: string;
          defaultLanguage?: string;
          publishedAt?: string;
          thumbnails?: {
            maxres?: { url?: string };
            standard?: { url?: string };
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
        contentDetails?: { duration?: string };
        statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
        status?: {
          privacyStatus?: string;
          publishAt?: string;
          selfDeclaredMadeForKids?: boolean;
          containsSyntheticMedia?: boolean;
        };
      }>;
    };

    const item = data.items?.[0];
    if (!item) throw new WorkspaceError(404, "video_not_found");
    if (item.snippet?.channelId !== channelId) {
      throw new WorkspaceError(403, "video_channel_mismatch");
    }

    const title = item.snippet?.title?.trim() || "Untitled";
    const description = item.snippet?.description ?? "";
    const durationSec = parseIsoDurationSec(item.contentDetails?.duration);
    const isShort = (durationSec > 0 && durationSec <= 65) || /#shorts/i.test(`${title} ${description}`);
    const parsedStatus = parseYouTubeVideoStatus(item.status);
    const resolvedId = item.id || cleanVideoId;

    return {
      youtubeVideoId: resolvedId,
      channelId,
      title,
      description,
      tags: Array.isArray(item.snippet?.tags) ? item.snippet.tags.filter((t): t is string => typeof t === "string") : [],
      categoryId: item.snippet?.categoryId || "22",
      defaultLanguage: item.snippet?.defaultLanguage || "tr",
      privacyStatus: parsedStatus.privacyStatus ?? "private",
      publishAt: parsedStatus.publishAt,
      madeForKids: Boolean(item.status?.selfDeclaredMadeForKids),
      containsSyntheticMedia: Boolean(item.status?.containsSyntheticMedia),
      thumbnailUrl: pickBestYouTubeThumbnail(item.snippet?.thumbnails),
      durationSec,
      isShort,
      views: Number(item.statistics?.viewCount ?? 0),
      likes: Number(item.statistics?.likeCount ?? 0),
      comments: Number(item.statistics?.commentCount ?? 0),
      publishedAt: item.snippet?.publishedAt ?? null,
      watchUrl: `https://www.youtube.com/watch?v=${resolvedId}`,
      studioUrl: `https://studio.youtube.com/video/${resolvedId}/edit`
    };
  }

  async updateLiveVideo(
    channelId: string,
    videoId: string,
    input: UpdateLiveVideoInput
  ): Promise<{ ok: true; video: LiveYouTubeVideoDetail; thumbnailUploaded: boolean; warnings: string[] }> {
    if (!input.approved) {
      throw new WorkspaceError(400, "approval_required");
    }
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    if (!channel.permissions.upload) throw new WorkspaceError(403, "missing_upload_permission");

    const cleanVideoId = typeof videoId === "string" ? videoId.trim() : "";
    if (!YOUTUBE_VIDEO_ID_RE.test(cleanVideoId)) {
      throw new WorkspaceError(400, "invalid_video_id");
    }

    const isScheduled = input.privacyStatus === "scheduled";
    if (
      isScheduled &&
      (!input.publishAt || !Number.isFinite(Date.parse(input.publishAt)) || Date.parse(input.publishAt) <= Date.now() + 60_000)
    ) {
      throw new WorkspaceError(400, "schedule_time_required");
    }

    const language = this.store.getSettings().language;
    let tokens = await this.resolveValidTokens(channel);

    const title = sanitizeYouTubeText(input.title, 100) || "Untitled Video";
    const description = sanitizeYouTubeText(input.description, 5000);
    const tags = sanitizeYouTubeTags(input.tags);
    const categoryId = (input.categoryId || "22").trim() || "22";
    const defaultLanguage = (input.defaultLanguage || "").trim();

    const putPayload = {
      id: cleanVideoId,
      snippet: {
        title,
        description,
        tags,
        categoryId,
        ...(BCP47_LANG_RE.test(defaultLanguage) ? { defaultLanguage } : {})
      },
      status: isScheduled
        ? {
            privacyStatus: "private",
            publishAt: input.publishAt,
            selfDeclaredMadeForKids: Boolean(input.madeForKids),
            ...(input.containsSyntheticMedia ? { containsSyntheticMedia: true } : {})
          }
        : {
            privacyStatus: input.privacyStatus,
            selfDeclaredMadeForKids: Boolean(input.madeForKids),
            ...(input.containsSyntheticMedia ? { containsSyntheticMedia: true } : {})
          }
    };
    const putBody = JSON.stringify(putPayload);

    const doPut = (accessToken: string) =>
      this.transport("https://www.googleapis.com/youtube/v3/videos?part=snippet,status", {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8"
        },
        body: putBody
      });

    let res = await doPut(tokens.accessToken);
    if (res.status === 401) {
      tokens = await this.resolveValidTokens(channel, { forceRefresh: true });
      res = await doPut(tokens.accessToken);
    }
    if (!res.ok) {
      const parsed = await parseGoogleUploadError(res, language);
      throw new WorkspaceError(res.status === 403 ? 403 : 502, parsed.code);
    }

    const updatedData = (await res.json()) as {
      id?: string;
      snippet?: {
        title?: string;
        description?: string;
        tags?: string[];
        categoryId?: string;
        defaultLanguage?: string;
        publishedAt?: string;
        thumbnails?: {
          maxres?: { url?: string };
          standard?: { url?: string };
          high?: { url?: string };
          medium?: { url?: string };
          default?: { url?: string };
        };
      };
      status?: {
        privacyStatus?: string;
        publishAt?: string;
        selfDeclaredMadeForKids?: boolean;
        containsSyntheticMedia?: boolean;
      };
    };

    // Optional Custom / AI Thumbnail Upload (non-fatal)
    const warnings: string[] = [];
    let thumbnailUploaded = false;
    let updatedThumbUrl: string | null = null;
    if (input.thumbnailDataUrl && channel.permissions.thumbnails) {
      const match = THUMBNAIL_DATA_URL_RE.exec(input.thumbnailDataUrl.trim());
      if (match?.[1] && match[2]) {
        let ext = match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase();
        let thumbBuf: Buffer = Buffer.from(match[2], "base64");
        if (thumbBuf.length > MAX_THUMBNAIL_BYTES) {
          const abortCtrl = new AbortController();
          const dataDir = typeof this.store.getDataDirectory === "function"
            ? this.store.getDataDirectory()
            : "";
          const ffmpegBin = dataDir
            ? (resolveMediaToolBinary("ffmpeg", dataDir).path ?? "ffmpeg")
            : "ffmpeg";
          const compressed = this.thumbnailCompressor
            ? await this.thumbnailCompressor(thumbBuf, ext, abortCtrl.signal)
            : await compressThumbnailForYouTube(thumbBuf, ext, ffmpegBin, abortCtrl.signal);
          if (compressed && compressed.length > 0 && compressed.length <= MAX_THUMBNAIL_BYTES) {
            thumbBuf = compressed;
            ext = "jpeg";
          }
        }
        if (thumbBuf.length > MAX_THUMBNAIL_BYTES) {
          warnings.push(
            language === "tr"
              ? "Kapak görseli 2 MB sınırını aştığı için atlandı (video bilgileri güncellendi)."
              : "Thumbnail skipped because it exceeds YouTube's 2 MB limit (video metadata updated)."
          );
        } else {
          try {
            const thumbRes = await this.transport(
              `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(cleanVideoId)}&uploadType=media`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${tokens.accessToken}`,
                  "Content-Type": `image/${ext}`
                },
                body: new Uint8Array(thumbBuf)
              }
            );
            if (thumbRes.ok) {
              thumbnailUploaded = true;
              try {
                const thumbData = (await thumbRes.json()) as {
                  items?: Array<{
                    high?: { url?: string };
                    medium?: { url?: string };
                    default?: { url?: string };
                  }>;
                };
                const tItem = thumbData.items?.[0];
                updatedThumbUrl = tItem?.high?.url ?? tItem?.medium?.url ?? tItem?.default?.url ?? null;
              } catch {
                // ignore unparseable thumbnail response body
              }
            } else {
              warnings.push(
                language === "tr"
                  ? `Kapak görseli yüklenemedi (HTTP ${thumbRes.status}). Kanal doğrulanmamış olabilir.`
                  : `Custom thumbnail could not be uploaded (HTTP ${thumbRes.status}). Channel may need verification.`
              );
            }
          } catch {
            warnings.push(
              language === "tr"
                ? "Kapak görseli yüklenirken bağlantı hatası oluştu (video bilgileri güncellendi)."
                : "Network error while uploading thumbnail (video metadata updated)."
            );
          }
        }
      }
    }

    const effectivePrivacy: PrivacyStatus = isScheduled ? "scheduled" : input.privacyStatus;
    const effectivePublishAt = isScheduled ? (input.publishAt ?? null) : null;
    const mergedTitle = updatedData.snippet?.title?.trim() || title;
    const mergedDesc = updatedData.snippet?.description ?? description;
    const mergedTags = Array.isArray(updatedData.snippet?.tags)
      ? updatedData.snippet.tags.filter((t): t is string => typeof t === "string")
      : tags;
    const parsedResponseStatus = parseYouTubeVideoStatus(updatedData.status);
    const mergedPrivacy = parsedResponseStatus.privacyStatus ?? effectivePrivacy;
    const mergedPublishAt = parsedResponseStatus.privacyStatus
      ? parsedResponseStatus.publishAt
      : effectivePublishAt;

    if (typeof this.store.updateChannelVideoMetadata === "function") {
      this.store.updateChannelVideoMetadata(channelId, cleanVideoId, {
        title: mergedTitle,
        privacyStatus: mergedPrivacy,
        publishAt: mergedPublishAt,
        ...(updatedThumbUrl ? { thumbnailUrl: updatedThumbUrl } : {})
      });
    }

    const cached = this.store
      .listChannelVideos(channelId)
      .find(v => v.youtubeVideoId === cleanVideoId);
    const finalThumbUrl = updatedThumbUrl
      ?? pickBestYouTubeThumbnail(updatedData.snippet?.thumbnails)
      ?? cached?.thumbnailUrl
      ?? null;
    const durationSec = cached?.durationSec ?? 0;
    const isShort = cached?.isShort ?? ((durationSec > 0 && durationSec <= 65) || /#shorts/i.test(`${mergedTitle} ${mergedDesc}`));

    const video: LiveYouTubeVideoDetail = {
      youtubeVideoId: updatedData.id || cleanVideoId,
      channelId,
      title: mergedTitle,
      description: mergedDesc,
      tags: mergedTags,
      categoryId: updatedData.snippet?.categoryId || categoryId,
      defaultLanguage: updatedData.snippet?.defaultLanguage || (defaultLanguage || "tr"),
      privacyStatus: mergedPrivacy,
      publishAt: mergedPublishAt,
      madeForKids: updatedData.status?.selfDeclaredMadeForKids ?? Boolean(input.madeForKids),
      containsSyntheticMedia: updatedData.status?.containsSyntheticMedia ?? Boolean(input.containsSyntheticMedia),
      thumbnailUrl: finalThumbUrl,
      durationSec,
      isShort,
      views: cached?.views ?? 0,
      likes: cached?.likes ?? 0,
      comments: cached?.comments ?? 0,
      publishedAt: updatedData.snippet?.publishedAt ?? cached?.publishedAt ?? null,
      watchUrl: `https://www.youtube.com/watch?v=${cleanVideoId}`,
      studioUrl: `https://studio.youtube.com/video/${cleanVideoId}/edit`
    };

    return { ok: true, video, thumbnailUploaded, warnings };
  }

  async getRetention(channelId: string, videoId: string): Promise<YouTubeRetentionCurve> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    const cleanVideoId = typeof videoId === "string" ? videoId.trim() : "";
    if (!cleanVideoId) throw new WorkspaceError(404, "video_not_found");

    const ownedVideo = this.store
      .listChannelVideos(channelId)
      .find(v => v.youtubeVideoId === cleanVideoId);
    if (!ownedVideo) {
      throw new WorkspaceError(404, "video_not_found");
    }

    const tokens = await this.resolveValidTokens(channel);
    const permissions = permissionsFromScopes(tokens.scopes);
    if (!permissions.analytics) {
      throw new WorkspaceError(403, "missing_analytics_permission");
    }

    const { startDate, endDate } = resolveRetentionDateRange(ownedVideo.publishedAt);
    const url = buildRetentionReportUrl(ownedVideo.youtubeVideoId, startDate, endDate);
    const res = await this.transport(url, {
      headers: { Authorization: `Bearer ${tokens.accessToken}` }
    });

    if (res.status === 401) {
      throw new WorkspaceError(401, "oauth_token_expired");
    }
    if (res.status === 403) {
      throw new WorkspaceError(403, "missing_analytics_permission");
    }
    if (res.status === 404) {
      throw new WorkspaceError(404, "retention_unavailable");
    }
    if (!res.ok) {
      throw new WorkspaceError(502, "youtube_retention_fetch_failed");
    }

    const report = await res.json() as RawYouTubeAnalyticsReport;
    return parseRetentionReport(report, {
      channelId,
      video: ownedVideo,
      startDate,
      endDate
    });
  }

  async listChannelPlaylists(channelId: string): Promise<V2ChannelPlaylist[]> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    if (!channel.id.startsWith("local:") && channel.vaultRef && this.vault.status.available) {
      try {
        let tokens = await this.resolveValidTokens(channel);
        const fetchPlaylists = (accessToken: string) =>
          this.transport(
            "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status,contentDetails&mine=true&maxResults=50",
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
        let res = await fetchPlaylists(tokens.accessToken);
        if (res.status === 401) {
          tokens = await this.resolveValidTokens(channel, { forceRefresh: true });
          res = await fetchPlaylists(tokens.accessToken);
        }
        if (res.ok) {
          const data = await res.json() as {
            items?: Array<{
              id?: string;
              snippet?: { title?: string; publishedAt?: string };
              status?: { privacyStatus?: string };
              contentDetails?: { itemCount?: number };
            }>;
          };
          for (const item of data.items ?? []) {
            if (!item.id) continue;
            const rawPrivacy = item.status?.privacyStatus;
            const privacy: ChannelPlaylistPrivacy = rawPrivacy === "unlisted" || rawPrivacy === "private"
              ? rawPrivacy
              : "public";
            this.store.upsertChannelPlaylist({
              id: item.id,
              channelId: channel.id,
              title: item.snippet?.title?.trim() || "Playlist",
              privacy,
              itemCount: Number(item.contentDetails?.itemCount ?? 0),
              createdAt: item.snippet?.publishedAt
            });
          }
          return this.store.listChannelPlaylists(channel.id);
        }
      } catch {
        // Offline or unreachable — fall back gracefully to cached playlists.
      }
      return this.store.listChannelPlaylists(channel.id);
    }

    const existing = this.store.listChannelPlaylists(channel.id);
    if (channel.id.startsWith("local:") && existing.length === 0) {
      const language = this.store.getSettings().language;
      const starters = language === "tr"
        ? ["Shorts Serisi", "Ana Bölümler", "Öne Çıkanlar"]
        : ["Shorts Series", "Main Episodes", "Highlights"];
      for (const title of starters) {
        this.store.createChannelPlaylist({
          channelId: channel.id,
          title,
          privacy: "public",
          itemCount: 0
        });
      }
      return this.store.listChannelPlaylists(channel.id);
    }
    return existing;
  }

  createChannelPlaylist(
    channelId: string,
    input: { title: string; privacy?: ChannelPlaylistPrivacy | undefined }
  ): V2ChannelPlaylist {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    return this.store.createChannelPlaylist({
      channelId: channel.id,
      title: input.title,
      privacy: input.privacy ?? "public",
      itemCount: 0
    });
  }

  private async queryUploadOffset(
    sessionUrl: string,
    accessToken: string,
    fileBytes: number,
    signal: AbortSignal
  ): Promise<{ offset: number | null; videoId: string | null; status: number }> {
    const res = await this.transport(sessionUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Length": "0",
        "Content-Range": `bytes */${fileBytes}`
      },
      signal
    });
    if (res.status === 200 || res.status === 201) {
      const data = (await res.json()) as { id?: string };
      return { offset: fileBytes, videoId: data.id ?? null, status: res.status };
    }
    if (res.status === 308) {
      const next = parseRangeEnd(res.headers.get("range"));
      return { offset: next ?? 0, videoId: null, status: 308 };
    }
    return { offset: null, videoId: null, status: res.status };
  }

  private async executeYouTubeUpload(
    ctx: JobExecutionContext,
    input: { projectId: string; channelId: string; exportId: string }
  ): Promise<void> {
    const language = this.store.getSettings().language;
    if (ctx.isCancelled() || ctx.signal.aborted) return;

    const project = this.store.getProject(input.projectId);
    if (!project) {
      ctx.fail({
        stage: language === "tr" ? "Proje bulunamadı" : "Project not found",
        error: "project_not_found",
        message: language === "tr" ? "Proje bulunamadı." : "Project was not found."
      });
      return;
    }

    const channel = this.store.getChannel(input.channelId);
    if (!channel) {
      ctx.fail({
        stage: language === "tr" ? "Kanal bulunamadı" : "Channel not found",
        error: "channel_not_found",
        message: language === "tr" ? "YouTube kanalı bulunamadı." : "YouTube channel was not found."
      });
      return;
    }

    if (!channel.permissions.upload) {
      ctx.fail({
        stage: language === "tr" ? "Yükleme izni yok" : "Missing upload permission",
        error: "missing_upload_permission",
        message: language === "tr"
          ? "Bu kanal için YouTube yükleme izni verilmemiş."
          : "This channel does not have YouTube upload permission."
      });
      return;
    }

    const readyExport = project.exports.find(e => e.id === input.exportId && e.status === "ready");
    if (!readyExport?.filePath || !existsSync(readyExport.filePath)) {
      ctx.fail({
        stage: language === "tr" ? "Render dosyası bulunamadı" : "Export file not found",
        error: "export_file_missing",
        message: language === "tr"
          ? "Seçilen MP4 dosyası diskte bulunamadı. Lütfen Timeline adımından yeniden render alın."
          : "The selected MP4 export file was not found on disk. Please re-render from the Timeline step."
      });
      return;
    }

    const fileStats = await stat(readyExport.filePath);
    const fileBytes = fileStats.size;
    if (fileBytes <= 0) {
      ctx.fail({
        stage: language === "tr" ? "Render dosyası boş" : "Export file is empty",
        error: "export_file_empty",
        message: language === "tr"
          ? "Seçilen MP4 dosyası boş (0 bayt). Lütfen yeniden render alın."
          : "The selected MP4 export file is empty (0 bytes). Please re-render."
      });
      return;
    }

    let tokens: StoredChannelTokens;
    try {
      tokens = await this.resolveValidTokens(channel);
    } catch (err) {
      const code = err instanceof WorkspaceError ? err.code : "missing_oauth_token";
      ctx.fail({
        stage: language === "tr" ? "OAuth oturumu yenilenemedi" : "OAuth session refresh failed",
        error: code,
        message: language === "tr"
          ? "Canlı YouTube yüklemesi için geçerli OAuth oturumu gerekli. Lütfen kanalı Yeniden Bağla ile yenileyin."
          : "A valid YouTube OAuth session is required to upload. Please reconnect the channel."
      });
      return;
    }

    const pkg = project.youtubePackage;
    const title = sanitizeYouTubeText(pkg.title || project.title, 100) || "Untitled Video";
    const description = sanitizeYouTubeText(pkg.description || "", 5000);
    const tags = sanitizeYouTubeTags(pkg.tags);
    const snippet: Record<string, unknown> = {
      title,
      description,
      ...(tags.length > 0 ? { tags } : {}),
      categoryId: pkg.categoryId || "22",
      ...(pkg.defaultLanguage && BCP47_LANG_RE.test(pkg.defaultLanguage)
        ? { defaultLanguage: pkg.defaultLanguage }
        : {})
    };

    const hasValidFuturePublishAt =
      typeof pkg.publishAt === "string" &&
      pkg.publishAt.length > 0 &&
      Number.isFinite(Date.parse(pkg.publishAt)) &&
      Date.parse(pkg.publishAt) > Date.now() + 60_000;

    if (pkg.privacyStatus === "scheduled" && !hasValidFuturePublishAt) {
      ctx.fail({
        stage: language === "tr" ? "Yayın zamanı gerekli" : "Schedule time required",
        error: "schedule_time_required",
        message: language === "tr"
          ? "Zamanlı yayın için gelecekte bir tarih ve saat seçin."
          : "Choose a future date and time for scheduled publishing."
      });
      return;
    }

    const isScheduled = pkg.privacyStatus === "scheduled" && hasValidFuturePublishAt;

    const status: Record<string, unknown> = isScheduled
      ? {
          privacyStatus: "private",
          publishAt: pkg.publishAt,
          selfDeclaredMadeForKids: Boolean(pkg.madeForKids),
          ...(pkg.containsSyntheticMedia ? { containsSyntheticMedia: true } : {})
        }
      : {
          privacyStatus: pkg.privacyStatus === "scheduled" ? "private" : pkg.privacyStatus,
          selfDeclaredMadeForKids: Boolean(pkg.madeForKids),
          ...(pkg.containsSyntheticMedia ? { containsSyntheticMedia: true } : {})
        };

    const payload = {
      projectId: input.projectId,
      channelId: channel.id,
      exportId: readyExport.id,
      title,
      privacyStatus: isScheduled ? "private" : pkg.privacyStatus,
      isShorts: pkg.isShorts
    };

    // Step 1 — Initiate Resumable Session
    ctx.update({
      progress: 5,
      stage: language === "tr" ? "YouTube yükleme oturumu açılıyor" : "Starting YouTube upload session",
      message: `${channel.title} • ${title}`
    });

    const initiateUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
    const initiateBody = JSON.stringify({ snippet, status });
    const doInitiate = (accessToken: string) =>
      this.transport(initiateUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(fileBytes),
          "X-Upload-Content-Type": "video/mp4"
        },
        body: initiateBody,
        signal: ctx.signal
      });

    let initRes: Response;
    try {
      initRes = await doInitiate(tokens.accessToken);
      if (initRes.status === 401) {
        tokens = await this.resolveValidTokens(channel, { forceRefresh: true });
        initRes = await doInitiate(tokens.accessToken);
      }
    } catch (err) {
      if (ctx.isCancelled() || ctx.signal.aborted) return;
      if (err instanceof WorkspaceError) {
        ctx.fail({
          stage: language === "tr" ? "OAuth oturumu yenilenemedi" : "OAuth session refresh failed",
          error: err.code,
          message: language === "tr"
            ? "YouTube oturumu yenilenemedi. Lütfen kanalı Yeniden Bağla ile yenileyin."
            : "Could not refresh the YouTube session. Please reconnect the channel."
        });
        return;
      }
      ctx.fail({
        stage: language === "tr" ? "Yükleme oturumu açılamadı" : "Failed to start upload session",
        error: "youtube_upload_network_error",
        message: language === "tr"
          ? "YouTube sunucusuna bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin."
          : "Could not reach YouTube servers. Check your connection and try again."
      });
      return;
    }

    if (!initRes.ok) {
      const parsed = await parseGoogleUploadError(initRes, language);
      ctx.fail({
        stage: language === "tr" ? "YouTube yükleme oturumu reddedildi" : "YouTube upload session rejected",
        error: parsed.code,
        message: parsed.message
      });
      return;
    }

    const sessionUrl = initRes.headers.get("location") ?? "";
    if (!YOUTUBE_UPLOAD_SESSION_RE.test(sessionUrl)) {
      ctx.fail({
        stage: language === "tr" ? "Geçersiz yükleme oturumu" : "Invalid upload session",
        error: "youtube_invalid_upload_session",
        message: language === "tr"
          ? "YouTube geçerli bir resumable yükleme adresi döndürmedi."
          : "YouTube did not return a valid resumable upload session URL."
      });
      return;
    }

    // Step 2 — Chunked Streaming Upload
    let videoId: string | null = null;
    let offset = 0;
    let chunkRetries = 0;
    let authRefreshes = 0;
    const totalMb = formatUploadMb(fileBytes);
    const chunkBuf = Buffer.allocUnsafe(Math.min(this.uploadChunkBytes, fileBytes));
    const fh = await open(readyExport.filePath, "r");

    try {
      while (offset < fileBytes && !videoId) {
        if (ctx.isCancelled() || ctx.signal.aborted) return;

        const len = Math.min(chunkBuf.length, fileBytes - offset);
        const { bytesRead } = await fh.read(chunkBuf, 0, len, offset);
        if (bytesRead <= 0) {
          ctx.fail({
            stage: language === "tr" ? "Dosya okunamadı" : "Failed to read export file",
            error: "export_read_error",
            message: language === "tr"
              ? "MP4 dosyası okunurken beklenmedik bir dosya sonu oluştu."
              : "Unexpected end of file while reading the MP4 export."
          });
          return;
        }

        const bodyBytes = Uint8Array.from(chunkBuf.subarray(0, bytesRead));
        let chunkRes: Response;
        try {
          chunkRes = await this.transport(sessionUrl, {
            method: "PUT",
            headers: {
              Authorization: `Bearer ${tokens.accessToken}`,
              "Content-Type": "video/mp4",
              "Content-Length": String(bytesRead),
              "Content-Range": `bytes ${offset}-${offset + bytesRead - 1}/${fileBytes}`
            },
            body: bodyBytes,
            signal: ctx.signal
          });
        } catch {
          if (ctx.isCancelled() || ctx.signal.aborted) return;
          if (chunkRetries < 3) {
            chunkRetries += 1;
            await sleepAbortable(300 * chunkRetries, ctx.signal);
            if (ctx.isCancelled() || ctx.signal.aborted) return;
            try {
              const probe = await this.queryUploadOffset(sessionUrl, tokens.accessToken, fileBytes, ctx.signal);
              if (probe.videoId) {
                videoId = probe.videoId;
                break;
              }
              if (probe.offset !== null) offset = probe.offset;
            } catch {
              // Retry loop will attempt again
            }
            continue;
          }
          ctx.fail({
            stage: language === "tr" ? "Yükleme bağlantısı koptu" : "Upload connection lost",
            error: "youtube_upload_network_error",
            message: language === "tr"
              ? "Yükleme sırasında ağ bağlantısı koptu. Kuyruktan yeniden deneyebilirsiniz."
              : "Network connection dropped during upload. You can retry from the queue."
          });
          return;
        }

        if (chunkRes.status === 200 || chunkRes.status === 201) {
          const data = (await chunkRes.json()) as { id?: string };
          if (!data.id) {
            ctx.fail({
              stage: language === "tr" ? "Video kimliği alınamadı" : "Missing uploaded video ID",
              error: "youtube_upload_failed",
              message: language === "tr"
                ? "YouTube yüklemeyi tamamladı ancak video kimliği döndürmedi."
                : "YouTube finished the upload but did not return a video ID."
            });
            return;
          }
          videoId = data.id;
          ctx.update({
            progress: 85,
            stage: language === "tr" ? "Video yüklendi, son işlemler yapılıyor" : "Video uploaded, finalizing",
            message: `${channel.title} • ${title}`
          });
          break;
        }

        if (chunkRes.status === 308) {
          const nextOffset = parseRangeEnd(chunkRes.headers.get("range"));
          offset = nextOffset !== null ? nextOffset : offset + bytesRead;
          chunkRetries = 0;
          const pct = Math.min(100, Math.round((offset / fileBytes) * 100));
          const progress = Math.min(85, 10 + Math.round((offset / fileBytes) * 75));
          const uploadedMb = formatUploadMb(offset);
          ctx.update({
            progress,
            stage: language === "tr"
              ? `YouTube'a yükleniyor (${uploadedMb} / ${totalMb} MB • %${pct})`
              : `Uploading to YouTube (${uploadedMb} / ${totalMb} MB • ${pct}%)`,
            message: `${channel.title} • ${title}`
          });
          continue;
        }

        if (chunkRes.status === 401) {
          if (authRefreshes >= 3) {
            ctx.fail({
              stage: language === "tr" ? "OAuth oturumu yenilenemedi" : "OAuth session refresh failed",
              error: "oauth_token_refresh_failed",
              message: language === "tr"
                ? "Yükleme sırasında OAuth oturumu yenilenemedi. Lütfen kanalı Yeniden Bağla ile yenileyin."
                : "Could not refresh the OAuth session during upload. Please reconnect the channel."
            });
            return;
          }
          authRefreshes += 1;
          try {
            tokens = await this.resolveValidTokens(channel, { forceRefresh: true });
            const probe = await this.queryUploadOffset(sessionUrl, tokens.accessToken, fileBytes, ctx.signal);
            if (probe.videoId) {
              videoId = probe.videoId;
              break;
            }
            if (probe.offset !== null) offset = probe.offset;
          } catch (err) {
            if (ctx.isCancelled() || ctx.signal.aborted) return;
            const code = err instanceof WorkspaceError ? err.code : "oauth_token_refresh_failed";
            ctx.fail({
              stage: language === "tr" ? "OAuth oturumu yenilenemedi" : "OAuth session refresh failed",
              error: code,
              message: language === "tr"
                ? "Yükleme sırasında OAuth oturumu yenilenemedi. Lütfen kanalı Yeniden Bağla ile yenileyin."
                : "Could not refresh the OAuth session during upload. Please reconnect the channel."
            });
            return;
          }
          continue;
        }

        if (chunkRes.status === 408 || chunkRes.status === 429 || chunkRes.status >= 500) {
          if (chunkRetries < 3) {
            chunkRetries += 1;
            await sleepAbortable(300 * chunkRetries, ctx.signal);
            if (ctx.isCancelled() || ctx.signal.aborted) return;
            try {
              const probe = await this.queryUploadOffset(sessionUrl, tokens.accessToken, fileBytes, ctx.signal);
              if (probe.videoId) {
                videoId = probe.videoId;
                break;
              }
              if (probe.offset !== null) offset = probe.offset;
            } catch {
              // Retry will attempt from current offset
            }
            continue;
          }
        }

        if (chunkRes.status === 404 || chunkRes.status === 410) {
          ctx.fail({
            stage: language === "tr" ? "Yükleme oturumunun süresi doldu" : "Upload session expired",
            error: "youtube_upload_session_expired",
            message: language === "tr"
              ? "YouTube yükleme oturumunun süresi doldu. Lütfen tekrar deneyin."
              : "The YouTube upload session expired. Please retry."
          });
          return;
        }

        const parsed = await parseGoogleUploadError(chunkRes, language);
        ctx.fail({
          stage: language === "tr" ? "YouTube yüklemesi başarısız" : "YouTube upload failed",
          error: parsed.code,
          message: parsed.message
        });
        return;
      }
    } finally {
      await fh.close();
    }

    if (ctx.isCancelled() || ctx.signal.aborted) return;
    if (!videoId) {
      ctx.fail({
        stage: language === "tr" ? "Video kimliği alınamadı" : "Missing uploaded video ID",
        error: "youtube_upload_failed",
        message: language === "tr"
          ? "Yükleme tamamlandı ancak YouTube video kimliği alınamadı."
          : "Upload finished but no YouTube video ID was returned."
      });
      return;
    }

    // Step 3 — Custom Thumbnail Upload (non-fatal)
    const warnings: string[] = [];
    let thumbnailUploaded = false;
    if (channel.permissions.thumbnails && pkg.thumbnailDataUrl) {
      const match = THUMBNAIL_DATA_URL_RE.exec(pkg.thumbnailDataUrl.trim());
      if (match?.[1] && match[2]) {
        let ext = match[1].toLowerCase() === "jpg" ? "jpeg" : match[1].toLowerCase();
        let thumbBuf: Buffer = Buffer.from(match[2], "base64");
        if (thumbBuf.length > MAX_THUMBNAIL_BYTES) {
          ctx.update({
            progress: 86,
            stage: language === "tr" ? "Kapak görseli 2 MB altına sıkıştırılıyor" : "Compressing thumbnail under 2 MB",
            message: `${channel.title} • ${title}`
          });
          const dataDir = typeof this.store.getDataDirectory === "function"
            ? this.store.getDataDirectory()
            : "";
          const ffmpegBin = dataDir
            ? (resolveMediaToolBinary("ffmpeg", dataDir).path ?? "ffmpeg")
            : "ffmpeg";
          const compressed = this.thumbnailCompressor
            ? await this.thumbnailCompressor(thumbBuf, ext, ctx.signal)
            : await compressThumbnailForYouTube(thumbBuf, ext, ffmpegBin, ctx.signal);
          if (compressed && compressed.length > 0 && compressed.length <= MAX_THUMBNAIL_BYTES) {
            thumbBuf = compressed;
            ext = "jpeg";
          }
        }
        if (thumbBuf.length > MAX_THUMBNAIL_BYTES) {
          warnings.push(
            language === "tr"
              ? "Kapak görseli 2 MB sınırını aştığı için atlandı (video başarıyla yüklendi)."
              : "Thumbnail skipped because it exceeds YouTube's 2 MB limit (video uploaded)."
          );
        } else {
          ctx.update({
            progress: 88,
            stage: language === "tr" ? "Kapak görseli yükleniyor" : "Uploading custom thumbnail",
            message: `${channel.title} • ${title}`
          });
          try {
            const thumbRes = await this.transport(
              `https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=${encodeURIComponent(videoId)}&uploadType=media`,
              {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${tokens.accessToken}`,
                  "Content-Type": `image/${ext}`
                },
                body: new Uint8Array(thumbBuf),
                signal: ctx.signal
              }
            );
            if (thumbRes.ok) {
              thumbnailUploaded = true;
            } else {
              warnings.push(
                language === "tr"
                  ? `Kapak görseli yüklenemedi (HTTP ${thumbRes.status}). Kanal doğrulanmamış olabilir.`
                  : `Custom thumbnail could not be uploaded (HTTP ${thumbRes.status}). Channel may need verification.`
              );
            }
          } catch {
            if (!ctx.signal.aborted) {
              warnings.push(
                language === "tr"
                  ? "Kapak görseli yüklenirken bağlantı hatası oluştu (video başarıyla yüklendi)."
                  : "Network error while uploading thumbnail (video uploaded)."
              );
            }
          }
        }
      }
    }

    // Step 4 — Playlist Assignment (non-fatal)
    let playlistsAdded = 0;
    const validPlaylists = (pkg.playlistIds ?? []).filter(
      (id) => typeof id === "string" && id.trim().length > 0 && !id.startsWith("local:")
    );
    if (validPlaylists.length > 0) {
      ctx.update({
        progress: 93,
        stage: language === "tr" ? "Oynatma listelerine ekleniyor" : "Adding to playlists",
        message: `${channel.title} • ${title}`
      });
      for (const playlistId of validPlaylists) {
        if (ctx.isCancelled() || ctx.signal.aborted) break;
        try {
          const plRes = await this.transport(
            "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${tokens.accessToken}`,
                "Content-Type": "application/json; charset=UTF-8"
              },
              body: JSON.stringify({
                snippet: {
                  playlistId,
                  resourceId: { kind: "youtube#video", videoId }
                }
              }),
              signal: ctx.signal
            }
          );
          if (plRes.ok) {
            playlistsAdded += 1;
          } else {
            warnings.push(
              language === "tr"
                ? `Video "${playlistId}" oynatma listesine eklenemedi (HTTP ${plRes.status}).`
                : `Could not add video to playlist "${playlistId}" (HTTP ${plRes.status}).`
            );
          }
        } catch {
          if (!ctx.signal.aborted) {
            warnings.push(
              language === "tr"
                ? `Video "${playlistId}" oynatma listesine eklenirken bağlantı hatası oluştu.`
                : `Network error while adding video to playlist "${playlistId}".`
            );
          }
        }
      }
    }

    // Step 5 — Retention Link & Complete
    try {
      this.store.retentionLink(input.projectId, videoId, readyExport.id);
    } catch {
      // Non-fatal: retention link may fail if channel video isn't synced yet
    }

    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const studioUrl = `https://studio.youtube.com/video/${videoId}/edit`;
    const finalResult = {
      ...payload,
      videoId,
      watchUrl,
      studioUrl,
      thumbnailUploaded,
      playlistsAdded,
      warnings
    };

    ctx.complete({
      stage: language === "tr" ? "YouTube'a yüklendi" : "Uploaded to YouTube",
      message: `${channel.title} • ${title}`,
      resultJson: JSON.stringify(finalResult)
    });
  }

  async publishProject(projectId: string, input: { approved: boolean; exportId?: string | undefined; channelId?: string | undefined }): Promise<V2Job> {
    const project = this.store.getProject(projectId);
    if (!project) throw new WorkspaceError(404, "project_not_found");
    if (!input.approved) throw new WorkspaceError(400, "approval_required");

    const channelId = input.channelId ?? this.store.getSettings().activeChannelId;
    if (!channelId) throw new WorkspaceError(400, "no_active_youtube_channel");

    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");
    if (!channel.permissions.upload) throw new WorkspaceError(403, "missing_upload_permission");

    const language = this.store.getSettings().language;
    try {
      await this.resolveValidTokens(channel);
    } catch (err) {
      const code = err instanceof WorkspaceError ? err.code : "missing_oauth_token";
      const isExpiredOrRefreshFailed =
        code === "oauth_token_expired" || code === "oauth_token_refresh_failed";
      const message = isExpiredOrRefreshFailed
        ? (language === "tr"
          ? "YouTube oturumu yenilenemedi (süresi dolmuş veya iptal edilmiş). Lütfen kanalı Yeniden Bağla ile yenileyin."
          : "Could not refresh the YouTube session (expired or revoked). Please reconnect the channel.")
        : code === "oauth_client_not_configured"
          ? (language === "tr"
            ? "Google OAuth istemcisi yapılandırılmamış. Lütfen Ayarlar'dan OAuth bilgilerini ekleyin."
            : "Google OAuth client is not configured. Please add OAuth credentials in Settings.")
          : (language === "tr"
            ? "Canlı YouTube yüklemesi için geçerli OAuth oturumu gerekli. Lütfen kanalı yeniden bağlayın."
            : "A live YouTube OAuth session is required to upload. Please reconnect your channel.");

      return this.store.createJob({
        projectId,
        projectTitle: project.title,
        channelId: channel.id,
        kind: "publish",
        resourceClass: "light",
        conflictKey: `project:${projectId}:publish`,
        queueReason: null,
        status: "failed",
        progress: 0,
        stage: isExpiredOrRefreshFailed
          ? (language === "tr" ? "OAuth oturumu yenilenemedi" : "OAuth session refresh failed")
          : (language === "tr" ? "OAuth bağlantısı gerekli" : "OAuth connection required"),
        error: code,
        message
      });
    }

    const readyExport = input.exportId
      ? project.exports.find(e => e.id === input.exportId && e.status === "ready")
      : project.exports.find(e => e.status === "ready");

    if (!readyExport) {
      return this.store.createJob({
        projectId,
        projectTitle: project.title,
        channelId: channel.id,
        kind: "publish",
        resourceClass: "light",
        conflictKey: `project:${projectId}:publish`,
        queueReason: null,
        status: "failed",
        progress: 0,
        stage: language === "tr" ? "Render dosyası gerekli" : "Rendered export required",
        error: "export_required",
        message: language === "tr"
          ? "Yüklemeden önce Timeline adımından bir MP4 render alın."
          : "Render an MP4 export from the Timeline step before uploading."
      });
    }

    if (!readyExport.filePath || !existsSync(readyExport.filePath)) {
      return this.store.createJob({
        projectId,
        projectTitle: project.title,
        channelId: channel.id,
        kind: "publish",
        resourceClass: "light",
        conflictKey: `project:${projectId}:publish`,
        queueReason: null,
        status: "failed",
        progress: 0,
        stage: language === "tr" ? "Render dosyası bulunamadı" : "Export file not found",
        error: "export_file_missing",
        message: language === "tr"
          ? "Seçilen MP4 dosyası diskte bulunamadı. Lütfen Timeline adımından yeniden render alın."
          : "The selected MP4 export file was not found on disk. Please re-render from the Timeline step."
      });
    }

    const payload = {
      projectId,
      channelId: channel.id,
      exportId: readyExport.id,
      title: project.youtubePackage.title,
      privacyStatus: project.youtubePackage.privacyStatus,
      isShorts: project.youtubePackage.isShorts
    };

    return this.queue.enqueue(
      {
        projectId,
        projectTitle: project.title,
        channelId: channel.id,
        kind: "publish",
        resourceClass: "light",
        conflictKey: `project:${projectId}:publish`,
        progress: 5,
        stage: language === "tr" ? "YouTube yükleme kuyruğunda" : "Queued for YouTube upload",
        message: `${channel.title} • ${project.youtubePackage.title}`,
        resultJson: JSON.stringify(payload),
        payloadJson: JSON.stringify(payload)
      },
      async (ctx) => {
        await this.executeYouTubeUpload(ctx, {
          projectId,
          channelId: channel.id,
          exportId: readyExport.id
        });
      }
    );
  }
}
