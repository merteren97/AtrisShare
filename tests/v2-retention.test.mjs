import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildRetentionReportUrl,
  detectRetentionDropOffs,
  parseRetentionReport,
  resolveRetentionDateRange
} from "../dist/services/local-api/src/v2/retention.js";
import { YouTubeHubService } from "../dist/services/local-api/src/v2/youtube-hub.js";

function createFakeStore({ channels = [], videosByChannel = {}, language = "en" } = {}) {
  const channelMap = new Map(channels.map(c => [c.id, { ...c }]));
  const videoMap = new Map(
    Object.entries(videosByChannel).map(([cid, list]) => [cid, list.map(v => ({ ...v }))])
  );
  const settings = { language, activeChannelId: channels[0]?.id ?? null };

  return {
    getChannel: (id) => channelMap.get(id) ?? null,
    listChannels: () => [...channelMap.values()],
    upsertChannel: (ch) => {
      channelMap.set(ch.id, { ...ch });
      return ch;
    },
    listChannelVideos: (channelId) => videoMap.get(channelId) ?? [],
    getSettings: () => settings,
    updateSettings: (patch) => Object.assign(settings, patch),
    listJobs: () => [],
    updateJob: () => null,
    createJob: (job) => job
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

const SAMPLE_VIDEO = {
  id: "row-1",
  channelId: "UC_OWN",
  youtubeVideoId: "vidOwned123",
  title: "My Test Video",
  thumbnailUrl: null,
  publishedAt: "2026-01-10T12:00:00.000Z",
  durationSec: 60,
  isShort: true,
  views: 2500,
  likes: 120,
  comments: 15,
  shares: 8,
  avgViewDurationSec: 40,
  avgViewPercentage: 66.7,
  subscribersGained: 20,
  syncedAt: "2026-02-01T00:00:00.000Z"
};

const VALID_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
  "https://www.googleapis.com/auth/youtube.upload"
];

const CLIENT_REF = "account:00000000-0000-4000-8000-000000000201";

function makeChannel(overrides = {}) {
  return {
    id: "UC_OWN",
    title: "Own Channel",
    handle: "@own",
    avatarUrl: null,
    subscriberCount: 1000,
    videoCount: 5,
    status: "connected",
    permissions: { read: true, analytics: true, upload: true, thumbnails: true },
    vaultRef: "account:00000000-0000-4000-8000-000000000999",
    lastCheckedAt: null,
    tokenExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
    ...overrides
  };
}

describe("retention helper", () => {
  it("builds official YouTube Analytics v2 retention report URL", () => {
    const url = new URL(buildRetentionReportUrl("abc123", "2026-01-10", "2026-02-10"));
    assert.equal(url.origin + url.pathname, "https://youtubeanalytics.googleapis.com/v2/reports");
    assert.equal(url.searchParams.get("ids"), "channel==MINE");
    assert.equal(url.searchParams.get("dimensions"), "elapsedVideoTimeRatio");
    assert.equal(url.searchParams.get("metrics"), "audienceWatchRatio,relativeRetentionPerformance");
    assert.equal(url.searchParams.get("filters"), "video==abc123");
    assert.equal(url.searchParams.get("sort"), "elapsedVideoTimeRatio");
    assert.equal(url.searchParams.get("startDate"), "2026-01-10");
    assert.equal(url.searchParams.get("endDate"), "2026-02-10");
  });

  it("resolves date range from publishedAt with fallback and clamping", () => {
    const now = Date.parse("2026-06-01T00:00:00.000Z");
    const r1 = resolveRetentionDateRange("2026-01-15T10:00:00.000Z", now);
    assert.deepEqual(r1, { startDate: "2026-01-15", endDate: "2026-06-01" });

    const r2 = resolveRetentionDateRange("1999-01-01T00:00:00.000Z", now);
    assert.deepEqual(r2, { startDate: "2005-02-14", endDate: "2026-06-01" });

    const r3 = resolveRetentionDateRange(null, now);
    assert.deepEqual(r3, { startDate: "2025-06-01", endDate: "2026-06-01" });
  });

  it("parses reordered columns, preserves rewatches > 1.0, sorts, and detects drop-offs", () => {
    const curve = parseRetentionReport(
      {
        columnHeaders: [
          { name: "relativeRetentionPerformance" },
          { name: "audienceWatchRatio" },
          { name: "elapsedVideoTimeRatio" }
        ],
        rows: [
          [0.45, 0.52, 0.5],
          [0.8, 1.12, 0.0],
          [0.7, 0.85, 0.25],
          [0.3, 0.35, 1.0],
          [0.5, 0.65, 0.75]
        ]
      },
      {
        channelId: "UC_OWN",
        video: SAMPLE_VIDEO,
        startDate: "2026-01-10",
        endDate: "2026-02-10",
        fetchedAt: "2026-02-10T00:00:00.000Z"
      }
    );

    assert.equal(curve.status, "ok");
    assert.equal(curve.lowSample, false);
    assert.equal(curve.points.length, 5);
    assert.equal(curve.points[0].elapsedVideoTimeRatio, 0);
    assert.equal(curve.points[0].audienceWatchRatio, 1.12);
    assert.equal(curve.points[0].timeSec, 0);
    assert.equal(curve.points[2].timeSec, 30);
    assert.equal(curve.points[4].elapsedVideoTimeRatio, 1);
    assert.equal(curve.points[4].timeSec, 60);
    assert.equal(curve.dropOffs.length, 3);
    assert.equal(curve.dropOffs[0].fromRatio, 0.25);
    assert.equal(curve.dropOffs[0].toRatio, 0.5);
    assert.equal(curve.dropOffs[0].deltaRatio, -0.33);
    assert.equal(curve.dropOffs[1].fromRatio, 0.75);
    assert.equal(curve.dropOffs[1].deltaRatio, -0.3);
    assert.equal(curve.dropOffs[2].fromRatio, 0);
    assert.equal(curve.dropOffs[2].deltaRatio, -0.27);
  });

  it("handles missing relativeRetentionPerformance, empty rows, and small samples", () => {
    const empty = parseRetentionReport(
      { columnHeaders: [{ name: "elapsedVideoTimeRatio" }, { name: "audienceWatchRatio" }], rows: [] },
      { channelId: "UC_OWN", video: { ...SAMPLE_VIDEO, views: 50 }, startDate: "2026-01-10", endDate: "2026-02-10" }
    );
    assert.equal(empty.status, "empty");
    assert.equal(empty.lowSample, true);
    assert.deepEqual(empty.points, []);

    const tiny = parseRetentionReport(
      {
        columnHeaders: [{ name: "elapsedVideoTimeRatio" }, { name: "audienceWatchRatio" }],
        rows: [
          [0, 1.0],
          [1, 0.4]
        ]
      },
      { channelId: "UC_OWN", video: { ...SAMPLE_VIDEO, views: 40 }, startDate: "2026-01-10", endDate: "2026-02-10" }
    );
    assert.equal(tiny.status, "insufficient_data");
    assert.equal(tiny.lowSample, true);
    assert.equal(tiny.points[0].relativeRetentionPerformance, null);
    assert.equal(detectRetentionDropOffs(tiny.points).length, 1);
  });
});

describe("YouTubeHubService.getRetention", () => {
  it("fetches retention for owned synced video using auth header without leaking tokens", async () => {
    const ch = makeChannel();
    const store = createFakeStore({ channels: [ch], videosByChannel: { UC_OWN: [SAMPLE_VIDEO] } });
    const vault = createFakeVault({
      [ch.vaultRef]: JSON.stringify({
        accessToken: "secret-access-token",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        scopes: VALID_SCOPES
      })
    });

    const calls = [];
    const transport = async (url, init) => {
      calls.push({ url: String(url), auth: init?.headers?.Authorization });
      return new Response(
        JSON.stringify({
          columnHeaders: [
            { name: "elapsedVideoTimeRatio" },
            { name: "audienceWatchRatio" },
            { name: "relativeRetentionPerformance" }
          ],
          rows: [
            [0.0, 1.0, 0.6],
            [0.25, 0.82, 0.55],
            [0.5, 0.71, 0.52],
            [0.75, 0.58, 0.49],
            [1.0, 0.44, 0.45]
          ]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const hub = new YouTubeHubService(store, vault, transport);
    const result = await hub.getRetention("UC_OWN", "vidOwned123");

    assert.equal(calls.length, 1);
    assert.equal(calls[0].auth, "Bearer secret-access-token");
    assert.ok(calls[0].url.includes("filters=video%3D%3DvidOwned123"));
    assert.ok(!JSON.stringify(result).includes("secret-access-token"));
    assert.equal(result.channelId, "UC_OWN");
    assert.equal(result.videoId, "vidOwned123");
    assert.equal(result.status, "ok");
    assert.equal(result.points.length, 5);
  });

  it("enforces channel existence and ownership of synced video IDs", async () => {
    const ch1 = makeChannel({ id: "UC_OWN" });
    const ch2 = makeChannel({ id: "UC_OTHER" });
    const store = createFakeStore({
      channels: [ch1, ch2],
      videosByChannel: {
        UC_OWN: [SAMPLE_VIDEO],
        UC_OTHER: [{ ...SAMPLE_VIDEO, channelId: "UC_OTHER", youtubeVideoId: "vidOther999" }]
      }
    });
    const vault = createFakeVault({
      [ch1.vaultRef]: JSON.stringify({
        accessToken: "tok",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        scopes: VALID_SCOPES
      })
    });
    let transportCalled = false;
    const hub = new YouTubeHubService(store, vault, async () => {
      transportCalled = true;
      throw new Error("should not call network");
    });

    await assert.rejects(
      () => hub.getRetention("UC_MISSING", "vidOwned123"),
      (err) => err.status === 404 && err.code === "channel_not_found"
    );
    await assert.rejects(
      () => hub.getRetention("UC_OWN", "vidOther999"),
      (err) => err.status === 404 && err.code === "video_not_found"
    );
    await assert.rejects(
      () => hub.getRetention("UC_OWN", "arbitraryExternalId"),
      (err) => err.status === 404 && err.code === "video_not_found"
    );
    assert.equal(transportCalled, false);
  });

  it("rejects missing token, missing analytics scope, and expired token without refresh", async () => {
    const chNoTok = makeChannel({ id: "UC_NOTOK", vaultRef: null });
    const chNoScope = makeChannel({ id: "UC_NOSCOPE", vaultRef: "account:00000000-0000-4000-8000-000000000111" });
    const chExpired = makeChannel({ id: "UC_EXP", vaultRef: "account:00000000-0000-4000-8000-000000000222" });

    const store = createFakeStore({
      channels: [chNoTok, chNoScope, chExpired],
      videosByChannel: {
        UC_NOTOK: [{ ...SAMPLE_VIDEO, channelId: "UC_NOTOK" }],
        UC_NOSCOPE: [{ ...SAMPLE_VIDEO, channelId: "UC_NOSCOPE" }],
        UC_EXP: [{ ...SAMPLE_VIDEO, channelId: "UC_EXP" }]
      }
    });
    const vault = createFakeVault({
      [chNoScope.vaultRef]: JSON.stringify({
        accessToken: "tok",
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        scopes: ["https://www.googleapis.com/auth/youtube.readonly"]
      }),
      [chExpired.vaultRef]: JSON.stringify({
        accessToken: "old-tok",
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        scopes: VALID_SCOPES
      })
    });
    const hub = new YouTubeHubService(store, vault, async () => {
      throw new Error("should not call network");
    });

    await assert.rejects(
      () => hub.getRetention("UC_NOTOK", "vidOwned123"),
      (err) => err.status === 400 && err.code === "missing_oauth_token"
    );
    await assert.rejects(
      () => hub.getRetention("UC_NOSCOPE", "vidOwned123"),
      (err) => err.status === 403 && err.code === "missing_analytics_permission"
    );
    await assert.rejects(
      () => hub.getRetention("UC_EXP", "vidOwned123"),
      (err) => err.status === 401 && err.code === "oauth_token_expired"
    );
  });

  it("refreshes expired token via vault + transport and maps upstream errors gracefully", async () => {
    const ch = makeChannel();
    const store = createFakeStore({ channels: [ch], videosByChannel: { UC_OWN: [SAMPLE_VIDEO] } });
    const vault = createFakeVault({
      [CLIENT_REF]: JSON.stringify({ clientId: "cid", clientSecret: "csec" }),
      [ch.vaultRef]: JSON.stringify({
        accessToken: "expired-tok",
        refreshToken: "refresh-tok",
        expiresAt: new Date(Date.now() - 10_000).toISOString(),
        scopes: VALID_SCOPES
      })
    });

    let step = 0;
    const hub = new YouTubeHubService(store, vault, async (url) => {
      step += 1;
      if (String(url).includes("oauth2.googleapis.com/token")) {
        return new Response(
          JSON.stringify({ access_token: "fresh-tok", expires_in: 3600, scope: VALID_SCOPES.join(" ") }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          columnHeaders: [{ name: "elapsedVideoTimeRatio" }, { name: "audienceWatchRatio" }],
          rows: [[0, 1], [0.5, 0.7], [1, 0.4]]
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    });

    const curve = await hub.getRetention("UC_OWN", "vidOwned123");
    assert.equal(step, 2);
    assert.equal(curve.status, "ok");
    const saved = JSON.parse(await vault.get(ch.vaultRef));
    assert.equal(saved.accessToken, "fresh-tok");

    const hub403 = new YouTubeHubService(store, vault, async () => new Response("{}", { status: 403 }));
    await assert.rejects(
      () => hub403.getRetention("UC_OWN", "vidOwned123"),
      (err) => err.status === 403 && err.code === "missing_analytics_permission"
    );

    const hub401 = new YouTubeHubService(store, vault, async () => new Response("{}", { status: 401 }));
    await assert.rejects(
      () => hub401.getRetention("UC_OWN", "vidOwned123"),
      (err) => err.status === 401 && err.code === "oauth_token_expired"
    );

    const hub500 = new YouTubeHubService(store, vault, async () => new Response("{}", { status: 500 }));
    await assert.rejects(
      () => hub500.getRetention("UC_OWN", "vidOwned123"),
      (err) => err.status === 502 && err.code === "youtube_retention_fetch_failed"
    );
  });
});
