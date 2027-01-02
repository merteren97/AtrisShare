import { z } from "zod";

export const importModeSchema = z.enum(["copy", "move"]);
export const themeSchema = z.enum(["dark", "light", "system"]);
export const languageSchema = z.enum(["tr", "en"]);
export const aiProviderSchema = z.enum(["auto", "local", "agy", "codex", "opencode"]);
export const whisperModelSchema = z.enum(["large-v3-turbo-q5_0", "small", "base"]);
export const audioProfileSchema = z.enum(["auto", "single", "obs_game_discord_mic", "obs_discord_game_mic"]);
export const updateModeSchema = z.enum(["notify", "auto", "manual"]);
export const aspectRatioSchema = z.enum(["9:16", "16:9"]);
export const projectFormatSchema = z.enum(["shorts", "long", "montage"]);
export const pacingSchema = z.enum(["fast", "balanced", "story"]);
export const privacyStatusSchema = z.enum(["private", "unlisted", "public", "scheduled"]);
export const channelStatusSchema = z.enum(["connected", "expired", "missing_permissions", "disconnected"]);

export type ImportMode = z.infer<typeof importModeSchema>;
export type ThemeMode = z.infer<typeof themeSchema>;
export type Language = z.infer<typeof languageSchema>;
export type AiProvider = z.infer<typeof aiProviderSchema>;
export type WhisperModelId = z.infer<typeof whisperModelSchema>;
export type AudioProfile = z.infer<typeof audioProfileSchema>;
export type UpdateMode = z.infer<typeof updateModeSchema>;
export type AspectRatio = z.infer<typeof aspectRatioSchema>;
export type ProjectFormat = z.infer<typeof projectFormatSchema>;
export type Pacing = z.infer<typeof pacingSchema>;
export type PrivacyStatus = z.infer<typeof privacyStatusSchema>;
export type ChannelStatus = z.infer<typeof channelStatusSchema>;

export const revisionTargetTypeSchema = z.enum(["video", "short"]);
export const mediaRoleSchema = z.enum(["raw", "produced", "short"]);
export type MediaRole = z.infer<typeof mediaRoleSchema>;

export const verticalFramingModeSchema = z.enum(["blur_bg", "roomy_crop", "action_crop", "smart_follow", "center_crop", "full_fit", "split_zoom"]);
export type VerticalFramingMode = z.infer<typeof verticalFramingModeSchema>;

export const shortsStylePresetSchema = z.enum(["auto", "komedi", "komik_aksiyon", "olay_arki", "ani_hata", "tepki"]);
export type ShortsStylePreset = z.infer<typeof shortsStylePresetSchema>;

export const trackWaypointSchema = z.object({
  timeSec: z.number().min(0),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1)
}).strict();
export type TrackWaypoint = z.infer<typeof trackWaypointSchema>;

export const captionThemeSchema = z.enum(["viral_yellow", "neon_cyber", "cinematic_clean", "pop_box"]);
export type CaptionTheme = z.infer<typeof captionThemeSchema>;

export const freezeEffectSchema = z.enum(["off", "bw_boom", "red_flash"]);
export type FreezeEffectMode = z.infer<typeof freezeEffectSchema>;

export const hudPipCornerSchema = z.enum(["top_left", "top_right", "bottom_left", "bottom_right"]);
export type HudPipCorner = z.infer<typeof hudPipCornerSchema>;

export const hudPipConfigSchema = z.object({
  enabled: z.boolean(),
  srcX: z.number().min(0).max(0.95),
  srcY: z.number().min(0).max(0.95),
  srcW: z.number().min(0.05).max(0.6),
  srcH: z.number().min(0.05).max(0.6),
  corner: hudPipCornerSchema.default("top_right")
}).strict();
export type HudPipConfig = z.infer<typeof hudPipConfigSchema>;

export const shortCaptionWordSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  text: z.string().trim().min(1).max(80),
  emphasize: z.boolean().optional(),
  speaker: z.enum(["mic", "discord", "other"]).optional(),
  muted: z.boolean().optional()
}).strict();
export type ShortCaptionWord = z.infer<typeof shortCaptionWordSchema>;

export const shortStoryClipSchema = z.object({
  startSec: z.number().min(0),
  endSec: z.number().min(0.2),
  role: z.enum(["hook_preview", "setup", "escalation", "payoff"]),
  speed: z.number().min(0.5).max(4).optional()
}).strict();
export type ShortStoryClip = z.infer<typeof shortStoryClipSchema>;

export const zoomStyleSchema = z.enum(["off", "punch", "dramatic", "smooth_hold", "crash"]);
export type ZoomStyle = z.infer<typeof zoomStyleSchema>;

export const sfxLevelSchema = z.enum(["off", "subtle", "punchy"]);
export type SfxLevel = z.infer<typeof sfxLevelSchema>;

export const captionsModeSchema = z.enum(["off", "important", "always"]);
export type CaptionsMode = z.infer<typeof captionsModeSchema>;

export const shortDraftStatusSchema = z.enum(["draft", "rendering", "ready", "failed"]);
export type ShortDraftStatus = z.infer<typeof shortDraftStatusSchema>;

export interface V2ShortDraft {
  id: string;
  projectId: string;
  sourceMediaId: string;
  blueprintId: string | null;
  title: string;
  hookText: string;
  reason: string;
  kind: string;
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

export const generateShortsSchema = z.object({
  count: z.number().int().min(1).max(15).default(5),
  sourceMediaId: z.string().trim().min(1).max(120).optional(),
  blueprintId: z.string().trim().min(1).max(120).nullable().optional(),
  shortsPreset: shortsStylePresetSchema.optional(),
  trackingTarget: z.string().trim().max(200).nullable().optional(),
  showHookBanner: z.boolean().optional(),
  captionY: z.number().min(0.4).max(0.88).optional(),
  hookY: z.number().min(0.08).max(0.4).optional(),
  captionTheme: captionThemeSchema.optional(),
  freezeEffect: freezeEffectSchema.optional(),
  hudPip: hudPipConfigSchema.nullable().optional(),
  framingMode: verticalFramingModeSchema.optional(),
  zoomStyle: zoomStyleSchema.optional(),
  zoomStrength: z.number().min(1.1).max(1.65).optional(),
  sfx: sfxLevelSchema.optional(),
  captions: captionsModeSchema.optional(),
  animatedCaptions: z.boolean().optional(),
  customSoundId: z.string().trim().min(1).max(120).nullable().optional(),
  overlayId: z.string().trim().min(1).max(120).nullable().optional(),
  autoReplay: z.boolean().optional(),
  goalNote: z.string().trim().max(1000).optional(),
  replaceExisting: z.boolean().default(false)
}).strict();

export const updateShortDraftSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  hookText: z.string().trim().max(240).optional(),
  startSec: z.number().min(0).optional(),
  endSec: z.number().min(0.5).optional(),
  framingMode: verticalFramingModeSchema.optional(),
  zoomStyle: zoomStyleSchema.optional(),
  zoomStrength: z.number().min(1.1).max(1.65).optional(),
  zoomHoldSec: z.number().min(0.3).max(2.5).optional(),
  zoomAtSec: z.number().min(0).nullable().optional(),
  zoomFocusX: z.number().min(0).max(1).optional(),
  zoomFocusY: z.number().min(0).max(1).optional(),
  trackingTarget: z.string().trim().max(200).nullable().optional(),
  trackWaypoints: z.array(trackWaypointSchema).max(24).optional(),
  showHookBanner: z.boolean().optional(),
  captionY: z.number().min(0.4).max(0.88).optional(),
  hookY: z.number().min(0.08).max(0.4).optional(),
  captionTheme: captionThemeSchema.optional(),
  freezeEffect: freezeEffectSchema.optional(),
  hudPip: hudPipConfigSchema.nullable().optional(),
  captionWords: z.array(shortCaptionWordSchema).max(400).optional(),
  storyClips: z.array(shortStoryClipSchema).max(12).optional(),
  captions: captionsModeSchema.optional(),
  animatedCaptions: z.boolean().optional(),
  sfx: sfxLevelSchema.optional(),
  customSoundId: z.string().trim().min(1).max(120).nullable().optional(),
  overlayId: z.string().trim().min(1).max(120).nullable().optional(),
  autoReplay: z.boolean().optional()
}).strict();

export const trackShortSubjectSchema = z.object({
  target: z.string().trim().min(1).max(200)
}).strict();

export const createShortFromMomentSchema = z.object({
  sourceMediaId: z.string().trim().min(1).max(120),
  startSec: z.number().min(0),
  endSec: z.number().min(0.5),
  peakSec: z.number().min(0).optional(),
  title: z.string().trim().max(120).optional(),
  hookText: z.string().trim().max(240).optional(),
  kind: z.string().trim().max(40).optional(),
  score: z.number().min(0).max(100).optional(),
  framingMode: verticalFramingModeSchema.optional(),
  captionTheme: captionThemeSchema.optional(),
  blueprintId: z.string().trim().min(1).max(120).nullable().optional()
}).strict();

export const reviseShortDraftSchema = z.object({
  instruction: z.string().trim().min(1).max(1000)
}).strict();

export const batchRenderShortsSchema = z.object({
  shortIds: z.array(z.string().trim().min(1).max(120)).min(1).max(15)
}).strict();

export const aiTuneBlueprintSchema = z.object({
  instruction: z.string().trim().min(1).max(1000)
}).strict();

export const blueprintKindSchema = z.enum(["video", "short"]);
export type BlueprintKind = z.infer<typeof blueprintKindSchema>;

export const blueprintSplitModeSchema = z.enum(["single", "chapters", "scenes"]);
export type BlueprintSplitMode = z.infer<typeof blueprintSplitModeSchema>;

export const blueprintBlockTypeSchema = z.enum(["cold_open", "intro", "chapter", "effects_audio", "outro", "custom"]);
export type BlueprintBlockType = z.infer<typeof blueprintBlockTypeSchema>;

const BLOCK_TYPE_DEFAULT_LABELS: Record<BlueprintBlockType, string> = {
  cold_open: "Cold Open",
  intro: "Intro",
  chapter: "Chapter",
  effects_audio: "Effects & Audio",
  outro: "Outro",
  custom: "Block"
};

function asTrimmedText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function normalizeBlueprintBlock(raw: unknown, fallbackIndex = 0): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const obj = raw as Record<string, unknown>;
  const rawType = asTrimmedText(obj.type).toLowerCase();
  const type: BlueprintBlockType = (blueprintBlockTypeSchema.options as readonly string[]).includes(rawType)
    ? (rawType as BlueprintBlockType)
    : "chapter";
  const label = asTrimmedText(obj.label) || asTrimmedText(obj.title) || `${BLOCK_TYPE_DEFAULT_LABELS[type]} ${fallbackIndex + 1}`.trim();
  const notes = asTrimmedText(obj.notes) || asTrimmedText(obj.instructions) || label;
  const rawDuration = obj.durationSec ?? obj.durationHintSec ?? 0;
  const durationNum = Number(rawDuration);
  const durationSec = Number.isFinite(durationNum) ? Math.max(0, Math.min(36000, durationNum)) : 0;
  const id = asTrimmedText(obj.id) || `blk-${fallbackIndex + 1}`;
  const rawAssetPath = asTrimmedText(obj.assetPath);
  const assetPath = rawAssetPath.length > 0 ? rawAssetPath.slice(0, 1000) : null;
  const normalized: Record<string, unknown> = {
    id: id.slice(0, 100),
    type,
    label: label.slice(0, 120),
    durationSec,
    notes: notes.slice(0, 1000)
  };
  if (assetPath !== null) normalized.assetPath = assetPath;
  else if (obj.assetPath === null) normalized.assetPath = null;
  return normalized;
}

const canonicalBlueprintBlockSchema = z.object({
  id: z.string().trim().min(1).max(100),
  type: blueprintBlockTypeSchema,
  label: z.string().trim().min(1).max(120),
  durationSec: z.number().finite().min(0).max(36000),
  notes: z.string().trim().min(1).max(1000),
  assetPath: z.string().trim().min(1).max(1000).nullable().optional()
}).strict();

export const blueprintBlockSchema = z.preprocess(
  raw => normalizeBlueprintBlock(raw),
  canonicalBlueprintBlockSchema
);
export type BlueprintBlock = z.infer<typeof canonicalBlueprintBlockSchema>;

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

export const createBlueprintSchema = z.object({
  name: z.string().trim().min(1).max(160),
  kind: blueprintKindSchema,
  targetDurationSec: z.number().finite().min(5).max(36000),
  splitMode: blueprintSplitModeSchema.default("chapters"),
  structure: z.array(blueprintBlockSchema).min(1).max(40),
  rulesText: z.string().max(4000).default(""),
  audioSfxNotes: z.string().max(2000).default(""),
  isDefault: z.boolean().default(false)
}).strict();

export const updateBlueprintSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  kind: blueprintKindSchema.optional(),
  targetDurationSec: z.number().finite().min(5).max(36000).optional(),
  splitMode: blueprintSplitModeSchema.optional(),
  structure: z.array(blueprintBlockSchema).min(1).max(40).optional(),
  rulesText: z.string().max(4000).optional(),
  audioSfxNotes: z.string().max(2000).optional(),
  isDefault: z.boolean().optional()
}).strict();

export const generateBlueprintSchema = z.object({
  previewOnly: z.boolean().optional(),
  kind: blueprintKindSchema,
  goal: z.string().trim().min(1).max(1000)
}).strict();

export const revisionPresetSchema = z.enum([
  "tighter_hook",
  "faster_pace",
  "add_captions",
  "punchier_audio",
  "reframe_9_16"
]);

export type RevisionTargetType = z.infer<typeof revisionTargetTypeSchema>;
export type RevisionPreset = z.infer<typeof revisionPresetSchema>;

export type MediaToolSource = "managed" | "system" | null;

export interface MediaToolsStatus {
  ffmpeg: string | null;
  ffprobe: string | null;
  whisper: string | null;
  ffmpegAvailable?: boolean;
  ffprobeAvailable?: boolean;
  whisperAvailable?: boolean;
  ffmpegSource: MediaToolSource;
  ffprobeSource: MediaToolSource;
  whisperSource: MediaToolSource;
  whisperModel?: WhisperModelId | null;
  whisperModelInstalled?: boolean;
  installedWhisperModels?: WhisperModelId[];
}

export const installToolSchema = z.object({
  tool: z.enum(["ffmpeg", "whisper", "all"]),
  whisperModel: whisperModelSchema.optional()
}).strict();

export type InstallToolTarget = z.infer<typeof installToolSchema>["tool"];

export interface V2Settings {
  workspaceRoot: string;
  importMode: ImportMode;
  theme: ThemeMode;
  language: Language;
  aiProvider: AiProvider;
  aiModel: string | null;
  audioProfile: AudioProfile;
  whisperModel: WhisperModelId;
  updateMode: UpdateMode;
  activeChannelId: string | null;
  updatedAt: string;
}

export const updateSettingsSchema = z.object({
  workspaceRoot: z.string().trim().min(1).max(500).optional(),
  importMode: importModeSchema.optional(),
  theme: themeSchema.optional(),
  language: languageSchema.optional(),
  aiProvider: aiProviderSchema.optional(),
  aiModel: z.string().trim().min(1).max(200).nullable().optional(),
  audioProfile: audioProfileSchema.optional(),
  whisperModel: whisperModelSchema.optional(),
  updateMode: updateModeSchema.optional()
}).strict();

export interface AiModelOption {
  id: string;
  label: string;
}

export interface AiProviderInfo {
  id: AiProvider;
  label: string;
  available: boolean;
  defaultModel: string | null;
  models: AiModelOption[];
}

export interface AiProvidersResponse {
  activeProvider: AiProvider;
  activeModel: string | null;
  providers: AiProviderInfo[];
}

export interface YouTubePermissions {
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

export const channelUploadDefaultsSchema = z.object({
  categoryId: z.string().min(1).max(16).default("22"),
  defaultLanguage: z.string().trim().min(2).max(16).default("tr"),
  privacyStatus: privacyStatusSchema.default("private"),
  madeForKids: z.boolean().default(false),
  containsSyntheticMedia: z.boolean().default(false),
  defaultTags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  defaultPlaylistIds: z.array(z.string().trim().min(1).max(120)).max(10).default([])
}).strict();

export interface V2YouTubeChannel {
  id: string;
  title: string;
  handle: string | null;
  avatarUrl: string | null;
  subscriberCount: number | null;
  videoCount: number | null;
  status: ChannelStatus;
  permissions: YouTubePermissions;
  uploadDefaults?: ChannelUploadDefaults | null;
  lastCheckedAt: string | null;
  tokenExpiresAt: string | null;
  createdAt: string;
}

export interface V2YouTubeHub {
  clientConfigured: boolean;
  activeChannelId: string | null;
  channels: V2YouTubeChannel[];
}

export interface V2ChannelVideo {
  id: string;
  channelId: string;
  youtubeVideoId: string;
  title: string;
  thumbnailUrl: string | null;
  publishedAt: string | null;
  durationSec: number;
  isShort: boolean;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  avgViewDurationSec: number | null;
  avgViewPercentage: number | null;
  subscribersGained: number;
  privacyStatus?: PrivacyStatus | null;
  publishAt?: string | null;
  syncedAt: string;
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
  recommendedPacing: Pacing;
  topKeywords: string[];
  shortsAvgViews: number;
  longformAvgViews: number;
  shortsAvgRetentionPct: number | null;
  longformAvgRetentionPct: number | null;
  insights: ChannelStrategyInsight[];
  topClipCandidates: V2ChannelVideo[];
}

export interface ChannelAnalyticsResponse {
  summary: ChannelAnalyticsSummary;
  videos: V2ChannelVideo[];
  strategy: ChannelStrategyProfile;
}

export interface ThumbnailOption {
  id: string;
  label: string;
  style: string;
  dataUrl: string;
}

export const thumbnailOptionSchema = z.object({
  id: z.string().trim().min(1).max(100),
  label: z.string().trim().min(1).max(100),
  style: z.string().trim().min(1).max(100),
  dataUrl: z.string().min(1).max(6_291_456)
}).strict();

export const thumbnailUploadSchema = z.object({
  dataUrl: z.string().min(1).max(6_291_456),
  label: z.string().trim().min(1).max(100).optional()
}).strict();

export const thumbnailCaptureSchema = z.object({
  mediaId: z.string().trim().min(1).max(100),
  timestampSec: z.number().finite().min(0)
}).strict();

export const packageGenerateTargetSchema = z.enum(["all", "titles", "description", "thumbnails"]);
export type PackageGenerateTarget = z.infer<typeof packageGenerateTargetSchema>;

export const packageGenerateRequestSchema = z.object({
  target: packageGenerateTargetSchema,
  brief: z.string().trim().max(2000).optional()
}).strict();

export const playlistPrivacySchema = z.enum(["public", "unlisted", "private"]);
export type ChannelPlaylistPrivacy = z.infer<typeof playlistPrivacySchema>;

export interface V2ChannelPlaylist {
  id: string;
  channelId: string;
  title: string;
  privacy: ChannelPlaylistPrivacy;
  itemCount: number;
  createdAt: string;
}

export const createPlaylistSchema = z.object({
  title: z.string().trim().min(1).max(150),
  privacy: playlistPrivacySchema.optional()
}).strict();

export interface YouTubePackage {
  title: string;
  description: string;
  tags: string[];
  isShorts: boolean;
  privacyStatus: PrivacyStatus;
  publishAt: string | null;
  categoryId: string;
  thumbnailDataUrl: string | null;
  titleOptions: string[];
  thumbnailOptions: ThumbnailOption[];
  playlistIds: string[];
  pinnedComment: string;
  madeForKids: boolean;
  containsSyntheticMedia: boolean;
  defaultLanguage: string;
  thumbnailBrief: string;
  relatedVideoId: string | null;
  relatedVideoTitle: string;
}

export const youtubePackageSchema = z.object({
  title: z.string().max(100),
  description: z.string().max(5000),
  tags: z.array(z.string().trim().min(1).max(60)).max(30),
  isShorts: z.boolean(),
  privacyStatus: privacyStatusSchema,
  publishAt: z.string().datetime().nullable(),
  categoryId: z.string().min(1).max(16),
  thumbnailDataUrl: z.string().max(6_291_456).nullable(),
  titleOptions: z.array(z.string().trim().min(1).max(100)).max(10).default([]),
  thumbnailOptions: z.array(thumbnailOptionSchema).max(12).default([]),
  playlistIds: z.array(z.string().trim().min(1).max(120)).max(10).default([]),
  pinnedComment: z.string().max(1000).default(""),
  madeForKids: z.boolean().default(false),
  containsSyntheticMedia: z.boolean().default(false),
  defaultLanguage: z.string().trim().min(2).max(16).default("tr"),
  thumbnailBrief: z.string().max(2000).default(""),
  relatedVideoId: z.string().trim().min(1).max(120).nullable().default(null),
  relatedVideoTitle: z.string().max(200).default("")
}).strict();

export const youtubePackagePatchSchema = youtubePackageSchema.extend({
  thumbnailDataUrl: z.string().max(6_291_456).nullable().optional(),
  thumbnailOptions: z.array(thumbnailOptionSchema).max(12).optional()
}).strict();

export type YouTubePackagePatch = z.infer<typeof youtubePackagePatchSchema>;

export interface V2Media {
  id: string;
  projectId: string;
  filename: string;
  originalName: string;
  filePath: string;
  mimeType: string;
  bytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  hasThumbnail: boolean;
  role: MediaRole;
  parentMediaId: string | null;
  blueprintId: string | null;
  createdAt: string;
}

export interface V2Segment {
  id: string;
  projectId: string;
  mediaId: string;
  parentMediaId: string | null;
  transition?: "j" | "l" | "ramp" | null;
  zoomAtSec?: number | null;
  assetPath?: string | null;
  label: string;
  startSec: number;
  endSec: number;
  aspectRatio: AspectRatio;
  hookScore: number;
  included: boolean;
  orderIndex: number;
}

export const segmentInputSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  mediaId: z.string().min(1).max(100),
  parentMediaId: z.string().trim().min(1).max(120).nullable().optional(),
  transition: z.enum(["j","l","ramp"]).nullable().optional(),
  zoomAtSec: z.number().finite().nonnegative().nullable().optional(),
  assetPath: z.string().trim().min(1).max(1000).nullable().optional(),
  label: z.string().trim().min(1).max(200),
  startSec: z.number().finite().min(0),
  endSec: z.number().finite().positive(),
  aspectRatio: aspectRatioSchema,
  hookScore: z.number().finite().min(0).max(100).default(75),
  included: z.boolean().default(true),
  orderIndex: z.number().int().min(0).default(0)
}).strict().refine(s => s.endSec > s.startSec, { message: "endSec must be greater than startSec" });

export interface V2Export {
  hasTimeline?:boolean;
  id: string;
  projectId: string;
  label: string;
  filePath: string;
  fileExists?: boolean;
  aspectRatio: AspectRatio;
  bytes: number;
  durationSec: number;
  segmentIds: string[];
  status: "ready" | "failed";
  error: string | null;
  createdAt: string;
}

export type JobKind = "ai_generate" | "render" | "publish" | "channel_check" | "channel_sync" | "probe" | "revise" | "package_ai" | "tool_install" | "analyze" | "qc";
export type JobStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type ResourceClass = "heavy" | "light";
export type QueueReason = "project_conflict" | "resource_limit" | null;

export interface QueueLimits {
  maxHeavy: number;
  maxLight: number;
}

export const updateQueueLimitsSchema = z.object({
  maxHeavy: z.number().int().min(1).max(4).optional(),
  maxLight: z.number().int().min(1).max(8).optional()
}).strict();

export interface V2Job {
  id: string;
  projectId: string | null;
  projectTitle: string | null;
  channelId: string | null;
  kind: JobKind;
  resourceClass: ResourceClass;
  conflictKey: string | null;
  queueReason: QueueReason;
  status: JobStatus;
  progress: number;
  stage: string;
  message: string | null;
  error: string | null;
  resultJson: string | null;
  payloadJson: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueSnapshot {
  limits: QueueLimits;
  running: V2Job[];
  queued: V2Job[];
  recent: V2Job[];
}

export interface V2ProjectSummary {
  id: string;
  title: string;
  channelId: string | null;
  format: ProjectFormat;
  aspectRatio: AspectRatio;
  mediaCount: number;
  segmentCount: number;
  exportCount: number;
  coverMediaId: string | null;
  coverHasThumbnail: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface V2Revision {
  id: string;
  projectId: string;
  targetType: RevisionTargetType;
  targetId: string;
  versionNumber: number;
  label: string;
  segmentLabel?: string | null;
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

export const createRevisionSchema = z.object({
  targetType: revisionTargetTypeSchema,
  targetId: z.string().trim().min(1).max(120),
  instruction: z.string().trim().max(1000).optional(),
  preset: revisionPresetSchema.nullable().optional(),
  timestampSec: z.number().finite().min(0).nullable().optional()
}).strict();

export const analyzeMediaRequestSchema = z.object({
  force: z.boolean().optional()
}).strict();

export const qcMediaRequestSchema = z.object({
  force: z.boolean().optional()
}).strict();

export interface V2ProjectDetail {
  id: string;
  title: string;
  channelId: string | null;
  format: ProjectFormat;
  aspectRatio: AspectRatio;
  youtubePackage: YouTubePackage;
  media: V2Media[];
  segments: V2Segment[];
  shorts?: V2ShortDraft[];
  revisions: V2Revision[];
  exports: V2Export[];
  jobs: V2Job[];
  createdAt: string;
  updatedAt: string;
}

export const createProjectSchema = z.object({
  title: z.string().trim().min(1).max(160).default("Yeni Video Projesi"),
  format: projectFormatSchema.default("shorts"),
  aspectRatio: aspectRatioSchema.optional(),
  channelId: z.string().trim().min(1).max(120).nullable().optional()
}).strict();

export const updateProjectSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  format: projectFormatSchema.optional(),
  aspectRatio: aspectRatioSchema.optional(),
  channelId: z.string().trim().min(1).max(120).nullable().optional(),
  youtubePackage: youtubePackagePatchSchema.optional(),
  segments: z.array(segmentInputSchema).max(100).optional()
}).strict();

export const createLocalChannelSchema = z.object({
  title: z.string().trim().min(1).max(120),
  handle: z.string().trim().max(80).optional()
}).strict();

export const importPathsSchema = z.object({
  paths: z.array(z.string().min(1).max(1000)).min(1).max(64),
  mode: importModeSchema.optional()
}).strict();

export const aiGenerateSchema = z.object({
  format: projectFormatSchema.optional(),
  targetClips: z.number().int().min(1).max(12).default(3),
  pacing: pacingSchema.default("balanced"),
  language: languageSchema.optional(),
  blueprintId: z.string().trim().min(1).max(120).nullable().optional(),
  sourceMediaId: z.string().trim().min(1).max(120).nullable().optional(),
  note: z.string().trim().max(1000).optional(),
  temporaryBlueprint: createBlueprintSchema.optional(),
  memoryChannelId:z.string().min(1).max(200).optional(),
  alternative: z.boolean().optional(),
  visualReview: z.boolean().optional(),
  reviewFirst: z.boolean().optional(),
  approvedChannelId: z.string().trim().min(1).max(200).optional(),
  shortTargetSec: z.number().int().min(10).max(60).optional(),
  autoRender: z.boolean().optional()
}).strict();

export const renderRequestSchema = z.object({
  segmentIds: z.array(z.string().min(1).max(100)).min(1).max(100).optional(),
  aspectRatio: aspectRatioSchema.optional(),
  label: z.string().trim().min(1).max(120).optional(),
  framingMode: verticalFramingModeSchema.optional(),
  zoomStyle: zoomStyleSchema.optional(),
  zoomStrength: z.number().min(1.1).max(1.65).optional(),
  sfx: sfxLevelSchema.optional(),
  captions: captionsModeSchema.optional(),
  animatedCaptions: z.boolean().optional(),
  customSoundId: z.string().trim().min(1).max(120).nullable().optional(),
  overlayId: z.string().trim().min(1).max(120).nullable().optional(),
  blueprintId: z.string().trim().min(1).max(120).nullable().optional()
}).strict();

export const publishRequestSchema = z.object({
  approved: z.boolean(),
  exportId: z.string().min(1).max(100).optional(),
  channelId: z.string().min(1).max(100).optional()
}).strict();

export const youtubeClientPayloadSchema = z.union([
  z.object({
    clientId: z.string().trim().regex(/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/),
    clientSecret: z.string().trim().min(1).max(500).regex(/^[A-Za-z0-9_-]+$/).optional()
  }).strict(),
  z.object({
    installed: z.object({
      client_id: z.string().trim().regex(/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/),
      client_secret: z.string().trim().min(1).max(500).regex(/^[A-Za-z0-9_-]+$/).optional()
    }).passthrough()
  }).passthrough()
]);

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

export const updateLiveVideoSchema = z.object({
  approved: z.boolean(),
  title: z.string().trim().min(1).max(100),
  description: z.string().max(5000).default(""),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  categoryId: z.string().min(1).max(16).default("22"),
  defaultLanguage: z.string().trim().min(2).max(16).default("tr"),
  privacyStatus: privacyStatusSchema,
  publishAt: z.string().datetime().nullable().default(null),
  madeForKids: z.boolean().default(false),
  containsSyntheticMedia: z.boolean().default(false),
  thumbnailDataUrl: z.string().max(6_291_456).nullable().optional()
}).strict();
export type UpdateLiveVideoInput = z.infer<typeof updateLiveVideoSchema>;

export const liveVideoAiSuggestSchema = z.object({
  target: z.enum(["titles", "description", "thumbnail", "all"]),
  currentTitle: z.string().max(200).default(""),
  currentDescription: z.string().max(5000).default(""),
  currentTags: z.array(z.string().max(60)).max(30).default([]),
  brief: z.string().trim().max(2000).optional(),
  referenceThumbnailUrl: z.string().max(2048).nullable().optional(),
  isShort: z.boolean().optional()
}).strict();
export type LiveVideoAiSuggestInput = z.infer<typeof liveVideoAiSuggestSchema>;
