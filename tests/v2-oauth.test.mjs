import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { YouTubeHubService } from "../dist/services/local-api/src/v2/youtube-hub.js";

const CLIENT_REF = "account:00000000-0000-4000-8000-000000000201";
const CHANNEL_VAULT_REF = "account:00000000-0000-4000-8000-000000000777";

const VALID_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.upload"
];

function createFakeStore({ channels = [], projects = [], language = "tr" } = {}) {
  const channelMap = new Map(channels.map(c => [c.id, { ...c }]));
  const projectMap = new Map(projects.map(p => [p.id, structuredClone(p)]));
  const playlistMap = new Map();
  const jobs = [];
  let jobSeq = 1;
  const settings = { language, activeChannelId: channels[0]?.id ?? null };

  return {
    getChannel: (id) => channelMap.get(id) ?? null,
    listChannels: () => [...channelMap.values()],
    upsertChannel: (ch) => {
      channelMap.set(ch.id, { ...ch });
      return ch;
    },
    getProject: (id) => projectMap.get(id) ?? null,
    listProjects: () => [...projectMap.values()],
    listChannelVideos: () => [],
    listChannelPlaylists: (channelId) => playlistMap.get(channelId) ?? [],
    upsertChannelPlaylist: (pl) => {
      const list = playlistMap.get(pl.channelId) ?? [];
      const idx = list.findIndex(x => x.id === pl.id);
      if (idx >= 0) list[idx] = { ...pl };
      else list.push({ ...pl });
      playlistMap.set(pl.channelId, list);
      return pl;
    },
    getSettings: () => settings,
    updateSettings: (patch) => Object.assign(settings, patch),
    getQueueLimits: () => ({ maxHeavy: 1, maxLight: 3 }),
    getJob: (id) => jobs.find(j => j.id === id) ?? null,
    listJobsByStatus: (statuses, order = "asc", limit = 100) => {
      const set = new Set(statuses);
      const filtered = jobs.filter(j => set.has(j.status));
      return (order === "desc" ? [...filtered].reverse() : filtered).slice(0, limit);
    },
    listJobs: () => [...jobs],
    createJob: (job) => {
      const created = {
        id: `job-${jobSeq++}`,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...job
      };
      jobs.push(created);
      return created;
    },
    updateJob: (id, patch) => {
      const existing = jobs.find(j => j.id === id);
      if (!existing) return null;
      Object.assign(existing, patch, { updatedAt: new Date().toISOString() });
      return existing;
    }
  };
}

function createFakeVault(initial = {}, available = true) {
  const data = new Map(Object.entries(initial));
  return {
    status: { available },
    get: async (ref) => data.get(ref) ?? null,
    set: async (ref, value) => {
      data.set(ref, value);
    },
    delete: async (ref) => {
      data.delete(ref);
    },
    _dump: () => Object.fromEntries(data.entries())
  };
}

function makeChannel(overrides = {}) {
  return {
    id: "UC_TEST_1",
    title: "Test Channel",
    handle: "@testchannel",
    avatarUrl: null,
    subscriberCount: 120,
    videoCount: 4,
    status: "expired",
    permissions: { read: true, analytics: true, upload: true, thumbnails: true },
    vaultRef: CHANNEL_VAULT_REF,
    lastCheckedAt: null,
    tokenExpiresAt: new Date(Date.now() - 3600_000).toISOString(),
    ...overrides
  };
}

function makeProject(exportFilePath, overrides = {}) {
  return {
    id: "proj-1",
    channelId: "UC_TEST_1",
    title: "Test Project",
    exports: exportFilePath
      ? [{ id: "exp-1", status: "ready", filePath: exportFilePath }]
      : [],
    youtubePackage: {
      title: "My Test Upload",
      description: "desc",
      tags: [],
      privacyStatus: "private",
      isShorts: true
    },
    ...overrides
  };
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("YouTubeHubService OAuth auto-refresh & reconnect", () => {
  it("performChannelCheck refreshes an expired channel with valid refreshToken and marks connected", async () => {
    const expiredAt = new Date(Date.now() - 600_000).toISOString();
    const channel = makeChannel({ status: "expired", tokenExpiresAt: expiredAt });
    const store = createFakeStore({ channels: [channel] });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
      [CHANNEL_VAULT_REF]: JSON.stringify({
        accessToken: "old-access",
        refreshToken: "valid-refresh",
        expiresAt: expiredAt,
        scopes: VALID_SCOPES
      })
    });

    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url: String(url), method: init?.method ?? "GET", auth: init?.headers?.Authorization });
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        return jsonResponse({
          access_token: "fresh-access-123",
          expires_in: 3600,
          scope: VALID_SCOPES.join(" ")
        });
      }
      if (String(url).startsWith("https://www.googleapis.com/youtube/v3/channels")) {
        assert.equal(init?.headers?.Authorization, "Bearer fresh-access-123");
        return jsonResponse({
          items: [{
            id: "UC_TEST_1",
            snippet: { title: "Updated Channel Title", customUrl: "@updated" },
            statistics: { subscriberCount: "555", videoCount: "12" }
          }]
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const hub = new YouTubeHubService(store, vault);
    const updated = await hub.checkChannel(channel.id);

    assert.equal(updated.status, "connected");
    assert.equal(updated.title, "Updated Channel Title");
    assert.equal(updated.subscriberCount, 555);
    assert.equal(store.getChannel(channel.id)?.status, "connected");

    const savedTokens = JSON.parse(await vault.get(CHANNEL_VAULT_REF));
    assert.equal(savedTokens.accessToken, "fresh-access-123");
    assert.equal(savedTokens.refreshToken, "valid-refresh");
    assert.ok(Date.parse(savedTokens.expiresAt) > Date.now() + 3000_000);
    assert.equal(calls.length, 2);
  });

  it("performChannelCheck retries once with forceRefresh when /channels returns 401 on a non-expired token", async () => {
    const futureAt = new Date(Date.now() + 3600_000).toISOString();
    const channel = makeChannel({ status: "connected", tokenExpiresAt: futureAt });
    const store = createFakeStore({ channels: [channel] });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
      [CHANNEL_VAULT_REF]: JSON.stringify({
        accessToken: "stale-access",
        refreshToken: "valid-refresh",
        expiresAt: futureAt,
        scopes: VALID_SCOPES
      })
    });

    let channelCalls = 0;
    let refreshCalls = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        refreshCalls++;
        return jsonResponse({
          access_token: "forced-fresh-access",
          expires_in: 3600,
          scope: VALID_SCOPES.join(" ")
        });
      }
      if (String(url).startsWith("https://www.googleapis.com/youtube/v3/channels")) {
        channelCalls++;
        if (channelCalls === 1) {
          assert.equal(init?.headers?.Authorization, "Bearer stale-access");
          return jsonResponse({ error: { code: 401, message: "Invalid Credentials" } }, 401);
        }
        assert.equal(init?.headers?.Authorization, "Bearer forced-fresh-access");
        return jsonResponse({
          items: [{
            id: "UC_TEST_1",
            snippet: { title: "Retried OK" },
            statistics: { subscriberCount: "200", videoCount: "5" }
          }]
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const hub = new YouTubeHubService(store, vault);
    const updated = await hub.checkChannel(channel.id);

    assert.equal(refreshCalls, 1);
    assert.equal(channelCalls, 2);
    assert.equal(updated.status, "connected");
    assert.equal(updated.title, "Retried OK");
  });

  it("performChannelCheck marks expired on 400 invalid_grant and disconnected when vault token is missing", async () => {
    const expiredAt = new Date(Date.now() - 600_000).toISOString();
    const expiredChannel = makeChannel({ id: "UC_EXPIRED", status: "connected", tokenExpiresAt: expiredAt });
    const missingChannel = makeChannel({ id: "UC_MISSING", status: "connected", vaultRef: null, tokenExpiresAt: null });

    const store = createFakeStore({ channels: [expiredChannel, missingChannel] });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
      [CHANNEL_VAULT_REF]: JSON.stringify({
        accessToken: "old-access",
        refreshToken: "revoked-refresh",
        expiresAt: expiredAt,
        scopes: VALID_SCOPES
      })
    });

    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        return jsonResponse({ error: "invalid_grant", error_description: "Token has been expired or revoked." }, 400);
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const hub = new YouTubeHubService(store, vault);

    const resExpired = await hub.checkChannel("UC_EXPIRED");
    assert.equal(resExpired.status, "expired");
    assert.equal(store.getChannel("UC_EXPIRED")?.status, "expired");

    const resMissing = await hub.checkChannel("UC_MISSING");
    assert.equal(resMissing.status, "disconnected");
    assert.equal(store.getChannel("UC_MISSING")?.status, "disconnected");
  });

  it("publishProject auto-refreshes expired channel, reports oauth_token_refresh_failed on invalid_grant, and export_file_missing when file absent", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-oauth-test-"));
    try {
      const exportPath = join(tmpDir, "render.mp4");
      writeFileSync(exportPath, "fake-mp4-bytes");

      const expiredAt = new Date(Date.now() - 600_000).toISOString();
      const channel = makeChannel({ status: "expired", tokenExpiresAt: expiredAt });
      const project = makeProject(exportPath);
      const store = createFakeStore({ channels: [channel], projects: [project], language: "tr" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "old-access",
          refreshToken: "good-refresh",
          expiresAt: expiredAt,
          scopes: VALID_SCOPES
        })
      });

      // Case 1: valid refreshToken -> succeeds past auth (not missing_oauth_token)
      globalThis.fetch = async (url) => {
        if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
          return jsonResponse({
            access_token: "pub-fresh-access",
            expires_in: 3600,
            scope: VALID_SCOPES.join(" ")
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };

      const hub = new YouTubeHubService(store, vault);
      const okJob = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      assert.notEqual(okJob.error, "missing_oauth_token");
      assert.notEqual(okJob.status, "failed");
      assert.equal(store.getChannel(channel.id)?.status, "connected");

      // Case 2: missing export file -> export_file_missing
      const missingExportPath = join(tmpDir, "deleted.mp4");
      const storeMissingFile = createFakeStore({
        channels: [makeChannel({ status: "connected", tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString() })],
        projects: [makeProject(missingExportPath)]
      });
      const vaultValid = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "valid-access",
          refreshToken: "good-refresh",
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
          scopes: VALID_SCOPES
        })
      });
      const hubMissing = new YouTubeHubService(storeMissingFile, vaultValid);
      const missingFileJob = await hubMissing.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      assert.equal(missingFileJob.status, "failed");
      assert.equal(missingFileJob.error, "export_file_missing");

      // Case 3: refresh fails with invalid_grant -> oauth_token_refresh_failed (not missing_oauth_token)
      const storeFail = createFakeStore({ channels: [makeChannel({ status: "expired", tokenExpiresAt: expiredAt })], projects: [project], language: "tr" });
      const vaultFail = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "old-access",
          refreshToken: "revoked-refresh",
          expiresAt: expiredAt,
          scopes: VALID_SCOPES
        })
      });
      globalThis.fetch = async (url) => {
        if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
          return jsonResponse({ error: "invalid_grant" }, 400);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };
      const hubFail = new YouTubeHubService(storeFail, vaultFail);
      const failJob = await hubFail.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      assert.equal(failJob.status, "failed");
      assert.equal(failJob.error, "oauth_token_refresh_failed");
      assert.match(failJob.message ?? "", /Yeniden Bağla/);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("handleCallback reconnecting existing expired channel reuses vaultRef, preserves refreshToken and projects", async () => {
    const expiredAt = new Date(Date.now() - 600_000).toISOString();
    const channel = makeChannel({ id: "UC_RECONNECT", status: "expired", vaultRef: CHANNEL_VAULT_REF, tokenExpiresAt: expiredAt });
    const project = makeProject(null, { id: "proj-keep", channelId: "UC_RECONNECT" });
    const store = createFakeStore({ channels: [channel], projects: [project] });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
      [CHANNEL_VAULT_REF]: JSON.stringify({
        accessToken: "old-access",
        refreshToken: "existing-refresh-token-keep",
        expiresAt: expiredAt,
        scopes: VALID_SCOPES
      })
    });

    globalThis.fetch = async (url) => {
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        // Google omits refresh_token on re-consent in some edge cases
        return jsonResponse({
          access_token: "new-reconnected-access",
          expires_in: 3600,
          scope: VALID_SCOPES.join(" ")
        });
      }
      if (String(url).startsWith("https://www.googleapis.com/youtube/v3/channels")) {
        return jsonResponse({
          items: [{
            id: "UC_RECONNECT",
            snippet: { title: "Reconnected Channel", customUrl: "@reconnected" },
            statistics: { subscriberCount: "999", videoCount: "20" }
          }]
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const hub = new YouTubeHubService(store, vault);
    const { authUrl, state } = await hub.startConnect("http://127.0.0.1:43123");
    const parsedAuth = new URL(authUrl);
    assert.equal(parsedAuth.searchParams.get("access_type"), "offline");
    assert.equal(parsedAuth.searchParams.get("include_granted_scopes"), "true");
    assert.equal(parsedAuth.searchParams.get("prompt"), "consent select_account");

    const updated = await hub.handleCallback(new URLSearchParams({ state, code: "auth-code-xyz" }));
    assert.equal(updated.id, "UC_RECONNECT");
    assert.equal(updated.status, "connected");
    assert.equal(updated.vaultRef, CHANNEL_VAULT_REF);
    assert.ok(store.getProject("proj-keep"), "existing channel project must be preserved");

    const stored = JSON.parse(await vault.get(CHANNEL_VAULT_REF));
    assert.equal(stored.accessToken, "new-reconnected-access");
    assert.equal(stored.refreshToken, "existing-refresh-token-keep");
  });

  it("listChannelPlaylists auto-refreshes expired token and fetches playlists", async () => {
    const expiredAt = new Date(Date.now() - 600_000).toISOString();
    const channel = makeChannel({ id: "UC_PL", status: "expired", tokenExpiresAt: expiredAt });
    const store = createFakeStore({ channels: [channel] });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
      [CHANNEL_VAULT_REF]: JSON.stringify({
        accessToken: "old-access",
        refreshToken: "pl-refresh",
        expiresAt: expiredAt,
        scopes: VALID_SCOPES
      })
    });

    globalThis.fetch = async (url, init) => {
      if (String(url).startsWith("https://oauth2.googleapis.com/token")) {
        return jsonResponse({
          access_token: "pl-fresh-access",
          expires_in: 3600,
          scope: VALID_SCOPES.join(" ")
        });
      }
      if (String(url).startsWith("https://www.googleapis.com/youtube/v3/playlists")) {
        assert.equal(init?.headers?.Authorization, "Bearer pl-fresh-access");
        return jsonResponse({
          items: [{
            id: "PL_1",
            snippet: { title: "Shorts", publishedAt: "2026-01-01T00:00:00.000Z" },
            status: { privacyStatus: "public" },
            contentDetails: { itemCount: 7 }
          }]
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    };

    const hub = new YouTubeHubService(store, vault);
    const lists = await hub.listChannelPlaylists("UC_PL");
    assert.equal(lists.length, 1);
    assert.equal(lists[0].id, "PL_1");
    assert.equal(lists[0].itemCount, 7);
    assert.equal(store.getChannel("UC_PL")?.status, "connected");
  });
});
