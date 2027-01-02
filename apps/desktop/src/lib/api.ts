import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type {
  AiProvidersResponse,
  AppSettings,
  AspectRatio,
  BlueprintBlock,
  BlueprintBlockType,
  BlueprintKind,
  BlueprintSplitMode,
  CaptionsMode,
  CaptionTheme,
  ChannelAnalyticsResponse,
  ChannelPlaylist,
  ChannelUploadDefaults,
  ChannelVideo,
  ExportItem,
  FreezeEffectMode,
  HudPipConfig,
  ImportMode,
  JobItem,
  LiveVideoAiSuggestResponse,
  LiveYouTubeVideoDetail,
  MediaAnalysisResult,
  MediaItem,
  MediaRole,
  PaceMode,
  PackageAiTarget,
  PrepareNativeUpdateResult,
  PrivacyStatus,
  ProjectDetail,
  ProjectFormat,
  ProjectSummary,
  QualityReport,
  QueueLimits,
  QueueReason,
  QueueState,
  ResourceClass,
  RevisionPreset,
  RevisionTargetType,
  SfxLevel,
  ShortDraft,
  ShortsStylePreset,
  ThumbnailOption,
  TimelineLintResult,
  TimelineSegment,
  UpdateLiveVideoPayload,
  UpdateProjectPatch,
  UpdateProgressPayload,
  V2Blueprint,
  V2Revision,
  VerticalFramingMode,
  WhisperModelId,
  YouTubeChannel,
  YouTubeHubState,
  YouTubePackage,
  ZoomStyle
} from "./types.ts";

interface RuntimeConfig {
  origin: string;
  token: string;
}

let runtimeConfig: RuntimeConfig | null = null;
let bootstrapPromise: Promise<RuntimeConfig> | null = null;

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function bootstrapRuntime(): Promise<RuntimeConfig> {
  if (runtimeConfig) return runtimeConfig;
  if (bootstrapPromise) return bootstrapPromise;
  bootstrapPromise = (async () => {
    let config: RuntimeConfig;
    if (isTauri()) {
      config = await invoke<RuntimeConfig>("runtime_config");
    } else {
      const response = await fetch("/__atris/bootstrap", {
        method: "GET",
        headers: { "x-atris-bootstrap": "1" },
        cache: "no-store"
      });
      if (!response.ok) {
        throw new Error(`Bootstrap failed (${response.status})`);
      }
      config = (await response.json()) as RuntimeConfig;
    }
    if (!config.origin || !config.token) {
      throw new Error("Invalid runtime configuration");
    }
    runtimeConfig = config;
    return config;
  })();
  try {
    return await bootstrapPromise;
  } catch (err) {
    bootstrapPromise = null;
    throw err;
  }
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const cfg = await bootstrapRuntime();
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${cfg.token}`);
  if (init.body && !(init.body instanceof ArrayBuffer) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(`${cfg.origin}${path}`, {
    ...init,
    headers,
    cache: "no-store"
  });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: string; message?: string };
      message = payload.message || payload.error || message;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function listSounds() {
  return apiRequest<Array<{id:string;name:string}>>("/api/v2/sounds");
}

export function deleteSound(id:string) {
  return apiRequest<void>("/api/v2/sounds/" + encodeURIComponent(id), {method:"DELETE"});
}

export function overlayUrl(id:string) {
  return soundUrl(id).replace("/api/v2/sounds/","/api/v2/overlays/");
}

export function soundUrl(id:string) {
  if (!runtimeConfig) return "";
  return runtimeConfig.origin + "/api/v2/sounds/" + encodeURIComponent(id) + "/stream?token=" + encodeURIComponent(runtimeConfig.token);
}

export async function pickSoundFile(): Promise<string | null> {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".wav,.mp3,.ogg,.m4a,.flac,.aac,.opus";
  const audio = await new Promise<File | null>(resolve => {
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  if (!audio) return null;
  if (audio.size > 12*1024*1024) throw new Error("12 MB");
  const data = await new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(audio);
  });
  const entry = await apiRequest<{id:string}>("/api/v2/sounds",{method:"POST",body:JSON.stringify({name:audio.name,data})});
  return entry.id;
}

export function resolveAuthedApiUrl(relativePathWithQuery: string): string {
  if (!runtimeConfig) return relativePathWithQuery;
  const sep = relativePathWithQuery.includes("?") ? "&" : "?";
  return `${runtimeConfig.origin}${relativePathWithQuery}${sep}token=${encodeURIComponent(runtimeConfig.token)}`;
}

export function getMediaStreamUrl(projectId: string, mediaId: string): string {
  if (!runtimeConfig) return "";
  const encodedToken = encodeURIComponent(runtimeConfig.token);
  return `${runtimeConfig.origin}/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/stream?token=${encodedToken}`;
}

export function getMediaThumbUrl(projectId: string, mediaId: string): string {
  if (!runtimeConfig) return "";
  const encodedToken = encodeURIComponent(runtimeConfig.token);
  return `${runtimeConfig.origin}/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/thumb?token=${encodedToken}`;
}

export function getSegmentStreamUrl(projectId: string, segmentId: string): string {
  if (!runtimeConfig) return "";
  const encodedToken = encodeURIComponent(runtimeConfig.token);
  return `${runtimeConfig.origin}/api/v2/projects/${encodeURIComponent(projectId)}/segments/${encodeURIComponent(segmentId)}/stream?token=${encodedToken}`;
}

export function getSegmentThumbUrl(projectId: string, segmentId: string, cacheKey?: string | number): string {
  if (!runtimeConfig) return "";
  const encodedToken = encodeURIComponent(runtimeConfig.token);
  const suffix = cacheKey !== undefined ? `&v=${encodeURIComponent(String(cacheKey))}` : "";
  return `${runtimeConfig.origin}/api/v2/projects/${encodeURIComponent(projectId)}/segments/${encodeURIComponent(segmentId)}/thumb?token=${encodedToken}${suffix}`;
}

/* ── Window & Native Dialog Bridges ── */
export async function windowMinimize(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().minimize();
  } catch {
    // ignore outside desktop
  }
}

export async function windowToggleMaximize(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().toggleMaximize();
  } catch {
    // ignore outside desktop
  }
}

export async function windowClose(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().close();
  } catch {
    // ignore outside desktop
  }
}

export async function windowStartDragging(): Promise<void> {
  if (!isTauri()) return;
  try {
    await getCurrentWindow().startDragging();
  } catch {
    // ignore outside desktop
  }
}

export async function pickWorkspaceFolder(currentPath?: string): Promise<string | null> {
  if (isTauri()) {
    const picked = await invoke<string | null>("native_pick_workspace_folder");
    return picked ?? null;
  }
  const entered = window.prompt("Workspace folder path:", currentPath ?? "");
  return entered && entered.trim() ? entered.trim() : null;
}

export async function pickVideoFilesNative(): Promise<string[] | null> {
  if (isTauri()) {
    const paths = await invoke<string[]>("native_pick_video_files");
    return Array.isArray(paths) ? paths : [];
  }
  return null;
}

/* ── Native Updater Bridges ── */
const FALLBACK_APP_VERSION = "1.0.0";

export async function getAppVersion(): Promise<string> {
  if (!isTauri()) return FALLBACK_APP_VERSION;
  try {
    const version = await getVersion();
    return typeof version === "string" && version.trim() ? version.trim() : FALLBACK_APP_VERSION;
  } catch {
    return FALLBACK_APP_VERSION;
  }
}

function extractUpdaterErrorCode(err: unknown): string {
  if (typeof err === "string") return err.trim();
  if (err instanceof Error) return err.message.trim();
  return "update_failed";
}

export async function prepareNativeUpdate(): Promise<PrepareNativeUpdateResult> {
  if (!isTauri()) {
    return { status: "development" };
  }
  try {
    const version = await invoke<string | null>("native_prepare_update");
    if (typeof version === "string" && version.trim()) {
      return { status: "ready", version: version.trim() };
    }
    return { status: "up_to_date" };
  } catch (err) {
    const code = extractUpdaterErrorCode(err);
    if (code === "update_development") return { status: "development" };
    if (code === "update_package_manager") return { status: "package_manager" };
    if (code === "update_busy") return { status: "busy" };
    if (code === "update_download_failed") {
      return { status: "error", error: "update_download_failed" };
    }
    if (code === "update_failed") {
      return { status: "error", error: "update_failed" };
    }
    return { status: "error", error: code || "update_failed" };
  }
}

export async function installNativeUpdate(): Promise<void> {
  if (!isTauri()) return;
  await invoke<void>("native_install_update");
}

export function listenUpdateProgress(cb: (payload: UpdateProgressPayload) => void): () => void {
  if (!isTauri()) return () => {};
  let active = true;
  let unlisten: (() => void) | null = null;
  void listen<UpdateProgressPayload>("atris-share://update-progress", (event) => {
    if (!active || !event.payload) return;
    const downloaded = typeof event.payload.downloaded === "number" ? event.payload.downloaded : 0;
    const total = typeof event.payload.total === "number" ? event.payload.total : null;
    cb({ downloaded, total });
  })
    .then((fn) => {
      if (!active) {
        fn();
      } else {
        unlisten = fn;
      }
    })
    .catch(() => {
      // ignore outside native event bridge
    });
  return () => {
    active = false;
    if (unlisten) {
      unlisten();
      unlisten = null;
    }
  };
}

export function pickVideoFilesBrowser(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v";
    input.style.display = "none";
    input.onchange = () => {
      const files = input.files ? Array.from(input.files) : [];
      input.remove();
      resolve(files);
    };
    input.oncancel = () => {
      input.remove();
      resolve([]);
    };
    document.body.appendChild(input);
    input.click();
  });
}

/* ── Settings API ── */
function normalizeSettings(raw: AppSettings & {
  mediaTools?: {
    ffmpeg?: string | boolean | null;
    ffprobe?: string | boolean | null;
    whisper?: string | boolean | null;
    ffmpegAvailable?: boolean;
    ffprobeAvailable?: boolean;
    whisperAvailable?: boolean;
    ffmpegSource?: "managed" | "system" | null;
    ffprobeSource?: "managed" | "system" | null;
    whisperSource?: "managed" | "system" | null;
    whisperModel?: WhisperModelId | null;
    whisperModelInstalled?: boolean;
    installedWhisperModels?: WhisperModelId[];
  };
}): AppSettings {
  const mt = raw.mediaTools;
  if (!mt) return raw as AppSettings;
  return {
    ...raw,
    mediaTools: {
      ffmpegAvailable: Boolean(mt.ffmpegAvailable ?? mt.ffmpeg),
      ffprobeAvailable: Boolean(mt.ffprobeAvailable ?? mt.ffprobe),
      whisperAvailable: Boolean(mt.whisperAvailable ?? mt.whisper),
      ffmpegSource: mt.ffmpegSource ?? null,
      ffprobeSource: mt.ffprobeSource ?? null,
      whisperSource: mt.whisperSource ?? null,
      whisperModel: mt.whisperModel ?? null,
      whisperModelInstalled: Boolean(mt.whisperModelInstalled),
      installedWhisperModels: Array.isArray(mt.installedWhisperModels)
        ? mt.installedWhisperModels
        : []
    }
  };
}

export async function getSettings(): Promise<AppSettings> {
  const raw = await apiRequest<AppSettings>("/api/v2/settings");
  return normalizeSettings(raw);
}

export async function updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
  const raw = await apiRequest<AppSettings>("/api/v2/settings", {
    method: "PATCH",
    body: JSON.stringify(patch)
  });
  return normalizeSettings(raw);
}

/* ── Response Normalizers (Backend v2 -> Frontend) ── */
function normalizeMedia(
  raw: MediaItem & {
    bytes?: number;
    parent_media_id?: string | null;
    blueprint_id?: string | null;
  }
): MediaItem {
  const role: MediaRole =
    raw.role === "produced" || raw.role === "short" ? raw.role : "raw";
  return {
    ...raw,
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : (raw.bytes ?? 0),
    role,
    parentMediaId: raw.parentMediaId ?? raw.parent_media_id ?? null,
    blueprintId: raw.blueprintId ?? raw.blueprint_id ?? null
  };
}

function normalizeSegment(
  raw: TimelineSegment & { parent_media_id?: string | null; asset_path?: string | null }
): TimelineSegment {
  return {
    ...raw,
    parentMediaId: raw.parentMediaId ?? raw.parent_media_id ?? null,
    assetPath: raw.assetPath ?? raw.asset_path ?? null
  };
}

function normalizeExport(raw: ExportItem & { bytes?: number; fileExists?: boolean }): ExportItem {
  return {
    ...raw,
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : (raw.bytes ?? 0),
    fileExists: typeof raw.fileExists === "boolean" ? raw.fileExists : true
  };
}

type RawJob = JobItem & {
  kind?: string;
  resource_class?: ResourceClass;
  conflict_key?: string | null;
  queue_reason?: QueueReason;
  project_title?: string | null;
  channel_id?: string | null;
};

function normalizeJob(raw: RawJob): JobItem {
  return {
    ...raw,
    type: raw.type ?? raw.kind ?? "ai_generate",
    resourceClass: raw.resourceClass ?? raw.resource_class ?? "heavy",
    conflictKey: raw.conflictKey ?? raw.conflict_key ?? null,
    queueReason: raw.queueReason ?? raw.queue_reason ?? null,
    projectTitle: raw.projectTitle ?? raw.project_title ?? null,
    channelId: raw.channelId ?? raw.channel_id ?? null
  };
}

type RawRevision = V2Revision & {
  project_id?: string;
  target_type?: RevisionTargetType;
  target_id?: string;
  version_number?: number;
  timestamp_sec?: number | null;
  start_sec?: number | null;
  end_sec?: number | null;
  aspect_ratio?: AspectRatio;
  hook_score?: number;
  is_active?: boolean | number;
  created_at?: string;
};

function normalizeRevision(raw: RawRevision): V2Revision {
  return {
    id: raw.id,
    projectId: raw.projectId ?? raw.project_id ?? "",
    targetType: raw.targetType ?? raw.target_type ?? "video",
    targetId: raw.targetId ?? raw.target_id ?? "",
    versionNumber: raw.versionNumber ?? raw.version_number ?? 1,
    label: raw.label,
    instruction: raw.instruction ?? "",
    preset: raw.preset ?? null,
    timestampSec: raw.timestampSec ?? raw.timestamp_sec ?? null,
    startSec: raw.startSec ?? raw.start_sec ?? null,
    endSec: raw.endSec ?? raw.end_sec ?? null,
    aspectRatio: raw.aspectRatio ?? raw.aspect_ratio ?? "9:16",
    hookScore: raw.hookScore ?? raw.hook_score ?? 80,
    isActive: Boolean(raw.isActive ?? raw.is_active),
    createdAt: raw.createdAt ?? raw.created_at ?? ""
  };
}

function normalizePackage(raw?: Partial<YouTubePackage> | null): YouTubePackage {
  return {
    title: raw?.title ?? "",
    description: raw?.description ?? "",
    tags: Array.isArray(raw?.tags) ? raw.tags : [],
    isShorts: Boolean(raw?.isShorts),
    privacyStatus: raw?.privacyStatus ?? "private",
    publishAt: raw?.publishAt ?? null,
    categoryId: raw?.categoryId ?? "22",
    madeForKids: Boolean(raw?.madeForKids),
    containsSyntheticMedia: Boolean(raw?.containsSyntheticMedia),
    defaultLanguage: typeof raw?.defaultLanguage === "string" && raw.defaultLanguage ? raw.defaultLanguage : "tr",
    thumbnailBrief: typeof raw?.thumbnailBrief === "string" ? raw.thumbnailBrief : "",
    relatedVideoId: typeof raw?.relatedVideoId === "string" ? raw.relatedVideoId : null,
    relatedVideoTitle: typeof raw?.relatedVideoTitle === "string" ? raw.relatedVideoTitle : "",
    thumbnailDataUrl: raw?.thumbnailDataUrl ?? null,
    titleOptions: Array.isArray(raw?.titleOptions) ? raw.titleOptions : [],
    thumbnailOptions: Array.isArray(raw?.thumbnailOptions) ? raw.thumbnailOptions : [],
    playlistIds: Array.isArray(raw?.playlistIds) ? raw.playlistIds : [],
    pinnedComment: typeof raw?.pinnedComment === "string" ? raw.pinnedComment : ""
  };
}

function normalizeProject(
  raw: ProjectDetail & {
    channel_id?: string | null;
    media?: Array<MediaItem & { bytes?: number }>;
    exports?: Array<ExportItem & { bytes?: number }>;
    revisions?: RawRevision[];
  }
): ProjectDetail {
  return {
    ...raw,
    channelId: raw.channelId ?? raw.channel_id ?? null,
    pace: raw.pace ?? "fast",
    targetClips: raw.targetClips ?? (raw.format === "shorts" ? Math.max(raw.segments?.length ?? 1, 1) : 1),
    media: (raw.media ?? []).map(normalizeMedia),
    exports: (raw.exports ?? []).map(normalizeExport),
    segments: (raw.segments ?? []).map(normalizeSegment),
    revisions: (raw.revisions ?? []).map(normalizeRevision),
    shorts: Array.isArray(raw.shorts) ? raw.shorts : [],
    youtubePackage: normalizePackage(raw.youtubePackage)
  };
}

function normalizeChannel(raw: YouTubeChannel): YouTubeChannel {
  return {
    ...raw,
    uploadDefaults: raw.uploadDefaults ?? null
  };
}

function normalizeHub(raw: YouTubeHubState): YouTubeHubState {
  return {
    ...raw,
    channels: Array.isArray(raw.channels) ? raw.channels.map(normalizeChannel) : []
  };
}

/* ── YouTube Hub API ── */
export async function getYouTubeHub(): Promise<YouTubeHubState> {
  const res = await apiRequest<YouTubeHubState>("/api/v2/youtube/hub");
  return normalizeHub(res);
}

export async function saveYouTubeClientJson(clientJson: unknown): Promise<{ clientConfigured: boolean }> {
  return apiRequest<{ clientConfigured: boolean }>("/api/v2/youtube/client", {
    method: "POST",
    body: JSON.stringify(clientJson)
  });
}

export async function createLocalYouTubeChannel(payload: {
  title: string;
  handle?: string;
}): Promise<YouTubeHubState> {
  const res = await apiRequest<Partial<YouTubeHubState>>("/api/v2/youtube/channels/local", {
    method: "POST",
    body: JSON.stringify(payload)
  });
  return Array.isArray(res?.channels) ? normalizeHub(res as YouTubeHubState) : getYouTubeHub();
}

export async function connectYouTubeChannel(): Promise<{ authUrl?: string; state?: string; message?: string }> {
  return apiRequest<{ authUrl?: string; state?: string; message?: string }>("/api/v2/youtube/connect", {
    method: "POST",
    body: JSON.stringify({})
  });
}

export async function selectYouTubeChannel(channelId: string): Promise<YouTubeHubState> {
  const res = await apiRequest<Partial<YouTubeHubState>>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/select`,
    { method: "POST" }
  );
  return Array.isArray(res?.channels) ? normalizeHub(res as YouTubeHubState) : getYouTubeHub();
}

export async function checkYouTubeChannel(channelId: string): Promise<YouTubeHubState> {
  const res = await apiRequest<Partial<YouTubeHubState>>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/check`,
    { method: "POST" }
  );
  return Array.isArray(res?.channels) ? normalizeHub(res as YouTubeHubState) : getYouTubeHub();
}

export async function disconnectYouTubeChannel(channelId: string): Promise<YouTubeHubState> {
  const res = await apiRequest<Partial<YouTubeHubState>>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}`,
    { method: "DELETE" }
  );
  return Array.isArray(res?.channels) ? normalizeHub(res as YouTubeHubState) : getYouTubeHub();
}

export async function updateChannelDefaults(
  channelId: string,
  defaults: ChannelUploadDefaults
): Promise<YouTubeChannel> {
  const res = await apiRequest<YouTubeChannel>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/defaults`,
    {
      method: "PATCH",
      body: JSON.stringify(defaults)
    }
  );
  return normalizeChannel(res);
}

function normalizeChannelVideo(raw: Partial<ChannelVideo> & Record<string, unknown>): ChannelVideo {
  return {
    id: String(raw.id ?? ""),
    channelId: String(raw.channelId ?? raw.channel_id ?? ""),
    youtubeVideoId: String(raw.youtubeVideoId ?? raw.youtube_video_id ?? ""),
    title: String(raw.title ?? ""),
    thumbnailUrl: (raw.thumbnailUrl ?? raw.thumbnail_url ?? null) as string | null,
    publishedAt: (raw.publishedAt ?? raw.published_at ?? null) as string | null,
    durationSec: Number(raw.durationSec ?? raw.duration_sec ?? 0),
    isShort: Boolean(raw.isShort ?? raw.is_short),
    privacyStatus: (raw.privacyStatus ?? raw.privacy_status ?? null) as PrivacyStatus | null,
    publishAt: (raw.publishAt ?? raw.publish_at ?? null) as string | null,
    views: Number(raw.views ?? 0),
    likes: Number(raw.likes ?? 0),
    comments: Number(raw.comments ?? 0),
    shares: Number(raw.shares ?? 0),
    avgViewDurationSec:
      raw.avgViewDurationSec !== undefined
        ? (raw.avgViewDurationSec as number | null)
        : raw.avg_view_duration_sec !== undefined
          ? (raw.avg_view_duration_sec as number | null)
          : null,
    avgViewPercentage:
      raw.avgViewPercentage !== undefined
        ? (raw.avgViewPercentage as number | null)
        : raw.avg_view_percentage !== undefined
          ? (raw.avg_view_percentage as number | null)
          : null,
    subscribersGained: Number(raw.subscribersGained ?? raw.subscribers_gained ?? 0),
    syncedAt: String(raw.syncedAt ?? raw.synced_at ?? "")
  };
}

export async function getChannelAnalytics(channelId: string): Promise<ChannelAnalyticsResponse> {
  const res = await apiRequest<ChannelAnalyticsResponse>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/analytics`
  );
  return {
    editHistory: res.editHistory ?? [],
    summary: {
      totalVideos: res.summary?.totalVideos ?? 0,
      shortsCount: res.summary?.shortsCount ?? 0,
      longformCount: res.summary?.longformCount ?? 0,
      totalViews: res.summary?.totalViews ?? 0,
      avgRetentionPct: res.summary?.avgRetentionPct ?? null,
      avgEngagementPct: res.summary?.avgEngagementPct ?? null,
      lastSyncedAt: res.summary?.lastSyncedAt ?? null
    },
    videos: Array.isArray(res.videos) ? res.videos.map((v) => normalizeChannelVideo(v as unknown as Record<string, unknown>)) : [],
    strategy: {
      optimalShortDurationSec: res.strategy?.optimalShortDurationSec ?? 28,
      recommendedPacing: res.strategy?.recommendedPacing ?? "fast",
      topKeywords: Array.isArray(res.strategy?.topKeywords) ? res.strategy.topKeywords : [],
      shortsAvgViews: res.strategy?.shortsAvgViews ?? 0,
      longformAvgViews: res.strategy?.longformAvgViews ?? 0,
      shortsAvgRetentionPct: res.strategy?.shortsAvgRetentionPct ?? null,
      longformAvgRetentionPct: res.strategy?.longformAvgRetentionPct ?? null,
      insights: Array.isArray(res.strategy?.insights) ? res.strategy.insights : [],
      topClipCandidates: Array.isArray(res.strategy?.topClipCandidates)
        ? res.strategy.topClipCandidates.map((v) => normalizeChannelVideo(v as unknown as Record<string, unknown>))
        : []
    }
  };
}

export async function syncChannelAnalytics(channelId: string): Promise<{ job: JobItem }> {
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/sync`,
    { method: "POST" }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function getLiveYouTubeVideo(
  channelId: string,
  videoId: string
): Promise<LiveYouTubeVideoDetail> {
  return apiRequest<LiveYouTubeVideoDetail>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}`
  );
}

export async function updateLiveYouTubeVideo(
  channelId: string,
  videoId: string,
  payload: UpdateLiveVideoPayload
): Promise<{
  ok: boolean;
  video: LiveYouTubeVideoDetail;
  thumbnailUploaded: boolean;
  warnings: string[];
}> {
  return apiRequest<{
    ok: boolean;
    video: LiveYouTubeVideoDetail;
    thumbnailUploaded: boolean;
    warnings: string[];
  }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload)
    }
  );
}

export async function suggestLiveYouTubeVideoAi(
  channelId: string,
  videoId: string,
  payload: {
    target: "titles" | "description" | "thumbnail" | "all";
    currentTitle: string;
    currentDescription: string;
    currentTags: string[];
    brief?: string;
    referenceThumbnailUrl?: string | null;
    isShort?: boolean;
  }
): Promise<LiveVideoAiSuggestResponse> {
  return apiRequest<LiveVideoAiSuggestResponse>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/videos/${encodeURIComponent(videoId)}/ai-suggest`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
}

/* ── Smart Queue API ── */
export async function getQueue(): Promise<QueueState> {
  const res = await apiRequest<{
    limits?: Partial<QueueLimits>;
    running?: RawJob[];
    queued?: RawJob[];
    recent?: RawJob[];
  }>("/api/v2/queue");
  return {
    limits: {
      maxHeavy: typeof res.limits?.maxHeavy === "number" ? res.limits.maxHeavy : 1,
      maxLight: typeof res.limits?.maxLight === "number" ? res.limits.maxLight : 4
    },
    running: (res.running ?? []).map(normalizeJob),
    queued: (res.queued ?? []).map(normalizeJob),
    recent: (res.recent ?? []).map(normalizeJob)
  };
}

export async function updateQueueLimits(patch: Partial<QueueLimits>): Promise<QueueLimits> {
  const res = await apiRequest<{ limits?: QueueLimits } & Partial<QueueLimits>>("/api/v2/queue/limits", {
    method: "PATCH",
    body: JSON.stringify(patch)
  });
  const limits = res.limits ?? res;
  return {
    maxHeavy: typeof limits.maxHeavy === "number" ? limits.maxHeavy : 1,
    maxLight: typeof limits.maxLight === "number" ? limits.maxLight : 4
  };
}

export async function cancelQueueJob(jobId: string): Promise<void> {
  await apiRequest<unknown>(`/api/v2/queue/${encodeURIComponent(jobId)}/cancel`, {
    method: "POST"
  });
}

export async function retryQueueJob(jobId: string): Promise<void> {
  await apiRequest<unknown>(`/api/v2/queue/${encodeURIComponent(jobId)}/retry`, {
    method: "POST"
  });
}

/* ── Projects API ── */
export async function listProjects(channelId?: string | null): Promise<ProjectSummary[]> {
  const query = channelId ? `?channelId=${encodeURIComponent(channelId)}` : "";
  const res = await apiRequest<Array<ProjectSummary & { channel_id?: string | null }> | { projects: Array<ProjectSummary & { channel_id?: string | null }> }>(
    `/api/v2/projects${query}`
  );
  const items = Array.isArray(res) ? res : (res.projects ?? []);
  return items.map((p) => ({
    ...p,
    channelId: p.channelId ?? p.channel_id ?? null,
    coverMediaId: p.coverMediaId ?? null,
    coverHasThumbnail: Boolean(p.coverHasThumbnail)
  }));
}

export async function createProject(payload: {
  title: string;
  format?: ProjectFormat;
  channelId?: string | null;
}): Promise<ProjectDetail> {
  const res = await apiRequest<ProjectDetail>("/api/v2/projects", {
    method: "POST",
    body: JSON.stringify({
      title: payload.title,
      format: payload.format ?? "shorts",
      ...(payload.channelId ? { channelId: payload.channelId } : {})
    })
  });
  return normalizeProject(res);
}

export async function getProject(projectId: string): Promise<ProjectDetail> {
  const res = await apiRequest<ProjectDetail>(`/api/v2/projects/${encodeURIComponent(projectId)}`);
  return normalizeProject(res);
}

export async function updateProject(
  projectId: string,
  patch: UpdateProjectPatch
): Promise<ProjectDetail> {
  const wirePatch: Record<string, unknown> = {};
  if (patch.title !== undefined) wirePatch.title = patch.title;
  if (patch.format !== undefined) wirePatch.format = patch.format;
  if (patch.channelId !== undefined) wirePatch.channelId = patch.channelId;
  if (patch.youtubePackage !== undefined) wirePatch.youtubePackage = patch.youtubePackage;
  if (patch.segments !== undefined) {
    wirePatch.segments = patch.segments.map((s) => ({
      ...(s.id ? { id: s.id } : {}),
      mediaId: s.mediaId,
      label: s.label,
      startSec: s.startSec,
      endSec: s.endSec,
      aspectRatio: s.aspectRatio,
      hookScore: s.hookScore,
      included: s.included,
      orderIndex: s.orderIndex,
      ...(s.parentMediaId !== undefined ? { parentMediaId: s.parentMediaId } : {}),
      transition:s.transition ?? null,
      zoomAtSec:s.zoomAtSec ?? null,
      ...(s.assetPath !== undefined ? { assetPath: s.assetPath } : {})
    }));
  }
  const res = await apiRequest<ProjectDetail>(`/api/v2/projects/${encodeURIComponent(projectId)}`, {
    method: "PATCH",
    body: JSON.stringify(wirePatch)
  });
  return normalizeProject(res);
}

export async function deleteProject(projectId: string): Promise<void> {
  await apiRequest<void>(`/api/v2/projects/${encodeURIComponent(projectId)}`, {
    method: "DELETE"
  });
}

export async function deleteExport(
  projectId: string,
  exportId: string
): Promise<{
  ok: boolean;
  deletedExportId: string;
  deletedMediaIds: string[];
  fileErrors?: string[];
}> {
  return apiRequest<{
    ok: boolean;
    deletedExportId: string;
    deletedMediaIds: string[];
    fileErrors?: string[];
  }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/exports/${encodeURIComponent(exportId)}`,
    { method: "DELETE" }
  );
}

/* ── Media API ── */
export async function importMediaPaths(
  projectId: string,
  paths: string[],
  mode: ImportMode
): Promise<{ media: MediaItem[] }> {
  return apiRequest<{ media: MediaItem[] }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/import-paths`,
    {
      method: "POST",
      body: JSON.stringify({ paths, mode })
    }
  );
}

export async function uploadMediaFile(projectId: string, file: File): Promise<MediaItem> {
  const cfg = await bootstrapRuntime();
  const buffer = await file.arrayBuffer();
  const response = await fetch(
    `${cfg.origin}/api/v2/projects/${encodeURIComponent(projectId)}/media/upload?filename=${encodeURIComponent(file.name)}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        "Content-Type": file.type || "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name)
      },
      body: buffer
    }
  );
  if (!response.ok) {
    let message = `Upload failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string; message?: string };
      message = data.message || data.error || message;
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  const data = (await response.json()) as (MediaItem & { bytes?: number }) | { media: MediaItem & { bytes?: number } };
  return normalizeMedia("media" in data ? data.media : data);
}

export async function deleteMedia(
  projectId: string,
  mediaId: string
): Promise<{ ok?: boolean; deletedMediaIds?: string[] }> {
  return apiRequest<{ ok?: boolean; deletedMediaIds?: string[] }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}`,
    { method: "DELETE" }
  );
}

/* ── AI, Jobs, Render & Publish API ── */
export async function generateAiEdit(
  projectId: string,
  payload: {
    format: ProjectFormat;
    targetClips: number;
    pace: PaceMode;
    language: "tr" | "en";
    blueprintId?: string | null;
    sourceMediaId?: string | null;
    note?: string | null;
    autoRender?: boolean;
    temporaryBlueprint?: import("./types.ts").V2Blueprint;
    memoryChannelId?:string;
    alternative?: boolean;
    visualReview?: boolean;
    reviewFirst?: boolean;
    approvedChannelId?: string;
    shortTargetSec?: number;
  }
): Promise<{ job: JobItem }> {
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/ai/generate`,
    {
      method: "POST",
      body: JSON.stringify({
        format: payload.format,
        targetClips: payload.targetClips,
        pacing: payload.pace,
        language: payload.language,
        ...(payload.blueprintId ? { blueprintId: payload.blueprintId } : {}),
        ...(payload.sourceMediaId ? { sourceMediaId: payload.sourceMediaId } : {}),
        ...(payload.note?.trim() ? { note: payload.note.trim() } : {}),
        alternative: payload.alternative,
        memoryChannelId:payload.memoryChannelId,
        temporaryBlueprint: payload.temporaryBlueprint && (({name,kind,targetDurationSec,splitMode,structure,rulesText,audioSfxNotes})=>
          ({name,kind,targetDurationSec,splitMode,structure,rulesText,audioSfxNotes}))(payload.temporaryBlueprint),
        visualReview: payload.visualReview,
        reviewFirst: payload.reviewFirst,
        approvedChannelId: payload.approvedChannelId,
        shortTargetSec: payload.shortTargetSec,
        ...(payload.autoRender !== undefined ? { autoRender: payload.autoRender } : {})
      })
    }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function decideEdit(projectId: string, jobId: string, accept: boolean, alternative=false) {
  return normalizeProject(await apiRequest<ProjectDetail>(
    "/api/v2/projects/" + encodeURIComponent(projectId) + "/ai/" + encodeURIComponent(jobId) + (accept ? alternative ? "/accept-alternative" : "/accept" : "/dismiss"),
    { method: "POST", body: "{}" }
  ));
}

export async function getProjectJobs(projectId: string): Promise<JobItem[]> {
  const res = await apiRequest<RawJob[] | { jobs: RawJob[] }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/jobs`
  );
  const list = Array.isArray(res) ? res : (res.jobs ?? []);
  return list.map(normalizeJob);
}

export async function renderProjectExport(
  projectId: string,
  payload: {
    segmentIds: string[];
    aspectRatio: AspectRatio;
    label: string;
    framingMode?: VerticalFramingMode;
    zoomStyle?: ZoomStyle;
    zoomStrength?: number;
    sfx?: SfxLevel;
    captions?: CaptionsMode;
    animatedCaptions?: boolean;
    customSoundId?: string | null;
    overlayId?: string | null;
    blueprintId?: string | null;
  }
): Promise<{ export?: ExportItem; job?: JobItem }> {
  const res = await apiRequest<RawJob | { export?: ExportItem; job?: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/render`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  if ("id" in res && typeof res.id === "string") {
    return { job: normalizeJob(res) };
  }
  const wrapped = res as { export?: ExportItem; job?: RawJob };
  const out: { export?: ExportItem; job?: JobItem } = {};
  if (wrapped.export) out.export = wrapped.export;
  if (wrapped.job) out.job = normalizeJob(wrapped.job);
  return out;
}

export async function publishProjectExports(
  projectId: string,
  payload: { exportIds: string[]; channelId: string; approved: boolean }
): Promise<{ job?: JobItem; message?: string }> {
  const res = await apiRequest<RawJob | { job?: RawJob; message?: string }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/publish`,
    {
      method: "POST",
      body: JSON.stringify({
        approved: payload.approved,
        ...(payload.exportIds[0] ? { exportId: payload.exportIds[0] } : {}),
        ...(payload.channelId ? { channelId: payload.channelId } : {})
      })
    }
  );
  if ("id" in res && typeof res.id === "string") {
    const job = normalizeJob(res);
    const msg = job.error ?? job.message;
    return msg ? { job, message: msg } : { job };
  }
  const wrapped = res as { job?: RawJob; message?: string };
  const out: { job?: JobItem; message?: string } = {};
  if (wrapped.job) out.job = normalizeJob(wrapped.job);
  if (wrapped.message) out.message = wrapped.message;
  return out;
}

/* ── AI Providers & Revisions API ── */
export async function getAiProviders(options?: {
  refresh?: boolean;
}): Promise<AiProvidersResponse> {
  const query = options?.refresh ? "?refresh=1" : "";
  return apiRequest<AiProvidersResponse>(`/api/v2/ai/providers${query}`);
}

export async function installMediaTool(
  tool: "ffmpeg" | "whisper" | "all",
  whisperModel?: WhisperModelId
): Promise<{ job: JobItem }> {
  const body = whisperModel ? { tool, whisperModel } : { tool };
  const res = await apiRequest<RawJob | { job: RawJob }>("/api/v2/tools/install", {
    method: "POST",
    body: JSON.stringify(body)
  });
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function createRevision(
  projectId: string,
  body: {
    targetType: RevisionTargetType;
    targetId: string;
    instruction?: string;
    preset?: RevisionPreset | null;
    timestampSec?: number | null;
  }
): Promise<{ job: JobItem }> {
  const payload: Record<string, unknown> = {
    targetType: body.targetType,
    targetId: body.targetId
  };
  if (body.instruction !== undefined) payload.instruction = body.instruction;
  if (body.preset) payload.preset = body.preset;
  if (body.timestampSec !== undefined && body.timestampSec !== null) {
    payload.timestampSec = body.timestampSec;
  }
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/revisions`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function activateRevision(
  projectId: string,
  revisionId: string
): Promise<ProjectDetail> {
  const res = await apiRequest<ProjectDetail>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(revisionId)}/activate`,
    { method: "POST" }
  );
  return normalizeProject(res);
}

export async function deleteRevision(
  projectId: string,
  revisionId: string
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(revisionId)}`,
    { method: "DELETE" }
  );
}

/* ── AI Package & Channel Playlists API ── */
type RawPlaylist = Partial<ChannelPlaylist> & {
  channel_id?: string;
  item_count?: number;
};

function normalizePlaylist(raw: RawPlaylist): ChannelPlaylist {
  const privacy = raw.privacy === "unlisted" || raw.privacy === "private" ? raw.privacy : "public";
  return {
    id: raw.id ?? "",
    channelId: raw.channelId ?? raw.channel_id ?? "",
    title: raw.title ?? "",
    privacy,
    itemCount: typeof raw.itemCount === "number" ? raw.itemCount : (raw.item_count ?? 0)
  };
}

export async function generatePackagePart(
  projectId: string,
  payload: { target: PackageAiTarget; brief?: string }
): Promise<{ job: JobItem }> {
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/package/generate`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function uploadCustomThumbnail(
  projectId: string,
  payload: { dataUrl: string; label?: string }
): Promise<{ thumbnail: ThumbnailOption; project: ProjectDetail }> {
  const res = await apiRequest<{ thumbnail: ThumbnailOption; project: ProjectDetail }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/thumbnail/upload`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  return { thumbnail: res.thumbnail, project: normalizeProject(res.project) };
}

export async function captureVideoThumbnail(
  projectId: string,
  payload: { mediaId: string; timestampSec: number }
): Promise<{ thumbnail: ThumbnailOption; project: ProjectDetail }> {
  const res = await apiRequest<{ thumbnail: ThumbnailOption; project: ProjectDetail }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/thumbnail/capture`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  return { thumbnail: res.thumbnail, project: normalizeProject(res.project) };
}

export async function getChannelPlaylists(channelId: string): Promise<ChannelPlaylist[]> {
  const res = await apiRequest<RawPlaylist[] | { playlists: RawPlaylist[] }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/playlists`
  );
  const list = Array.isArray(res) ? res : (res.playlists ?? []);
  return list.map(normalizePlaylist);
}

export async function createChannelPlaylist(
  channelId: string,
  payload: { title: string; privacy?: "public" | "unlisted" | "private" }
): Promise<ChannelPlaylist> {
  const res = await apiRequest<RawPlaylist | { playlist: RawPlaylist }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/playlists`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  const item = "playlist" in res && res.playlist ? res.playlist : (res as RawPlaylist);
  return normalizePlaylist(item);
}

/* ── Channel Blueprints API ── */
type RawBlueprint = Partial<V2Blueprint> & {
  channel_id?: string;
  target_duration_sec?: number;
  split_mode?: BlueprintSplitMode;
  structure_json?: string;
  rules_text?: string;
  audio_sfx_notes?: string;
  is_default?: boolean | number;
  created_at?: string;
  updated_at?: string;
};

function normalizeBlueprintBlock(
  raw: Partial<BlueprintBlock> & Record<string, unknown>,
  index: number
): BlueprintBlock {
  const type: BlueprintBlockType =
    raw.type === "cold_open" ||
    raw.type === "intro" ||
    raw.type === "chapter" ||
    raw.type === "effects_audio" ||
    raw.type === "outro" ||
    raw.type === "custom"
      ? raw.type
      : "chapter";
  const label =
    (typeof raw.label === "string" && raw.label.trim()) ||
    (typeof raw.title === "string" && raw.title.trim()) ||
    "";
  const notes =
    (typeof raw.notes === "string" && raw.notes.trim()) ||
    (typeof raw.instructions === "string" && raw.instructions.trim()) ||
    "";
  const rawDuration = raw.durationSec ?? raw.durationHintSec ?? null;
  const durationSec =
    rawDuration === null || rawDuration === undefined || rawDuration === ""
      ? null
      : Number.isFinite(Number(rawDuration))
        ? Math.max(0, Number(rawDuration))
        : null;
  const assetPath =
    typeof raw.assetPath === "string" && raw.assetPath.trim()
      ? raw.assetPath.trim()
      : null;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `blk-${index + 1}`,
    type,
    label,
    durationSec,
    notes,
    assetPath
  };
}

function serializeBlueprintBlock(block: BlueprintBlock, index: number) {
  const label = (block.label || block.title || "").trim() || `Block ${index + 1}`;
  const notes = (block.notes || block.instructions || "").trim() || label;
  const durationSec =
    block.durationSec !== null && block.durationSec !== undefined && Number.isFinite(Number(block.durationSec))
      ? Math.max(0, Number(block.durationSec))
      : 0;
  return {
    id: block.id?.trim() || `blk-${index + 1}`,
    type: block.type,
    label,
    durationSec,
    notes,
    assetPath: block.assetPath?.trim() ? block.assetPath.trim() : null
  };
}

function normalizeBlueprint(raw: RawBlueprint): V2Blueprint {
  let rawStructure: Array<Partial<BlueprintBlock> & Record<string, unknown>> = [];
  if (Array.isArray(raw.structure)) {
    rawStructure = raw.structure as Array<Partial<BlueprintBlock> & Record<string, unknown>>;
  } else if (typeof raw.structure_json === "string") {
    try {
      const parsed = JSON.parse(raw.structure_json);
      if (Array.isArray(parsed)) rawStructure = parsed;
    } catch {
      rawStructure = [];
    }
  }
  const structure = rawStructure.map((b, i) => normalizeBlueprintBlock(b, i));
  const kind: BlueprintKind = raw.kind === "short" ? "short" : "video";
  const splitMode: BlueprintSplitMode =
    raw.splitMode === "single" || raw.splitMode === "scenes" || raw.splitMode === "chapters"
      ? raw.splitMode
      : raw.split_mode === "single" || raw.split_mode === "scenes"
        ? raw.split_mode
        : "chapters";
  return {
    id: String(raw.id ?? ""),
    channelId: String(raw.channelId ?? raw.channel_id ?? ""),
    name: String(raw.name ?? ""),
    kind,
    targetDurationSec: Number(raw.targetDurationSec ?? raw.target_duration_sec ?? (kind === "short" ? 30 : 1500)),
    splitMode,
    structure,
    rulesText: String(raw.rulesText ?? raw.rules_text ?? ""),
    audioSfxNotes: String(raw.audioSfxNotes ?? raw.audio_sfx_notes ?? ""),
    isDefault: Boolean(raw.isDefault ?? raw.is_default),
    createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
    updatedAt: String(raw.updatedAt ?? raw.updated_at ?? "")
  };
}

export async function listBlueprints(channelId: string): Promise<V2Blueprint[]> {
  const res = await apiRequest<RawBlueprint[] | { blueprints: RawBlueprint[] }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/blueprints`
  );
  const list = Array.isArray(res) ? res : (res.blueprints ?? []);
  return list.map(normalizeBlueprint);
}

export async function createBlueprint(
  channelId: string,
  payload: {
    name: string;
    kind: BlueprintKind;
    targetDurationSec: number;
    splitMode: BlueprintSplitMode;
    structure: BlueprintBlock[];
    rulesText?: string;
    audioSfxNotes?: string;
    isDefault?: boolean;
  }
): Promise<V2Blueprint> {
  const res = await apiRequest<RawBlueprint | { blueprint: RawBlueprint }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/blueprints`,
    {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        structure: payload.structure.map((b, i) => serializeBlueprintBlock(b, i))
      })
    }
  );
  const item = "blueprint" in res && res.blueprint ? res.blueprint : (res as RawBlueprint);
  return normalizeBlueprint(item);
}

export async function updateBlueprint(
  blueprintId: string,
  payload: Partial<{
    name: string;
    kind: BlueprintKind;
    targetDurationSec: number;
    splitMode: BlueprintSplitMode;
    structure: BlueprintBlock[];
    rulesText: string;
    audioSfxNotes: string;
    isDefault: boolean;
  }>
): Promise<V2Blueprint> {
  const res = await apiRequest<RawBlueprint | { blueprint: RawBlueprint }>(
    `/api/v2/blueprints/${encodeURIComponent(blueprintId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        ...payload,
        ...(payload.structure
          ? { structure: payload.structure.map((b, i) => serializeBlueprintBlock(b, i)) }
          : {})
      })
    }
  );
  const item = "blueprint" in res && res.blueprint ? res.blueprint : (res as RawBlueprint);
  return normalizeBlueprint(item);
}

export async function deleteBlueprint(blueprintId: string): Promise<void> {
  await apiRequest<unknown>(`/api/v2/blueprints/${encodeURIComponent(blueprintId)}`, {
    method: "DELETE"
  });
}

export async function generateBlueprintWithAi(
  channelId: string,
  payload: { kind: BlueprintKind; goal: string }
): Promise<V2Blueprint> {
  const res = await apiRequest<RawBlueprint | { blueprint: RawBlueprint }>(
    `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/blueprints/generate`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  const item = "blueprint" in res && res.blueprint ? res.blueprint : (res as RawBlueprint);
  return normalizeBlueprint(item);
}

export async function tuneBlueprintWithAi(
  blueprintId: string,
  instruction: string
): Promise<V2Blueprint> {
  const res = await apiRequest<RawBlueprint | { blueprint: RawBlueprint }>(
    `/api/v2/blueprints/${encodeURIComponent(blueprintId)}/ai-tune`,
    {
      method: "POST",
      body: JSON.stringify({ instruction })
    }
  );
  const item = "blueprint" in res && res.blueprint ? res.blueprint : (res as RawBlueprint);
  return normalizeBlueprint(item);
}

/* ── Shorts Studio 2.0 API ── */
export async function listShortDrafts(projectId: string): Promise<ShortDraft[]> {
  const res = await apiRequest<{ shorts?: ShortDraft[] } | ShortDraft[]>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts`
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res?.shorts) ? res.shorts : [];
}

export async function generateMultiShorts(
  projectId: string,
  payload: {
    count: number;
    sourceMediaId?: string;
    blueprintId?: string | null;
    framingMode?: VerticalFramingMode;
    zoomStyle?: ZoomStyle;
    zoomStrength?: number;
    sfx?: SfxLevel;
    captions?: CaptionsMode;
    animatedCaptions?: boolean;
    customSoundId?: string | null;
    overlayId?: string | null;
    autoReplay?: boolean;
    goalNote?: string;
    shortsPreset?: ShortsStylePreset;
    trackingTarget?: string | null;
    showHookBanner?: boolean;
    captionY?: number;
    hookY?: number;
    captionTheme?: CaptionTheme;
    freezeEffect?: FreezeEffectMode;
    hudPip?: HudPipConfig | null;
    replaceExisting?: boolean;
  }
): Promise<{ job: JobItem }> {
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/generate`,
    {
      method: "POST",
      body: JSON.stringify(payload)
    }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function updateShortDraft(
  projectId: string,
  shortId: string,
  patch: Partial<
    Pick<
      ShortDraft,
      | "title"
      | "hookText"
      | "startSec"
      | "endSec"
      | "framingMode"
      | "zoomStyle"
      | "zoomStrength"
      | "zoomHoldSec"
      | "zoomAtSec"
      | "zoomFocusX"
      | "zoomFocusY"
      | "trackingTarget"
      | "trackWaypoints"
      | "showHookBanner"
      | "captionY"
      | "hookY"
      | "captionTheme"
      | "freezeEffect"
      | "hudPip"
      | "captionWords"
      | "storyClips"
      | "captions"
      | "animatedCaptions"
      | "sfx"
      | "customSoundId"
      | "overlayId"
      | "autoReplay"
    >
  >
): Promise<ShortDraft> {
  return apiRequest<ShortDraft>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}`,
    {
      method: "PATCH",
      body: JSON.stringify(patch)
    }
  );
}

export async function trackShortCharacter(
  projectId: string,
  shortId: string,
  target: string
): Promise<ShortDraft> {
  return apiRequest<ShortDraft>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}/track`,
    {
      method: "POST",
      body: JSON.stringify({ target })
    }
  );
}

export async function previewShortDraft(
  projectId: string,
  shortId: string
): Promise<{ previewUrl: string; startSec: number; endSec: number; durationSec: number }> {
  const res = await apiRequest<{ previewUrl: string; startSec: number; endSec: number; durationSec: number }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}/preview`,
    { method: "POST", body: JSON.stringify({}) }
  );
  return {
    ...res,
    previewUrl: resolveAuthedApiUrl(res.previewUrl)
  };
}

export async function transcribeShortDraft(
  projectId: string,
  shortId: string
): Promise<ShortDraft> {
  return apiRequest<ShortDraft>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}/transcribe`,
    { method: "POST", body: JSON.stringify({}) }
  );
}

export async function createShortFromMoment(
  projectId: string,
  payload: {
    sourceMediaId: string;
    startSec: number;
    endSec: number;
    peakSec?: number;
    title?: string;
    hookText?: string;
    kind?: string;
    score?: number;
    framingMode?: VerticalFramingMode;
    captionTheme?: CaptionTheme;
    blueprintId?: string | null;
  }
): Promise<ShortDraft> {
  return apiRequest<ShortDraft>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/from-moment`,
    { method: "POST", body: JSON.stringify(payload) }
  );
}

export async function reviseShortDraft(
  projectId: string,
  shortId: string,
  instruction: string
): Promise<ShortDraft> {
  return apiRequest<ShortDraft>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}/revise`,
    {
      method: "POST",
      body: JSON.stringify({ instruction })
    }
  );
}

export async function deleteShortDraft(
  projectId: string,
  shortId: string
): Promise<{ ok: boolean; deletedShortId: string }> {
  return apiRequest<{ ok: boolean; deletedShortId: string }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/${encodeURIComponent(shortId)}`,
    { method: "DELETE" }
  );
}

export async function batchRenderShorts(
  projectId: string,
  shortIds: string[]
): Promise<{ jobs: JobItem[] }> {
  const res = await apiRequest<{ jobs?: RawJob[] } | RawJob[]>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/shorts/batch-render`,
    {
      method: "POST",
      body: JSON.stringify({ shortIds })
    }
  );
  const list = Array.isArray(res) ? res : (res.jobs ?? []);
  return { jobs: list.map(normalizeJob) };
}

export async function getMediaAnalysis(
  projectId: string,
  mediaId: string
): Promise<{ analysis: MediaAnalysisResult | null }> {
  return apiRequest<{ analysis: MediaAnalysisResult | null }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/analysis`
  );
}

export async function analyzeMedia(
  projectId: string,
  mediaId: string,
  force?: boolean
): Promise<{ job: JobItem }> {
  const res = await apiRequest<RawJob | { job: RawJob }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/analyze`,
    {
      method: "POST",
      body: JSON.stringify(force ? { force: true } : {})
    }
  );
  const job = "job" in res ? res.job : res;
  return { job: normalizeJob(job) };
}

export async function getTimelineLint(projectId: string): Promise<TimelineLintResult> {
  return apiRequest<TimelineLintResult>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/qc/lint`
  );
}

export async function getMediaQc(
  projectId: string,
  mediaId: string
): Promise<{ report: QualityReport | null }> {
  return apiRequest<{ report: QualityReport | null }>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/qc`
  );
}

export async function runMediaQc(
  projectId: string,
  mediaId: string,
  force?: boolean
): Promise<QualityReport> {
  return apiRequest<QualityReport>(
    `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/qc`,
    {
      method: "POST",
      body: JSON.stringify(force ? { force: true } : {})
    }
  );
}

export async function openExternalUrl(url: string): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed.startsWith("https://")) return;
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke<void>("native_open_external_url", { url: trimmed });
    return;
  }
  window.open(trimmed, "_blank", "noopener,noreferrer");
}
