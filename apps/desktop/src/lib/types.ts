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
export type MediaRole = "raw" | "produced" | "short";
export type BlueprintKind = "video" | "short";
export type BlueprintSplitMode = "single" | "chapters" | "scenes";
export type BlueprintBlockType =
  | "cold_open"
  | "intro"
  | "chapter"
  | "effects_audio"
  | "outro"
  | "custom";

export type VerticalFramingMode =
  | "blur_bg"
  | "roomy_crop"
  | "action_crop"
  | "smart_follow"
  | "center_crop"
  | "full_fit"
  | "split_zoom";
export type ShortsStylePreset =
  | "auto"
  | "komedi"
  | "komik_aksiyon"
  | "olay_arki"
  | "ani_hata"
  | "tepki";
export type TrackWaypoint = {
  timeSec: number;
  x: number;
  y: number;
};
export type CaptionTheme = "viral_yellow" | "neon_cyber" | "cinematic_clean" | "pop_box";
export type FreezeEffectMode = "off" | "bw_boom" | "red_flash";
export type HudPipCorner = "top_left" | "top_right" | "bottom_left" | "bottom_right";
export interface HudPipConfig {
  enabled: boolean;
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  corner: HudPipCorner;
}
export interface ShortCaptionWord {
  startSec: number;
  endSec: number;
  text: string;
  emphasize?: boolean;
  speaker?: "mic" | "discord" | "other";
  muted?: boolean;
}
export interface ShortStoryClip {
  startSec: number;
  endSec: number;
  role: "hook_preview" | "setup" | "escalation" | "payoff";
  speed?: number;
}
export type ZoomStyle = "off" | "punch" | "dramatic" | "smooth_hold" | "crash";
export type SfxLevel = "off" | "subtle" | "punchy";
export type CaptionsMode = "off" | "important" | "always";
export type ShortDraftStatus = "draft" | "rendering" | "ready" | "failed";

export interface ShortDraft {
  id: string;
  projectId: string;
  sourceMediaId: string;
  blueprintId: string | null;
  title: string;
  hookText: string;
  reason: string;
  kind: MomentKind;
  score: number;
  startSec: number;
  endSec: number;
  framingMode: VerticalFramingMode;
  zoomStyle: ZoomStyle;
  zoomStrength: number;
  zoomHoldSec: number;
  zoomAtSec: number | null;
  zoomFocusX: number;
  zoomFocusY: number;
  trackingTarget?: string | null;
  trackWaypoints?: TrackWaypoint[];
  showHookBanner?: boolean;
  captionY?: number;
  hookY?: number;
  captionTheme?: CaptionTheme;
  freezeEffect?: FreezeEffectMode;
  hudPip?: HudPipConfig | null;
  captionWords?: ShortCaptionWord[];
  storyClips?: ShortStoryClip[];
  captions: CaptionsMode;
  animatedCaptions: boolean;
  sfx: SfxLevel;
  customSoundId: string | null;
  overlayId: string | null;
  autoReplay: boolean;
  status: ShortDraftStatus;
  exportId: string | null;
  mediaId: string | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BlueprintBlock {
  id: string;
  type: BlueprintBlockType;
  label: string;
  durationSec?: number | null;
  notes?: string;
  title?: string;
  instructions?: string;
  assetPath?: string | null;
}

export interface V2Blueprint {
  id: string;
  channelId: string;
  name: string;
  kind: BlueprintKind;
  targetDurationSec: number;
  splitMode: BlueprintSplitMode;
  structure: BlueprintBlock[];
  rulesText: string;
  audioSfxNotes: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}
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

export type WhisperModelId = "large-v3-turbo-q5_0" | "small" | "base";

export interface AppSettings {
  workspaceRoot: string;
  importMode: ImportMode;
  theme: ThemeMode;
  language: Language;
  aiProvider: string;
  aiModel: string | null;
  audioProfile?: AudioProfile;
  whisperModel?: WhisperModelId;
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
    whisperModel?: WhisperModelId | null;
    whisperModelInstalled?: boolean;
    installedWhisperModels?: WhisperModelId[];
  };
}

export interface ChannelPermissions {
  read: boolean;
  analytics: boolean;
  upload: boolean;
  thumbnails: boolean;
}

export interface ChannelUploadDefaults {
  categoryId: string;
  defaultLanguage: string;
  privacyStatus: PrivacyStatus;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  defaultTags: string[];
  defaultPlaylistIds: string[];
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
  uploadDefaults?: ChannelUploadDefaults | null;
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
  role?: MediaRole;
  parentMediaId?: string | null;
  blueprintId?: string | null;
  createdAt: string;
}

export interface TimelineSegment {
  transition?: "j" | "l" | "ramp" | null;
  zoomAtSec?:number|null;
  id: string;
  mediaId: string;
  label: string;
  startSec: number;
  endSec: number;
  aspectRatio: AspectRatio;
  hookScore: number;
  included: boolean;
  orderIndex: number;
  parentMediaId?: string | null;
  assetPath?: string | null;
}

export type MomentKind = "comedy" | "action" | "reaction" | "story";

export interface MediaMomentCandidate {
  id: string;
  startSec: number;
  endSec: number;
  peakSec: number;
  kind: MomentKind;
  score: number;
  scores: { comedy: number; action: number; reaction: number; story: number };
  lowMotion: boolean;
  turns?: {role:string;speakerLabel:string; text:string; uncertain:boolean; startSec:number}[];
  transcript: string;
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
}

export interface MediaAnalysisResult {
  schemaVersion: 1;
  mediaId: string;
  fileSize: number;
  mtimeMs: number;
  audioProfile: string;
  language: "tr" | "en";
  waveform: number[];
  moments: MediaMomentCandidate[];
  stats: MediaAnalysisStats;
  analyzedAt: string;
}

export interface QualityIssue {
  id: string;
  severity: "error" | "warn" | "info";
  code: string;
  labelTr: string;
  labelEn: string;
  atSec: number;
}

export interface TimelineLintResult {
  status: "pass" | "warn" | "fail";
  issues: QualityIssue[];
  checkedAt: string;
}

export interface QualityReport {
  status: "pass" | "warn" | "fail";
  mediaId: string | null;
  width: number;
  height: number;
  fps: number | null;
  durationSec: number;
  sampleRate: number | null;
  lufs: number | null;
  peakDbfs: number | null;
  issues: QualityIssue[];
  checkedAt: string;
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
  hasTimeline?:boolean;
  fileExists?: boolean;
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
  resultJson?: string | null;
  id: string;
  projectId: string;
  type: "ai_generate" | "render" | "publish" | "channel_check" | "channel_sync" | "revise" | "package_ai" | "tool_install" | string;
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

export type YouTubePackagePatch = Omit<
  YouTubePackage,
  "thumbnailDataUrl" | "thumbnailOptions"
> & {
  thumbnailDataUrl?: string | null;
  thumbnailOptions?: ThumbnailOption[];
};

export type UpdateProjectPatch = Partial<{
  title: string;
  format: ProjectFormat;
  pace: PaceMode;
  targetClips: number;
  channelId: string | null;
  segments: TimelineSegment[];
  youtubePackage: YouTubePackagePatch;
}>;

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
  shorts?: ShortDraft[];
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

export interface ChannelVideo {
  id: string;
  channelId: string;
  youtubeVideoId: string;
  title: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  durationSec: number;
  isShort: boolean;
  privacyStatus?: PrivacyStatus | null;
  publishAt?: string | null;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  avgViewDurationSec: number | null;
  avgViewPercentage: number | null;
  subscribersGained: number;
  syncedAt: string;
}

export interface LiveYouTubeVideoDetail {
  youtubeVideoId: string;
  channelId: string;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  defaultLanguage: string;
  privacyStatus: PrivacyStatus;
  publishAt: string | null;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  thumbnailUrl: string | null;
  durationSec: number;
  isShort: boolean;
  views: number;
  likes: number;
  comments: number;
  publishedAt: string | null;
  watchUrl: string;
  studioUrl: string;
}

export interface UpdateLiveVideoPayload {
  approved: boolean;
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
  defaultLanguage: string;
  privacyStatus: PrivacyStatus;
  publishAt: string | null;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  thumbnailDataUrl?: string | null;
}

export interface LiveVideoAiSuggestResponse {
  titleOptions: string[];
  description?: string;
  tags?: string[];
  thumbnailBrief?: string;
  thumbnailDataUrl?: string | null;
  engine: string;
  warnings: string[];
}

export interface ChannelAnalyticsSummary {
  totalVideos: number;
  shortsCount: number;
  longformCount: number;
  totalViews: number;
  avgRetentionPct: number | null;
  avgEngagementPct: number | null;
  lastSyncedAt: string | null;
}

export interface ChannelStrategyInsight {
  tr: string;
  en: string;
}

export interface ChannelStrategyProfile {
  optimalShortDurationSec: number;
  recommendedPacing: PaceMode;
  topKeywords: string[];
  shortsAvgViews: number;
  longformAvgViews: number;
  shortsAvgRetentionPct: number | null;
  longformAvgRetentionPct: number | null;
  insights: ChannelStrategyInsight[];
  topClipCandidates: ChannelVideo[];
}

export interface ChannelAnalyticsResponse {
  editHistory?: Array<{ format: ProjectFormat; pace: PaceMode; decision: "accepted" | "dismissed" }>;
  summary: ChannelAnalyticsSummary;
  videos: ChannelVideo[];
  strategy: ChannelStrategyProfile;
}

export interface ImportProgressState {
  active: boolean;
  total: number;
  currentName: string;
  stage: "copying" | "analyzing" | "done";
}

export type PrepareNativeUpdateResult =
  | { status: "ready"; version: string }
  | { status: "up_to_date" }
  | { status: "development" }
  | { status: "package_manager" }
  | { status: "busy" }
  | { status: "error"; error: string };
