export type ThemeMode = "dark" | "light" | "system";
export type Language = "tr" | "en";
export type ImportMode = "copy" | "move";
export type UpdateMode = "notify" | "auto" | "manual";
export type AudioProfile =
  | "auto"
  | "single"
  | "obs_game_discord_mic"
  | "obs_discord_game_mic";
export type ProjectFormat = "shorts" | "long" | "montage";
export type PaceMode = "fast" | "balanced" | "story";
export type AspectRatio = "9:16" | "16:9";
export type PrivacyStatus = "private" | "unlisted" | "public" | "scheduled";
export type ChannelStatus = "connected" | "expired" | "missing_permissions" | "disconnected";
export type StudioStep = 1 | 2 | 3 | 4;
export type StudioLayoutMode = "balanced" | "gallery" | "timeline";
export type AppStage = "hub" | "drafts" | "studio";
export type DraftFilter = "all" | "drafts" | "ready";
export type ResourceClass = "heavy" | "light";
export type QueueReason = "resource_limit" | "project_conflict" | null;
export type AiProviderId = "auto" | "local" | "agy" | "codex" | "opencode";
export type PackageAiTarget = "all" | "titles" | "description" | "thumbnails";
export type RevisionTargetType = "video" | "short";
export type RevisionPreset =
  | "tighter_hook"
  | "faster_pace"
  | "add_captions"
  | "punchier_audio"
  | "reframe_9_16";

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiProviderInfo {
  id: AiProviderId;
  label: string;
  available: boolean;
  defaultModel: string | null;
  models: AiModelOption[];
}

export interface AiProvidersResponse {
  activeProvider: AiProviderId;
  activeModel: string | null;
  providers: AiProviderInfo[];
}

export interface V2Revision {
  id: string;
  projectId: string;
  targetType: RevisionTargetType;
  targetId: string;
  versionNumber: number;
  label: string;
  instruction: string;
  preset: RevisionPreset | null;
  timestampSec: number | null;
  startSec: number | null;
  endSec: number | null;
  aspectRatio: AspectRatio;
  hookScore: number;
  isActive: boolean;
  createdAt: string;
}

export interface AppSettings {
  workspaceRoot: string;
  importMode: ImportMode;
  theme: ThemeMode;
  language: Language;
  aiProvider: string;
  aiModel: string | null;
  audioProfile?: AudioProfile;
  updateMode?: UpdateMode;
  mediaTools?: {
    ffmpegAvailable?: boolean;
    ffprobeAvailable?: boolean;
    whisperAvailable?: boolean;
    ffmpegPath?: string | null;
    ffprobePath?: string | null;
    ffmpegSource?: "managed" | "system" | null;
    ffprobeSource?: "managed" | "system" | null;
    whisperSource?: "managed" | "system" | null;
  };
}

export interface ChannelPermissions {
  read: boolean;
  analytics: boolean;
  upload: boolean;
  thumbnails: boolean;
}

export interface YouTubeChannel {
  id: string;
  title: string;
  handle: string | null;
  avatarUrl: string | null;
  subscriberCount: number | null;
  videoCount: number | null;
  status: ChannelStatus;
  permissions: ChannelPermissions;
  lastCheckedAt: string | null;
  tokenExpiresAt: string | null;
  isLocal?: boolean;
}

export interface YouTubeHubState {
  clientConfigured: boolean;
  activeChannelId: string | null;
  channels: YouTubeChannel[];
}

export interface MediaItem {
  id: string;
  projectId: string;
  filename: string;
  originalName?: string;
  filePath?: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number | null;
  height: number | null;
  hasThumbnail?: boolean;
  createdAt: string;
}

export interface TimelineSegment {
  id: string;
  mediaId: string;
  label: string;
  startSec: number;
  endSec: number;
  aspectRatio: AspectRatio;
  hookScore: number;
  included: boolean;
  orderIndex: number;
}

export interface ThumbnailOption {
  id: string;
  label: string;
  style: string;
  dataUrl: string;
}

export interface ChannelPlaylist {
  id: string;
  channelId: string;
  title: string;
  privacy: "public" | "unlisted" | "private";
  itemCount: number;
}

export interface YouTubePackage {
  title: string;
  description: string;
  tags: string[];
  isShorts: boolean;
  privacyStatus: PrivacyStatus;
  publishAt: string | null;
  categoryId: string;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  defaultLanguage: string;
  thumbnailBrief: string;
  relatedVideoId: string | null;
  relatedVideoTitle: string;
  thumbnailDataUrl: string | null;
  titleOptions: string[];
  thumbnailOptions: ThumbnailOption[];
  playlistIds: string[];
  pinnedComment: string;
}

export interface ExportItem {
  id: string;
  projectId: string;
  label: string;
  aspectRatio: AspectRatio;
  filePath: string;
  sizeBytes: number;
  durationSec: number;
  status: "ready" | "rendering" | "failed" | "published";
  createdAt: string;
}

export interface JobItem {
  id: string;
  projectId: string;
  type: "ai_generate" | "render" | "publish" | "channel_check" | "revise" | "package_ai" | "tool_install" | string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  stage: string;
  progress: number;
  message: string | null;
  error: string | null;
  resourceClass?: ResourceClass;
  conflictKey?: string | null;
  queueReason?: QueueReason;
  projectTitle?: string | null;
  channelId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueLimits {
  maxHeavy: number;
  maxLight: number;
}

export interface QueueState {
  limits: QueueLimits;
  running: JobItem[];
  queued: JobItem[];
  recent: JobItem[];
}

export interface ProjectSummary {
  id: string;
  channelId?: string | null;
  title: string;
  format: ProjectFormat;
  mediaCount: number;
  segmentCount: number;
  exportCount: number;
  coverMediaId?: string | null;
  coverHasThumbnail?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail {
  id: string;
  channelId?: string | null;
  title: string;
  format: ProjectFormat;
  pace: PaceMode;
  targetClips: number;
  media: MediaItem[];
  segments: TimelineSegment[];
  exports: ExportItem[];
  revisions: V2Revision[];
  youtubePackage: YouTubePackage;
  createdAt: string;
  updatedAt: string;
}

export interface ToastMessage {
  id: number;
  kind: "info" | "success" | "error";
  text: string;
}

export type UpdateStatusState =
  | "idle"
  | "checking"
  | "downloading"
  | "ready"
  | "up_to_date"
  | "development"
  | "package_manager"
  | "error";

export interface UpdateStatus {
  state: UpdateStatusState;
  currentVersion: string;
  nextVersion: string | null;
  downloaded: number;
  total: number | null;
  error: string | null;
}

export interface UpdateProgressPayload {
  downloaded: number;
  total: number | null;
}

export type PrepareNativeUpdateResult =
  | { status: "ready"; version: string }
  | { status: "up_to_date" }
  | { status: "development" }
  | { status: "package_manager" }
  | { status: "busy" }
  | { status: "error"; error: string };
