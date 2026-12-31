import { createHash, randomBytes, randomUUID } from "node:crypto";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { CredentialVault } from "../../../../packages/storage/src/vault.js";
import { getQueueForStore, type SmartJobQueue } from "./queue.js";
import type { V2Store } from "./store.js";
import type {
  ChannelPlaylistPrivacy,
  V2ChannelPlaylist,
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

export class YouTubeHubService {
  private readonly pendingSessions = new Map<string, PendingOAuthSession>();
  private clientConfiguredCache: boolean | null = null;
  private readonly queue: SmartJobQueue;

  constructor(
    private readonly store: V2Store,
    private readonly vault: CredentialVault,
    private readonly transport: typeof fetch = fetch
  ) {
    this.queue = getQueueForStore(store);

    this.queue.registerRetryFactory("publish", (job) => {
      if (!job.projectId || !job.payloadJson) return null;
      const payload = JSON.parse(job.payloadJson) as {
        channelId: string;
        exportId: string;
        title: string;
        privacyStatus: string;
        isShorts: boolean;
      };
      const language = this.store.getSettings().language;
      return async (ctx) => {
        ctx.update({
          progress: 50,
          stage: language === "tr" ? "YouTube yükleme hazırlanıyor" : "Preparing YouTube upload",
          message: payload.title
        });
        ctx.complete({
          stage: language === "tr" ? "Yükleme kuyruğuna alındı" : "Queued for YouTube upload",
          message: payload.title,
          resultJson: JSON.stringify(payload)
        });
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
      prompt: "consent"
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

    const vaultRef = `account:${randomUUID()}`;
    const tokenPayload: StoredChannelTokens = {
      accessToken: tokenData.access_token,
      ...(tokenData.refresh_token ? { refreshToken: tokenData.refresh_token } : {}),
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
    if (!channel.vaultRef || !this.vault.status.available) {
      return this.store.upsertChannel({
        ...channel,
        status: "disconnected",
        lastCheckedAt: checkedAt
      });
    }

    let raw: string | null = null;
    try {
      raw = await this.vault.get(channel.vaultRef);
    } catch {
      return this.store.upsertChannel({
        ...channel,
        status: "disconnected",
        lastCheckedAt: checkedAt
      });
    }

    if (!raw) {
      return this.store.upsertChannel({
        ...channel,
        status: "disconnected",
        lastCheckedAt: checkedAt
      });
    }

    const tokens = JSON.parse(raw) as StoredChannelTokens;
    const isExpired = Date.parse(tokens.expiresAt) <= Date.now();
    const permissions = permissionsFromScopes(tokens.scopes);

    if (isExpired) {
      return this.store.upsertChannel({
        ...channel,
        permissions,
        status: "expired",
        lastCheckedAt: checkedAt,
        tokenExpiresAt: tokens.expiresAt
      });
    }

    try {
      const res = await this.transport(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true&maxResults=1",
        { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
      );
      if (res.status === 401) {
        return this.store.upsertChannel({ ...channel, status: "expired", lastCheckedAt: checkedAt });
      }
      if (!res.ok) {
        return this.store.upsertChannel({ ...channel, permissions, lastCheckedAt: checkedAt });
      }
      const data = await res.json() as {
        items?: Array<{
          snippet?: { title?: string; customUrl?: string; thumbnails?: { default?: { url?: string } } };
          statistics?: { subscriberCount?: string; videoCount?: string };
        }>;
      };
      const item = data.items?.[0];
      return this.store.upsertChannel({
        ...channel,
        title: item?.snippet?.title ?? channel.title,
        handle: item?.snippet?.customUrl ?? channel.handle,
        avatarUrl: item?.snippet?.thumbnails?.default?.url ?? channel.avatarUrl,
        subscriberCount: item?.statistics?.subscriberCount ? Number(item.statistics.subscriberCount) : channel.subscriberCount,
        videoCount: item?.statistics?.videoCount ? Number(item.statistics.videoCount) : channel.videoCount,
        permissions,
        status: permissions.read && permissions.upload ? "connected" : "missing_permissions",
        lastCheckedAt: checkedAt,
        tokenExpiresAt: tokens.expiresAt
      });
    } catch {
      return this.store.upsertChannel({ ...channel, lastCheckedAt: checkedAt });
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

  async listChannelPlaylists(channelId: string): Promise<V2ChannelPlaylist[]> {
    const channel = this.store.getChannel(channelId);
    if (!channel) throw new WorkspaceError(404, "channel_not_found");

    if (!channel.id.startsWith("local:") && channel.vaultRef && this.vault.status.available) {
      try {
        const raw = await this.vault.get(channel.vaultRef);
        if (raw) {
          const tokens = JSON.parse(raw) as StoredChannelTokens;
          const isExpired = Date.parse(tokens.expiresAt) <= Date.now();
          if (!isExpired && tokens.accessToken) {
            const res = await this.transport(
              "https://www.googleapis.com/youtube/v3/playlists?part=snippet,status,contentDetails&mine=true&maxResults=50",
              { headers: { Authorization: `Bearer ${tokens.accessToken}` } }
            );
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
          }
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
    let hasLiveToken = false;
    if (channel.vaultRef && this.vault.status.available) {
      try {
        const raw = await this.vault.get(channel.vaultRef);
        hasLiveToken = Boolean(raw);
      } catch {
        hasLiveToken = false;
      }
    }

    if (!hasLiveToken || channel.status !== "connected") {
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
        stage: language === "tr" ? "OAuth bağlantısı gerekli" : "OAuth connection required",
        error: "missing_oauth_token",
        message: language === "tr"
          ? "Canlı YouTube yüklemesi için geçerli OAuth oturumu gerekli. Lütfen kanalı yeniden bağlayın."
          : "A live YouTube OAuth session is required to upload. Please reconnect your channel."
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

    const payload = {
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
        progress: 10,
        stage: language === "tr" ? "YouTube yükleme kuyruğunda" : "Queued for YouTube upload",
        message: `${channel.title} • ${project.youtubePackage.title}`,
        resultJson: JSON.stringify(payload),
        payloadJson: JSON.stringify(payload)
      },
      async (ctx) => {
        ctx.update({
          progress: 50,
          stage: language === "tr" ? "YouTube paketi doğrulanıyor" : "Validating YouTube package",
          message: `${channel.title} • ${project.youtubePackage.title}`
        });
        ctx.complete({
          stage: language === "tr" ? "Yükleme kuyruğuna alındı" : "Queued for YouTube upload",
          message: `${channel.title} • ${project.youtubePackage.title}`,
          resultJson: JSON.stringify(payload)
        });
      }
    );
  }
}
