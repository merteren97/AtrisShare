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
  const retentionLinks = new Map();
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
    retentionLink: (projectId, videoId, exportId) => {
      retentionLinks.set(projectId, { projectId, videoId, exportId });
      return { exportId: exportId ?? null, spans: [] };
    },
    getRetentionLink: (projectId) => retentionLinks.get(projectId) ?? null,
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
      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=case1";
      globalThis.fetch = async (url, init) => {
        const u = String(url);
        if (u.startsWith("https://oauth2.googleapis.com/token")) {
          return jsonResponse({
            access_token: "pub-fresh-access",
            expires_in: 3600,
            scope: VALID_SCOPES.join(" ")
          });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          return jsonResponse({ id: "vid_case1_ok" });
        }
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };

      const hub = new YouTubeHubService(store, vault);
      const okJob = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      assert.notEqual(okJob.error, "missing_oauth_token");
      assert.notEqual(okJob.status, "failed");
      assert.equal(store.getChannel(channel.id)?.status, "connected");
      const doneOkJob = await waitForJobSettlement(store, okJob.id);
      assert.equal(doneOkJob.status, "completed");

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

async function waitForJobSettlement(store, jobId, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const job = store.getJob(jobId);
    if (job && ["completed", "failed", "cancelled"].includes(job.status)) return job;
    await new Promise((r) => setTimeout(r, 15));
  }
  return store.getJob(jobId);
}

describe("YouTubeHubService real resumable upload", () => {
  it("performs multi-chunk resumable upload, uploads PNG thumbnail, assigns playlist, and records retention link", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-full-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      const content = Buffer.from("0123456789abcdefghijklmnopqrstuvwxyzABCD"); // 40 bytes
      assert.equal(content.length, 40);
      writeFileSync(exportPath, content);

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_1", status: "connected", tokenExpiresAt: futureAt });
      const pngBytes = Buffer.from("fake-png-bytes").toString("base64");
      const project = makeProject(exportPath, {
        id: "proj-up-1",
        channelId: "UC_UP_1",
        youtubePackage: {
          title: "  <b>My <Cool> Upload</b>  ",
          description: "Hello <world> description",
          tags: ["  <tag1> ", "tag2", ""],
          categoryId: "28",
          defaultLanguage: "en-US",
          privacyStatus: "unlisted",
          madeForKids: false,
          containsSyntheticMedia: true,
          isShorts: false,
          thumbnailDataUrl: `data:image/png;base64,${pngBytes}`,
          playlistIds: ["PL_REAL_1", "local:skip-me"]
        }
      });

      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "upload-token-1",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-full-1";
      const ranges = [];
      let initiatedMeta = null;
      let initContentLength = null;
      let thumbnailCalled = false;
      let playlistBody = null;

      globalThis.fetch = async (url, init) => {
        const u = String(url);
        const h = new Headers(init?.headers);
        if (u === "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status") {
          assert.equal(init?.method, "POST");
          assert.equal(h.get("Authorization"), "Bearer upload-token-1");
          initContentLength = h.get("X-Upload-Content-Length");
          initiatedMeta = JSON.parse(String(init?.body));
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          const range = h.get("Content-Range");
          ranges.push(range);
          if (range === "bytes 0-15/40") return new Response(null, { status: 308, headers: { Range: "bytes=0-15" } });
          if (range === "bytes 16-31/40") return new Response(null, { status: 308, headers: { Range: "bytes=0-31" } });
          if (range === "bytes 32-39/40") return jsonResponse({ id: "dQw4w9WgXcQ" }, 200);
          throw new Error(`Unexpected Content-Range: ${range}`);
        }
        if (u === "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=dQw4w9WgXcQ&uploadType=media") {
          assert.equal(init?.method, "POST");
          assert.equal(h.get("Content-Type"), "image/png");
          thumbnailCalled = true;
          return jsonResponse({ items: [] }, 200);
        }
        if (u === "https://www.googleapis.com/youtube/v3/playlistItems?part=snippet") {
          assert.equal(init?.method, "POST");
          playlistBody = JSON.parse(String(init?.body));
          return jsonResponse({ id: "pli-1" }, 200);
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, { uploadChunkBytes: 16 });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      assert.equal(initContentLength, "40");
      assert.equal(initiatedMeta.snippet.title, "bMy Cool Upload/b");
      assert.equal(initiatedMeta.snippet.description, "Hello world description");
      assert.deepEqual(initiatedMeta.snippet.tags, ["tag1", "tag2"]);
      assert.equal(initiatedMeta.snippet.categoryId, "28");
      assert.equal(initiatedMeta.snippet.defaultLanguage, "en-US");
      assert.equal(initiatedMeta.status.privacyStatus, "unlisted");
      assert.equal(initiatedMeta.status.selfDeclaredMadeForKids, false);
      assert.equal(initiatedMeta.status.containsSyntheticMedia, true);

      assert.deepEqual(ranges, ["bytes 0-15/40", "bytes 16-31/40", "bytes 32-39/40"]);
      assert.equal(thumbnailCalled, true);
      assert.deepEqual(playlistBody, {
        snippet: {
          playlistId: "PL_REAL_1",
          resourceId: { kind: "youtube#video", videoId: "dQw4w9WgXcQ" }
        }
      });

      const result = JSON.parse(settled.resultJson);
      assert.equal(result.videoId, "dQw4w9WgXcQ");
      assert.equal(result.watchUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      assert.equal(result.studioUrl, "https://studio.youtube.com/video/dQw4w9WgXcQ/edit");
      assert.equal(result.thumbnailUploaded, true);
      assert.equal(result.playlistsAdded, 1);
      assert.deepEqual(result.warnings, []);
      assert.deepEqual(store.getRetentionLink(project.id), {
        projectId: project.id,
        videoId: "dQw4w9WgXcQ",
        exportId: "exp-1"
      });
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("refreshes token on mid-upload 401, queries server offset, and resumes cleanly", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-401-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(40, 0x41));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_401", status: "connected", tokenExpiresAt: futureAt });
      const project = makeProject(exportPath, { id: "proj-up-401", channelId: "UC_UP_401" });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-v1",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-401";
      let refreshCount = 0;
      let chunk2Attempts = 0;
      const events = [];

      globalThis.fetch = async (url, init) => {
        const u = String(url);
        const h = new Headers(init?.headers);
        if (u.startsWith("https://oauth2.googleapis.com/token")) {
          refreshCount++;
          return jsonResponse({ access_token: "token-v2", expires_in: 3600, scope: VALID_SCOPES.join(" ") });
        }
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          const range = h.get("Content-Range");
          const auth = h.get("Authorization");
          events.push({ range, auth });
          if (range === "bytes 0-15/40") return new Response(null, { status: 308, headers: { Range: "bytes=0-15" } });
          if (range === "bytes 16-31/40") {
            chunk2Attempts++;
            if (chunk2Attempts === 1) {
              assert.equal(auth, "Bearer token-v1");
              return jsonResponse({ error: { code: 401, message: "Invalid Credentials" } }, 401);
            }
            assert.equal(auth, "Bearer token-v2");
            return new Response(null, { status: 308, headers: { Range: "bytes=0-31" } });
          }
          if (range === "bytes */40") {
            assert.equal(auth, "Bearer token-v2");
            return new Response(null, { status: 308, headers: { Range: "bytes=0-15" } });
          }
          if (range === "bytes 32-39/40") {
            assert.equal(auth, "Bearer token-v2");
            return jsonResponse({ id: "vid_after_401" }, 200);
          }
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, { uploadChunkBytes: 16 });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      assert.equal(refreshCount, 1);
      assert.equal(JSON.parse(settled.resultJson).videoId, "vid_after_401");
      assert.ok(events.some(e => e.range === "bytes */40" && e.auth === "Bearer token-v2"));
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("retries transient 503 on chunk 1 via offset query and completes", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-503-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(32, 0x42));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_503", status: "connected", tokenExpiresAt: futureAt });
      const project = makeProject(exportPath, { id: "proj-up-503", channelId: "UC_UP_503" });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-503",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-503";
      let chunk1Attempts = 0;
      let probedOffset = false;

      globalThis.fetch = async (url, init) => {
        const u = String(url);
        const h = new Headers(init?.headers);
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          const range = h.get("Content-Range");
          if (range === "bytes 0-15/32") {
            chunk1Attempts++;
            if (chunk1Attempts === 1) return new Response("Service Unavailable", { status: 503 });
            return new Response(null, { status: 308, headers: { Range: "bytes=0-15" } });
          }
          if (range === "bytes */32") {
            probedOffset = true;
            return new Response(null, { status: 308 });
          }
          if (range === "bytes 16-31/32") {
            return jsonResponse({ id: "vid_after_503" }, 200);
          }
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, { uploadChunkBytes: 16 });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      assert.equal(chunk1Attempts, 2);
      assert.equal(probedOffset, true);
      assert.equal(JSON.parse(settled.resultJson).videoId, "vid_after_503");
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("records warning without failing when custom thumbnail returns 403", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-thumb403-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(16, 0x43));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_T403", status: "connected", tokenExpiresAt: futureAt });
      const project = makeProject(exportPath, {
        id: "proj-up-t403",
        channelId: "UC_UP_T403",
        youtubePackage: {
          title: "Thumb Warn Test",
          description: "",
          tags: [],
          privacyStatus: "private",
          isShorts: false,
          thumbnailDataUrl: `data:image/jpeg;base64,${Buffer.from("jpeg-data").toString("base64")}`,
          playlistIds: []
        }
      });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-t403",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-t403";
      globalThis.fetch = async (url, init) => {
        const u = String(url);
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          return jsonResponse({ id: "vid_thumb_warn" }, 200);
        }
        if (u.includes("/thumbnails/set")) {
          return jsonResponse({ error: { code: 403, message: "Channel is not verified" } }, 403);
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, { uploadChunkBytes: 16 });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      const result = JSON.parse(settled.resultJson);
      assert.equal(result.videoId, "vid_thumb_warn");
      assert.equal(result.thumbnailUploaded, false);
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /403/);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("fails cleanly with youtube_quota_exceeded on Google 403 quotaExceeded during initiate", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-quota-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(16, 0x44));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_Q", status: "connected", tokenExpiresAt: futureAt });
      const project = makeProject(exportPath, { id: "proj-up-q", channelId: "UC_UP_Q" });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-q",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      globalThis.fetch = async (url) => {
        if (String(url).startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return jsonResponse({
            error: {
              code: 403,
              message: "Quota exceeded",
              errors: [{ reason: "quotaExceeded", message: "Quota exceeded" }]
            }
          }, 403);
        }
        throw new Error(`Unexpected fetch: ${url}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, { uploadChunkBytes: 16 });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "failed");
      assert.equal(settled.error, "youtube_quota_exceeded");
      assert.match(settled.message ?? "", /quota/i);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("auto-compresses a >2 MB thumbnail and uploads compressed image/jpeg with no warnings", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-thumb-compress-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(16, 0x45));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_TCOMP", status: "connected", tokenExpiresAt: futureAt });
      const oversizedPng = Buffer.alloc(2 * 1024 * 1024 + 128_000, 0x7a); // > 2 MB
      const compressedJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02, 0x03, 0x04]);
      const project = makeProject(exportPath, {
        id: "proj-up-tcomp",
        channelId: "UC_UP_TCOMP",
        youtubePackage: {
          title: "Oversized Thumb Test",
          description: "",
          tags: [],
          privacyStatus: "private",
          isShorts: false,
          thumbnailDataUrl: `data:image/png;base64,${oversizedPng.toString("base64")}`,
          playlistIds: []
        }
      });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-tcomp",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-tcomp";
      let compressorCalledWith = null;
      let uploadedContentType = null;
      let uploadedBodyBytes = null;

      globalThis.fetch = async (url, init) => {
        const u = String(url);
        const h = new Headers(init?.headers);
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          return jsonResponse({ id: "vid_thumb_compressed" }, 200);
        }
        if (u.includes("/thumbnails/set")) {
          uploadedContentType = h.get("Content-Type");
          uploadedBodyBytes = Buffer.from(init?.body);
          return jsonResponse({ items: [] }, 200);
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, {
        uploadChunkBytes: 16,
        thumbnailCompressor: async (buf, ext) => {
          compressorCalledWith = { size: buf.length, ext };
          return compressedJpeg;
        }
      });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      assert.deepEqual(compressorCalledWith, { size: oversizedPng.length, ext: "png" });
      assert.equal(uploadedContentType, "image/jpeg");
      assert.deepEqual(uploadedBodyBytes, compressedJpeg);

      const result = JSON.parse(settled.resultJson);
      assert.equal(result.videoId, "vid_thumb_compressed");
      assert.equal(result.thumbnailUploaded, true);
      assert.deepEqual(result.warnings, []);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("skips oversized thumbnail with 2 MB warning without failing video upload when compression fails", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "atris-yt-upload-thumb-skip-"));
    try {
      const exportPath = join(tmpDir, "video.mp4");
      writeFileSync(exportPath, Buffer.alloc(16, 0x46));

      const futureAt = new Date(Date.now() + 3600_000).toISOString();
      const channel = makeChannel({ id: "UC_UP_TSKIP", status: "connected", tokenExpiresAt: futureAt });
      const oversizedPng = Buffer.alloc(2 * 1024 * 1024 + 64_000, 0x55);
      const project = makeProject(exportPath, {
        id: "proj-up-tskip",
        channelId: "UC_UP_TSKIP",
        youtubePackage: {
          title: "Uncompressible Thumb Test",
          description: "",
          tags: [],
          privacyStatus: "private",
          isShorts: false,
          thumbnailDataUrl: `data:image/png;base64,${oversizedPng.toString("base64")}`,
          playlistIds: []
        }
      });
      const store = createFakeStore({ channels: [channel], projects: [project], language: "en" });
      const vault = createFakeVault({
        [CLIENT_REF]: JSON.stringify({ clientId: "cid-1", clientSecret: "csec-1" }),
        [CHANNEL_VAULT_REF]: JSON.stringify({
          accessToken: "token-tskip",
          refreshToken: "refresh-1",
          expiresAt: futureAt,
          scopes: VALID_SCOPES
        })
      });

      const sessionUrl = "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=sess-tskip";
      let thumbnailEndpointCalled = false;

      globalThis.fetch = async (url, init) => {
        const u = String(url);
        if (u.startsWith("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=")) {
          return new Response(null, { status: 200, headers: { Location: sessionUrl } });
        }
        if (u === sessionUrl && init?.method === "PUT") {
          return jsonResponse({ id: "vid_thumb_skipped" }, 200);
        }
        if (u.includes("/thumbnails/set")) {
          thumbnailEndpointCalled = true;
          return jsonResponse({ items: [] }, 200);
        }
        throw new Error(`Unexpected fetch: ${u}`);
      };

      const hub = new YouTubeHubService(store, vault, fetch, {
        uploadChunkBytes: 16,
        thumbnailCompressor: async () => null
      });
      const queued = await hub.publishProject(project.id, { approved: true, exportId: "exp-1", channelId: channel.id });
      const settled = await waitForJobSettlement(store, queued.id);

      assert.equal(settled.status, "completed");
      assert.equal(thumbnailEndpointCalled, false);
      const result = JSON.parse(settled.resultJson);
      assert.equal(result.videoId, "vid_thumb_skipped");
      assert.equal(result.thumbnailUploaded, false);
      assert.equal(result.warnings.length, 1);
      assert.match(result.warnings[0], /2 MB/);
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
