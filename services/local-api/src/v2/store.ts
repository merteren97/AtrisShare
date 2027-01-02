import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  normalizeBlueprintBlock,
  type AiProvider,
  type AspectRatio,
  type AudioProfile,
  type BlueprintBlock,
  type BlueprintKind,
  type BlueprintSplitMode,
  type CaptionsMode,
  type CaptionTheme,
  type ChannelPlaylistPrivacy,
  type ChannelStatus,
  type ChannelUploadDefaults,
  type FreezeEffectMode,
  type HudPipConfig,
  type ImportMode,
  type JobKind,
  type JobStatus,
  type Language,
  type MediaRole,
  type PrivacyStatus,
  type ProjectFormat,
  type QueueLimits,
  type QueueReason,
  type ResourceClass,
  type RevisionPreset,
  type RevisionTargetType,
  type SfxLevel,
  type ShortCaptionWord,
  type ShortDraftStatus,
  type ShortStoryClip,
  type ThemeMode,
  type TrackWaypoint,
  type UpdateMode,
  type V2Blueprint,
  type V2ChannelPlaylist,
  type V2ChannelVideo,
  type V2Export,
  type V2Job,
  type V2Media,
  type V2ProjectDetail,
  type V2ProjectSummary,
  type V2Revision,
  type V2Segment,
  type V2Settings,
  type V2ShortDraft,
  type V2YouTubeChannel,
  type VerticalFramingMode,
  type WhisperModelId,
  type YouTubePackage,
  type YouTubePackagePatch,
  type YouTubePermissions,
  type ZoomStyle
} from "./types.js";

type Row = Record<string, string | number | null>;

const now = () => new Date().toISOString();

function normalizeFilePath(p: string): string {
  const resolved = resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function defaultYouTubePackage(title: string, isShorts: boolean): YouTubePackage {
  return {
    title: isShorts && !title.toLowerCase().includes("#shorts") ? `${title} #Shorts`.slice(0, 100) : title.slice(0, 100),
    description: "",
    tags: isShorts ? ["shorts", "atrisshare"] : ["atrisshare"],
    isShorts,
    privacyStatus: "private",
    publishAt: null,
    categoryId: "22",
    thumbnailDataUrl: null,
    titleOptions: [],
    thumbnailOptions: [],
    playlistIds: [],
    pinnedComment: "",
    madeForKids: false,
    containsSyntheticMedia: false,
    defaultLanguage: "tr",
    thumbnailBrief: "",
    relatedVideoId: null,
    relatedVideoTitle: ""
  };
}

function normalizeYouTubePackage(raw: Partial<YouTubePackage>): YouTubePackage {
  return {
    title: typeof raw.title === "string" ? raw.title : "",
    description: typeof raw.description === "string" ? raw.description : "",
    tags: Array.isArray(raw.tags) ? raw.tags : [],
    isShorts: Boolean(raw.isShorts),
    privacyStatus: raw.privacyStatus ?? "private",
    publishAt: raw.publishAt ?? null,
    categoryId: typeof raw.categoryId === "string" ? raw.categoryId : "22",
    thumbnailDataUrl: raw.thumbnailDataUrl ?? null,
    titleOptions: Array.isArray(raw.titleOptions) ? raw.titleOptions : [],
    thumbnailOptions: Array.isArray(raw.thumbnailOptions) ? raw.thumbnailOptions : [],
    playlistIds: Array.isArray(raw.playlistIds) ? raw.playlistIds.slice(0, 10) : [],
    pinnedComment: typeof raw.pinnedComment === "string" ? raw.pinnedComment : "",
    madeForKids: typeof raw.madeForKids === "boolean" ? raw.madeForKids : false,
    containsSyntheticMedia: typeof raw.containsSyntheticMedia === "boolean" ? raw.containsSyntheticMedia : false,
    defaultLanguage: typeof raw.defaultLanguage === "string" && raw.defaultLanguage.trim().length >= 2 ? raw.defaultLanguage.trim() : "tr",
    thumbnailBrief: typeof raw.thumbnailBrief === "string" ? raw.thumbnailBrief : "",
    relatedVideoId: typeof raw.relatedVideoId === "string" && raw.relatedVideoId.trim().length > 0 ? raw.relatedVideoId.trim() : null,
    relatedVideoTitle: typeof raw.relatedVideoTitle === "string" ? raw.relatedVideoTitle : ""
  };
}

export function resolveDefaultWorkspaceRoot(dataDirectory: string, customDataDir: boolean): string {
  if (customDataDir) return join(dataDirectory, "workspace");
  return join(homedir(), "Documents", "AtrisShare");
}

export class V2Store {
  private readonly db: DatabaseSync;
  private readonly dbPath: string;
  private readonly defaultWorkspaceRoot: string;

  constructor(dbPath: string, defaultWorkspaceRoot: string) {
    this.dbPath = dbPath;
    this.defaultWorkspaceRoot = defaultWorkspaceRoot;
    mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  getDataDirectory(): string {
    return dirname(this.dbPath);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS v2_sounds (id TEXT PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS v2_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        workspace_root TEXT NOT NULL,
        import_mode TEXT NOT NULL DEFAULT 'copy',
        theme TEXT NOT NULL DEFAULT 'dark',
        language TEXT NOT NULL DEFAULT 'tr',
        ai_provider TEXT NOT NULL DEFAULT 'auto',
        ai_model TEXT,
        audio_profile TEXT NOT NULL DEFAULT 'auto',
        whisper_model TEXT NOT NULL DEFAULT 'large-v3-turbo-q5_0',
        update_mode TEXT NOT NULL DEFAULT 'notify',
        active_channel_id TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS v2_youtube_channels (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        handle TEXT,
        avatar_url TEXT,
        subscriber_count INTEGER,
        video_count INTEGER,
        status TEXT NOT NULL,
        permissions_json TEXT NOT NULL,
        upload_defaults_json TEXT,
        vault_ref TEXT,
        last_checked_at TEXT,
        token_expires_at TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS v2_channel_playlists (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        title TEXT NOT NULL,
        privacy TEXT NOT NULL DEFAULT 'public',
        item_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_v2_channel_playlists_channel
        ON v2_channel_playlists (channel_id, created_at);

      CREATE TABLE IF NOT EXISTS v2_blueprints (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        target_duration_sec REAL NOT NULL,
        split_mode TEXT NOT NULL,
        structure_json TEXT NOT NULL,
        rules_text TEXT NOT NULL DEFAULT '',
        audio_sfx_notes TEXT NOT NULL DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_v2_blueprints_channel
        ON v2_blueprints (channel_id, created_at);

      CREATE TABLE IF NOT EXISTS v2_channel_videos (
        id TEXT PRIMARY KEY,
        channel_id TEXT NOT NULL,
        youtube_video_id TEXT NOT NULL,
        title TEXT NOT NULL,
        thumbnail_url TEXT,
        published_at TEXT,
        duration_sec REAL NOT NULL DEFAULT 0,
        is_short INTEGER NOT NULL DEFAULT 0,
        views INTEGER NOT NULL DEFAULT 0,
        likes INTEGER NOT NULL DEFAULT 0,
        comments INTEGER NOT NULL DEFAULT 0,
        shares INTEGER NOT NULL DEFAULT 0,
        avg_view_duration_sec REAL,
        avg_view_percentage REAL,
        subscribers_gained INTEGER NOT NULL DEFAULT 0,
        synced_at TEXT NOT NULL
      );

      CREATE UNIQUE INDEX IF NOT EXISTS idx_v2_channel_videos_unique
        ON v2_channel_videos (channel_id, youtube_video_id);

      CREATE TABLE IF NOT EXISTS v2_projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        channel_id TEXT,
        format TEXT NOT NULL,
        aspect_ratio TEXT NOT NULL,
        youtube_package_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS v2_media (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        filename TEXT NOT NULL,
        original_name TEXT NOT NULL,
        file_path TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        duration_sec REAL NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        fps REAL NOT NULL,
        has_audio INTEGER NOT NULL,
        thumb_path TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS v2_segments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        media_id TEXT NOT NULL,
        label TEXT NOT NULL,
        start_sec REAL NOT NULL,
        end_sec REAL NOT NULL,
        aspect_ratio TEXT NOT NULL,
        hook_score REAL NOT NULL,
        included INTEGER NOT NULL DEFAULT 1,
        order_index INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE,
        FOREIGN KEY (media_id) REFERENCES v2_media(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS v2_exports (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        label TEXT NOT NULL,
        file_path TEXT NOT NULL,
        aspect_ratio TEXT NOT NULL,
        bytes INTEGER NOT NULL,
        duration_sec REAL NOT NULL,
        segment_ids_json TEXT NOT NULL,
        status TEXT NOT NULL,
        error TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS v2_scene_votes (
        channel_id TEXT NOT NULL, media_id TEXT NOT NULL REFERENCES v2_media(id) ON DELETE CASCADE,
        format TEXT NOT NULL, peak_ms INTEGER NOT NULL, kind TEXT NOT NULL, vote INTEGER NOT NULL,
        PRIMARY KEY(channel_id,media_id,format,peak_ms)
      );
      CREATE TABLE IF NOT EXISTS v2_retention_links (
        channel_id TEXT NOT NULL, video_id TEXT NOT NULL, project_id TEXT NOT NULL,
        export_id TEXT NOT NULL REFERENCES v2_exports(id) ON DELETE CASCADE,
        PRIMARY KEY(channel_id,video_id,project_id)
      );

      CREATE TABLE IF NOT EXISTS v2_revisions (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        label TEXT NOT NULL,
        segment_label TEXT,
        instruction TEXT NOT NULL,
        preset TEXT,
        timestamp_sec REAL,
        start_sec REAL,
        end_sec REAL,
        aspect_ratio TEXT NOT NULL,
        hook_score INTEGER NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_v2_revisions_target
        ON v2_revisions (project_id, target_type, target_id, version_number);

      CREATE TABLE IF NOT EXISTS v2_shorts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES v2_projects(id) ON DELETE CASCADE,
        source_media_id TEXT NOT NULL,
        blueprint_id TEXT,
        title TEXT NOT NULL,
        hook_text TEXT NOT NULL DEFAULT '',
        reason TEXT NOT NULL DEFAULT '',
        kind TEXT NOT NULL DEFAULT 'comedy',
        score REAL NOT NULL DEFAULT 0,
        start_sec REAL NOT NULL,
        end_sec REAL NOT NULL,
        framing_mode TEXT NOT NULL DEFAULT 'smart_follow',
        zoom_style TEXT NOT NULL DEFAULT 'punch',
        zoom_strength REAL NOT NULL DEFAULT 1.30,
        zoom_hold_sec REAL NOT NULL DEFAULT 1.0,
        zoom_at_sec REAL,
        zoom_focus_x REAL NOT NULL DEFAULT 0.5,
        zoom_focus_y REAL NOT NULL DEFAULT 0.5,
        tracking_target TEXT,
        track_waypoints_json TEXT,
        show_hook_banner INTEGER NOT NULL DEFAULT 1,
        caption_y REAL NOT NULL DEFAULT 0.76,
        hook_y REAL NOT NULL DEFAULT 0.20,
        caption_theme TEXT NOT NULL DEFAULT 'viral_yellow',
        freeze_effect TEXT NOT NULL DEFAULT 'off',
        hud_pip_json TEXT,
        caption_words_json TEXT,
        story_clips_json TEXT,
        captions TEXT NOT NULL DEFAULT 'important',
        animated_captions INTEGER NOT NULL DEFAULT 1,
        sfx TEXT NOT NULL DEFAULT 'subtle',
        custom_sound_id TEXT,
        overlay_id TEXT,
        auto_replay INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'draft',
        export_id TEXT,
        media_id TEXT,
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_v2_shorts_project
        ON v2_shorts (project_id, score DESC, created_at DESC);

      CREATE TABLE IF NOT EXISTS v2_jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT,
        project_title TEXT,
        channel_id TEXT,
        kind TEXT NOT NULL,
        resource_class TEXT NOT NULL DEFAULT 'light',
        conflict_key TEXT,
        queue_reason TEXT,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        stage TEXT NOT NULL,
        message TEXT,
        error TEXT,
        result_json TEXT,
        payload_json TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE
      );
    `);

    this.migrateColumns();

    const existing = this.db.prepare("SELECT id FROM v2_settings WHERE id = 1").get();
    if (!existing) {
      this.db.prepare(`
        INSERT INTO v2_settings (id, workspace_root, import_mode, theme, language, ai_provider, ai_model, audio_profile, whisper_model, update_mode, active_channel_id, max_heavy_jobs, max_light_jobs, updated_at)
        VALUES (1, ?, 'copy', 'dark', 'tr', 'auto', NULL, 'auto', 'large-v3-turbo-q5_0', 'notify', NULL, 1, 4, ?)
      `).run(this.defaultWorkspaceRoot, now());
    }
  }

  private tableColumns(table: string): Array<{ name: string; notnull: number }> {
    return this.db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string; notnull: number }>;
  }

  private ensureColumn(table: string, column: string, definition: string): void {
    const cols = this.tableColumns(table);
    if (!cols.some(c => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
  }

  private migrateColumns(): void {
    // Additive columns for existing databases
    this.ensureColumn("v2_settings", "ai_model", "TEXT");
    this.ensureColumn("v2_settings", "audio_profile", "TEXT NOT NULL DEFAULT 'auto'");
    this.ensureColumn("v2_settings", "whisper_model", "TEXT NOT NULL DEFAULT 'large-v3-turbo-q5_0'");
    this.ensureColumn("v2_settings", "update_mode", "TEXT NOT NULL DEFAULT 'notify'");
    this.ensureColumn("v2_settings", "max_heavy_jobs", "INTEGER NOT NULL DEFAULT 1");
    this.ensureColumn("v2_settings", "max_light_jobs", "INTEGER NOT NULL DEFAULT 4");
    this.ensureColumn("v2_youtube_channels", "upload_defaults_json", "TEXT");
    this.ensureColumn("v2_channel_videos", "privacy_status", "TEXT");
    this.ensureColumn("v2_channel_videos", "publish_at", "TEXT");
    this.ensureColumn("v2_projects", "channel_id", "TEXT");
    this.ensureColumn("v2_media", "thumb_path", "TEXT");
    this.ensureColumn("v2_media", "role", "TEXT NOT NULL DEFAULT 'raw'");
    this.ensureColumn("v2_media", "parent_media_id", "TEXT");
    this.ensureColumn("v2_media", "blueprint_id", "TEXT");
    this.ensureColumn("v2_segments", "parent_media_id", "TEXT");
    this.ensureColumn("v2_exports","timeline_json","TEXT");
    this.ensureColumn("v2_segments","transition_kind","TEXT");
    this.ensureColumn("v2_segments", "zoom_at_sec", "REAL");
    this.ensureColumn("v2_segments", "asset_path", "TEXT");
    this.ensureColumn("v2_revisions", "segment_label", "TEXT");
    this.ensureColumn("v2_shorts", "tracking_target", "TEXT");
    this.ensureColumn("v2_shorts", "track_waypoints_json", "TEXT");
    this.ensureColumn("v2_shorts", "show_hook_banner", "INTEGER NOT NULL DEFAULT 1");
    this.ensureColumn("v2_shorts", "caption_y", "REAL NOT NULL DEFAULT 0.76");
    this.ensureColumn("v2_shorts", "hook_y", "REAL NOT NULL DEFAULT 0.20");
    this.ensureColumn("v2_shorts", "caption_theme", "TEXT NOT NULL DEFAULT 'viral_yellow'");
    this.ensureColumn("v2_shorts", "freeze_effect", "TEXT NOT NULL DEFAULT 'off'");
    this.ensureColumn("v2_shorts", "hud_pip_json", "TEXT");
    this.ensureColumn("v2_shorts", "caption_words_json", "TEXT");
    this.ensureColumn("v2_shorts", "story_clips_json", "TEXT");

    const jobCols = this.tableColumns("v2_jobs");
    const projectIdCol = jobCols.find(c => c.name === "project_id");
    if (projectIdCol && Number(projectIdCol.notnull) === 1) {
      // Rebuild v2_jobs once so project_id can be nullable (for channel-level jobs)
      const hasCol = (name: string) => jobCols.some(c => c.name === name);
      this.db.exec("PRAGMA foreign_keys = OFF;");
      this.db.exec(`
        CREATE TABLE v2_jobs_new (
          id TEXT PRIMARY KEY,
          project_id TEXT,
          project_title TEXT,
          channel_id TEXT,
          kind TEXT NOT NULL,
          resource_class TEXT NOT NULL DEFAULT 'light',
          conflict_key TEXT,
          queue_reason TEXT,
          status TEXT NOT NULL,
          progress INTEGER NOT NULL DEFAULT 0,
          stage TEXT NOT NULL,
          message TEXT,
          error TEXT,
          result_json TEXT,
          payload_json TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (project_id) REFERENCES v2_projects(id) ON DELETE CASCADE
        );
        INSERT INTO v2_jobs_new (
          id, project_id, project_title, channel_id, kind, resource_class, conflict_key, queue_reason,
          status, progress, stage, message, error, result_json, payload_json, created_at, updated_at
        )
        SELECT
          id,
          project_id,
          ${hasCol("project_title") ? "project_title" : "NULL"},
          ${hasCol("channel_id") ? "channel_id" : "NULL"},
          kind,
          ${hasCol("resource_class") ? "resource_class" : "CASE WHEN kind IN ('ai_generate', 'render') THEN 'heavy' ELSE 'light' END"},
          ${hasCol("conflict_key") ? "conflict_key" : "NULL"},
          ${hasCol("queue_reason") ? "queue_reason" : "NULL"},
          status, progress, stage, message, error, result_json,
          ${hasCol("payload_json") ? "payload_json" : "NULL"},
          created_at, updated_at
        FROM v2_jobs;
        DROP TABLE v2_jobs;
        ALTER TABLE v2_jobs_new RENAME TO v2_jobs;
      `);
      this.db.exec("PRAGMA foreign_keys = ON;");
    } else {
      this.ensureColumn("v2_jobs", "project_title", "TEXT");
      this.ensureColumn("v2_jobs", "channel_id", "TEXT");
      this.ensureColumn("v2_jobs", "resource_class", "TEXT NOT NULL DEFAULT 'light'");
      this.ensureColumn("v2_jobs", "conflict_key", "TEXT");
      this.ensureColumn("v2_jobs", "queue_reason", "TEXT");
      this.ensureColumn("v2_jobs", "payload_json", "TEXT");
    }
  }

  close(): void {
    this.db.close();
  }

  // ---- Settings ----
  getSettings(): V2Settings {
    const r = this.db.prepare("SELECT * FROM v2_settings WHERE id = 1").get() as Row;
    return {
      workspaceRoot: String(r.workspace_root),
      importMode: String(r.import_mode) as ImportMode,
      theme: String(r.theme) as ThemeMode,
      language: String(r.language) as Language,
      aiProvider: String(r.ai_provider) as AiProvider,
      aiModel: r.ai_model ? String(r.ai_model) : null,
      audioProfile: String(r.audio_profile ?? "auto") as AudioProfile,
      whisperModel: (r.whisper_model ? String(r.whisper_model) : "large-v3-turbo-q5_0") as WhisperModelId,
      updateMode: String(r.update_mode ?? "notify") as UpdateMode,
      activeChannelId: r.active_channel_id ? String(r.active_channel_id) : null,
      updatedAt: String(r.updated_at)
    };
  }

  updateSettings(patch: {
    workspaceRoot?: string | undefined;
    importMode?: ImportMode | undefined;
    theme?: ThemeMode | undefined;
    language?: Language | undefined;
    aiProvider?: AiProvider | undefined;
    aiModel?: string | null | undefined;
    audioProfile?: AudioProfile | undefined;
    whisperModel?: WhisperModelId | undefined;
    updateMode?: UpdateMode | undefined;
    activeChannelId?: string | null | undefined;
  }): V2Settings {
    const current = this.getSettings();
    const next = {
      workspaceRoot: patch.workspaceRoot ?? current.workspaceRoot,
      importMode: patch.importMode ?? current.importMode,
      theme: patch.theme ?? current.theme,
      language: patch.language ?? current.language,
      aiProvider: patch.aiProvider ?? current.aiProvider,
      aiModel: patch.aiModel !== undefined ? patch.aiModel : current.aiModel,
      audioProfile: patch.audioProfile ?? current.audioProfile,
      whisperModel: patch.whisperModel ?? current.whisperModel,
      updateMode: patch.updateMode ?? current.updateMode,
      activeChannelId: patch.activeChannelId !== undefined ? patch.activeChannelId : current.activeChannelId,
      updatedAt: now()
    };
    this.db.prepare(`
      UPDATE v2_settings
      SET workspace_root = ?, import_mode = ?, theme = ?, language = ?, ai_provider = ?, ai_model = ?, audio_profile = ?, whisper_model = ?, update_mode = ?, active_channel_id = ?, updated_at = ?
      WHERE id = 1
    `).run(next.workspaceRoot, next.importMode, next.theme, next.language, next.aiProvider, next.aiModel, next.audioProfile, next.whisperModel, next.updateMode, next.activeChannelId, next.updatedAt);
    return next;
  }

  getQueueLimits(): QueueLimits {
    const r = this.db.prepare("SELECT max_heavy_jobs, max_light_jobs FROM v2_settings WHERE id = 1").get() as Row;
    const rawHeavy = Number(r.max_heavy_jobs ?? 1);
    const rawLight = Number(r.max_light_jobs ?? 4);
    return {
      maxHeavy: Math.min(4, Math.max(1, Number.isFinite(rawHeavy) ? Math.trunc(rawHeavy) : 1)),
      maxLight: Math.min(8, Math.max(1, Number.isFinite(rawLight) ? Math.trunc(rawLight) : 4))
    };
  }

  updateQueueLimits(patch: { maxHeavy?: number | undefined; maxLight?: number | undefined }): QueueLimits {
    const current = this.getQueueLimits();
    const maxHeavy = patch.maxHeavy !== undefined ? Math.min(4, Math.max(1, Math.trunc(patch.maxHeavy))) : current.maxHeavy;
    const maxLight = patch.maxLight !== undefined ? Math.min(8, Math.max(1, Math.trunc(patch.maxLight))) : current.maxLight;
    this.db.prepare(`
      UPDATE v2_settings SET max_heavy_jobs = ?, max_light_jobs = ?, updated_at = ? WHERE id = 1
    `).run(maxHeavy, maxLight, now());
    return { maxHeavy, maxLight };
  }

  // ---- YouTube Channels ----
  private parseUploadDefaults(raw: unknown): ChannelUploadDefaults | null {
    if (typeof raw !== "string" || !raw.trim()) return null;
    try {
      const parsed = JSON.parse(raw) as Partial<ChannelUploadDefaults> | null;
      if (!parsed || typeof parsed !== "object") return null;
      const privacy = parsed.privacyStatus;
      const privacyStatus: ChannelUploadDefaults["privacyStatus"] =
        privacy === "private" || privacy === "unlisted" || privacy === "public" || privacy === "scheduled"
          ? privacy
          : "private";
      return {
        categoryId: typeof parsed.categoryId === "string" && parsed.categoryId.trim() ? parsed.categoryId.trim() : "22",
        defaultLanguage: typeof parsed.defaultLanguage === "string" && parsed.defaultLanguage.trim().length >= 2
          ? parsed.defaultLanguage.trim()
          : "tr",
        privacyStatus,
        madeForKids: Boolean(parsed.madeForKids),
        containsSyntheticMedia: Boolean(parsed.containsSyntheticMedia),
        defaultTags: Array.isArray(parsed.defaultTags)
          ? parsed.defaultTags.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map(t => t.trim()).slice(0, 30)
          : [],
        defaultPlaylistIds: Array.isArray(parsed.defaultPlaylistIds)
          ? parsed.defaultPlaylistIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0).map(id => id.trim()).slice(0, 10)
          : []
      };
    } catch {
      return null;
    }
  }

  private channelFromRow(r: Row): V2YouTubeChannel {
    return {
      id: String(r.id),
      title: String(r.title),
      handle: r.handle ? String(r.handle) : null,
      avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
      subscriberCount: r.subscriber_count !== null ? Number(r.subscriber_count) : null,
      videoCount: r.video_count !== null ? Number(r.video_count) : null,
      status: String(r.status) as ChannelStatus,
      permissions: JSON.parse(String(r.permissions_json)) as YouTubePermissions,
      uploadDefaults: this.parseUploadDefaults(r.upload_defaults_json),
      lastCheckedAt: r.last_checked_at ? String(r.last_checked_at) : null,
      tokenExpiresAt: r.token_expires_at ? String(r.token_expires_at) : null,
      createdAt: String(r.created_at)
    };
  }

  listChannels(): V2YouTubeChannel[] {
    const rows = this.db.prepare("SELECT * FROM v2_youtube_channels ORDER BY created_at ASC").all() as Row[];
    return rows.map(r => this.channelFromRow(r));
  }

  getChannel(id: string): (V2YouTubeChannel & { vaultRef: string | null }) | null {
    const r = this.db.prepare("SELECT * FROM v2_youtube_channels WHERE id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return { ...this.channelFromRow(r), vaultRef: r.vault_ref ? String(r.vault_ref) : null };
  }

  upsertChannel(input: {
    id: string;
    title: string;
    handle: string | null;
    avatarUrl: string | null;
    subscriberCount: number | null;
    videoCount: number | null;
    status: ChannelStatus;
    permissions: YouTubePermissions;
    uploadDefaults?: ChannelUploadDefaults | null | undefined;
    vaultRef: string | null;
    lastCheckedAt: string | null;
    tokenExpiresAt: string | null;
  }): V2YouTubeChannel {
    const existing = this.db.prepare("SELECT id, created_at FROM v2_youtube_channels WHERE id = ?").get(input.id) as Row | undefined;
    const createdAt = existing ? String(existing.created_at) : now();
    if (existing) {
      if (input.uploadDefaults === undefined) {
        this.db.prepare(`
          UPDATE v2_youtube_channels
          SET title = ?, handle = ?, avatar_url = ?, subscriber_count = ?, video_count = ?,
              status = ?, permissions_json = ?, vault_ref = ?, last_checked_at = ?, token_expires_at = ?
          WHERE id = ?
        `).run(
          input.title, input.handle, input.avatarUrl, input.subscriberCount, input.videoCount,
          input.status, JSON.stringify(input.permissions), input.vaultRef, input.lastCheckedAt, input.tokenExpiresAt, input.id
        );
      } else {
        this.db.prepare(`
          UPDATE v2_youtube_channels
          SET title = ?, handle = ?, avatar_url = ?, subscriber_count = ?, video_count = ?,
              status = ?, permissions_json = ?, upload_defaults_json = ?, vault_ref = ?, last_checked_at = ?, token_expires_at = ?
          WHERE id = ?
        `).run(
          input.title, input.handle, input.avatarUrl, input.subscriberCount, input.videoCount,
          input.status, JSON.stringify(input.permissions), input.uploadDefaults ? JSON.stringify(input.uploadDefaults) : null,
          input.vaultRef, input.lastCheckedAt, input.tokenExpiresAt, input.id
        );
      }
    } else {
      this.db.prepare(`
        INSERT INTO v2_youtube_channels
          (id, title, handle, avatar_url, subscriber_count, video_count, status, permissions_json, upload_defaults_json, vault_ref, last_checked_at, token_expires_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.id, input.title, input.handle, input.avatarUrl, input.subscriberCount, input.videoCount,
        input.status, JSON.stringify(input.permissions), input.uploadDefaults ? JSON.stringify(input.uploadDefaults) : null,
        input.vaultRef, input.lastCheckedAt, input.tokenExpiresAt, createdAt
      );
    }
    return this.getChannel(input.id)!;
  }

  updateChannelDefaults(channelId: string, defaults: ChannelUploadDefaults): V2YouTubeChannel | null {
    const existing = this.db.prepare("SELECT id FROM v2_youtube_channels WHERE id = ?").get(channelId) as Row | undefined;
    if (!existing) return null;
    this.db.prepare("UPDATE v2_youtube_channels SET upload_defaults_json = ? WHERE id = ?")
      .run(JSON.stringify(defaults), channelId);
    const updated = this.db.prepare("SELECT * FROM v2_youtube_channels WHERE id = ?").get(channelId) as Row | undefined;
    return updated ? this.channelFromRow(updated) : null;
  }

  deleteChannel(id: string): boolean {
    const info = this.db.prepare("DELETE FROM v2_youtube_channels WHERE id = ?").run(id);
    this.db.prepare("DELETE FROM v2_channel_playlists WHERE channel_id = ?").run(id);
    this.db.prepare("DELETE FROM v2_channel_videos WHERE channel_id = ?").run(id);
    this.db.prepare("DELETE FROM v2_blueprints WHERE channel_id = ?").run(id);
    if (this.getSettings().activeChannelId === id) {
      const first = this.listChannels()[0];
      this.updateSettings({ activeChannelId: first?.id ?? null });
    }
    return Number(info.changes) > 0;
  }

  // ---- Channel Blueprints ----
  private blueprintFromRow(r: Row): V2Blueprint {
    let structure: BlueprintBlock[] = [];
    try {
      const parsed = JSON.parse(String(r.structure_json));
      if (Array.isArray(parsed)) {
        structure = parsed.map((item, idx) => normalizeBlueprintBlock(item, idx) as BlueprintBlock);
      }
    } catch {
      structure = [];
    }
    return {
      id: String(r.id),
      channelId: String(r.channel_id),
      name: String(r.name),
      kind: String(r.kind) as BlueprintKind,
      targetDurationSec: Number(r.target_duration_sec ?? 0),
      splitMode: String(r.split_mode) as BlueprintSplitMode,
      structure,
      rulesText: String(r.rules_text ?? ""),
      audioSfxNotes: String(r.audio_sfx_notes ?? ""),
      isDefault: Boolean(r.is_default),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  }

  private seedStarterBlueprints(channelId: string): void {
    const videoBlocks: BlueprintBlock[] = [
      { id: "blk-cold-open", type: "cold_open", label: "Cold Open / Önizleme", durationSec: 25, notes: "En güçlü 1-2 anı ilk 25 saniyede göster" },
      { id: "blk-intro", type: "intro", label: "Intro / Giriş", durationSec: 20, notes: "Bölüm konusunu ve vaadini net ver" },
      { id: "blk-chapters", type: "chapter", label: "Ana Bölümler", durationSec: 1365, notes: "Konu akışına göre tempolu kesitler ve geçişler" },
      { id: "blk-effects", type: "effects_audio", label: "Efekt & Müzik", durationSec: 60, notes: "Vurgu noktalarında riser, whoosh ve temiz miks" },
      { id: "blk-outro", type: "outro", label: "Outro / Kapanış", durationSec: 30, notes: "Kısa özet ve sonraki video yönlendirmesi" }
    ];
    const shortBlocks: BlueprintBlock[] = [
      { id: "blk-s-hook", type: "cold_open", label: "Hızlı Kanca", durationSec: 3, notes: "İlk 3 saniyede merak uyandırıcı açılış" },
      { id: "blk-s-core", type: "chapter", label: "Ana Vurgu Anı", durationSec: 22, notes: "Tek fikir, gereksiz boşluksuz hızlı tempo" },
      { id: "blk-s-outro", type: "outro", label: "Kapanış / CTA", durationSec: 5, notes: "Yorum veya abone çağrısı / döngü sonu" }
    ];

    this.createBlueprint({
      channelId,
      name: "Önizlemeli Bölüm (25 dk)",
      kind: "video",
      targetDurationSec: 1500,
      splitMode: "chapters",
      structure: videoBlocks,
      rulesText: "İlk 25 saniyede yüksek tempolu önizleme ile başla. Gereksiz sessizlikleri temizle ve bölüm geçişlerini net tut.",
      audioSfxNotes: "Cold open sonunda kısa riser; bölüm başlarında hafif whoosh; konuşma altında -18 dB arka plan müziği.",
      isDefault: true
    });
    this.createBlueprint({
      channelId,
      name: "Hızlı Kanca Short (30 sn)",
      kind: "short",
      targetDurationSec: 30,
      splitMode: "single",
      structure: shortBlocks,
      rulesText: "9:16 dikey kadraj, ilk 3 saniyede güçlü kanca ve büyük okunabilir altyazı.",
      audioSfxNotes: "Girişte kısa vurgu sesi (hit), konuşma netliği ön planda.",
      isDefault: true
    });
  }

  listBlueprints(channelId: string): V2Blueprint[] {
    let rows = this.db.prepare(
      "SELECT * FROM v2_blueprints WHERE channel_id = ? ORDER BY is_default DESC, created_at ASC, rowid ASC"
    ).all(channelId) as Row[];
    if (rows.length === 0) {
      this.seedStarterBlueprints(channelId);
      rows = this.db.prepare(
        "SELECT * FROM v2_blueprints WHERE channel_id = ? ORDER BY is_default DESC, created_at ASC, rowid ASC"
      ).all(channelId) as Row[];
    }
    return rows.map(r => this.blueprintFromRow(r));
  }

  getBlueprint(blueprintId: string): V2Blueprint | null {
    const r = this.db.prepare("SELECT * FROM v2_blueprints WHERE id = ?").get(blueprintId) as Row | undefined;
    return r ? this.blueprintFromRow(r) : null;
  }

  createBlueprint(input: {
    id?: string | undefined;
    channelId: string;
    name: string;
    kind: BlueprintKind;
    targetDurationSec: number;
    splitMode: BlueprintSplitMode;
    structure: BlueprintBlock[];
    rulesText?: string | undefined;
    audioSfxNotes?: string | undefined;
    isDefault?: boolean | undefined;
  }): V2Blueprint {
    const id = input.id ?? `bp:${randomUUID().slice(0, 12)}`;
    const ts = now();
    const isDefault = Boolean(input.isDefault);
    if (isDefault) {
      this.db.prepare("UPDATE v2_blueprints SET is_default = 0 WHERE channel_id = ? AND kind = ?").run(input.channelId, input.kind);
    }
    this.db.prepare(`
      INSERT INTO v2_blueprints (
        id, channel_id, name, kind, target_duration_sec, split_mode,
        structure_json, rules_text, audio_sfx_notes, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.channelId,
      input.name,
      input.kind,
      Math.max(5, Number(input.targetDurationSec) || 30),
      input.splitMode,
      JSON.stringify(input.structure.map((item, idx) => normalizeBlueprintBlock(item, idx))),
      input.rulesText ?? "",
      input.audioSfxNotes ?? "",
      isDefault ? 1 : 0,
      ts,
      ts
    );
    return this.getBlueprint(id)!;
  }

  updateBlueprint(blueprintId: string, patch: {
    name?: string | undefined;
    kind?: BlueprintKind | undefined;
    targetDurationSec?: number | undefined;
    splitMode?: BlueprintSplitMode | undefined;
    structure?: BlueprintBlock[] | undefined;
    rulesText?: string | undefined;
    audioSfxNotes?: string | undefined;
    isDefault?: boolean | undefined;
  }): V2Blueprint | null {
    const existing = this.getBlueprint(blueprintId);
    if (!existing) return null;
    const nextKind = patch.kind ?? existing.kind;
    const nextDefault = patch.isDefault !== undefined ? patch.isDefault : existing.isDefault;
    if (nextDefault) {
      this.db.prepare("UPDATE v2_blueprints SET is_default = 0 WHERE channel_id = ? AND kind = ? AND id != ?")
        .run(existing.channelId, nextKind, blueprintId);
    }
    const next = {
      name: patch.name ?? existing.name,
      kind: nextKind,
      targetDurationSec: patch.targetDurationSec !== undefined ? Math.max(5, Number(patch.targetDurationSec) || 30) : existing.targetDurationSec,
      splitMode: patch.splitMode ?? existing.splitMode,
      structure: patch.structure ?? existing.structure,
      rulesText: patch.rulesText !== undefined ? patch.rulesText : existing.rulesText,
      audioSfxNotes: patch.audioSfxNotes !== undefined ? patch.audioSfxNotes : existing.audioSfxNotes,
      isDefault: nextDefault,
      updatedAt: now()
    };
    this.db.prepare(`
      UPDATE v2_blueprints
      SET name = ?, kind = ?, target_duration_sec = ?, split_mode = ?,
          structure_json = ?, rules_text = ?, audio_sfx_notes = ?, is_default = ?, updated_at = ?
      WHERE id = ?
    `).run(
      next.name,
      next.kind,
      next.targetDurationSec,
      next.splitMode,
      JSON.stringify(next.structure.map((item, idx) => normalizeBlueprintBlock(item, idx))),
      next.rulesText,
      next.audioSfxNotes,
      next.isDefault ? 1 : 0,
      next.updatedAt,
      blueprintId
    );
    return this.getBlueprint(blueprintId);
  }

  deleteBlueprint(blueprintId: string): boolean {
    const info = this.db.prepare("DELETE FROM v2_blueprints WHERE id = ?").run(blueprintId);
    return Number(info.changes) > 0;
  }

  // ---- Channel Videos & Analytics ----
  private channelVideoFromRow(r: Row): V2ChannelVideo {
    return {
      id: String(r.id),
      channelId: String(r.channel_id),
      youtubeVideoId: String(r.youtube_video_id),
      title: String(r.title),
      thumbnailUrl: r.thumbnail_url ? String(r.thumbnail_url) : null,
      publishedAt: r.published_at ? String(r.published_at) : null,
      durationSec: Number(r.duration_sec ?? 0),
      isShort: Boolean(r.is_short),
      views: Number(r.views ?? 0),
      likes: Number(r.likes ?? 0),
      comments: Number(r.comments ?? 0),
      shares: Number(r.shares ?? 0),
      avgViewDurationSec: r.avg_view_duration_sec !== null ? Number(r.avg_view_duration_sec) : null,
      avgViewPercentage: r.avg_view_percentage !== null ? Number(r.avg_view_percentage) : null,
      subscribersGained: Number(r.subscribers_gained ?? 0),
      privacyStatus: r.privacy_status ? (String(r.privacy_status) as PrivacyStatus) : null,
      publishAt: r.publish_at ? String(r.publish_at) : null,
      syncedAt: String(r.synced_at)
    };
  }

  listSounds() {
    return this.db.prepare("SELECT id, name FROM v2_sounds ORDER BY rowid DESC").all() as Array<{id:string; name:string}>;
  }

  addSound(id: string, name: string) {
    this.db.prepare("INSERT INTO v2_sounds (id,name) VALUES (?,?)").run(id,name);
  }

  removeSound(id: string) {
    this.db.prepare("DELETE FROM v2_sounds WHERE id = ?").run(id);
  }

  sceneMemory(channelId:string,format:ProjectFormat,mediaId:string) {
    const rows=this.db.prepare(`SELECT v.media_id,v.peak_ms,v.kind,v.vote FROM v2_scene_votes v
      JOIN v2_media m ON m.id=v.media_id JOIN v2_projects p ON p.id=m.project_id AND p.channel_id=v.channel_id
      WHERE v.channel_id=? AND v.format=? ORDER BY v.rowid DESC LIMIT 500`).all(channelId,format);
    const scores:Record<string,number>={};
    const votes:Record<number,number>={};
    for(const r of rows) {
      const kind=String(r.kind);
      scores[kind]=(scores[kind] ?? 0)+Number(r.vote);
      if(r.media_id===mediaId)votes[Number(r.peak_ms)]=Number(r.vote);
    }
    return {votes,scores,count:rows.length};
  }

  voteForScene(channelId:string,format:ProjectFormat,mediaId:string,peakMs:number,kind:string,vote:-1|0|1) {
    if(!this.db.prepare("SELECT 1 FROM v2_media m JOIN v2_projects p ON m.project_id=p.id WHERE m.id=? AND p.channel_id=?").get(mediaId,channelId)) return null;
    if (vote===0) this.db.prepare("DELETE FROM v2_scene_votes WHERE channel_id=? AND media_id=? AND format=? AND peak_ms=?").run(channelId,mediaId,format,peakMs);
    else this.db.prepare("INSERT OR REPLACE INTO v2_scene_votes(channel_id,media_id,format,peak_ms,kind,vote) VALUES(?,?,?,?,?,?)")
      .run(channelId,mediaId,format,peakMs,kind,vote);
    return this.sceneMemory(channelId,format,mediaId);
  }

  editHistory(channelId: string) {
    // Only explicit decisions count. Automatic renders are not user feedback.
    const rows = this.db.prepare(`
      SELECT json_extract(j.result_json, '$.format') AS format,
             json_extract(j.payload_json, '$.pacing') AS pace,
             json_extract(j.result_json, '$.decision') AS decision
      FROM v2_jobs j JOIN v2_projects p ON p.id = j.project_id AND p.channel_id = j.channel_id
      WHERE j.channel_id = ? AND j.kind = 'ai_generate' AND j.status = 'completed'
        AND json_valid(j.result_json) AND json_valid(j.payload_json)
        AND json_extract(j.result_json, '$.decision') IN ('accepted', 'dismissed')
      ORDER BY j.updated_at DESC, j.rowid DESC LIMIT 40
    `).all(channelId);
    return rows.map(row => ({format:row.format, pace:row.pace, decision:row.decision}));
  }

  listChannelVideos(channelId: string): V2ChannelVideo[] {
    const rows = this.db.prepare(
      "SELECT * FROM v2_channel_videos WHERE channel_id = ? ORDER BY views DESC, published_at DESC, rowid DESC"
    ).all(channelId) as Row[];
    return rows.map(r => this.channelVideoFromRow(r));
  }

  upsertChannelVideos(
    channelId: string,
    videos: Array<Omit<V2ChannelVideo, "id" | "channelId" | "syncedAt"> & { id?: string | undefined; syncedAt?: string | undefined }>
  ): V2ChannelVideo[] {
    const syncedAtFallback = now();
    const stmt = this.db.prepare(`
      INSERT INTO v2_channel_videos (
        id, channel_id, youtube_video_id, title, thumbnail_url, published_at,
        duration_sec, is_short, views, likes, comments, shares,
        avg_view_duration_sec, avg_view_percentage, subscribers_gained, privacy_status, publish_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(channel_id, youtube_video_id) DO UPDATE SET
        title = excluded.title,
        thumbnail_url = excluded.thumbnail_url,
        published_at = excluded.published_at,
        duration_sec = excluded.duration_sec,
        is_short = excluded.is_short,
        views = excluded.views,
        likes = excluded.likes,
        comments = excluded.comments,
        shares = excluded.shares,
        avg_view_duration_sec = excluded.avg_view_duration_sec,
        avg_view_percentage = excluded.avg_view_percentage,
        subscribers_gained = excluded.subscribers_gained,
        privacy_status = CASE WHEN ? = 1 THEN excluded.privacy_status ELSE v2_channel_videos.privacy_status END,
        publish_at = CASE WHEN ? = 1 THEN excluded.publish_at ELSE v2_channel_videos.publish_at END,
        synced_at = excluded.synced_at
    `);
    for (const video of videos) {
      const id = video.id ?? `vid:${randomUUID().slice(0, 12)}`;
      const hasPrivacyStatus = video.privacyStatus !== undefined ? 1 : 0;
      const hasPublishAt = video.publishAt !== undefined ? 1 : 0;
      stmt.run(
        id,
        channelId,
        video.youtubeVideoId,
        video.title,
        video.thumbnailUrl ?? null,
        video.publishedAt ?? null,
        Math.max(0, Number(video.durationSec) || 0),
        video.isShort ? 1 : 0,
        Math.max(0, Math.trunc(Number(video.views) || 0)),
        Math.max(0, Math.trunc(Number(video.likes) || 0)),
        Math.max(0, Math.trunc(Number(video.comments) || 0)),
        Math.max(0, Math.trunc(Number(video.shares) || 0)),
        video.avgViewDurationSec !== null && video.avgViewDurationSec !== undefined
          ? Math.max(0, Number(video.avgViewDurationSec))
          : null,
        video.avgViewPercentage !== null && video.avgViewPercentage !== undefined
          ? Math.max(0, Number(video.avgViewPercentage))
          : null,
        Math.max(0, Math.trunc(Number(video.subscribersGained) || 0)),
        video.privacyStatus ?? null,
        video.publishAt ?? null,
        video.syncedAt ?? syncedAtFallback,
        hasPrivacyStatus,
        hasPublishAt
      );
    }
    return this.listChannelVideos(channelId);
  }

  updateChannelVideoMetadata(
    channelId: string,
    youtubeVideoId: string,
    patch: {
      title?: string | undefined;
      privacyStatus?: PrivacyStatus | null | undefined;
      publishAt?: string | null | undefined;
      thumbnailUrl?: string | null | undefined;
    }
  ): V2ChannelVideo | null {
    const sets: string[] = [];
    const params: Array<string | null> = [];
    if (patch.title !== undefined) {
      sets.push("title = ?");
      params.push(patch.title);
    }
    if (patch.privacyStatus !== undefined) {
      sets.push("privacy_status = ?");
      params.push(patch.privacyStatus ?? null);
    }
    if (patch.publishAt !== undefined) {
      sets.push("publish_at = ?");
      params.push(patch.publishAt ?? null);
    }
    if (patch.thumbnailUrl !== undefined) {
      sets.push("thumbnail_url = ?");
      params.push(patch.thumbnailUrl ?? null);
    }
    if (sets.length > 0) {
      this.db.prepare(
        `UPDATE v2_channel_videos SET ${sets.join(", ")} WHERE channel_id = ? AND youtube_video_id = ?`
      ).run(...params, channelId, youtubeVideoId);
    }
    const row = this.db.prepare(
      "SELECT * FROM v2_channel_videos WHERE channel_id = ? AND youtube_video_id = ?"
    ).get(channelId, youtubeVideoId) as Row | undefined;
    return row ? this.channelVideoFromRow(row) : null;
  }

  // ---- Channel Playlists ----
  private playlistFromRow(r: Row): V2ChannelPlaylist {
    return {
      id: String(r.id),
      channelId: String(r.channel_id),
      title: String(r.title),
      privacy: String(r.privacy) as ChannelPlaylistPrivacy,
      itemCount: Number(r.item_count ?? 0),
      createdAt: String(r.created_at)
    };
  }

  listChannelPlaylists(channelId: string): V2ChannelPlaylist[] {
    const rows = this.db.prepare(
      "SELECT * FROM v2_channel_playlists WHERE channel_id = ? ORDER BY created_at ASC, rowid ASC"
    ).all(channelId) as Row[];
    return rows.map(r => this.playlistFromRow(r));
  }

  upsertChannelPlaylist(input: {
    id: string;
    channelId: string;
    title: string;
    privacy?: ChannelPlaylistPrivacy | undefined;
    itemCount?: number | undefined;
    createdAt?: string | undefined;
  }): V2ChannelPlaylist {
    const existing = this.db.prepare("SELECT id, created_at FROM v2_channel_playlists WHERE id = ?").get(input.id) as Row | undefined;
    const createdAt = existing ? String(existing.created_at) : (input.createdAt ?? now());
    const privacy: ChannelPlaylistPrivacy = input.privacy ?? "public";
    const itemCount = Math.max(0, Math.trunc(input.itemCount ?? 0));
    if (existing) {
      this.db.prepare(`
        UPDATE v2_channel_playlists
        SET channel_id = ?, title = ?, privacy = ?, item_count = ?
        WHERE id = ?
      `).run(input.channelId, input.title, privacy, itemCount, input.id);
    } else {
      this.db.prepare(`
        INSERT INTO v2_channel_playlists (id, channel_id, title, privacy, item_count, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(input.id, input.channelId, input.title, privacy, itemCount, createdAt);
    }
    const row = this.db.prepare("SELECT * FROM v2_channel_playlists WHERE id = ?").get(input.id) as Row;
    return this.playlistFromRow(row);
  }

  createChannelPlaylist(input: {
    channelId: string;
    title: string;
    privacy?: ChannelPlaylistPrivacy | undefined;
    itemCount?: number | undefined;
  }): V2ChannelPlaylist {
    return this.upsertChannelPlaylist({
      id: `pl:${randomUUID().slice(0, 12)}`,
      channelId: input.channelId,
      title: input.title,
      privacy: input.privacy ?? "public",
      itemCount: input.itemCount ?? 0
    });
  }

  // ---- Projects ----
  listProjects(channelId?: string | null): V2ProjectSummary[] {
    let sql = `
      SELECT p.*,
        (SELECT COUNT(*) FROM v2_media m WHERE m.project_id = p.id) AS media_count,
        (SELECT COUNT(*) FROM v2_segments s WHERE s.project_id = p.id) AS segment_count,
        (SELECT COUNT(*) FROM v2_exports e WHERE e.project_id = p.id AND e.status = 'ready') AS export_count,
        (SELECT m.id FROM v2_media m WHERE m.project_id = p.id ORDER BY m.created_at ASC, m.rowid ASC LIMIT 1) AS cover_media_id,
        (SELECT m.thumb_path FROM v2_media m WHERE m.project_id = p.id ORDER BY m.created_at ASC, m.rowid ASC LIMIT 1) AS cover_thumb_path
      FROM v2_projects p
    `;
    const params: Array<string> = [];
    if (channelId === "unassigned") {
      sql += " WHERE p.channel_id IS NULL";
    } else if (channelId && channelId !== "all") {
      sql += " WHERE p.channel_id = ?";
      params.push(channelId);
    }
    sql += " ORDER BY p.updated_at DESC";
    const rows = (params.length > 0
      ? this.db.prepare(sql).all(...params)
      : this.db.prepare(sql).all()) as Row[];
    return rows.map(r => {
      const coverMediaId = r.cover_media_id ? String(r.cover_media_id) : null;
      const coverThumbPath = r.cover_thumb_path ? String(r.cover_thumb_path) : null;
      return {
        id: String(r.id),
        title: String(r.title),
        channelId: r.channel_id ? String(r.channel_id) : null,
        format: String(r.format) as ProjectFormat,
        aspectRatio: String(r.aspect_ratio) as AspectRatio,
        mediaCount: Number(r.media_count ?? 0),
        segmentCount: Number(r.segment_count ?? 0),
        exportCount: Number(r.export_count ?? 0),
        coverMediaId,
        coverHasThumbnail: Boolean(coverThumbPath && existsSync(coverThumbPath)),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at)
      };
    });
  }

  createProject(input: { title: string; format: ProjectFormat; aspectRatio?: AspectRatio | undefined; channelId?: string | null | undefined }): V2ProjectDetail {
    const id = randomUUID();
    const aspectRatio: AspectRatio = input.aspectRatio ?? (input.format === "shorts" ? "9:16" : "16:9");
    const ts = now();
    const pkg = defaultYouTubePackage(input.title, aspectRatio === "9:16");
    const channelId = input.channelId !== undefined ? input.channelId : this.getSettings().activeChannelId;
    if (channelId) {
      const ch = this.getChannel(channelId);
      if (ch?.uploadDefaults) {
        pkg.categoryId = ch.uploadDefaults.categoryId;
        pkg.defaultLanguage = ch.uploadDefaults.defaultLanguage;
        pkg.privacyStatus = ch.uploadDefaults.privacyStatus;
        pkg.madeForKids = ch.uploadDefaults.madeForKids;
        pkg.containsSyntheticMedia = ch.uploadDefaults.containsSyntheticMedia;
        pkg.tags = ch.uploadDefaults.defaultTags.length > 0 ? [...ch.uploadDefaults.defaultTags] : pkg.tags;
        pkg.playlistIds = [...ch.uploadDefaults.defaultPlaylistIds];
      }
    }
    this.db.prepare(`
      INSERT INTO v2_projects (id, title, channel_id, format, aspect_ratio, youtube_package_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, input.title, channelId ?? null, input.format, aspectRatio, JSON.stringify(pkg), ts, ts);
    return this.getProject(id)!;
  }

  getProject(id: string): V2ProjectDetail | null {
    const r = this.db.prepare("SELECT * FROM v2_projects WHERE id = ?").get(id) as Row | undefined;
    if (!r) return null;
    return {
      id: String(r.id),
      title: String(r.title),
      channelId: r.channel_id ? String(r.channel_id) : null,
      format: String(r.format) as ProjectFormat,
      aspectRatio: String(r.aspect_ratio) as AspectRatio,
      youtubePackage: normalizeYouTubePackage(JSON.parse(String(r.youtube_package_json)) as Partial<YouTubePackage>),
      media: this.listMedia(id),
      segments: this.listSegments(id),
      shorts: this.listShortDrafts(id),
      revisions: this.listRevisions(id),
      exports: this.listExports(id),
      jobs: this.listJobs(id),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  }

  touchProject(id: string): void {
    this.db.prepare("UPDATE v2_projects SET updated_at = ? WHERE id = ?").run(now(), id);
  }

  updateProject(id: string, patch: {
    title?: string | undefined;
    channelId?: string | null | undefined;
    format?: ProjectFormat | undefined;
    aspectRatio?: AspectRatio | undefined;
    youtubePackage?: YouTubePackage | YouTubePackagePatch | undefined;
  }): V2ProjectDetail | null {
    const existing = this.db.prepare("SELECT * FROM v2_projects WHERE id = ?").get(id) as Row | undefined;
    if (!existing) return null;
    const title = patch.title ?? String(existing.title);
    const channelId = patch.channelId !== undefined ? patch.channelId : (existing.channel_id ? String(existing.channel_id) : null);
    const format = patch.format ?? (String(existing.format) as ProjectFormat);
    const aspectRatio = patch.aspectRatio ?? (String(existing.aspect_ratio) as AspectRatio);
    let pkg = String(existing.youtube_package_json);
    if (patch.youtubePackage) {
      const existingPkg = normalizeYouTubePackage(JSON.parse(pkg) as Partial<YouTubePackage>);
      const mergedPkg: YouTubePackage = {
        ...existingPkg,
        ...patch.youtubePackage,
        thumbnailOptions:
          patch.youtubePackage.thumbnailOptions === undefined
            ? existingPkg.thumbnailOptions
            : patch.youtubePackage.thumbnailOptions,
        thumbnailDataUrl:
          patch.youtubePackage.thumbnailDataUrl === undefined
            ? existingPkg.thumbnailDataUrl
            : patch.youtubePackage.thumbnailDataUrl
      };
      pkg = JSON.stringify(mergedPkg);
    }
    this.db.prepare(`
      UPDATE v2_projects SET title = ?, channel_id = ?, format = ?, aspect_ratio = ?, youtube_package_json = ?, updated_at = ? WHERE id = ?
    `).run(title, channelId, format, aspectRatio, pkg, now(), id);
    return this.getProject(id);
  }

  deleteProject(id: string): boolean {
    const info = this.db.prepare("DELETE FROM v2_projects WHERE id = ?").run(id);
    return Number(info.changes) > 0;
  }

  // ---- Media ----
  private mediaFromRow(r: Row): V2Media {
    const thumbPath = r.thumb_path ? String(r.thumb_path) : null;
    const rawRole = r.role ? String(r.role) : "raw";
    const role: MediaRole = rawRole === "produced" || rawRole === "short" ? rawRole : "raw";
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      filename: String(r.filename),
      originalName: String(r.original_name),
      filePath: String(r.file_path),
      mimeType: String(r.mime_type),
      bytes: Number(r.bytes),
      durationSec: Number(r.duration_sec),
      width: Number(r.width),
      height: Number(r.height),
      fps: Number(r.fps),
      hasAudio: Boolean(r.has_audio),
      hasThumbnail: Boolean(thumbPath && existsSync(thumbPath)),
      role,
      parentMediaId: r.parent_media_id ? String(r.parent_media_id) : null,
      blueprintId: r.blueprint_id ? String(r.blueprint_id) : null,
      createdAt: String(r.created_at)
    };
  }

  listMedia(projectId: string): V2Media[] {
    const rows = this.db.prepare("SELECT * FROM v2_media WHERE project_id = ? ORDER BY created_at ASC, rowid ASC").all(projectId) as Row[];
    return rows.map(r => this.mediaFromRow(r));
  }

  getMedia(projectId: string, mediaId: string): V2Media | null {
    const r = this.db.prepare("SELECT * FROM v2_media WHERE project_id = ? AND id = ?").get(projectId, mediaId) as Row | undefined;
    return r ? this.mediaFromRow(r) : null;
  }

  addMedia(input: Omit<V2Media, "createdAt" | "hasThumbnail" | "role" | "parentMediaId" | "blueprintId"> & {
    thumbPath?: string | null | undefined;
    role?: MediaRole | undefined;
    parentMediaId?: string | null | undefined;
    blueprintId?: string | null | undefined;
  }): V2Media {
    const createdAt = now();
    const thumbPath = input.thumbPath ?? null;
    const role: MediaRole = input.role ?? "raw";
    const parentMediaId = input.parentMediaId ?? null;
    const blueprintId = input.blueprintId ?? null;
    this.db.prepare(`
      INSERT INTO v2_media (
        id, project_id, filename, original_name, file_path, mime_type, bytes, duration_sec,
        width, height, fps, has_audio, thumb_path, role, parent_media_id, blueprint_id, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id, input.projectId, input.filename, input.originalName, input.filePath, input.mimeType,
      input.bytes, input.durationSec, input.width, input.height, input.fps, input.hasAudio ? 1 : 0,
      thumbPath, role, parentMediaId, blueprintId, createdAt
    );
    this.touchProject(input.projectId);
    const { thumbPath: _thumbPath, role: _role, parentMediaId: _parentMediaId, blueprintId: _blueprintId, ...publicInput } = input;
    return {
      ...publicInput,
      hasThumbnail: Boolean(thumbPath && existsSync(thumbPath)),
      role,
      parentMediaId,
      blueprintId,
      createdAt
    };
  }

  deleteMedia(projectId: string, mediaId: string): V2Media | null {
    const result = this.deleteMediaLifecycle(projectId, mediaId);
    return result ? result.deletedMedia[0] ?? null : null;
  }

  deleteMediaLifecycle(projectId: string, mediaId: string): {
    deletedMedia: V2Media[];
    deletedMediaIds: string[];
    deletedExports: V2Export[];
    deletedExportIds: string[];
  } | null {
    const existing = this.getMedia(projectId, mediaId);
    if (!existing) return null;

    if (existing.role === "raw") {
      // Preserve Produced Videos & their Child Shorts; detach any parent_media_id pointing to this raw media.
      this.db.prepare("UPDATE v2_media SET parent_media_id = NULL WHERE project_id = ? AND parent_media_id = ?")
        .run(projectId, mediaId);
      this.db.prepare("UPDATE v2_segments SET parent_media_id = NULL WHERE project_id = ? AND parent_media_id = ?")
        .run(projectId, mediaId);
      this.db.prepare("DELETE FROM v2_media WHERE project_id = ? AND id = ?").run(projectId, mediaId);
      this.touchProject(projectId);
      return {
        deletedMedia: [existing],
        deletedMediaIds: [existing.id],
        deletedExports: [],
        deletedExportIds: []
      };
    }

    const deleteMatchingExports = (mediaList: V2Media[]): { deletedExports: V2Export[]; deletedExportIds: string[] } => {
      const targetPaths = new Set(
        mediaList
          .filter(m => (m.role === "produced" || m.role === "short") && m.filePath)
          .map(m => normalizeFilePath(m.filePath))
      );
      if (targetPaths.size === 0) return { deletedExports: [], deletedExportIds: [] };
      const exportRows = this.db.prepare("SELECT * FROM v2_exports WHERE project_id = ?").all(projectId) as Row[];
      const deletedExports: V2Export[] = [];
      for (const row of exportRows) {
        const expPath = row.file_path ? String(row.file_path) : "";
        if (expPath && targetPaths.has(normalizeFilePath(expPath))) {
          this.db.prepare("DELETE FROM v2_exports WHERE project_id = ? AND id = ?").run(projectId, String(row.id));
          deletedExports.push(this.exportFromRow(row));
        }
      }
      return {
        deletedExports,
        deletedExportIds: deletedExports.map(e => e.id)
      };
    };

    if (existing.role === "produced") {
      // Cascade delete child Shorts + segments referencing either the produced video or any child Short.
      const childRows = this.db.prepare(
        "SELECT * FROM v2_media WHERE project_id = ? AND parent_media_id = ?"
      ).all(projectId, mediaId) as Row[];
      const children = childRows.map(r => this.mediaFromRow(r));
      const allDeleted = [existing, ...children];
      const allIds = allDeleted.map(m => m.id);

      this.db.prepare("DELETE FROM v2_segments WHERE project_id = ? AND parent_media_id = ?").run(projectId, mediaId);
      for (const id of allIds) {
        this.db.prepare("DELETE FROM v2_segments WHERE project_id = ? AND (media_id = ? OR parent_media_id = ?)")
          .run(projectId, id, id);
      }
      for (const child of children) {
        this.db.prepare("DELETE FROM v2_media WHERE project_id = ? AND id = ?").run(projectId, child.id);
      }
      this.db.prepare("DELETE FROM v2_media WHERE project_id = ? AND id = ?").run(projectId, mediaId);
      const { deletedExports, deletedExportIds } = deleteMatchingExports(allDeleted);
      this.touchProject(projectId);
      return { deletedMedia: allDeleted, deletedMediaIds: allIds, deletedExports, deletedExportIds };
    }

    // role === "short"
    this.db.prepare("DELETE FROM v2_segments WHERE project_id = ? AND (media_id = ? OR parent_media_id = ?)")
      .run(projectId, mediaId, mediaId);
    this.db.prepare("DELETE FROM v2_media WHERE project_id = ? AND id = ?").run(projectId, mediaId);
    const { deletedExports, deletedExportIds } = deleteMatchingExports([existing]);
    this.touchProject(projectId);
    return { deletedMedia: [existing], deletedMediaIds: [existing.id], deletedExports, deletedExportIds };
  }

  deleteExportLifecycle(projectId: string, exportId: string): {
    deletedExport: V2Export;
    deletedMedia: V2Media[];
    deletedMediaIds: string[];
  } | null {
    const row = this.db.prepare("SELECT * FROM v2_exports WHERE id = ? AND project_id = ?").get(exportId, projectId) as Row | undefined;
    if (!row) return null;
    const deletedExport = this.exportFromRow(row);
    this.db.prepare("DELETE FROM v2_exports WHERE id = ? AND project_id = ?").run(exportId, projectId);

    const mediaById = new Map<string, V2Media>();
    if (deletedExport.filePath) {
      const targetNorm = normalizeFilePath(deletedExport.filePath);
      const mediaRows = this.db.prepare(
        "SELECT * FROM v2_media WHERE project_id = ? AND role IN ('produced', 'short')"
      ).all(projectId) as Row[];
      for (const mRow of mediaRows) {
        const mPath = mRow.file_path ? String(mRow.file_path) : "";
        if (!mPath || normalizeFilePath(mPath) !== targetNorm) continue;
        const mId = String(mRow.id);
        if (mediaById.has(mId)) continue;
        const cascade = this.deleteMediaLifecycle(projectId, mId);
        if (!cascade) continue;
        for (const dm of cascade.deletedMedia) {
          mediaById.set(dm.id, dm);
        }
      }
    }

    this.touchProject(projectId);
    const deletedMedia = Array.from(mediaById.values());
    return {
      deletedExport,
      deletedMedia,
      deletedMediaIds: deletedMedia.map(m => m.id)
    };
  }

  // ---- Segments ----
  listSegments(projectId: string): V2Segment[] {
    const rows = this.db.prepare("SELECT * FROM v2_segments WHERE project_id = ? ORDER BY order_index ASC, start_sec ASC").all(projectId) as Row[];
    return rows.map(r => this.segmentFromRow(r));
  }

  private segmentFromRow(r: Row): V2Segment {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      mediaId: String(r.media_id),
      parentMediaId: r.parent_media_id ? String(r.parent_media_id) : null,
      transition: (r.transition_kind ?? null) as "j"|"l"|"ramp"|null,
      zoomAtSec: r.zoom_at_sec == null ? null : Number(r.zoom_at_sec),
      assetPath: r.asset_path ? String(r.asset_path) : null,
      label: String(r.label),
      startSec: Number(r.start_sec),
      endSec: Number(r.end_sec),
      aspectRatio: String(r.aspect_ratio) as AspectRatio,
      hookScore: Number(r.hook_score),
      included: Boolean(r.included),
      orderIndex: Number(r.order_index)
    };
  }

  getSegment(projectId: string, segmentId: string): V2Segment | null {
    const r = this.db.prepare("SELECT * FROM v2_segments WHERE project_id = ? AND id = ?").get(projectId, segmentId) as Row | undefined;
    return r ? this.segmentFromRow(r) : null;
  }

  updateSegment(
    projectId: string,
    segmentId: string,
    patch: Partial<Pick<V2Segment, "label" | "startSec" | "endSec" | "aspectRatio" | "hookScore" | "included">>
  ): V2Segment | null {
    const existing = this.getSegment(projectId, segmentId);
    if (!existing) return null;
    const label = patch.label !== undefined ? patch.label : existing.label;
    const startSec = patch.startSec !== undefined ? patch.startSec : existing.startSec;
    const endSec = patch.endSec !== undefined ? patch.endSec : existing.endSec;
    const aspectRatio = patch.aspectRatio !== undefined ? patch.aspectRatio : existing.aspectRatio;
    const hookScore = patch.hookScore !== undefined ? patch.hookScore : existing.hookScore;
    const included = patch.included !== undefined ? patch.included : existing.included;
    this.db.prepare(`
      UPDATE v2_segments
      SET label = ?, start_sec = ?, end_sec = ?, aspect_ratio = ?, hook_score = ?, included = ?
      WHERE project_id = ? AND id = ?
    `).run(label, startSec, endSec, aspectRatio, hookScore, included ? 1 : 0, projectId, segmentId);
    this.touchProject(projectId);
    return this.getSegment(projectId, segmentId);
  }

  decideEdit(projectId: string, jobId: string, accept: boolean, alternative=false): V2ProjectDetail | null {
    this.db.exec("BEGIN IMMEDIATE");
    let committed = false;
    try {
      const project = this.getProject(projectId);
      const job = this.getJob(jobId);
      if (!project || job?.projectId !== projectId || job.kind !== "ai_generate" ||
          job.status !== "completed" || !job.resultJson) return null;
      const result = JSON.parse(job.resultJson);
      const plan = result.proposal;
      if (!plan) return null;
      if (alternative) {
        if (!plan.alternative?.length) return null;
        plan.segments=plan.alternative;
        result.selectedVariant="tighter";
      }
      if (accept) {
        if (project.updatedAt !== plan.baseUpdatedAt || project.channelId !== job.channelId ||
            !plan.segments.length || plan.segments.some((seg: V2Segment) =>
              !project.media.some(media => media.id === seg.mediaId))) return null;
        result.editSegmentIds = this.replaceSegments(projectId, plan.segments).map(segment => segment.id);
        this.updateProject(projectId, {
          format: result.format, aspectRatio: result.aspectRatio, youtubePackage: plan.youtubePackage
        });
      }
      delete result.proposal;
      result.decision = accept ? "accepted" : "dismissed";
      this.db.prepare("UPDATE v2_jobs SET result_json = ?, updated_at = ? WHERE id = ?")
        .run(JSON.stringify(result), now(), jobId);
      this.db.exec("COMMIT");
      committed = true;
      return this.getProject(projectId);
    } finally {
      if (!committed) this.db.exec("ROLLBACK");
    }
  }

  replaceSegments(projectId: string, segments: Array<{
    id?: string | undefined;
    mediaId: string;
    parentMediaId?: string | null | undefined;
    transition?: V2Segment["transition"];
    zoomAtSec?: number | null | undefined;
    assetPath?: string | null | undefined;
    label: string;
    startSec: number;
    endSec: number;
    aspectRatio: AspectRatio;
    hookScore: number;
    included: boolean;
    orderIndex: number;
  }>): V2Segment[] {
    this.db.prepare("DELETE FROM v2_segments WHERE project_id = ?").run(projectId);
    const insert = this.db.prepare(`
      INSERT INTO v2_segments (id, project_id, media_id, parent_media_id, asset_path, zoom_at_sec, transition_kind, label, start_sec, end_sec, aspect_ratio, hook_score, included, order_index)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const id = seg.id ?? randomUUID();
      insert.run(
        id, projectId, seg.mediaId, seg.parentMediaId ?? null, seg.assetPath ?? null, seg.zoomAtSec ?? null, seg.transition ?? null, seg.label, seg.startSec, seg.endSec,
        seg.aspectRatio, seg.hookScore, seg.included ? 1 : 0, i
      );
    }
    this.touchProject(projectId);
    return this.listSegments(projectId);
  }

  // ---- Short Drafts ----
  private parseTrackWaypoints(raw: unknown): TrackWaypoint[] {
    if (typeof raw !== "string" || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((wp): wp is TrackWaypoint => (
        Boolean(wp) &&
        typeof wp === "object" &&
        typeof (wp as TrackWaypoint).timeSec === "number" &&
        Number.isFinite((wp as TrackWaypoint).timeSec) &&
        typeof (wp as TrackWaypoint).x === "number" &&
        Number.isFinite((wp as TrackWaypoint).x) &&
        typeof (wp as TrackWaypoint).y === "number" &&
        Number.isFinite((wp as TrackWaypoint).y)
      ));
    } catch {
      return [];
    }
  }

  private parseJsonField<T>(raw: unknown, fallback: T): T {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return (parsed === undefined || parsed === null) ? fallback : (parsed as T);
    } catch {
      return fallback;
    }
  }

  private shortDraftFromRow(r: Row): V2ShortDraft {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      sourceMediaId: String(r.source_media_id),
      blueprintId: r.blueprint_id ? String(r.blueprint_id) : null,
      title: String(r.title),
      hookText: String(r.hook_text ?? ""),
      reason: String(r.reason ?? ""),
      kind: String(r.kind ?? "comedy"),
      score: Number(r.score ?? 0),
      startSec: Number(r.start_sec),
      endSec: Number(r.end_sec),
      framingMode: String(r.framing_mode ?? "smart_follow") as VerticalFramingMode,
      zoomStyle: String(r.zoom_style ?? "punch") as ZoomStyle,
      zoomStrength: Number(r.zoom_strength ?? 1.3),
      zoomHoldSec: Number(r.zoom_hold_sec ?? 1.0),
      zoomAtSec: r.zoom_at_sec !== null && r.zoom_at_sec !== undefined ? Number(r.zoom_at_sec) : null,
      zoomFocusX: Number(r.zoom_focus_x ?? 0.5),
      zoomFocusY: Number(r.zoom_focus_y ?? 0.5),
      trackingTarget: r.tracking_target ? String(r.tracking_target) : null,
      trackWaypoints: this.parseTrackWaypoints(r.track_waypoints_json),
      showHookBanner: r.show_hook_banner === null || r.show_hook_banner === undefined ? true : Boolean(r.show_hook_banner),
      captionY: r.caption_y !== null && r.caption_y !== undefined && Number.isFinite(Number(r.caption_y)) ? Number(r.caption_y) : 0.76,
      hookY: r.hook_y !== null && r.hook_y !== undefined && Number.isFinite(Number(r.hook_y)) ? Number(r.hook_y) : 0.20,
      captionTheme: (r.caption_theme ? String(r.caption_theme) : "viral_yellow") as CaptionTheme,
      freezeEffect: (r.freeze_effect ? String(r.freeze_effect) : "off") as FreezeEffectMode,
      hudPip: this.parseJsonField<HudPipConfig | null>(r.hud_pip_json, null),
      captionWords: this.parseJsonField<ShortCaptionWord[]>(r.caption_words_json, []),
      storyClips: this.parseJsonField<ShortStoryClip[]>(r.story_clips_json, []),
      captions: String(r.captions ?? "important") as CaptionsMode,
      animatedCaptions: Boolean(r.animated_captions),
      sfx: String(r.sfx ?? "subtle") as SfxLevel,
      customSoundId: r.custom_sound_id ? String(r.custom_sound_id) : null,
      overlayId: r.overlay_id ? String(r.overlay_id) : null,
      autoReplay: Boolean(r.auto_replay),
      status: String(r.status ?? "draft") as ShortDraftStatus,
      exportId: r.export_id ? String(r.export_id) : null,
      mediaId: r.media_id ? String(r.media_id) : null,
      error: r.error ? String(r.error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  }

  listShortDrafts(projectId: string): V2ShortDraft[] {
    const rows = this.db.prepare(
      "SELECT * FROM v2_shorts WHERE project_id = ? ORDER BY score DESC, created_at DESC, rowid DESC"
    ).all(projectId) as Row[];
    return rows.map(r => this.shortDraftFromRow(r));
  }

  getShortDraft(projectId: string, shortId: string): V2ShortDraft | null {
    const r = this.db.prepare(
      "SELECT * FROM v2_shorts WHERE project_id = ? AND id = ?"
    ).get(projectId, shortId) as Row | undefined;
    return r ? this.shortDraftFromRow(r) : null;
  }

  createShortDraft(input: Omit<V2ShortDraft, "id" | "createdAt" | "updatedAt"> & { id?: string | undefined }): V2ShortDraft {
    const id = input.id ?? `sh:${randomUUID().slice(0, 12)}`;
    const ts = now();
    this.db.prepare(`
      INSERT INTO v2_shorts (
        id, project_id, source_media_id, blueprint_id, title, hook_text, reason, kind, score,
        start_sec, end_sec, framing_mode, zoom_style, zoom_strength, zoom_hold_sec, zoom_at_sec,
        zoom_focus_x, zoom_focus_y, tracking_target, track_waypoints_json, show_hook_banner,
        caption_y, hook_y, caption_theme, freeze_effect, hud_pip_json, caption_words_json, story_clips_json,
        captions, animated_captions, sfx, custom_sound_id, overlay_id,
        auto_replay, status, export_id, media_id, error, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.projectId,
      input.sourceMediaId,
      input.blueprintId ?? null,
      input.title,
      input.hookText ?? "",
      input.reason ?? "",
      input.kind ?? "comedy",
      Number(input.score ?? 0),
      Number(input.startSec),
      Number(input.endSec),
      input.framingMode ?? "roomy_crop",
      input.zoomStyle ?? "punch",
      Number(input.zoomStrength ?? 1.3),
      Number(input.zoomHoldSec ?? 1.0),
      input.zoomAtSec ?? null,
      Number(input.zoomFocusX ?? 0.5),
      Number(input.zoomFocusY ?? 0.5),
      input.trackingTarget ?? null,
      JSON.stringify(input.trackWaypoints ?? []),
      input.showHookBanner === false ? 0 : 1,
      Number.isFinite(input.captionY) ? Number(input.captionY) : 0.76,
      Number.isFinite(input.hookY) ? Number(input.hookY) : 0.20,
      input.captionTheme ?? "viral_yellow",
      input.freezeEffect ?? "off",
      input.hudPip ? JSON.stringify(input.hudPip) : null,
      JSON.stringify(input.captionWords ?? []),
      JSON.stringify(input.storyClips ?? []),
      input.captions ?? "important",
      input.animatedCaptions ? 1 : 0,
      input.sfx ?? "subtle",
      input.customSoundId ?? null,
      input.overlayId ?? null,
      input.autoReplay ? 1 : 0,
      input.status ?? "draft",
      input.exportId ?? null,
      input.mediaId ?? null,
      input.error ?? null,
      ts,
      ts
    );
    this.touchProject(input.projectId);
    return this.getShortDraft(input.projectId, id)!;
  }

  updateShortDraft(
    projectId: string,
    shortId: string,
    patch: { [K in keyof Omit<V2ShortDraft, "id" | "projectId" | "createdAt">]?: Omit<V2ShortDraft, "id" | "projectId" | "createdAt">[K] | undefined }
  ): V2ShortDraft | null {
    const existing = this.getShortDraft(projectId, shortId);
    if (!existing) return null;
    const next: V2ShortDraft = {
      ...existing,
      sourceMediaId: patch.sourceMediaId !== undefined ? patch.sourceMediaId : existing.sourceMediaId,
      blueprintId: patch.blueprintId !== undefined ? patch.blueprintId : existing.blueprintId,
      title: patch.title !== undefined ? patch.title : existing.title,
      hookText: patch.hookText !== undefined ? patch.hookText : existing.hookText,
      reason: patch.reason !== undefined ? patch.reason : existing.reason,
      kind: patch.kind !== undefined ? patch.kind : existing.kind,
      score: patch.score !== undefined ? patch.score : existing.score,
      startSec: patch.startSec !== undefined ? patch.startSec : existing.startSec,
      endSec: patch.endSec !== undefined ? patch.endSec : existing.endSec,
      framingMode: patch.framingMode !== undefined ? patch.framingMode : existing.framingMode,
      zoomStyle: patch.zoomStyle !== undefined ? patch.zoomStyle : existing.zoomStyle,
      zoomStrength: patch.zoomStrength !== undefined ? patch.zoomStrength : existing.zoomStrength,
      zoomHoldSec: patch.zoomHoldSec !== undefined ? patch.zoomHoldSec : existing.zoomHoldSec,
      zoomAtSec: patch.zoomAtSec !== undefined ? patch.zoomAtSec : existing.zoomAtSec,
      zoomFocusX: patch.zoomFocusX !== undefined ? patch.zoomFocusX : existing.zoomFocusX,
      zoomFocusY: patch.zoomFocusY !== undefined ? patch.zoomFocusY : existing.zoomFocusY,
      trackingTarget: patch.trackingTarget !== undefined ? patch.trackingTarget : (existing.trackingTarget ?? null),
      trackWaypoints: patch.trackWaypoints !== undefined ? patch.trackWaypoints : (existing.trackWaypoints ?? []),
      showHookBanner: patch.showHookBanner !== undefined ? patch.showHookBanner : (existing.showHookBanner ?? true),
      captionY: patch.captionY !== undefined ? patch.captionY : (existing.captionY ?? 0.76),
      hookY: patch.hookY !== undefined ? patch.hookY : (existing.hookY ?? 0.20),
      captionTheme: patch.captionTheme !== undefined ? patch.captionTheme : (existing.captionTheme ?? "viral_yellow"),
      freezeEffect: patch.freezeEffect !== undefined ? patch.freezeEffect : (existing.freezeEffect ?? "off"),
      hudPip: patch.hudPip !== undefined ? patch.hudPip : (existing.hudPip ?? null),
      captionWords: patch.captionWords !== undefined ? patch.captionWords : (existing.captionWords ?? []),
      storyClips: patch.storyClips !== undefined ? patch.storyClips : (existing.storyClips ?? []),
      captions: patch.captions !== undefined ? patch.captions : existing.captions,
      animatedCaptions: patch.animatedCaptions !== undefined ? patch.animatedCaptions : existing.animatedCaptions,
      sfx: patch.sfx !== undefined ? patch.sfx : existing.sfx,
      customSoundId: patch.customSoundId !== undefined ? patch.customSoundId : existing.customSoundId,
      overlayId: patch.overlayId !== undefined ? patch.overlayId : existing.overlayId,
      autoReplay: patch.autoReplay !== undefined ? patch.autoReplay : existing.autoReplay,
      status: patch.status !== undefined ? patch.status : existing.status,
      exportId: patch.exportId !== undefined ? patch.exportId : existing.exportId,
      mediaId: patch.mediaId !== undefined ? patch.mediaId : existing.mediaId,
      error: patch.error !== undefined ? patch.error : existing.error,
      updatedAt: now()
    };
    this.db.prepare(`
      UPDATE v2_shorts SET
        source_media_id = ?, blueprint_id = ?, title = ?, hook_text = ?, reason = ?, kind = ?, score = ?,
        start_sec = ?, end_sec = ?, framing_mode = ?, zoom_style = ?, zoom_strength = ?, zoom_hold_sec = ?,
        zoom_at_sec = ?, zoom_focus_x = ?, zoom_focus_y = ?, tracking_target = ?, track_waypoints_json = ?,
        show_hook_banner = ?, caption_y = ?, hook_y = ?, caption_theme = ?, freeze_effect = ?,
        hud_pip_json = ?, caption_words_json = ?, story_clips_json = ?,
        captions = ?, animated_captions = ?,
        sfx = ?, custom_sound_id = ?, overlay_id = ?, auto_replay = ?, status = ?, export_id = ?,
        media_id = ?, error = ?, updated_at = ?
      WHERE project_id = ? AND id = ?
    `).run(
      next.sourceMediaId,
      next.blueprintId,
      next.title,
      next.hookText,
      next.reason,
      next.kind,
      next.score,
      next.startSec,
      next.endSec,
      next.framingMode,
      next.zoomStyle,
      next.zoomStrength,
      next.zoomHoldSec,
      next.zoomAtSec,
      next.zoomFocusX,
      next.zoomFocusY,
      next.trackingTarget ?? null,
      JSON.stringify(next.trackWaypoints ?? []),
      next.showHookBanner === false ? 0 : 1,
      Number.isFinite(next.captionY) ? Number(next.captionY) : 0.76,
      Number.isFinite(next.hookY) ? Number(next.hookY) : 0.20,
      next.captionTheme ?? "viral_yellow",
      next.freezeEffect ?? "off",
      next.hudPip ? JSON.stringify(next.hudPip) : null,
      JSON.stringify(next.captionWords ?? []),
      JSON.stringify(next.storyClips ?? []),
      next.captions,
      next.animatedCaptions ? 1 : 0,
      next.sfx,
      next.customSoundId,
      next.overlayId,
      next.autoReplay ? 1 : 0,
      next.status,
      next.exportId,
      next.mediaId,
      next.error,
      next.updatedAt,
      projectId,
      shortId
    );
    this.touchProject(projectId);
    return this.getShortDraft(projectId, shortId);
  }

  deleteShortDraft(projectId: string, shortId: string): V2ShortDraft | null {
    const existing = this.getShortDraft(projectId, shortId);
    if (!existing) return null;
    this.db.prepare("DELETE FROM v2_shorts WHERE project_id = ? AND id = ?").run(projectId, shortId);
    this.touchProject(projectId);
    return existing;
  }

  clearShortDrafts(projectId: string): number {
    const info = this.db.prepare("DELETE FROM v2_shorts WHERE project_id = ?").run(projectId);
    const changes = Number(info.changes);
    if (changes > 0) this.touchProject(projectId);
    return changes;
  }

  // ---- Revisions ----
  private revisionFromRow(r: Row): V2Revision {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      targetType: String(r.target_type) as RevisionTargetType,
      targetId: String(r.target_id),
      versionNumber: Number(r.version_number),
      label: String(r.label),
      segmentLabel: r.segment_label ? String(r.segment_label) : null,
      instruction: String(r.instruction),
      preset: r.preset ? (String(r.preset) as RevisionPreset) : null,
      timestampSec: r.timestamp_sec !== null ? Number(r.timestamp_sec) : null,
      startSec: r.start_sec !== null ? Number(r.start_sec) : null,
      endSec: r.end_sec !== null ? Number(r.end_sec) : null,
      aspectRatio: String(r.aspect_ratio) as AspectRatio,
      hookScore: Number(r.hook_score),
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at)
    };
  }

  listRevisions(projectId: string): V2Revision[] {
    const rows = this.db.prepare(`
      SELECT * FROM v2_revisions
      WHERE project_id = ?
      ORDER BY target_type ASC, target_id ASC, version_number ASC, created_at ASC
    `).all(projectId) as Row[];
    return rows.map(r => this.revisionFromRow(r));
  }

  listRevisionsForTarget(projectId: string, targetType: RevisionTargetType, targetId: string): V2Revision[] {
    const rows = this.db.prepare(`
      SELECT * FROM v2_revisions
      WHERE project_id = ? AND target_type = ? AND target_id = ?
      ORDER BY version_number ASC, created_at ASC
    `).all(projectId, targetType, targetId) as Row[];
    return rows.map(r => this.revisionFromRow(r));
  }

  getRevision(projectId: string, revisionId: string): V2Revision | null {
    const r = this.db.prepare(
      "SELECT * FROM v2_revisions WHERE project_id = ? AND id = ?"
    ).get(projectId, revisionId) as Row | undefined;
    return r ? this.revisionFromRow(r) : null;
  }

  private syncSegmentFromRevision(projectId: string, rev: V2Revision): void {
    const seg = this.getSegment(projectId, rev.targetId);
    if (!seg) return;
    const nextLabel = rev.segmentLabel && rev.segmentLabel.trim().length > 0
      ? rev.segmentLabel.trim()
      : seg.label;
    if (rev.startSec !== null && rev.endSec !== null && rev.endSec > rev.startSec) {
      this.db.prepare(`
        UPDATE v2_segments
        SET label = ?, start_sec = ?, end_sec = ?, aspect_ratio = ?, hook_score = ?
        WHERE project_id = ? AND id = ?
      `).run(nextLabel, rev.startSec, rev.endSec, rev.aspectRatio, rev.hookScore, projectId, rev.targetId);
    } else {
      this.db.prepare(`
        UPDATE v2_segments
        SET label = ?, aspect_ratio = ?, hook_score = ?
        WHERE project_id = ? AND id = ?
      `).run(nextLabel, rev.aspectRatio, rev.hookScore, projectId, rev.targetId);
    }
  }

  addRevision(input: Omit<V2Revision, "createdAt">): V2Revision {
    const createdAt = now();
    if (input.isActive) {
      this.db.prepare(`
        UPDATE v2_revisions SET is_active = 0
        WHERE project_id = ? AND target_type = ? AND target_id = ?
      `).run(input.projectId, input.targetType, input.targetId);
    }
    const segmentLabel = input.segmentLabel ?? null;
    this.db.prepare(`
      INSERT INTO v2_revisions (
        id, project_id, target_type, target_id, version_number, label, segment_label, instruction, preset,
        timestamp_sec, start_sec, end_sec, aspect_ratio, hook_score, is_active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id, input.projectId, input.targetType, input.targetId, input.versionNumber,
      input.label, segmentLabel, input.instruction, input.preset, input.timestampSec,
      input.startSec, input.endSec, input.aspectRatio, Math.round(input.hookScore),
      input.isActive ? 1 : 0, createdAt
    );
    const created: V2Revision = { ...input, segmentLabel, hookScore: Math.round(input.hookScore), createdAt };
    if (created.isActive) {
      this.syncSegmentFromRevision(created.projectId, created);
    }
    this.touchProject(created.projectId);
    return created;
  }

  activateRevision(projectId: string, revisionId: string): V2Revision | null {
    const rev = this.getRevision(projectId, revisionId);
    if (!rev) return null;
    this.db.prepare(`
      UPDATE v2_revisions SET is_active = 0
      WHERE project_id = ? AND target_type = ? AND target_id = ?
    `).run(projectId, rev.targetType, rev.targetId);
    this.db.prepare(`
      UPDATE v2_revisions SET is_active = 1
      WHERE project_id = ? AND id = ?
    `).run(projectId, revisionId);
    const active = { ...rev, isActive: true };
    this.syncSegmentFromRevision(projectId, active);
    this.touchProject(projectId);
    return active;
  }

  deleteRevision(projectId: string, revisionId: string): { deleted: boolean; error?: "not_found" | "last_revision" } {
    const rev = this.getRevision(projectId, revisionId);
    if (!rev) return { deleted: false, error: "not_found" };
    const siblings = this.listRevisionsForTarget(projectId, rev.targetType, rev.targetId);
    if (siblings.length <= 1) {
      return { deleted: false, error: "last_revision" };
    }
    this.db.prepare("DELETE FROM v2_revisions WHERE project_id = ? AND id = ?").run(projectId, revisionId);
    if (rev.isActive) {
      const remaining = siblings.filter(s => s.id !== revisionId);
      const fallback = remaining[remaining.length - 1];
      if (fallback) {
        this.activateRevision(projectId, fallback.id);
      }
    } else {
      this.touchProject(projectId);
    }
    return { deleted: true };
  }

  // ---- Exports ----
  private exportFromRow(r: Row): V2Export {
    const filePath = String(r.file_path);
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      label: String(r.label),
      filePath,
      fileExists: Boolean(filePath && existsSync(filePath)),
      aspectRatio: String(r.aspect_ratio) as AspectRatio,
      bytes: Number(r.bytes),
      durationSec: Number(r.duration_sec),
      hasTimeline: Boolean(r.timeline_json),
      segmentIds: JSON.parse(String(r.segment_ids_json)) as string[],
      status: String(r.status) as "ready" | "failed",
      error: r.error ? String(r.error) : null,
      createdAt: String(r.created_at)
    };
  }

  listExports(projectId: string): V2Export[] {
    const rows = this.db.prepare("SELECT * FROM v2_exports WHERE project_id = ? ORDER BY created_at DESC").all(projectId) as Row[];
    return rows.map(r => this.exportFromRow(r));
  }

  retentionLink(projectId:string, videoId:string, exportId?:string|null) {
    const project=this.getProject(projectId);
    const channel=project?.channelId;
    if (!project || !channel) return null;
    const video=this.listChannelVideos(channel).find(v=>v.youtubeVideoId===videoId);
    if (!video) return null;
    if (exportId===null) {
      this.db.prepare("DELETE FROM v2_retention_links WHERE channel_id=? AND video_id=? AND project_id=?").run(channel,videoId,projectId);
    } else if (exportId!==undefined) {
      const match=project.exports.find(e=>e.id===exportId && e.status==="ready" && e.hasTimeline);
      if (!match || video.durationSec<=0 || Math.abs(match.durationSec-video.durationSec)>Math.max(2,video.durationSec*0.005)) return null;
      this.db.prepare("INSERT OR REPLACE INTO v2_retention_links(channel_id,video_id,project_id,export_id) VALUES(?,?,?,?)")
        .run(channel,videoId,projectId,exportId);
    }
    const row=this.db.prepare(`SELECT e.id,e.timeline_json FROM v2_retention_links l JOIN v2_exports e
      ON l.export_id=e.id AND e.project_id=l.project_id WHERE l.channel_id=? AND l.video_id=? AND l.project_id=?`).get(channel,videoId,projectId);
    return {exportId:row?.id ?? null,spans:row?.timeline_json?JSON.parse(String(row.timeline_json)):[]};
  }

  addExport(input: Omit<V2Export, "createdAt">, rendered?:V2Segment[]): V2Export {
    let cursor=0;
    const spans=rendered?.map(seg=>{
      const startSec=cursor;
      cursor+=seg.endSec-seg.startSec;
      return {segmentId:seg.id,label:seg.label,startSec,endSec:cursor,sourceStartSec:seg.startSec,sourceEndSec:seg.endSec,
        zoom:seg.zoomAtSec!=null,replay:seg.label.startsWith("↻")};
    });
    const createdAt = now();
    this.db.prepare(`
      INSERT INTO v2_exports (id, project_id, label, file_path, aspect_ratio, bytes, duration_sec, segment_ids_json, status, error, created_at, timeline_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      input.id, input.projectId, input.label, input.filePath, input.aspectRatio,
      input.bytes, input.durationSec, JSON.stringify(input.segmentIds), input.status, input.error, createdAt,spans?.length?JSON.stringify(spans):null
    );
    this.touchProject(input.projectId);
    return { ...input, createdAt, hasTimeline:!!spans?.length };
  }

  // ---- Jobs ----
  private jobFromRow(r: Row): V2Job {
    return {
      id: String(r.id),
      projectId: r.project_id ? String(r.project_id) : null,
      projectTitle: r.project_title ? String(r.project_title) : null,
      channelId: r.channel_id ? String(r.channel_id) : null,
      kind: String(r.kind) as JobKind,
      resourceClass: (r.resource_class ? String(r.resource_class) : "light") as ResourceClass,
      conflictKey: r.conflict_key ? String(r.conflict_key) : null,
      queueReason: r.queue_reason ? (String(r.queue_reason) as QueueReason) : null,
      status: String(r.status) as JobStatus,
      progress: Number(r.progress),
      stage: String(r.stage),
      message: r.message ? String(r.message) : null,
      error: r.error ? String(r.error) : null,
      resultJson: r.result_json ? String(r.result_json) : null,
      payloadJson: r.payload_json ? String(r.payload_json) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    };
  }

  listJobs(projectId: string): V2Job[] {
    const rows = this.db.prepare("SELECT * FROM v2_jobs WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 50").all(projectId) as Row[];
    return rows.map(r => this.jobFromRow(r));
  }

  listJobsByStatus(statuses: JobStatus[], order: "asc" | "desc" = "desc", limit = 100): V2Job[] {
    const placeholders = statuses.map(() => "?").join(", ");
    const dir = order === "asc" ? "ASC" : "DESC";
    const orderCol = order === "asc" ? "created_at" : "updated_at";
    const rows = this.db.prepare(
      `SELECT * FROM v2_jobs WHERE status IN (${placeholders}) ORDER BY ${orderCol} ${dir}, rowid ${dir} LIMIT ?`
    ).all(...statuses, limit) as Row[];
    return rows.map(r => this.jobFromRow(r));
  }

  getJob(jobId: string): V2Job | null {
    const r = this.db.prepare("SELECT * FROM v2_jobs WHERE id = ?").get(jobId) as Row | undefined;
    return r ? this.jobFromRow(r) : null;
  }

  createJob(input: {
    projectId: string | null;
    projectTitle?: string | null | undefined;
    channelId?: string | null | undefined;
    kind: JobKind;
    resourceClass?: ResourceClass | undefined;
    conflictKey?: string | null | undefined;
    queueReason?: QueueReason | undefined;
    status?: JobStatus | undefined;
    progress?: number | undefined;
    stage: string;
    message?: string | null | undefined;
    error?: string | null | undefined;
    resultJson?: string | null | undefined;
    payloadJson?: string | null | undefined;
  }): V2Job {
    const id = randomUUID();
    const ts = now();
    const resourceClass: ResourceClass = input.resourceClass
      ?? (input.kind === "ai_generate" || input.kind === "render" || input.kind === "revise" || input.kind === "analyze" ? "heavy" : "light");
    this.db.prepare(`
      INSERT INTO v2_jobs (
        id, project_id, project_title, channel_id, kind, resource_class, conflict_key, queue_reason,
        status, progress, stage, message, error, result_json, payload_json, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      input.projectId,
      input.projectTitle ?? null,
      input.channelId ?? null,
      input.kind,
      resourceClass,
      input.conflictKey ?? null,
      input.queueReason ?? null,
      input.status ?? "queued",
      input.progress ?? 0,
      input.stage,
      input.message ?? null,
      input.error ?? null,
      input.resultJson ?? null,
      input.payloadJson ?? null,
      ts,
      ts
    );
    return this.getJob(id)!;
  }

  updateJob(jobId: string, patch: {
    status?: JobStatus | undefined;
    queueReason?: QueueReason | undefined;
    progress?: number | undefined;
    stage?: string | undefined;
    message?: string | null | undefined;
    error?: string | null | undefined;
    resultJson?: string | null | undefined;
  }): V2Job | null {
    const current = this.getJob(jobId);
    if (!current) return null;
    const next = {
      status: patch.status ?? current.status,
      queueReason: patch.queueReason !== undefined ? patch.queueReason : current.queueReason,
      progress: patch.progress ?? current.progress,
      stage: patch.stage ?? current.stage,
      message: patch.message !== undefined ? patch.message : current.message,
      error: patch.error !== undefined ? patch.error : current.error,
      resultJson: patch.resultJson !== undefined ? patch.resultJson : current.resultJson,
      updatedAt: now()
    };
    this.db.prepare(`
      UPDATE v2_jobs
      SET status = ?, queue_reason = ?, progress = ?, stage = ?, message = ?, error = ?, result_json = ?, updated_at = ?
      WHERE id = ?
    `).run(next.status, next.queueReason, next.progress, next.stage, next.message, next.error, next.resultJson, next.updatedAt, jobId);
    return this.getJob(jobId);
  }
}
