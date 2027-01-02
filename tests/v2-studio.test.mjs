import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, afterEach } from "node:test";
import { startApi } from "../dist/services/local-api/src/server.js";
import { V2Store } from "../dist/services/local-api/src/v2/store.js";
import { SmartJobQueue } from "../dist/services/local-api/src/v2/queue.js";
import { YouTubeHubService, parseIsoDurationSec, buildChannelAnalyticsResponse } from "../dist/services/local-api/src/v2/youtube-hub.js";
import {
  AiEngine,
  buildSegmentsFromMedia,
  shouldRejectLongFormCliSegments,
  parseAntigravityModels,
  parseOpenCodeModels
} from "../dist/services/local-api/src/v2/ai-engine.js";
import { WorkspaceManager, resolveMediaToolBinary } from "../dist/services/local-api/src/v2/workspace.js";
import { extractJsonObject } from "../dist/services/local-api/src/v2/ai-cli.js";

process.env.ATRIS_V2_DISABLE_CLI = "1";
process.env.ATRIS_V2_DISABLE_WHISPER = "1";

function createMemoryVault() {
  const map = new Map();
  return {
    status: { available: true, provider: "windows-dpapi" },
    async get(ref) { return map.get(ref) ?? null; },
    async set(ref, secret) { map.set(ref, secret); },
    async delete(ref) { map.delete(ref); }
  };
}

async function createTempDir() {
  return mkdtemp(join(tmpdir(), "atris-v2-test-"));
}

async function request(origin, token, method, path, body, extraHeaders = {}) {
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(body !== undefined && !(body instanceof Uint8Array) ? { "Content-Type": "application/json" } : {}),
    ...extraHeaders
  };
  const res = await fetch(`${origin}${path}`, {
    method,
    headers,
    body: body === undefined
      ? undefined
      : (body instanceof Uint8Array ? body : JSON.stringify(body))
  });
  return res;
}

describe("AtrisShare v2 backend API", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  async function boot() {
    const dir = await createTempDir();
    const api = await startApi({
      dataDirectory: dir,
      credentialVault: createMemoryVault()
    });
    cleanups.push(async () => {
      await api.close();
      await rm(dir, { recursive: true, force: true });
    });
    return { dir, ...api };
  }

  it("imports a local effect, streams the normalized copy and removes it", {skip:spawnSync("ffmpeg",["-version"],{windowsHide:true}).status!==0}, async () => {
    const {origin,token}=await boot();
    const path="/api/v2/sounds";
    const data=spawnSync("ffmpeg",["-v","error","-f","lavfi","-i","anoisesrc=d=0.25","-f","wav","pipe:1"]).stdout.toString("base64");
    const call=(method,suffix="",body)=>request(origin,token,method,path+suffix,body);
    assert.equal((await call("POST","",{name:"bad.wav",data:"aaaaaaaa"})).status,400);
    const response=await call("POST","",{name:"test.wav",data});
    assert.equal(response.status,201);
    const item=await response.json();
    assert.deepEqual(await (await call("GET")).json(),[item]);
    const stream="/"+item.id+"/stream";
    const bytes=Buffer.from(await (await call("GET",stream)).arrayBuffer());
    assert.equal(bytes.toString("ascii",0,4),"RIFF");
    assert.equal((await call("DELETE","/"+item.id)).status,200);
    assert.equal((await call("GET",stream)).status,404);
  });

  it("reads and updates v2 settings with isolated workspace root", async () => {
    const { dir, origin, token } = await boot();

    const getRes = await request(origin, token, "GET", "/api/v2/settings");
    assert.equal(getRes.status, 200);
    const initial = await getRes.json();
    assert.equal(initial.importMode, "copy");
    assert.equal(initial.theme, "dark");
    assert.equal(initial.language, "tr");
    assert.equal(initial.aiProvider, "auto");
    assert.equal(initial.workspaceRoot, join(dir, "workspace"));
    assert.equal(typeof initial.mediaTools?.ffmpegAvailable, "boolean");
    assert.equal(typeof initial.mediaTools?.ffprobeAvailable, "boolean");
    assert.equal(typeof initial.mediaTools?.whisperAvailable, "boolean");

    const patchRes = await request(origin, token, "PATCH", "/api/v2/settings", {
      importMode: "move",
      theme: "light",
      language: "en",
      aiProvider: "local"
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.importMode, "move");
    assert.equal(updated.theme, "light");
    assert.equal(updated.language, "en");
    assert.equal(updated.aiProvider, "local");
    assert.deepEqual(updated.mediaTools, initial.mediaTools);
  });

  it("supports project CRUD lifecycle and media copy/move/upload + 206 range streaming", async () => {
    const { dir, origin, token } = await boot();

    // Create project
    const createRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Shorts Deneme",
      format: "shorts"
    });
    assert.equal(createRes.status, 201);
    const project = await createRes.json();
    assert.equal(project.aspectRatio, "9:16");
    assert.equal(project.youtubePackage.isShorts, true);

    // Prepare source files
    const srcCopy = join(dir, "sample-copy.mp4");
    const srcMove = join(dir, "sample-move.webm");
    const contentCopy = Buffer.from("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ");
    const contentMove = Buffer.from("WEBM_BINARY_PAYLOAD_DATA_12345");
    await writeFile(srcCopy, contentCopy);
    await writeFile(srcMove, contentMove);

    // Import copy mode
    const copyRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [srcCopy],
      mode: "copy"
    });
    assert.equal(copyRes.status, 201);
    const copyData = await copyRes.json();
    assert.equal(copyData.media.length, 1);
    const media1 = copyData.media[0];
    assert.equal(media1.mimeType, "video/mp4");
    assert.equal(media1.bytes, contentCopy.length);
    // Original still exists on copy
    assert.deepEqual(await readFile(srcCopy), contentCopy);

    // Import move mode
    const moveRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [srcMove],
      mode: "move"
    });
    assert.equal(moveRes.status, 201);
    const media2 = (await moveRes.json()).media[0];
    assert.equal(media2.mimeType, "video/webm");
    // Original removed on move
    await assert.rejects(() => readFile(srcMove));

    // Raw binary upload
    const uploadBytes = Buffer.from("RAW_UPLOAD_TEST_BYTES");
    const uploadRes = await request(
      origin,
      token,
      "POST",
      `/api/v2/projects/${project.id}/media/upload?filename=drag-drop.mov`,
      uploadBytes,
      { "Content-Type": "application/octet-stream" }
    );
    assert.equal(uploadRes.status, 201);
    const media3 = await uploadRes.json();
    assert.equal(media3.mimeType, "video/quicktime");
    assert.equal(media3.bytes, uploadBytes.length);

    // 206 Partial Content range streaming via ?token= query param (for <video>)
    const rangeRes = await fetch(
      `${origin}/api/v2/projects/${project.id}/media/${media1.id}/stream?token=${encodeURIComponent(token)}`,
      { headers: { Range: "bytes=0-9" } }
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get("content-type"), "video/mp4");
    assert.equal(rangeRes.headers.get("accept-ranges"), "bytes");
    assert.equal(rangeRes.headers.get("content-range"), `bytes 0-9/${contentCopy.length}`);
    assert.equal(await rangeRes.text(), "0123456789");

    // Bad token rejected on stream
    const badAuthRes = await fetch(
      `${origin}/api/v2/projects/${project.id}/media/${media1.id}/stream?token=invalid_token`
    );
    assert.equal(badAuthRes.status, 401);

    // Invalid range returns 416
    const badRangeRes = await fetch(
      `${origin}/api/v2/projects/${project.id}/media/${media1.id}/stream?token=${encodeURIComponent(token)}`,
      { headers: { Range: "bytes=9999-10000" } }
    );
    assert.equal(badRangeRes.status, 416);

    // Delete media item
    const delMediaRes = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/media/${media3.id}`);
    assert.equal(delMediaRes.status, 200);

    // List projects shows counts
    const listRes = await request(origin, token, "GET", "/api/v2/projects");
    const list = await listRes.json();
    assert.equal(list.projects.length, 1);
    assert.equal(list.projects[0].mediaCount, 2);

    // Delete project
    const delProjRes = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}`);
    assert.equal(delProjRes.status, 200);
    const getDeleted = await request(origin, token, "GET", `/api/v2/projects/${project.id}`);
    assert.equal(getDeleted.status, 404);
  });

  it("extracts video thumbnails, exposes coverMediaId/hasThumbnail, and serves /thumb with ?token= auth", async () => {
    const { dir, origin, token } = await boot();

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Thumb Test",
      format: "shorts"
    })).json();

    // 1. Dummy non-video bytes import cleanly without crashing, with hasThumbnail=false and 404 /thumb
    const dummyPath = join(dir, "dummy.mp4");
    await writeFile(dummyPath, Buffer.from("NOT_A_REAL_VIDEO_FILE"));
    const dummyRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [dummyPath],
      mode: "copy"
    });
    assert.equal(dummyRes.status, 201);
    const dummyMedia = (await dummyRes.json()).media[0];
    assert.equal(dummyMedia.hasThumbnail, false);

    const listDummy = await (await request(origin, token, "GET", "/api/v2/projects")).json();
    assert.equal(listDummy.projects[0].coverMediaId, dummyMedia.id);
    assert.equal(listDummy.projects[0].coverHasThumbnail, false);

    const thumb404 = await fetch(
      `${origin}/api/v2/projects/${project.id}/media/${dummyMedia.id}/thumb?token=${encodeURIComponent(token)}`
    );
    assert.equal(thumb404.status, 404);

    // Bad token rejected on /thumb
    const thumb401 = await fetch(
      `${origin}/api/v2/projects/${project.id}/media/${dummyMedia.id}/thumb?token=invalid_token`
    );
    assert.equal(thumb401.status, 401);

    // 2. If ffmpeg is available, generate a short real mp4 and verify JPEG extraction + 200 /thumb
    const realVideoPath = join(dir, "real-sample.mp4");
    const ff = spawnSync("ffmpeg", [
      "-y",
      "-f", "lavfi",
      "-i", "testsrc=size=320x180:rate=15:duration=1",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      realVideoPath
    ], { windowsHide: true, stdio: "ignore" });

    if (ff.status === 0) {
      // Remove dummy so real video becomes coverMediaId
      await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/media/${dummyMedia.id}`);
      const realRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
        paths: [realVideoPath],
        mode: "copy"
      });
      assert.equal(realRes.status, 201);
      const realMedia = (await realRes.json()).media[0];
      assert.equal(realMedia.hasThumbnail, true);

      const listReal = await (await request(origin, token, "GET", "/api/v2/projects")).json();
      assert.equal(listReal.projects[0].coverMediaId, realMedia.id);
      assert.equal(listReal.projects[0].coverHasThumbnail, true);

      const thumb200 = await fetch(
        `${origin}/api/v2/projects/${project.id}/media/${realMedia.id}/thumb?token=${encodeURIComponent(token)}`
      );
      assert.equal(thumb200.status, 200);
      assert.equal(thumb200.headers.get("content-type"), "image/jpeg");
      assert.equal(thumb200.headers.get("cache-control"), "private, max-age=3600");
      const jpegBytes = Buffer.from(await thumb200.arrayBuffer());
      assert.ok(jpegBytes.length > 100);
      assert.equal(jpegBytes[0], 0xff);
      assert.equal(jpegBytes[1], 0xd8);
      assert.equal(jpegBytes[2], 0xff);
    }
  });

  it("runs background AI generation producing segments and Turkish YouTube SEO package", async () => {
    const { dir, origin, token } = await boot();

    const createRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Oyun Anları",
      format: "shorts"
    });
    const project = await createRes.json();

    const src = join(dir, "gameplay.mp4");
    await writeFile(src, Buffer.from("FAKE_VIDEO_DATA_FOR_AI"));
    await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, { paths: [src] });

    const genRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/ai/generate`, {
      format: "shorts",
      targetClips: 3,
      pacing: "fast",
      language: "tr",
      autoRender: false
    });
    assert.equal(genRes.status, 202);
    const initialJob = await genRes.json();
    assert.equal(initialJob.kind, "ai_generate");

    // Poll until completed
    let completedJob = null;
    for (let i = 0; i < 40; i++) {
      const jobsRes = await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`);
      const { jobs } = await jobsRes.json();
      const job = jobs.find(j => j.id === initialJob.id);
      if (job && (job.status === "completed" || job.status === "failed")) {
        completedJob = job;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.ok(completedJob, "AI job should complete");
    assert.equal(completedJob.status, "completed");
    assert.equal(completedJob.progress, 100);

    // Check project now has 3 segments + SEO package + thumbnail
    const detailRes = await request(origin, token, "GET", `/api/v2/projects/${project.id}`);
    const detail = await detailRes.json();
    assert.equal(detail.segments.length, 3);
    assert.equal(detail.segments[0].aspectRatio, "9:16");
    assert.equal(detail.segments[0].included, true);
    assert.ok(detail.segments[0].hookScore >= 60);
    assert.ok(detail.youtubePackage.title.includes("#Shorts"));
    assert.ok(detail.youtubePackage.thumbnailDataUrl?.startsWith("data:image/svg+xml;base64,"));

    // A review job must not overwrite a saved edit until explicitly accepted.
    const root = "/api/v2/projects/" + project.id;
    const generatePlan = async () => {
      const response = await request(origin, token, "POST", root + "/ai/generate", {
        format: "shorts", targetClips: 2, alternative:true, reviewFirst: false, autoRender: true
      });
      assert.equal(response.status, 202);
      const queued = await response.json();
      for (let i=0; i<80; i++) {
        const { jobs } = await (await request(origin,token,"GET",root + "/jobs")).json();
        const job = jobs.find(j => j.id === queued.id);
        if (job?.status === "completed") {
          const result = JSON.parse(job.resultJson);
          assert.equal(result.proposal.segments.length, 2);
          assert.equal(result.autoRenderJobId, null);
          assert.equal(result.appliedStrategy, null);
          return root + "/ai/" + queued.id;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.fail("review timed out");
    };
    const firstProposal = await generatePlan();
    const stream = root + "/segments/" + encodeURIComponent("proposal:" + firstProposal.split("/").pop() + ":0") + "/stream";
    const preview = await request(origin, token, "GET", stream);
    assert.ok([200,206].includes(preview.status));
    assert.equal(await preview.text(), "FAKE_VIDEO_DATA_FOR_AI");
    assert.deepEqual((await (await request(origin,token,"GET",root)).json()).segments,detail.segments);
    assert.equal((await request(origin,token,"POST",firstProposal+"/dismiss",{})).status,200);
    assert.equal((await request(origin,token,"POST",firstProposal+"/accept",{})).status,409);
    assert.equal((await request(origin, token, "GET", stream)).status,404);
    const staleProposal = await generatePlan();
    const validProposal = await generatePlan();
    const accepted = await request(origin,token,"POST",validProposal+"/accept-alternative",{});
    assert.equal(accepted.status,200);
    assert.equal((await accepted.json()).segments.length,2);
    assert.equal((await request(origin,token,"POST",validProposal+"/accept",{})).status,409);
    assert.equal((await request(origin,token,"POST",staleProposal+"/accept",{})).status,409);
    assert.equal((await request(origin,token,"POST",root+"/ai/generate",{approvedChannelId:"foreign"})).status,409);

    // Update segments via PATCH
    const updatedSegs = detail.segments.map((s, idx) => ({
      id: s.id,
      mediaId: s.mediaId,
      label: idx === 0 ? "Özel Giriş" : s.label,
      startSec: s.startSec,
      endSec: s.endSec,
      aspectRatio: s.aspectRatio,
      hookScore: s.hookScore,
      included: idx !== 2,
      orderIndex: idx
    }));
    const patchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: updatedSegs
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.segments[0].label, "Özel Giriş");
    assert.equal(patched.segments[2].included, false);

    // Render returns a tracked job (never crashes even if ffmpeg is absent)
    const renderRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/render`, {
      aspectRatio: "9:16",
      label: "Test Short"
    });
    assert.equal(renderRes.status, 202);
    const renderJob = await renderRes.json();
    assert.equal(renderJob.kind, "render");
  });

  it("handles YouTube Hub client config, PKCE OAuth connect URL, and strict publish guards", async () => {
    const { origin, token } = await boot();

    // Initially unconfigured
    const hubRes1 = await request(origin, token, "GET", "/api/v2/youtube/hub");
    assert.equal(hubRes1.status, 200);
    const hub1 = await hubRes1.json();
    assert.equal(hub1.clientConfigured, false);
    assert.equal(hub1.channels.length, 0);

    // Save raw Google Desktop OAuth JSON
    const clientRes = await request(origin, token, "POST", "/api/v2/youtube/client", {
      installed: {
        client_id: "123456789-abcdef.apps.googleusercontent.com",
        client_secret: "GOCSPX-testsecret123"
      }
    });
    assert.equal(clientRes.status, 200);
    assert.equal((await clientRes.json()).clientConfigured, true);

    // Hub reflects configured client
    const hub2 = await (await request(origin, token, "GET", "/api/v2/youtube/hub")).json();
    assert.equal(hub2.clientConfigured, true);

    // Connect returns PKCE S256 authUrl + state
    const connectRes = await request(origin, token, "POST", "/api/v2/youtube/connect", {});
    assert.equal(connectRes.status, 200);
    const connect = await connectRes.json();
    assert.ok(connect.state.length >= 16);
    const authUrl = new URL(connect.authUrl);
    assert.equal(authUrl.origin, "https://accounts.google.com");
    assert.equal(authUrl.searchParams.get("code_challenge_method"), "S256");
    assert.ok(authUrl.searchParams.get("code_challenge"));
    assert.equal(authUrl.searchParams.get("redirect_uri"), `${origin}/oauth/youtube/callback`);

    // Create project and verify publish guards
    const project = await (await request(origin, token, "POST", "/api/v2/projects", { title: "Publish Test" })).json();

    const noApproval = await request(origin, token, "POST", `/api/v2/projects/${project.id}/publish`, {
      approved: false
    });
    assert.equal(noApproval.status, 400);
    assert.equal((await noApproval.json()).error, "approval_required");

    const noChannel = await request(origin, token, "POST", `/api/v2/projects/${project.id}/publish`, {
      approved: true
    });
    assert.equal(noChannel.status, 400);
    assert.equal((await noChannel.json()).error, "no_active_youtube_channel");
  });

  it("supports multi-channel local workspaces and project filtering by channelId", async () => {
    const { origin, token } = await boot();

    // Create two local channels
    const ch1Res = await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Oyun Kanalı",
      handle: "oyunkanal"
    });
    assert.equal(ch1Res.status, 201);
    const ch1 = await ch1Res.json();
    assert.ok(ch1.id.startsWith("local:"));
    assert.equal(ch1.handle, "@oyunkanal");
    assert.equal(ch1.status, "disconnected");

    const ch2Res = await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Teknoloji Kanalı",
      handle: "@teknoloji"
    });
    assert.equal(ch2Res.status, 201);
    const ch2 = await ch2Res.json();
    assert.equal(ch2.handle, "@teknoloji");

    // Hub lists both channels; first created became activeChannelId
    const hub = await (await request(origin, token, "GET", "/api/v2/youtube/hub")).json();
    assert.equal(hub.channels.length, 2);
    assert.equal(hub.activeChannelId, ch1.id);

    // Create projects assigned to ch1, ch2, and unassigned
    const p1 = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Ch1 Draft",
      format: "shorts",
      channelId: ch1.id
    })).json();
    const p2 = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Ch2 Draft",
      format: "long",
      channelId: ch2.id
    })).json();
    const pUnassigned = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Ortak Taslak",
      format: "shorts",
      channelId: null
    })).json();

    assert.equal(p1.channelId, ch1.id);
    assert.equal(p2.channelId, ch2.id);
    assert.equal(pUnassigned.channelId, null);

    const all = await (await request(origin, token, "GET", "/api/v2/projects")).json();
    assert.equal(all.projects.length, 3);

    const filteredCh1 = await (await request(origin, token, "GET", `/api/v2/projects?channelId=${encodeURIComponent(ch1.id)}`)).json();
    assert.equal(filteredCh1.projects.length, 1);
    assert.equal(filteredCh1.projects[0].id, p1.id);

    const filteredCh2 = await (await request(origin, token, "GET", `/api/v2/projects?channelId=${encodeURIComponent(ch2.id)}`)).json();
    assert.equal(filteredCh2.projects.length, 1);
    assert.equal(filteredCh2.projects[0].id, p2.id);

    const filteredUnassigned = await (await request(origin, token, "GET", "/api/v2/projects?channelId=unassigned")).json();
    assert.equal(filteredUnassigned.projects.length, 1);
    assert.equal(filteredUnassigned.projects[0].id, pUnassigned.id);

    // Channel check runs through Smart Queue as a light job
    const checkRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch1.id)}/check`, {});
    assert.equal(checkRes.status, 200);
    const checked = await checkRes.json();
    assert.ok(checked.lastCheckedAt);

    const queueRes = await request(origin, token, "GET", "/api/v2/queue");
    assert.equal(queueRes.status, 200);
    const snapshot = await queueRes.json();
    assert.equal(snapshot.limits.maxHeavy, 1);
    assert.equal(snapshot.limits.maxLight, 4);
    assert.ok(snapshot.recent.some(j => j.kind === "channel_check" && j.resourceClass === "light" && j.conflictKey === `channel:${ch1.id}:check`));
  });

  it("enforces heavy/light concurrency limits, conflict locking, pump-on-complete, cancel, and retry", async () => {
    const dir = await createTempDir();
    const store = new V2Store(join(dir, "queue-test.sqlite"), join(dir, "ws"));
    const queue = new SmartJobQueue(store);
    cleanups.push(async () => {
      await queue.close();
      store.close();
      await rm(dir, { recursive: true, force: true });
    });

    const p1 = store.createProject({ title: "Proje A", format: "shorts" });
    const p2 = store.createProject({ title: "Proje B", format: "shorts" });

    const deferred = () => {
      let resolve;
      const promise = new Promise(r => { resolve = r; });
      return { promise, resolve };
    };

    // 1. Two non-conflicting light jobs run in parallel
    const l1 = deferred();
    const l2 = deferred();
    const lightJob1 = queue.enqueue(
      { projectId: p1.id, projectTitle: p1.title, kind: "probe", resourceClass: "light", conflictKey: `channel:c1:check`, stage: "probe 1" },
      async (ctx) => { await l1.promise; ctx.complete({ stage: "done" }); }
    );
    const lightJob2 = queue.enqueue(
      { projectId: p2.id, projectTitle: p2.title, kind: "probe", resourceClass: "light", conflictKey: `channel:c2:check`, stage: "probe 2" },
      async (ctx) => { await l2.promise; ctx.complete({ stage: "done" }); }
    );
    assert.equal(lightJob1.status, "running");
    assert.equal(lightJob2.status, "running");
    assert.equal(lightJob1.queueReason, null);
    assert.equal(lightJob2.queueReason, null);
    l1.resolve();
    l2.resolve();

    // 2. Heavy job 1 starts; Heavy job 2 (same conflictKey) waits with project_conflict;
    //    Heavy job 3 (different project) waits with resource_limit (maxHeavy=1)
    const h1 = deferred();
    const h2 = deferred();
    const h3 = deferred();

    const heavyJob1 = queue.enqueue(
      { projectId: p1.id, projectTitle: p1.title, kind: "render", resourceClass: "heavy", conflictKey: `project:${p1.id}:render`, stage: "render A1" },
      async (ctx) => { await h1.promise; if (!ctx.isCancelled()) ctx.complete({ stage: "done" }); }
    );
    const heavyConflict = queue.enqueue(
      { projectId: p1.id, projectTitle: p1.title, kind: "render", resourceClass: "heavy", conflictKey: `project:${p1.id}:render`, stage: "render A2" },
      async (ctx) => { await h2.promise; if (!ctx.isCancelled()) ctx.complete({ stage: "done" }); }
    );
    const heavyLimit = queue.enqueue(
      { projectId: p2.id, projectTitle: p2.title, kind: "render", resourceClass: "heavy", conflictKey: `project:${p2.id}:render`, stage: "render B1" },
      async (ctx) => { await h3.promise; if (!ctx.isCancelled()) ctx.complete({ stage: "done" }); }
    );

    assert.equal(heavyJob1.status, "running");
    assert.equal(heavyConflict.status, "queued");
    assert.equal(heavyConflict.queueReason, "project_conflict");
    assert.equal(heavyLimit.status, "queued");
    assert.equal(heavyLimit.queueReason, "resource_limit");

    // 3. Raising maxHeavy to 2 immediately pumps heavyLimit (different conflictKey) while heavyConflict STILL waits!
    const snapAfterLimit = queue.updateLimits({ maxHeavy: 2 });
    assert.equal(snapAfterLimit.limits.maxHeavy, 2);
    assert.equal(store.getJob(heavyLimit.id).status, "running");
    assert.equal(store.getJob(heavyConflict.id).status, "queued");
    assert.equal(store.getJob(heavyConflict.id).queueReason, "project_conflict");

    // 4. Cancelling heavyJob1 immediately frees the conflict lock and starts heavyConflict
    const cancelled = queue.cancel(heavyJob1.id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(store.getJob(heavyConflict.id).status, "running");
    assert.equal(store.getJob(heavyConflict.id).queueReason, null);

    h1.resolve();
    h2.resolve();
    h3.resolve();
    await new Promise(r => setTimeout(r, 30));

    assert.equal(store.getJob(heavyConflict.id).status, "completed");
    assert.equal(store.getJob(heavyLimit.id).status, "completed");
  });

  it("exposes GET/PATCH /api/v2/queue, cancel, and retry endpoints", async () => {
    const { dir, origin, token } = await boot();

    const p1 = await (await request(origin, token, "POST", "/api/v2/projects", { title: "Queue Proj 1", format: "shorts" })).json();
    const p2 = await (await request(origin, token, "POST", "/api/v2/projects", { title: "Queue Proj 2", format: "shorts" })).json();

    const src1 = join(dir, "q1.mp4");
    const src2 = join(dir, "q2.mp4");
    await writeFile(src1, Buffer.from("VIDEO_1"));
    await writeFile(src2, Buffer.from("VIDEO_2"));
    await request(origin, token, "POST", `/api/v2/projects/${p1.id}/media/import-paths`, { paths: [src1] });
    await request(origin, token, "POST", `/api/v2/projects/${p2.id}/media/import-paths`, { paths: [src2] });

    // Start two AI jobs on the same project -> second should queue with project_conflict
    const j1 = await (await request(origin, token, "POST", `/api/v2/projects/${p1.id}/ai/generate`, { targetClips: 2, autoRender: false })).json();
    const j2 = await (await request(origin, token, "POST", `/api/v2/projects/${p1.id}/ai/generate`, { targetClips: 2, autoRender: false })).json();
    assert.equal(j1.status, "running");
    assert.equal(j1.resourceClass, "heavy");
    assert.equal(j1.conflictKey, `project:${p1.id}:ai`);
    assert.equal(j2.status, "queued");
    assert.equal(j2.queueReason, "project_conflict");

    // Start an AI job on p2 -> queued with resource_limit (maxHeavy=1)
    const j3 = await (await request(origin, token, "POST", `/api/v2/projects/${p2.id}/ai/generate`, { targetClips: 2, autoRender: false })).json();
    assert.equal(j3.status, "queued");
    assert.equal(j3.queueReason, "resource_limit");

    // PATCH queue limits
    const patchLimitsRes = await request(origin, token, "PATCH", "/api/v2/queue/limits", { maxHeavy: 2, maxLight: 6 });
    assert.equal(patchLimitsRes.status, 200);
    const updatedSnap = await patchLimitsRes.json();
    assert.equal(updatedSnap.limits.maxHeavy, 2);
    assert.equal(updatedSnap.limits.maxLight, 6);
    assert.ok(updatedSnap.running.some(j => j.id === j3.id), "raising maxHeavy should immediately start j3");

    // Cancel j2 (queued) and retry it
    const cancelRes = await request(origin, token, "POST", `/api/v2/queue/${j2.id}/cancel`, {});
    assert.equal(cancelRes.status, 200);
    const cancelledJob = await cancelRes.json();
    assert.equal(cancelledJob.status, "cancelled");

    const retryRes = await request(origin, token, "POST", `/api/v2/queue/${j2.id}/retry`, {});
    assert.equal(retryRes.status, 202);
    const retriedJob = await retryRes.json();
    assert.notEqual(retriedJob.id, j2.id);
    assert.equal(retriedJob.kind, "ai_generate");
    assert.equal(retriedJob.projectId, p1.id);
  });

  it("discovers AI providers/models and persists aiProvider + aiModel in settings", async () => {
    const { origin, token } = await boot();

    const initialSettings = await (await request(origin, token, "GET", "/api/v2/settings")).json();
    assert.equal(initialSettings.aiProvider, "auto");
    assert.equal(initialSettings.aiModel, null);

    const providersRes = await request(origin, token, "GET", "/api/v2/ai/providers");
    assert.equal(providersRes.status, 200);
    const discovered = await providersRes.json();
    assert.equal(discovered.activeProvider, "auto");
    assert.equal(discovered.activeModel, null);
    assert.ok(Array.isArray(discovered.providers));
    const byId = new Map(discovered.providers.map(p => [p.id, p]));
    assert.equal(byId.get("auto")?.available, true);
    assert.equal(byId.get("local")?.available, true);
    for (const id of ["agy", "codex", "opencode"]) {
      const p = byId.get(id);
      assert.ok(p, `provider ${id} should be present`);
      assert.equal(typeof p.available, "boolean");
      assert.ok(Array.isArray(p.models));
    }

    const patchRes = await request(origin, token, "PATCH", "/api/v2/settings", {
      aiProvider: "codex",
      aiModel: "gpt-5-codex"
    });
    assert.equal(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.equal(updated.aiProvider, "codex");
    assert.equal(updated.aiModel, "gpt-5-codex");

    const afterDiscovered = await (await request(origin, token, "GET", "/api/v2/ai/providers")).json();
    assert.equal(afterDiscovered.activeProvider, "codex");
    assert.equal(afterDiscovered.activeModel, "gpt-5-codex");

    const clearModel = await (await request(origin, token, "PATCH", "/api/v2/settings", {
      aiModel: null
    })).json();
    assert.equal(clearModel.aiModel, null);
  });

  it("supports non-destructive revision lifecycle (v1 snapshot -> v2 -> v3 -> activate v1 -> delete)", async () => {
    const { dir, origin, token } = await boot();

    const waitForJob = async (projectId, jobId) => {
      for (let i = 0; i < 40; i++) {
        const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${projectId}/jobs`)).json();
        const found = jobs.find(j => j.id === jobId);
        if (found && (found.status === "completed" || found.status === "failed" || found.status === "cancelled")) {
          return found;
        }
        await new Promise(r => setTimeout(r, 80));
      }
      return null;
    };

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Revizyon Test",
      format: "long"
    })).json();

    const src = join(dir, "rev-src.mp4");
    await writeFile(src, Buffer.from("REV_SOURCE_BYTES"));
    const imp = await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [src]
    })).json();
    const mediaId = imp.media[0].id;

    // Seed a segment directly via PATCH
    const seeded = await (await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [{
        mediaId,
        label: "Ana Kesit",
        startSec: 0,
        endSec: 20,
        aspectRatio: "16:9",
        hookScore: 76,
        included: true,
        orderIndex: 0
      }]
    })).json();
    const segId = seeded.segments[0].id;
    assert.equal(seeded.revisions.length, 0);

    // 1. First revision creates v1 snapshot + v2 (tighter_hook)
    const rev1Res = await request(origin, token, "POST", `/api/v2/projects/${project.id}/revisions`, {
      targetType: "short",
      targetId: segId,
      preset: "tighter_hook",
      instruction: "Girişi sıkılaştır",
      timestampSec: 1.5
    });
    assert.equal(rev1Res.status, 202);
    const { job: job1 } = await rev1Res.json();
    assert.equal(job1.kind, "revise");
    assert.equal(job1.resourceClass, "heavy");
    assert.equal(job1.conflictKey, `project:${project.id}:revise:${segId}`);

    const done1 = await waitForJob(project.id, job1.id);
    assert.equal(done1?.status, "completed");

    const afterV2 = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterV2.revisions.length, 2);
    const v1 = afterV2.revisions.find(r => r.versionNumber === 1);
    const v2 = afterV2.revisions.find(r => r.versionNumber === 2);
    assert.ok(v1 && v2);
    assert.equal(v1.isActive, false);
    assert.equal(v2.isActive, true);
    assert.equal(v1.startSec, 0);
    assert.equal(v1.endSec, 20);
    assert.equal(v1.aspectRatio, "16:9");
    assert.ok(v2.startSec > 0, "tighter_hook should trim startSec");
    assert.ok(v2.hookScore > v1.hookScore, "tighter_hook should raise hookScore");
    assert.equal(afterV2.segments[0].startSec, v2.startSec);
    assert.equal(afterV2.segments[0].hookScore, v2.hookScore);

    // 2. Second revision creates v3 (reframe_9_16)
    const rev2Res = await request(origin, token, "POST", `/api/v2/projects/${project.id}/revisions`, {
      targetType: "short",
      targetId: segId,
      preset: "reframe_9_16"
    });
    assert.equal(rev2Res.status, 202);
    const { job: job2 } = await rev2Res.json();
    const done2 = await waitForJob(project.id, job2.id);
    assert.equal(done2?.status, "completed");

    const afterV3 = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterV3.revisions.length, 3);
    const v3 = afterV3.revisions.find(r => r.versionNumber === 3);
    assert.ok(v3);
    assert.equal(v3.isActive, true);
    assert.equal(v3.aspectRatio, "9:16");
    assert.equal(afterV3.segments[0].aspectRatio, "9:16");

    // 3. Activate v1 -> segment reverts back to original bounds/aspect/hookScore
    const actRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/revisions/${v1.id}/activate`, {});
    assert.equal(actRes.status, 200);
    const afterAct = await actRes.json();
    assert.equal(afterAct.revisions.find(r => r.id === v1.id)?.isActive, true);
    assert.equal(afterAct.revisions.find(r => r.id === v3.id)?.isActive, false);
    assert.equal(afterAct.segments[0].startSec, 0);
    assert.equal(afterAct.segments[0].endSec, 20);
    assert.equal(afterAct.segments[0].aspectRatio, "16:9");
    assert.equal(afterAct.segments[0].hookScore, 76);

    // 4. Delete active v1 -> auto-activates highest remaining (v3)
    const delV1 = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/revisions/${v1.id}`);
    assert.equal(delV1.status, 200);
    assert.deepEqual(await delV1.json(), { ok: true });

    const afterDelV1 = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterDelV1.revisions.length, 2);
    assert.equal(afterDelV1.revisions.find(r => r.id === v3.id)?.isActive, true);
    assert.equal(afterDelV1.segments[0].aspectRatio, "9:16");

    // 5. Delete v2 -> only v3 remains; deleting v3 must be refused
    const delV2 = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/revisions/${v2.id}`);
    assert.equal(delV2.status, 200);

    const delLast = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/revisions/${v3.id}`);
    assert.equal(delLast.status, 400);
    assert.equal((await delLast.json()).error, "cannot_delete_last_revision");
  });

  it("regenerates YouTube package per section (titles, description, thumbnails, all) via package_ai queue jobs", async () => {
    const { dir, origin, token } = await boot();

    const waitForJob = async (projectId, jobId) => {
      for (let i = 0; i < 40; i++) {
        const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${projectId}/jobs`)).json();
        const found = jobs.find(j => j.id === jobId);
        if (found && (found.status === "completed" || found.status === "failed" || found.status === "cancelled")) {
          return found;
        }
        await new Promise(r => setTimeout(r, 80));
      }
      return null;
    };

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Kurgu Rehberi",
      format: "long"
    })).json();
    assert.deepEqual(project.youtubePackage.titleOptions, []);
    assert.deepEqual(project.youtubePackage.thumbnailOptions, []);
    assert.deepEqual(project.youtubePackage.playlistIds, []);
    assert.equal(project.youtubePackage.pinnedComment, "");

    const src = join(dir, "pkg-src.mp4");
    await writeFile(src, Buffer.from("PKG_VIDEO_BYTES"));
    const imp = await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [src]
    })).json();
    const mediaId = imp.media[0].id;

    await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [
        { mediaId, label: "Giriş Kancası", startSec: 0, endSec: 15, aspectRatio: "16:9", hookScore: 90, included: true, orderIndex: 0 },
        { mediaId, label: "Ana Taktik", startSec: 65, endSec: 120, aspectRatio: "16:9", hookScore: 86, included: true, orderIndex: 1 },
        { mediaId, label: "Kesilen Bölüm", startSec: 120, endSec: 140, aspectRatio: "16:9", hookScore: 60, included: false, orderIndex: 2 }
      ]
    });

    // 1. Titles only
    const titlesRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/package/generate`, {
      target: "titles",
      brief: "hızlı tempo"
    });
    assert.equal(titlesRes.status, 202);
    const { job: titlesJob } = await titlesRes.json();
    assert.equal(titlesJob.kind, "package_ai");
    assert.equal(titlesJob.resourceClass, "light");
    assert.equal(titlesJob.conflictKey, `project:${project.id}:package`);
    const titlesDone = await waitForJob(project.id, titlesJob.id);
    assert.equal(titlesDone?.status, "completed");

    const afterTitles = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterTitles.youtubePackage.titleOptions.length, 4);
    assert.equal(afterTitles.youtubePackage.title, afterTitles.youtubePackage.titleOptions[0]);
    assert.equal(afterTitles.youtubePackage.thumbnailOptions.length, 0);

    // 2. Description only (with chapter timestamps from included segments only)
    const descRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/package/generate`, {
      target: "description",
      brief: "yeni başlayanlar için"
    });
    assert.equal(descRes.status, 202);
    const { job: descJob } = await descRes.json();
    assert.equal((await waitForJob(project.id, descJob.id))?.status, "completed");

    const afterDesc = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.ok(afterDesc.youtubePackage.description.includes("00:00 Giriş Kancası"));
    assert.ok(afterDesc.youtubePackage.description.includes("01:05 Ana Taktik"));
    assert.ok(!afterDesc.youtubePackage.description.includes("Kesilen Bölüm"));
    assert.ok(afterDesc.youtubePackage.tags.length >= 3);
    assert.ok(afterDesc.youtubePackage.pinnedComment.length > 10);

    // 3. Thumbnails only (3 SVG variants)
    const thumbRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/package/generate`, {
      target: "thumbnails",
      brief: "yüksek kontrast"
    });
    assert.equal(thumbRes.status, 202);
    const { job: thumbJob } = await thumbRes.json();
    assert.equal((await waitForJob(project.id, thumbJob.id))?.status, "completed");

    const afterThumbs = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterThumbs.youtubePackage.thumbnailOptions.length, 3);
    const labels = afterThumbs.youtubePackage.thumbnailOptions.map(t => t.label);
    assert.deepEqual(labels, ["Broadcast Crimson", "High-Contrast Split", "Minimal Studio"]);
    for (const opt of afterThumbs.youtubePackage.thumbnailOptions) {
      assert.ok(opt.dataUrl.startsWith("data:image/svg+xml;base64,"));
    }
    assert.equal(afterThumbs.youtubePackage.thumbnailDataUrl, afterThumbs.youtubePackage.thumbnailOptions[0].dataUrl);

    // 4. All in English
    await request(origin, token, "PATCH", "/api/v2/settings", { language: "en" });
    const allRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/package/generate`, {
      target: "all",
      brief: "fast workflow"
    });
    assert.equal(allRes.status, 202);
    const { job: allJob } = await allRes.json();
    assert.equal((await waitForJob(project.id, allJob.id))?.status, "completed");

    const afterAll = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(afterAll.youtubePackage.titleOptions.length, 4);
    assert.equal(afterAll.youtubePackage.thumbnailOptions.length, 3);
    assert.ok(afterAll.youtubePackage.description.includes("Chapters:"));
    assert.ok(afterAll.youtubePackage.pinnedComment.includes("fast workflow"));
  });

  it("seeds starter playlists for local channels, supports adding playlists, persists playlistIds, and caches live YouTube playlists", async () => {
    const { origin, token } = await boot();

    // Local channel gets 3 TR starter playlists on first GET
    const chTr = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Türkçe Kanal",
      handle: "trkanal"
    })).json();
    const listTrRes = await request(origin, token, "GET", `/api/v2/youtube/channels/${encodeURIComponent(chTr.id)}/playlists`);
    assert.equal(listTrRes.status, 200);
    const listTr = (await listTrRes.json()).playlists;
    assert.equal(listTr.length, 3);
    assert.deepEqual(listTr.map(p => p.title), ["Shorts Serisi", "Ana Bölümler", "Öne Çıkanlar"]);

    // Add a custom playlist
    const createRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(chTr.id)}/playlists`, {
      title: "Sezon 2 Özel",
      privacy: "unlisted"
    });
    assert.equal(createRes.status, 201);
    const createdPl = await createRes.json();
    assert.equal(createdPl.title, "Sezon 2 Özel");
    assert.equal(createdPl.privacy, "unlisted");
    assert.equal(createdPl.channelId, chTr.id);

    // Subsequent GET returns 4 playlists (no re-seeding)
    const afterAdd = (await (await request(origin, token, "GET", `/api/v2/youtube/channels/${encodeURIComponent(chTr.id)}/playlists`)).json()).playlists;
    assert.equal(afterAdd.length, 4);

    // Switch language to EN and verify starter playlists for a new local channel
    await request(origin, token, "PATCH", "/api/v2/settings", { language: "en" });
    const chEn = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "English Channel"
    })).json();
    const listEn = (await (await request(origin, token, "GET", `/api/v2/youtube/channels/${encodeURIComponent(chEn.id)}/playlists`)).json()).playlists;
    assert.deepEqual(listEn.map(p => p.title), ["Shorts Series", "Main Episodes", "Highlights"]);

    // Save playlistIds on project's youtubePackage via PATCH
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Playlist Save Test",
      format: "shorts"
    })).json();
    const nextPkg = {
      ...project.youtubePackage,
      playlistIds: [listTr[0].id, createdPl.id]
    };
    const patchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      youtubePackage: nextPkg
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.deepEqual(patched.youtubePackage.playlistIds, [listTr[0].id, createdPl.id]);

    // Direct unit check: live OAuth playlist fetch & graceful offline fallback
    const dir = await createTempDir();
    const store = new V2Store(join(dir, "pl-live.sqlite"), join(dir, "ws"));
    const vault = createMemoryVault();
    let shouldFail = false;
    const hub = new YouTubeHubService(store, vault, async (url) => {
      assert.ok(String(url).includes("googleapis.com/youtube/v3/playlists"));
      if (shouldFail) throw new Error("network_down");
      return new Response(JSON.stringify({
        items: [
          { id: "PL_LIVE_1", snippet: { title: "Live Uploads" }, status: { privacyStatus: "public" }, contentDetails: { itemCount: 12 } }
        ]
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    cleanups.push(async () => {
      store.close();
      await rm(dir, { recursive: true, force: true });
    });

    const vaultRef = "account:11111111-1111-4111-8111-111111111111";
    await vault.set(vaultRef, JSON.stringify({
      accessToken: "mock-token",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      scopes: ["https://www.googleapis.com/auth/youtube.readonly"]
    }));
    store.upsertChannel({
      id: "UC_LIVE_TEST",
      title: "Live Channel",
      handle: "@live",
      avatarUrl: null,
      subscriberCount: 100,
      videoCount: 5,
      status: "connected",
      permissions: { read: true, analytics: false, upload: true, thumbnails: true },
      vaultRef,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });

    const livePlaylists = await hub.listChannelPlaylists("UC_LIVE_TEST");
    assert.equal(livePlaylists.length, 1);
    assert.equal(livePlaylists[0].id, "PL_LIVE_1");
    assert.equal(livePlaylists[0].title, "Live Uploads");
    assert.equal(livePlaylists[0].itemCount, 12);

    // Offline fallback returns cached playlists
    shouldFail = true;
    const cachedPlaylists = await hub.listChannelPlaylists("UC_LIVE_TEST");
    assert.equal(cachedPlaylists.length, 1);
    assert.equal(cachedPlaylists[0].id, "PL_LIVE_1");
  });

  it("persists audioProfile setting and validates enum values", async () => {
    const { origin, token } = await boot();

    const initial = await (await request(origin, token, "GET", "/api/v2/settings")).json();
    assert.equal(initial.audioProfile, "auto");

    for (const profile of ["single", "obs_game_discord_mic", "obs_discord_game_mic", "auto"]) {
      const patchRes = await request(origin, token, "PATCH", "/api/v2/settings", { audioProfile: profile });
      assert.equal(patchRes.status, 200);
      const updated = await patchRes.json();
      assert.equal(updated.audioProfile, profile);

      const reloaded = await (await request(origin, token, "GET", "/api/v2/settings")).json();
      assert.equal(reloaded.audioProfile, profile);
    }

    const badRes = await request(origin, token, "PATCH", "/api/v2/settings", { audioProfile: "invalid_profile" });
    assert.equal(badRes.status, 400);
  });

  it("persists updateMode setting with notify default and validates enum values", async () => {
    const { origin, token } = await boot();

    const initial = await (await request(origin, token, "GET", "/api/v2/settings")).json();
    assert.equal(initial.updateMode, "notify");

    for (const mode of ["auto", "manual", "notify"]) {
      const patchRes = await request(origin, token, "PATCH", "/api/v2/settings", { updateMode: mode });
      assert.equal(patchRes.status, 200);
      const updated = await patchRes.json();
      assert.equal(updated.updateMode, mode);

      const reloaded = await (await request(origin, token, "GET", "/api/v2/settings")).json();
      assert.equal(reloaded.updateMode, mode);
    }

    const badRes = await request(origin, token, "PATCH", "/api/v2/settings", { updateMode: "invalid_mode" });
    assert.equal(badRes.status, 400);
  });

  it("persists extended YouTubePackage compliance & related fields with backward compatibility", async () => {
    const { origin, token } = await boot();

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Compliance Test",
      format: "shorts"
    })).json();
    assert.equal(project.youtubePackage.madeForKids, false);
    assert.equal(project.youtubePackage.containsSyntheticMedia, false);
    assert.equal(project.youtubePackage.defaultLanguage, "tr");
    assert.equal(project.youtubePackage.thumbnailBrief, "");
    assert.equal(project.youtubePackage.relatedVideoId, null);
    assert.equal(project.youtubePackage.relatedVideoTitle, "");

    const patchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      youtubePackage: {
        ...project.youtubePackage,
        madeForKids: true,
        containsSyntheticMedia: true,
        defaultLanguage: "en",
        thumbnailBrief: "Bold yellow text, close-up face",
        relatedVideoId: "dQw4w9WgXcQ",
        relatedVideoTitle: "Full Episode #12"
      }
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.youtubePackage.madeForKids, true);
    assert.equal(patched.youtubePackage.containsSyntheticMedia, true);
    assert.equal(patched.youtubePackage.defaultLanguage, "en");
    assert.equal(patched.youtubePackage.thumbnailBrief, "Bold yellow text, close-up face");
    assert.equal(patched.youtubePackage.relatedVideoId, "dQw4w9WgXcQ");
    assert.equal(patched.youtubePackage.relatedVideoTitle, "Full Episode #12");
  });

  it("handles POST /thumbnail/upload (valid PNG + invalid rejection) and POST /thumbnail/capture", async () => {
    const { dir, origin, token } = await boot();

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Thumbnail Upload & Capture",
      format: "long"
    })).json();

    // Minimal valid 1x1 PNG
    const validPngDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
    const uploadRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/thumbnail/upload`, {
      dataUrl: validPngDataUrl,
      label: "Custom Cover"
    });
    assert.equal(uploadRes.status, 201);
    const uploadData = await uploadRes.json();
    assert.equal(uploadData.thumbnail.style, "custom");
    assert.equal(uploadData.thumbnail.label, "Custom Cover");
    assert.equal(uploadData.thumbnail.dataUrl, validPngDataUrl);
    assert.equal(uploadData.project.youtubePackage.thumbnailDataUrl, validPngDataUrl);
    assert.equal(uploadData.project.youtubePackage.thumbnailOptions.length, 1);

    // Invalid MIME type rejected with 400
    const badMime = await request(origin, token, "POST", `/api/v2/projects/${project.id}/thumbnail/upload`, {
      dataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="
    });
    assert.equal(badMime.status, 400);

    // Malformed data URL rejected with 400
    const badUrl = await request(origin, token, "POST", `/api/v2/projects/${project.id}/thumbnail/upload`, {
      dataUrl: "https://example.com/image.png"
    });
    assert.equal(badUrl.status, 400);

    // Capture with missing media returns 404
    const missingMedia = await request(origin, token, "POST", `/api/v2/projects/${project.id}/thumbnail/capture`, {
      mediaId: "nonexistent-media-id",
      timestampSec: 0
    });
    assert.equal(missingMedia.status, 404);

    // Real FFmpeg MP4 frame capture
    const realVideoPath = join(dir, "capture-sample.mp4");
    const ff = spawnSync("ffmpeg", [
      "-y",
      "-f", "lavfi",
      "-i", "testsrc=size=320x180:rate=15:duration=2",
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      realVideoPath
    ], { windowsHide: true, stdio: "ignore" });

    if (ff.status === 0) {
      const imp = await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
        paths: [realVideoPath],
        mode: "copy"
      })).json();
      const mediaId = imp.media[0].id;

      const capRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/thumbnail/capture`, {
        mediaId,
        timestampSec: 0.75
      });
      assert.equal(capRes.status, 201);
      const capData = await capRes.json();
      assert.equal(capData.thumbnail.style, "frame");
      assert.ok(capData.thumbnail.dataUrl.startsWith("data:image/jpeg;base64,"));
      assert.equal(capData.project.youtubePackage.thumbnailDataUrl, capData.thumbnail.dataUrl);
      assert.equal(capData.project.youtubePackage.thumbnailOptions.length, 2);

      // Verify decoded payload starts with JPEG SOI marker
      const base64Body = capData.thumbnail.dataUrl.slice("data:image/jpeg;base64,".length);
      const jpegBytes = Buffer.from(base64Body, "base64");
      assert.ok(jpegBytes.length > 100);
      assert.equal(jpegBytes[0], 0xff);
      assert.equal(jpegBytes[1], 0xd8);
      assert.equal(jpegBytes[2], 0xff);
    }
  });

  it("parses AGY and OpenCode CLI model lists cleanly", () => {
    const agySample = [
      "Fetching available models...",
      "gemini-4-neon-medium\tGemini Neon (Medium)",
      "gemini-helium-medium\tGemini Helium (Medium)",
      "gemini-4-neon-medium\tGemini Neon (Medium) Duplicate",
      "claude-opus-5-5-high  Claude Opus 5.5 (High)",
      "# comment line",
      ""
    ].join("\n");
    const agyParsed = parseAntigravityModels(agySample);
    assert.deepEqual(agyParsed, [
      { id: "gemini-4-neon-medium", label: "Gemini Neon (Medium)" },
      { id: "gemini-helium-medium", label: "Gemini Helium (Medium)" },
      { id: "claude-opus-5-5-high", label: "Claude Opus 5.5 (High)" }
    ]);

    const ocSample = [
      "Fetching models...",
      "google/gemini-4-neon",
      "openai/gpt-6.3-astra",
      "google/gemini-4-neon",
      "opencode/big-pickle"
    ].join("\n");
    const ocParsed = parseOpenCodeModels(ocSample);
    assert.deepEqual(ocParsed, [
      { id: "google/gemini-4-neon", label: "google/gemini-4-neon" },
      { id: "openai/gpt-6.3-astra", label: "openai/gpt-6.3-astra" },
      { id: "opencode/big-pickle", label: "opencode/big-pickle" }
    ]);
  });

  it("supports GET /api/v2/ai/providers?refresh=1 and returns mediaTools in GET /api/v2/settings", async () => {
    const { dir, origin, token } = await boot();

    const settingsRes = await request(origin, token, "GET", "/api/v2/settings");
    assert.equal(settingsRes.status, 200);
    const settings = await settingsRes.json();
    assert.ok(settings.mediaTools && typeof settings.mediaTools === "object");
    assert.ok("ffmpeg" in settings.mediaTools);
    assert.ok("ffprobe" in settings.mediaTools);
    assert.ok("whisper" in settings.mediaTools);
    assert.ok([null, "managed", "system"].includes(settings.mediaTools.ffmpegSource));
    assert.ok([null, "managed", "system"].includes(settings.mediaTools.ffprobeSource));
    assert.ok([null, "managed", "system"].includes(settings.mediaTools.whisperSource));

    // resolveMediaToolBinary returns null/null for missing tool in empty dir
    const missing = resolveMediaToolBinary("whisper", dir);
    assert.ok(missing && ("path" in missing) && ("source" in missing));

    const providersRes = await request(origin, token, "GET", "/api/v2/ai/providers?refresh=1");
    assert.equal(providersRes.status, 200);
    const providers = await providersRes.json();
    assert.ok(Array.isArray(providers.providers));
    const ids = providers.providers.map(p => p.id);
    assert.ok(ids.includes("agy"));
    assert.ok(ids.includes("codex"));
    assert.ok(ids.includes("opencode"));
    const agy = providers.providers.find(p => p.id === "agy");
    if (agy?.available) {
      assert.ok(agy.models.length > 0, "available AGY CLI should expose models");
    }
  });

  it("validates POST /api/v2/tools/install and enqueues tool_install job in SmartJobQueue", async () => {
    const { origin, token } = await boot();

    const badRes = await request(origin, token, "POST", "/api/v2/tools/install", { tool: "invalid_tool" });
    assert.equal(badRes.status, 400);

    const extraFieldRes = await request(origin, token, "POST", "/api/v2/tools/install", { tool: "ffmpeg", url: "https://example.com" });
    assert.equal(extraFieldRes.status, 400);

    const okRes = await request(origin, token, "POST", "/api/v2/tools/install", { tool: "ffmpeg" });
    assert.equal(okRes.status, 202);
    const job = await okRes.json();
    assert.equal(job.kind, "tool_install");
    assert.equal(job.resourceClass, "light");
    assert.equal(job.conflictKey, "tools:install");
  });

  it("parses ISO-8601 durations, syncs channel videos + analytics gracefully, computes strategy, and cleans up on deleteChannel", async () => {
    assert.equal(parseIsoDurationSec("PT42S"), 42);
    assert.equal(parseIsoDurationSec("PT1M5S"), 65);
    assert.equal(parseIsoDurationSec("PT1H2M3S"), 3723);
    assert.equal(parseIsoDurationSec("INVALID"), 0);

    const dir = await createTempDir();
    const store = new V2Store(join(dir, "analytics.sqlite"), join(dir, "ws"));
    const vault = createMemoryVault();
    let analyticsStatus = 200;

    const hub = new YouTubeHubService(store, vault, async (rawUrl) => {
      const u = String(rawUrl);
      if (u.includes("youtube/v3/channels?")) {
        return new Response(JSON.stringify({
          items: [{
            id: "UC_STRAT",
            contentDetails: { relatedPlaylists: { uploads: "UU_STRAT" } },
            statistics: { subscriberCount: "4200", videoCount: "4" }
          }]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.includes("youtube/v3/playlistItems?")) {
        return new Response(JSON.stringify({
          items: [
            { contentDetails: { videoId: "short_top_1" } },
            { contentDetails: { videoId: "short_top_2" } },
            { contentDetails: { videoId: "short_low_3" } },
            { contentDetails: { videoId: "long_hero_1" } }
          ]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.includes("youtube/v3/videos?")) {
        return new Response(JSON.stringify({
          items: [
            {
              id: "short_top_1",
              snippet: { title: "Valorant Clutch Taktik #Shorts", publishedAt: "2026-01-10T10:00:00Z", thumbnails: { medium: { url: "https://img/1.jpg" } } },
              contentDetails: { duration: "PT24S" },
              statistics: { viewCount: "12000", likeCount: "800", commentCount: "90" }
            },
            {
              id: "short_top_2",
              snippet: { title: "Valorant Aim Rehber #Shorts", publishedAt: "2026-01-09T10:00:00Z", thumbnails: { medium: { url: "https://img/2.jpg" } } },
              contentDetails: { duration: "PT30S" },
              statistics: { viewCount: "8000", likeCount: "500", commentCount: "60" }
            },
            {
              id: "short_low_3",
              snippet: { title: "Hızlı Deneme #Shorts", publishedAt: "2026-01-08T10:00:00Z" },
              contentDetails: { duration: "PT58S" },
              statistics: { viewCount: "500", likeCount: "12", commentCount: "2" }
            },
            {
              id: "long_hero_1",
              snippet: { title: "Valorant Sezon Analizi ve Taktik Rehberi", publishedAt: "2026-01-07T10:00:00Z" },
              contentDetails: { duration: "PT12M30S" },
              statistics: { viewCount: "15000", likeCount: "900", commentCount: "120" }
            }
          ]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (u.includes("youtubeanalytics.googleapis.com/v2/reports")) {
        if (analyticsStatus !== 200) {
          return new Response(JSON.stringify({ error: { code: analyticsStatus } }), { status: analyticsStatus });
        }
        return new Response(JSON.stringify({
          columnHeaders: [
            { name: "video" },
            { name: "views" },
            { name: "estimatedMinutesWatched" },
            { name: "averageViewDuration" },
            { name: "averageViewPercentage" },
            { name: "shares" },
            { name: "subscribersGained" }
          ],
          rows: [
            ["short_top_1", 12500, 4000, 21, 87.5, 140, 65],
            ["long_hero_1", 15000, 12000, 420, 56.0, 210, 110]
          ]
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("not found", { status: 404 });
    });
    cleanups.push(async () => {
      store.close();
      await rm(dir, { recursive: true, force: true });
    });

    const vaultRef = "account:22222222-2222-4222-8222-222222222222";
    await vault.set(vaultRef, JSON.stringify({
      accessToken: "mock-access",
      expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      scopes: [
        "https://www.googleapis.com/auth/youtube.readonly",
        "https://www.googleapis.com/auth/yt-analytics.readonly",
        "https://www.googleapis.com/auth/youtube.upload"
      ]
    }));
    store.upsertChannel({
      id: "UC_STRAT",
      title: "Strat Channel",
      handle: "@strat",
      avatarUrl: null,
      subscriberCount: 100,
      videoCount: 1,
      status: "connected",
      permissions: { read: true, analytics: true, upload: true, thumbnails: true },
      vaultRef,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });

    const waitJob = async (jobId) => {
      for (let i = 0; i < 40; i++) {
        const j = store.getJob(jobId);
        if (j && (j.status === "completed" || j.status === "failed")) return j;
        await new Promise(r => setTimeout(r, 30));
      }
      return null;
    };

    // 1. Full sync with Analytics API v2
    const syncJob = hub.syncChannelAnalytics("UC_STRAT");
    assert.equal(syncJob.kind, "channel_sync");
    assert.equal(syncJob.resourceClass, "light");
    assert.equal(syncJob.conflictKey, "channel:UC_STRAT:sync");
    const done1 = await waitJob(syncJob.id);
    assert.equal(done1?.status, "completed");

    // Channel stats updated from channels.list
    const updatedCh = store.getChannel("UC_STRAT");
    assert.equal(updatedCh.subscriberCount, 4200);
    assert.equal(updatedCh.videoCount, 4);

    const analytics = hub.getChannelAnalytics("UC_STRAT");
    assert.equal(analytics.summary.totalVideos, 4);
    assert.equal(analytics.summary.shortsCount, 3);
    assert.equal(analytics.summary.longformCount, 1);
    assert.equal(analytics.summary.totalViews, 12500 + 8000 + 500 + 15000);
    assert.ok(analytics.summary.avgRetentionPct > 50);
    assert.ok(analytics.summary.avgEngagementPct > 0);
    assert.ok(analytics.summary.lastSyncedAt);

    // Weighted optimal short duration of top half (short_top_1: 24s@12500, short_top_2: 30s@8000) -> ~26s
    assert.equal(analytics.strategy.optimalShortDurationSec, 26);
    assert.equal(analytics.strategy.recommendedPacing, "fast");
    assert.ok(analytics.strategy.topKeywords.includes("valorant"));
    assert.ok(analytics.strategy.topKeywords.includes("taktik"));
    assert.equal(analytics.strategy.topClipCandidates.length, 1);
    assert.equal(analytics.strategy.topClipCandidates[0].youtubeVideoId, "long_hero_1");
    assert.ok(analytics.strategy.insights.length >= 3);
    assert.ok(analytics.strategy.insights[0].tr.length > 0 && analytics.strategy.insights[0].en.length > 0);

    // 2. Analytics API returning 403 must NOT fail the sync
    analyticsStatus = 403;
    const syncJob2 = hub.syncChannelAnalytics("UC_STRAT");
    const done2 = await waitJob(syncJob2.id);
    assert.equal(done2?.status, "completed");
    assert.equal(store.listChannelVideos("UC_STRAT").length, 4);

    // 3. Upsert uniqueness + deleteChannel cleans up v2_channel_videos
    await hub.deleteChannel("UC_STRAT");
    assert.equal(store.listChannelVideos("UC_STRAT").length, 0);
  });

  it("wires GET /analytics + POST /sync routes, feeds channel strategy into AI generation, and styles /oauth/youtube/result", async () => {
    const { dir, origin, token } = await boot();

    // Styled OAuth completion HTML
    const oauthHtmlRes = await fetch(`${origin}/oauth/youtube/result`);
    assert.equal(oauthHtmlRes.status, 200);
    const oauthHtml = await oauthHtmlRes.text();
    assert.ok(oauthHtml.includes("#09090B"));
    assert.ok(oauthHtml.includes("#E11D48"));
    assert.ok(oauthHtml.includes("AtrisShare"));

    // Create local channel and verify empty analytics endpoint
    const ch = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Strateji Kanalı",
      handle: "strateji"
    })).json();
    const emptyRes = await request(origin, token, "GET", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/analytics`);
    assert.equal(emptyRes.status, 200);
    const emptyData = await emptyRes.json();
    assert.equal(emptyData.summary.totalVideos, 0);
    assert.equal(emptyData.strategy.optimalShortDurationSec, 28);
    assert.equal(emptyData.strategy.recommendedPacing, "fast");

    // Sync on local channel returns 202 job (which fails cleanly with missing_oauth_token)
    const syncRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/sync`, {});
    assert.equal(syncRes.status, 202);
    const { job: syncJob } = await syncRes.json();
    assert.equal(syncJob.kind, "channel_sync");

    // Direct strategy integration into AiEngine (optimalShortDurationSec + topKeywords)
    const unitDir = await createTempDir();
    const store = new V2Store(join(unitDir, "ai-strat.sqlite"), join(unitDir, "ws"));
    const ws = new WorkspaceManager(store, {});
    const ai = new AiEngine(store, ws, { stageDelayMs: 0 });
    cleanups.push(async () => {
      await ai.close();
      store.close();
      await rm(unitDir, { recursive: true, force: true });
    });

    const stratCh = store.upsertChannel({
      id: "UC_AI_STRAT",
      title: "AI Strat",
      handle: "@aistrat",
      avatarUrl: null,
      subscriberCount: 1000,
      videoCount: 2,
      status: "connected",
      permissions: { read: true, analytics: true, upload: true, thumbnails: true },
      vaultRef: null,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });

    store.upsertChannelVideos(stratCh.id, [
      {
        youtubeVideoId: "v1",
        title: "Rust Performans Optimizasyon #Shorts",
        thumbnailUrl: null,
        publishedAt: "2026-01-10T10:00:00Z",
        durationSec: 44,
        isShort: true,
        views: 25000,
        likes: 1200,
        comments: 80,
        shares: 40,
        avgViewDurationSec: 39,
        avgViewPercentage: 88.6,
        subscribersGained: 95
      },
      {
        youtubeVideoId: "v2",
        title: "Rust Bellek Yönetimi Rehberi",
        thumbnailUrl: null,
        publishedAt: "2026-01-05T10:00:00Z",
        durationSec: 640,
        isShort: false,
        views: 18000,
        likes: 900,
        comments: 75,
        shares: 50,
        avgViewDurationSec: 340,
        avgViewPercentage: 53.1,
        subscribersGained: 120
      }
    ]);

    const strategyCheck = buildChannelAnalyticsResponse(store.listChannelVideos(stratCh.id));
    assert.equal(strategyCheck.strategy.optimalShortDurationSec, 44);
    assert.equal(strategyCheck.strategy.recommendedPacing, "story");

    const proj = store.createProject({ title: "Yeni Video", format: "shorts", channelId: stratCh.id });
    const dummyMedia = join(unitDir, "src.mp4");
    await writeFile(dummyMedia, Buffer.from("BYTES"));
    store.addMedia({
      id: "m1",
      projectId: proj.id,
      filename: "src.mp4",
      originalName: "src.mp4",
      filePath: dummyMedia,
      mimeType: "video/mp4",
      bytes: 5,
      durationSec: 120,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true
    });

    const aiJob = ai.startAiGeneration(proj.id, { format: "shorts", targetClips: 2, pacing: "fast", language: "tr", autoRender: false, approvedChannelId: stratCh.id });
    for (let i = 0; i < 40; i++) {
      const cur = store.getJob(aiJob.id);
      if (cur && (cur.status === "completed" || cur.status === "failed")) break;
      await new Promise(r => setTimeout(r, 30));
    }
    const doneAi = store.getJob(aiJob.id);
    assert.equal(doneAi?.status, "completed");

    const updatedProj = store.getProject(proj.id);
    // Target Short duration came from channel strategy (44s) rather than hardcoded fast pacing (18s)
    const segLen = updatedProj.segments[0].endSec - updatedProj.segments[0].startSec;
    assert.equal(Math.round(segLen), 44);
    assert.ok(updatedProj.youtubePackage.tags.includes("rust"));

    // package_ai also blends topKeywords into tags
    const pkgJob = ai.generatePackage(proj.id, { target: "all" });
    for (let i = 0; i < 40; i++) {
      const cur = store.getJob(pkgJob.id);
      if (cur && (cur.status === "completed" || cur.status === "failed")) break;
      await new Promise(r => setTimeout(r, 30));
    }
    const afterPkg = store.getProject(proj.id);
    assert.ok(afterPkg.youtubePackage.tags.includes("rust"));
    assert.deepEqual(store.editHistory(stratCh.id), []);
    const review = ai.startAiGeneration(proj.id, {format:"shorts", targetClips:1, pacing:"balanced", reviewFirst:true});
    for (let i=0; i<80 && store.getJob(review.id)?.status !== "completed"; i++) {
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    assert.ok(store.decideEdit(proj.id, review.id, true));
    assert.deepEqual(store.editHistory(stratCh.id), [{format:"shorts",pace:"balanced",decision:"accepted"}]);
    assert.deepEqual(store.editHistory("other"), []);
    assert.equal(store.voteForScene("other","shorts","m1",500,"action",1),null);
    assert.equal(store.voteForScene(stratCh.id,"shorts","m1",500,"comedy",1).scores.comedy,1);
    assert.equal(store.voteForScene(stratCh.id,"shorts","m1",500,"comedy",-1).scores.comedy,-1);
    assert.equal(store.sceneMemory(stratCh.id,"long","m1").count,0);
    assert.equal(store.voteForScene(stratCh.id,"shorts","m1",500,"comedy",0).count,0);
    const cuts=store.getProject(proj.id).segments;
    const exp=store.addExport({id:"exp-link",projectId:proj.id,label:"Demo",aspectRatio:"9:16",filePath:"demo.mp4",bytes:1,durationSec:44,segmentIds:cuts.map(c=>c.id),status:"ready",error:null},cuts);
    assert.equal(store.retentionLink(proj.id,"unknown",exp.id),null);
    assert.equal(store.retentionLink(proj.id,"v1","unknown"),null);
    const linked=store.retentionLink(proj.id,"v1",exp.id);
    assert.equal(linked.spans[0].segmentId,cuts[0].id);
    store.replaceSegments(proj.id,[]);
    assert.deepEqual(store.retentionLink(proj.id,"v1"),linked);
    assert.equal(store.retentionLink(proj.id,"v1",null).exportId,null);
  });

  it("supports channel blueprints CRUD, auto-seeding, AI generation from analytics, and delete cleanup", async () => {
    const { origin, token } = await boot();

    const ch = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Blueprint Kanalı",
      handle: "blueprint"
    })).json();

    // Auto-seeds 2 starter blueprints on first GET
    const listRes = await request(origin, token, "GET", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints`);
    assert.equal(listRes.status, 200);
    const { blueprints } = await listRes.json();
    assert.equal(blueprints.length, 2);
    const videoStarter = blueprints.find(b => b.kind === "video");
    const shortStarter = blueprints.find(b => b.kind === "short");
    assert.ok(videoStarter && videoStarter.name === "Önizlemeli Bölüm (25 dk)");
    assert.equal(videoStarter.structure[0].type, "cold_open");
    assert.equal(videoStarter.structure[0].durationSec, 25);
    assert.ok(shortStarter && shortStarter.name === "Hızlı Kanca Short (30 sn)");

    const base="/api/v2/youtube/channels/"+encodeURIComponent(ch.id)+"/blueprints";
    const draft=await request(origin,token,"POST",base+"/generate",{kind:"video",goal:"15 dk oyun",previewOnly:true});
    assert.equal(draft.status,200);
    assert.match((await draft.json()).id,/^draft:/);
    assert.equal((await (await request(origin,token,"GET",base)).json()).blueprints.length,2);

    // Create custom blueprint
    const createRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints`, {
      name: "Özel Analiz Şablonu",
      kind: "video",
      targetDurationSec: 1200,
      splitMode: "chapters",
      structure: [
        { id: "b1", type: "cold_open", label: "Kanca", durationSec: 20, notes: "İlk vurgu" },
        { id: "b2", type: "chapter", label: "Derin İnceleme", durationSec: 1180, notes: "Ana bölüm" }
      ],
      rulesText: "Tempolu anlatım",
      audioSfxNotes: "Hafif riser",
      isDefault: false
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.name, "Özel Analiz Şablonu");

    // Patch blueprint
    const patchRes = await request(origin, token, "PATCH", `/api/v2/blueprints/${encodeURIComponent(created.id)}`, {
      name: "Güncel Analiz Şablonu",
      isDefault: true
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.name, "Güncel Analiz Şablonu");
    assert.equal(patched.isDefault, true);

    // AI generate blueprint using channel analytics
    const genRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints/generate`, {
      kind: "video",
      goal: "15 dk belgesel tarzı bölüm"
    });
    assert.equal(genRes.status, 201);
    const generated = await genRes.json();
    assert.equal(generated.kind, "video");
    assert.equal(generated.targetDurationSec, 900);
    assert.ok(generated.structure.length >= 4);
    assert.ok(generated.rulesText.includes("15 dk belgesel"));

    // Delete custom blueprint
    const delRes = await request(origin, token, "DELETE", `/api/v2/blueprints/${encodeURIComponent(created.id)}`);
    assert.equal(delRes.status, 200);
    assert.deepEqual(await delRes.json(), { ok: true });

    // Deleting missing blueprint returns 404
    const delMissing = await request(origin, token, "DELETE", `/api/v2/blueprints/${encodeURIComponent(created.id)}`);
    assert.equal(delMissing.status, 404);

    // Deleting channel cleans up its blueprints
    const delCh = await request(origin, token, "DELETE", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}`);
    assert.equal(delCh.status, 200);
  });

  it("enforces raw -> produced -> short lifecycle, cascade delete, blueprint AI gen, and unified /api/v2/ai/context", async () => {
    const unitDir = await createTempDir();
    const store = new V2Store(join(unitDir, "lifecycle.sqlite"), join(unitDir, "ws"));
    const ws = new WorkspaceManager(store, {});
    const ai = new AiEngine(store, ws, { stageDelayMs: 0 });
    const hub = new YouTubeHubService(store, createMemoryVault());
    cleanups.push(async () => {
      await ai.close();
      store.close();
      await rm(unitDir, { recursive: true, force: true });
    });

    const ch = store.upsertChannel({
      id: "UC_LIFECYCLE",
      title: "Lifecycle Channel",
      handle: "@lifecycle",
      avatarUrl: null,
      subscriberCount: 5000,
      videoCount: 1,
      status: "connected",
      permissions: { read: true, analytics: true, upload: true, thumbnails: true },
      vaultRef: null,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });
    store.upsertChannelVideos(ch.id, [
      {
        youtubeVideoId: "lc1",
        title: "TypeScript Mimari #Shorts",
        thumbnailUrl: null,
        publishedAt: "2026-01-12T10:00:00Z",
        durationSec: 36,
        isShort: true,
        views: 15000,
        likes: 800,
        comments: 45,
        shares: 25,
        avgViewDurationSec: 31,
        avgViewPercentage: 86.1,
        subscribersGained: 60
      }
    ]);
    store.updateSettings({ activeChannelId: ch.id });

    // Auto-seed starter blueprints first, then generate short blueprint from analytics
    const starterBlueprints = store.listBlueprints(ch.id);
    assert.equal(starterBlueprints.length, 2);
    const bp = await ai.generateBlueprint(ch.id, { kind: "short", goal: "Hızlı ipucu Short" }, hub.getChannelAnalytics(ch.id));
    assert.equal(bp.targetDurationSec, 36);
    assert.ok(bp.rulesText.toLowerCase().includes("typescript"));

    const proj = store.createProject({ title: "Lifecycle Projesi", format: "long", channelId: ch.id });
    const rawFile = join(unitDir, "raw.mp4");
    const prodFile = join(unitDir, "produced.mp4");
    const shortFile = join(unitDir, "short.mp4");
    await writeFile(rawFile, Buffer.from("RAW"));
    await writeFile(prodFile, Buffer.from("PROD"));
    await writeFile(shortFile, Buffer.from("SHORT"));

    const rawMedia = store.addMedia({
      id: "m_raw",
      projectId: proj.id,
      filename: "raw.mp4",
      originalName: "raw.mp4",
      filePath: rawFile,
      mimeType: "video/mp4",
      bytes: 3,
      durationSec: 1800,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      role: "raw"
    });
    const prodMedia = store.addMedia({
      id: "m_prod",
      projectId: proj.id,
      filename: "produced.mp4",
      originalName: "produced.mp4",
      filePath: prodFile,
      mimeType: "video/mp4",
      bytes: 4,
      durationSec: 1500,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      role: "produced",
      parentMediaId: rawMedia.id
    });
    const shortMedia = store.addMedia({
      id: "m_short",
      projectId: proj.id,
      filename: "short.mp4",
      originalName: "short.mp4",
      filePath: shortFile,
      mimeType: "video/mp4",
      bytes: 5,
      durationSec: 36,
      width: 1080,
      height: 1920,
      fps: 30,
      hasAudio: true,
      role: "short",
      parentMediaId: prodMedia.id
    });

    // Blueprint-driven AI generation binding segments to prodMedia
    const videoBp = store.listBlueprints(ch.id).find(b => b.kind === "video");
    const aiJob = ai.startAiGeneration(proj.id, {
      targetClips: 3,
      pacing: "balanced",
      language: "tr",
      blueprintId: videoBp.id,
      sourceMediaId: prodMedia.id,
      autoRender: false
    });
    for (let i = 0; i < 40; i++) {
      const cur = store.getJob(aiJob.id);
      if (cur && (cur.status === "completed" || cur.status === "failed")) break;
      await new Promise(r => setTimeout(r, 30));
    }
    const afterAi = store.getProject(proj.id);
    assert.equal(afterAi.segments.length, videoBp.structure.length);
    assert.equal(afterAi.segments[0].label, videoBp.structure[0].label);
    assert.ok(afterAi.segments.every(s => s.parentMediaId === prodMedia.id));

    // 1. Delete RAW media -> produced & child short survive, prodMedia.parentMediaId becomes null
    const rawDel = store.deleteMediaLifecycle(proj.id, rawMedia.id);
    assert.deepEqual(rawDel.deletedMediaIds, [rawMedia.id]);
    assert.equal(store.getMedia(proj.id, prodMedia.id)?.parentMediaId, null);
    assert.ok(store.getMedia(proj.id, shortMedia.id));

    // 2. Delete PRODUCED video -> cascade-deletes child short & segments referencing it
    const prodDel = store.deleteMediaLifecycle(proj.id, prodMedia.id);
    assert.deepEqual(prodDel.deletedMediaIds.sort(), [prodMedia.id, shortMedia.id].sort());
    assert.equal(store.getMedia(proj.id, prodMedia.id), null);
    assert.equal(store.getMedia(proj.id, shortMedia.id), null);
    assert.equal(store.listSegments(proj.id).length, 0);

    // 3. Unified /api/v2/ai/context HTTP endpoint
    const { origin, token } = await boot();
    const ctxCh = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Ctx Kanalı",
      handle: "ctx"
    })).json();
    const ctxProj = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Ctx Proje",
      format: "shorts",
      channelId: ctxCh.id
    })).json();

    const ctxRes = await request(
      origin,
      token,
      "GET",
      `/api/v2/ai/context?channelId=${encodeURIComponent(ctxCh.id)}&projectId=${encodeURIComponent(ctxProj.id)}`
    );
    assert.equal(ctxRes.status, 200);
    const ctxBody = await ctxRes.json();
    assert.ok(ctxBody.settings);
    assert.equal(ctxBody.activeChannel.id, ctxCh.id);
    assert.equal(ctxBody.activeChannel.vaultRef, undefined);
    assert.ok(ctxBody.analytics);
    assert.equal(ctxBody.blueprints.length, 2);
    assert.equal(ctxBody.project.id, ctxProj.id);
  });

  it("extracts JSON objects from fenced blocks, bare JSON, and prose responses", () => {
    assert.deepEqual(
      extractJsonObject("```json\n{\"name\":\"Test\",\"targetDurationSec\":30}\n```"),
      { name: "Test", targetDurationSec: 30 }
    );
    assert.deepEqual(
      extractJsonObject("{\"ok\":true,\"nested\":{\"a\":1}}"),
      { ok: true, nested: { a: 1 } }
    );
    assert.deepEqual(
      extractJsonObject("Here is your blueprint:\n{\"title\":\"Hook {1}\",\"count\":2}\nDone!"),
      { title: "Hook {1}", count: 2 }
    );
    assert.equal(extractJsonObject("no json here"), null);
    assert.equal(extractJsonObject("{invalid json}"), null);
  });

  it("generates goal-aware blueprints without unrequested intro/outro and forwards note in ai_generate", async () => {
    const { dir, origin, token } = await boot();

    const ch = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Klip Kanalı",
      handle: "klip"
    })).json();

    // Goal without intro/outro -> must NOT include intro or outro blocks
    const noOutroRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints/generate`, {
      kind: "short",
      goal: "30 sn hızlı taktik kesiti"
    });
    assert.equal(noOutroRes.status, 201);
    const noOutroBp = await noOutroRes.json();
    assert.equal(noOutroBp.structure.some(b => b.type === "outro"), false);
    assert.equal(noOutroBp.structure.some(b => b.type === "intro"), false);
    for (const block of noOutroBp.structure) {
      assert.ok(block.label.trim().length > 0, "block title/label must be non-empty");
      assert.ok(block.notes.trim().length > 0, "block instructions/notes must be non-empty");
    }

    // Goal explicitly requesting intro & outro -> includes both
    const withBothRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints/generate`, {
      kind: "video",
      goal: "10 dk inceleme, kısa intro ve abone CTA outro olsun"
    });
    assert.equal(withBothRes.status, 201);
    const withBothBp = await withBothRes.json();
    assert.equal(withBothBp.structure.some(b => b.type === "intro"), true);
    assert.equal(withBothBp.structure.some(b => b.type === "outro"), true);
    for (const block of withBothBp.structure) {
      assert.ok(block.label.trim().length > 0);
      assert.ok(block.notes.trim().length > 0);
    }

    // ai_generate accepts and forwards optional note
    const proj = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Not Testi",
      format: "shorts",
      channelId: ch.id
    })).json();
    const src = join(dir, "note-src.mp4");
    await writeFile(src, Buffer.from("NOTE_VIDEO_BYTES"));
    await request(origin, token, "POST", `/api/v2/projects/${proj.id}/media/import-paths`, { paths: [src] });

    const noteText = "İlk 3 saniyede en yüksek enerjili anı kullan";
    const genRes = await request(origin, token, "POST", `/api/v2/projects/${proj.id}/ai/generate`, {
      format: "shorts",
      targetClips: 2,
      pacing: "fast",
      language: "tr",
      note: noteText,
      autoRender: false
    });
    assert.equal(genRes.status, 202);
    const initialJob = await genRes.json();
    assert.equal(JSON.parse(initialJob.payloadJson).note, noteText);

    let doneJob = null;
    for (let i = 0; i < 40; i++) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}/jobs`)).json();
      const found = jobs.find(j => j.id === initialJob.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneJob = found;
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    assert.equal(doneJob?.status, "completed");
    assert.equal(JSON.parse(doneJob.resultJson).note, noteText);
  });

  it("normalizes BlueprintBlock aliases, propagates intro assetPath, and auto-renders produced video via FFmpeg", async () => {
    const { dir, origin, token } = await boot();

    const ch = await (await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Pipeline Kanalı",
      handle: "pipeline"
    })).json();

    // Generate or create real MP4 files if FFmpeg is installed
    const introPath = join(dir, "intro.mp4");
    const mainPath = join(dir, "main.mp4");
    const ffmpegBin = resolveMediaToolBinary("ffmpeg", dir).path ?? "ffmpeg";
    const ffIntro = spawnSync(ffmpegBin, [
      "-y",
      "-f", "lavfi", "-i", "color=c=red:s=640x360:r=24:d=1",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-shortest",
      introPath
    ], { windowsHide: true, stdio: "ignore" });
    const ffMain = spawnSync(ffmpegBin, [
      "-y",
      "-f", "lavfi", "-i", "testsrc=size=320x180:rate=15:duration=2",
      "-f", "lavfi", "-i", "sine=frequency=660:duration=2",
      "-c:v", "libx264", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-shortest",
      mainPath
    ], { windowsHide: true, stdio: "ignore" });
    const hasRealMedia = ffIntro.status === 0 && ffMain.status === 0;
    if (!hasRealMedia) {
      await writeFile(introPath, Buffer.from("DUMMY_INTRO_FILE"));
      await writeFile(mainPath, Buffer.from("DUMMY_MAIN_FILE"));
    }

    // 1. BlueprintBlock alias normalization: title -> label, instructions -> notes, durationHintSec -> durationSec
    const bpRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${encodeURIComponent(ch.id)}/blueprints`, {
      name: "Alias & Intro Test",
      kind: "video",
      targetDurationSec: 30,
      splitMode: "chapters",
      structure: [
        { id: "blk-intro", type: "intro", title: "Marka Intro", durationHintSec: 1, instructions: "Özel intro dosyasını ekle", assetPath: introPath },
        { id: "blk-main", type: "chapter", label: "Ana Bölüm", durationSec: 2, notes: "Ana kayıttan kesit" }
      ],
      rulesText: "Net geçişler",
      audioSfxNotes: "Temiz ses",
      isDefault: false
    });
    assert.equal(bpRes.status, 201);
    const bp = await bpRes.json();
    assert.equal(bp.structure[0].label, "Marka Intro");
    assert.equal(bp.structure[0].notes, "Özel intro dosyasını ekle");
    assert.equal(bp.structure[0].durationSec, 1);
    assert.equal(bp.structure[0].assetPath, introPath);
    assert.equal(bp.structure[1].label, "Ana Bölüm");
    assert.equal(bp.structure[1].notes, "Ana kayıttan kesit");

    // 2. Import main video and run AI generation with blueprintId + autoRender: true
    const proj = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Auto Render Test",
      format: "long",
      channelId: ch.id
    })).json();
    const impRes = await request(origin, token, "POST", `/api/v2/projects/${proj.id}/media/import-paths`, {
      paths: [mainPath],
      mode: "copy"
    });
    assert.equal(impRes.status, 201);

    const genRes = await request(origin, token, "POST", `/api/v2/projects/${proj.id}/ai/generate`, {
      format: "long",
      targetClips: 2,
      pacing: "balanced",
      language: "tr",
      blueprintId: bp.id,
      autoRender: hasRealMedia
    });
    assert.equal(genRes.status, 202);
    const aiJob = await genRes.json();

    let doneAi = null;
    for (let i = 0; i < 60; i++) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}/jobs`)).json();
      const found = jobs.find(j => j.id === aiJob.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneAi = found;
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    assert.equal(doneAi?.status, "completed");

    // Verify intro segment received assetPath with startSec: 0, endSec: 1
    const afterAi = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}`)).json();
    assert.equal(afterAi.segments.length, 2);
    assert.equal(afterAi.segments[0].assetPath, introPath);
    assert.equal(afterAi.segments[0].startSec, 0);
    assert.equal(afterAi.segments[0].endSec, 1);

    // 3. When FFmpeg is available, verify auto-enqueued render job completes and registers a produced MP4
    if (hasRealMedia) {
      const aiResult = JSON.parse(doneAi.resultJson);
      assert.ok(aiResult.autoRenderJobId, "autoRender: true should enqueue a render job");

      let doneRender = null;
      for (let i = 0; i < 150; i++) {
        const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}/jobs`)).json();
        const found = jobs.find(j => j.id === aiResult.autoRenderJobId);
        if (found && (found.status === "completed" || found.status === "failed")) {
          doneRender = found;
          break;
        }
        await new Promise(r => setTimeout(r, 100));
      }
      assert.equal(doneRender?.status, "completed", `auto-render failed: ${doneRender?.error ?? "timeout"}`);

      const finalProj = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}`)).json();
      const produced = finalProj.media.filter(m => m.role === "produced");
      assert.ok(produced.length >= 1, "should register a real produced video in v2_media");
      assert.ok(produced[0].bytes > 1000);
      assert.ok(finalProj.exports.some(e => e.status === "ready"));
    }
  });

  it("extracts Windows intro mp4 path from goal into generateBlueprint intro block assetPath", async () => {
    const unitDir = await createTempDir();
    const store = new V2Store(join(unitDir, "intro-path.sqlite"), join(unitDir, "ws"));
    const ws = new WorkspaceManager(store, {});
    const ai = new AiEngine(store, ws, { stageDelayMs: 0 });
    const hub = new YouTubeHubService(store, createMemoryVault());
    cleanups.push(async () => {
      await ai.close();
      store.close();
      await rm(unitDir, { recursive: true, force: true });
    });

    const ch = store.upsertChannel({
      id: "UC_INTRO_PATH",
      title: "Intro Path Test",
      handle: "@intropath",
      avatarUrl: null,
      subscriberCount: 100,
      videoCount: 0,
      status: "connected",
      permissions: { read: true, analytics: true, upload: true, thumbnails: true },
      vaultRef: null,
      lastCheckedAt: null,
      tokenExpiresAt: null
    });
    const introPath = "E:\\Videolar\\Giris\\channel-intro.mp4";
    const bp = await ai.generateBlueprint(
      ch.id,
      { kind: "video", goal: `10 dk bölüm hazırla, intro olarak ${introPath} kullan` },
      hub.getChannelAnalytics(ch.id)
    );

    const introBlock = bp.structure.find(b => b.type === "intro");
    assert.ok(introBlock, "expected an intro block in blueprint structure");
    assert.equal(introBlock.assetPath, introPath);
  });

  it("allows POST /revisions with preset: null on 16:9 video segment, updates segment, and restores v1 on activate", async () => {
    const { dir, origin, token } = await boot();

    const createRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Revize 16:9",
      format: "long"
    });
    assert.equal(createRes.status, 201);
    const project = await createRes.json();

    const srcFile = join(dir, "long-source.mp4");
    await writeFile(srcFile, Buffer.alloc(2048, 1));
    const importRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [srcFile],
      mode: "copy"
    });
    assert.equal(importRes.status, 201);
    const media = (await importRes.json()).media[0];

    const patchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [
        {
          id: "seg-long-1",
          mediaId: media.id,
          label: "Bölüm 1",
          startSec: 10,
          endSec: 40,
          aspectRatio: "16:9",
          hookScore: 80,
          included: true,
          orderIndex: 0
        }
      ]
    });
    assert.equal(patchRes.status, 200);

    // Send preset: null explicitly (must NOT fail with invalid_input!)
    const revRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/revisions`, {
      targetType: "video",
      targetId: "seg-long-1",
      instruction: "Daha hızlı ve kısa kes",
      preset: null,
      timestampSec: 12
    });
    assert.equal(revRes.status, 202);
    const { job } = await revRes.json();

    let doneJob = null;
    for (let i = 0; i < 80; i++) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`)).json();
      const found = jobs.find(j => j.id === job.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneJob = found;
        break;
      }
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(doneJob?.status, "completed", `revision job failed: ${doneJob?.error ?? "timeout"}`);

    const afterRev = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    const segAfter = afterRev.segments.find(s => s.id === "seg-long-1");
    assert.ok(segAfter);
    // "daha hızlı/kısa" trims endSec from 40 downward
    assert.ok(segAfter.endSec < 40, `expected endSec < 40 after trim revision, got ${segAfter.endSec}`);

    const v1 = afterRev.revisions.find(r => r.targetId === "seg-long-1" && r.versionNumber === 1);
    assert.ok(v1, "expected v1 baseline revision");
    const activateRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/revisions/${v1.id}/activate`);
    assert.equal(activateRes.status, 200);
    const restored = await activateRes.json();
    const segRestored = restored.segments.find(s => s.id === "seg-long-1");
    assert.equal(segRestored.startSec, 10);
    assert.equal(segRestored.endSec, 40);
  });

  it("streams external segment assetPath via GET /segments/:segId/stream", async () => {
    const { dir, origin, token } = await boot();

    const createRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Asset Stream Test",
      format: "long"
    });
    const project = await createRes.json();

    const mainFile = join(dir, "main.mp4");
    const introAsset = join(dir, "external-intro.mp4");
    const introBytes = Buffer.from("EXTERNAL_INTRO_ASSET_STREAM_PAYLOAD_987654321");
    await writeFile(mainFile, Buffer.from("MAIN_MEDIA_BYTES"));
    await writeFile(introAsset, introBytes);

    const media = (await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [mainFile],
      mode: "copy"
    })).json()).media[0];

    await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [
        {
          id: "seg-ext-intro",
          mediaId: media.id,
          assetPath: introAsset,
          label: "Intro",
          startSec: 0,
          endSec: 5,
          aspectRatio: "16:9",
          hookScore: 88,
          included: true,
          orderIndex: 0
        }
      ]
    });

    const streamRes = await fetch(
      `${origin}/api/v2/projects/${project.id}/segments/seg-ext-intro/stream`,
      { headers: { Authorization: `Bearer ${token}`, Range: "bytes=0-14" } }
    );
    assert.equal(streamRes.status, 206);
    const chunk = Buffer.from(await streamRes.arrayBuffer());
    assert.deepEqual(chunk, introBytes.subarray(0, 15));
  });

  it("supports /qc/lint, /media/:mediaId/qc, and /media/:mediaId/analysis routes", async () => {
    const { dir, origin, token } = await boot();

    const createRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "QC & Analysis Wiring",
      format: "long"
    });
    const project = await createRes.json();

    const srcFile = join(dir, "qc-sample.mp4");
    const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status === 0;
    if (hasFfmpeg) {
      const gen = spawnSync("ffmpeg", [
        "-y", "-f", "lavfi", "-i", "color=c=blue:s=320x180:d=2:r=24",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2",
        "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-ar", "48000", srcFile
      ], { windowsHide: true });
      assert.equal(gen.status, 0);
    } else {
      await writeFile(srcFile, Buffer.from("DUMMY_MEDIA_DATA_FOR_WIRING"));
    }

    const media = (await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [srcFile],
      mode: "copy"
    })).json()).media[0];

    await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [
        {
          id: "seg-qc-1",
          mediaId: media.id,
          label: "Intro",
          startSec: 0,
          endSec: 1.5,
          aspectRatio: "16:9",
          hookScore: 85,
          included: true,
          orderIndex: 0
        }
      ]
    });

    // 1. Timeline lint
    const lintRes = await request(origin, token, "GET", `/api/v2/projects/${project.id}/qc/lint`);
    assert.equal(lintRes.status, 200);
    const lint = await lintRes.json();
    assert.ok(["pass", "warn", "fail"].includes(lint.status));
    assert.ok(Array.isArray(lint.issues));

    // 2. Analysis GET (initially null)
    const getAnalysisBefore = await request(origin, token, "GET", `/api/v2/projects/${project.id}/media/${media.id}/analysis`);
    assert.equal(getAnalysisBefore.status, 200);
    assert.equal((await getAnalysisBefore.json()).analysis, null);

    // 3. Analysis POST + wait when ffmpeg is available
    if (hasFfmpeg) {
      const analyzeRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/${media.id}/analyze`, { force: true });
      assert.equal(analyzeRes.status, 202);
      const { job } = await analyzeRes.json();
      assert.equal(job.kind, "analyze");

      let doneAnalyze = null;
      for (let i = 0; i < 120; i++) {
        const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`)).json();
        const found = jobs.find(j => j.id === job.id);
        if (found && (found.status === "completed" || found.status === "failed")) {
          doneAnalyze = found;
          break;
        }
        await new Promise(r => setTimeout(r, 100));
      }
      assert.equal(doneAnalyze?.status, "completed", `analyze failed: ${doneAnalyze?.error ?? "timeout"}`);

      const getAnalysisAfter = await request(origin, token, "GET", `/api/v2/projects/${project.id}/media/${media.id}/analysis`);
      assert.equal(getAnalysisAfter.status, 200);
      const analysisData = await getAnalysisAfter.json();
      assert.ok(analysisData.analysis);
      assert.equal(analysisData.analysis.schemaVersion, 2);

      // 4. QC POST + GET cached
      const qcRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/${media.id}/qc`, { force: true });
      assert.equal(qcRes.status, 200);
      const report = await qcRes.json();
      assert.ok(["pass", "warn", "fail"].includes(report.status));
      assert.equal(report.mediaId, media.id);

      const qcGetRes = await request(origin, token, "GET", `/api/v2/projects/${project.id}/media/${media.id}/qc`);
      assert.equal(qcGetRes.status, 200);
      const cached = (await qcGetRes.json()).report;
      assert.ok(cached);
      assert.equal(cached.mediaId, media.id);
    }
  });

  it("preserves Blueprint block order (cold_open BEFORE intro with assetPath)", async () => {
    const { dir, origin, token } = await boot();

    const chRes = await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Blueprint Order Channel",
      handle: "@bporder"
    });
    assert.equal(chRes.status, 201);
    const channel = await chRes.json();

    const introFile = join(dir, "channel-intro.mp4");
    const mainFile = join(dir, "main-recording.mp4");
    await writeFile(introFile, Buffer.from("INTRO_BYTES_ORDER_TEST"));
    await writeFile(mainFile, Buffer.from("MAIN_BYTES_ORDER_TEST"));

    const bpRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${channel.id}/blueprints`, {
      name: "Cold Open Then Intro",
      kind: "video",
      targetDurationSec: 60,
      splitMode: "chapters",
      structure: [
        { id: "b1", type: "cold_open", label: "Ön İzleme Komik An", durationSec: 12, notes: "En komik kesit" },
        { id: "b2", type: "intro", label: "Kanal İntrosu", durationSec: 6, notes: "İntro video", assetPath: introFile },
        { id: "b3", type: "chapter", label: "Bölüm 1", durationSec: 42, notes: "Ana bölüm" }
      ],
      rulesText: "Önce cold_open sonra intro.",
      audioSfxNotes: "",
      isDefault: true
    });
    assert.equal(bpRes.status, 201);
    const bp = await bpRes.json();

    const projRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Order Test Project",
      format: "long",
      channelId: channel.id
    });
    const proj = await projRes.json();

    await request(origin, token, "POST", `/api/v2/projects/${proj.id}/media/import-paths`, {
      paths: [mainFile],
      mode: "copy"
    });

    const aiRes = await request(origin, token, "POST", `/api/v2/projects/${proj.id}/ai/generate`, {
      format: "long",
      targetClips: 3,
      pacing: "balanced",
      blueprintId: bp.id,
      autoRender: false
    });
    assert.equal(aiRes.status, 202);
    const aiJob = await aiRes.json();

    let doneAi = null;
    for (let i = 0; i < 80; i++) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}/jobs`)).json();
      const found = jobs.find(j => j.id === aiJob.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneAi = found;
        break;
      }
      await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(doneAi?.status, "completed", `ai_generate failed: ${doneAi?.error ?? "timeout"}`);

    const finalProj = await (await request(origin, token, "GET", `/api/v2/projects/${proj.id}`)).json();
    assert.equal(finalProj.segments.length, 3);
    assert.equal(finalProj.segments[0].label, "Ön İzleme Komik An");
    assert.equal(finalProj.segments[0].assetPath, null);
    assert.equal(finalProj.segments[1].label, "Kanal İntrosu");
    assert.equal(finalProj.segments[1].assetPath, introFile);
    assert.equal(finalProj.segments[2].label, "Bölüm 1");
  });

  it("persists whisperModel setting and exposes installedWhisperModels in mediaTools", async () => {
    const { origin, token } = await boot();

    const initialRes = await request(origin, token, "GET", "/api/v2/settings");
    assert.equal(initialRes.status, 200);
    const initial = await initialRes.json();
    assert.equal(initial.whisperModel, "large-v3-turbo-q5_0");
    assert.equal(initial.mediaTools.whisperModel, "large-v3-turbo-q5_0");
    assert.equal(initial.mediaTools.whisperModelInstalled, false);
    assert.deepEqual(initial.mediaTools.installedWhisperModels, []);

    const patchSmall = await request(origin, token, "PATCH", "/api/v2/settings", {
      whisperModel: "small"
    });
    assert.equal(patchSmall.status, 200);
    const patchedSmall = await patchSmall.json();
    assert.equal(patchedSmall.whisperModel, "small");
    assert.equal(patchedSmall.mediaTools.whisperModel, "small");
    assert.deepEqual(patchedSmall.mediaTools.installedWhisperModels, []);

    const afterGet = await (await request(origin, token, "GET", "/api/v2/settings")).json();
    assert.equal(afterGet.whisperModel, "small");
    assert.equal(afterGet.mediaTools.whisperModel, "small");

    const patchBase = await request(origin, token, "PATCH", "/api/v2/settings", {
      whisperModel: "base"
    });
    assert.equal(patchBase.status, 200);
    const patchedBase = await patchBase.json();
    assert.equal(patchedBase.whisperModel, "base");
    assert.equal(patchedBase.mediaTools.whisperModel, "base");

    const invalidRes = await request(origin, token, "PATCH", "/api/v2/settings", {
      whisperModel: "nonexistent-model"
    });
    assert.equal(invalidRes.status, 400);
  });

  it("package/generate thumbnails extracts real JPEG frames from project video instead of flat SVG boxes", async (t) => {
    const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status === 0;
    if (!hasFfmpeg) {
      t.skip("ffmpeg not available in PATH");
      return;
    }

    const { dir, origin, token } = await boot();
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Gerçek Kare Kapak",
      format: "long"
    })).json();

    const videoFile = join(dir, "thumb-src.mp4");
    const gen = spawnSync("ffmpeg", [
      "-y",
      "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25:duration=6",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=6:sample_rate=48000",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-shortest",
      videoFile
    ], { windowsHide: true });
    assert.equal(gen.status, 0);

    await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [videoFile],
      mode: "copy"
    });

    const pkgRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/package/generate`, {
      target: "thumbnails"
    });
    assert.equal(pkgRes.status, 202);
    const { job } = await pkgRes.json();

    let doneJob = null;
    for (let i = 0; i < 80; i++) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`)).json();
      const found = jobs.find(j => j.id === job.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneJob = found;
        break;
      }
      await new Promise(r => setTimeout(r, 80));
    }
    assert.equal(doneJob?.status, "completed", `package_ai failed: ${doneJob?.error ?? "timeout"}`);

    const updated = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.ok(updated.youtubePackage.thumbnailOptions.length >= 1);
    assert.equal(updated.youtubePackage.thumbnailOptions[0].style, "frame");
    assert.ok(updated.youtubePackage.thumbnailOptions[0].dataUrl.startsWith("data:image/jpeg;base64,"));
    assert.ok(updated.youtubePackage.thumbnailDataUrl.startsWith("data:image/jpeg;base64,"));
  });

  it("expands single-mode long blueprint (cold_open 30s + intro 6s asset + chapter 1764s) into 25-30m multi-highlight edit and guards AI override", async () => {
    const dir = await createTempDir();
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const introFile = join(dir, "channel-intro.mp4");
    await writeFile(introFile, Buffer.from("INTRO_MP4_PLACEHOLDER"));

    const threeHours = 10800;
    const moments = [];
    for (let act = 0; act < 8; act += 1) {
      const base = act * 1350 + 60;
      for (let j = 0; j < 15; j += 1) {
        const startSec = base + j * 80;
        const endSec = startSec + 24;
        const kind = j % 3 === 0 ? "comedy" : j % 3 === 1 ? "action" : "story";
        const score = act === 0 ? 88 - j : 75 - (j % 10);
        moments.push({
          id: `m-${act}-${j}`,
          startSec,
          endSec,
          peakSec: (startSec + endSec) / 2,
          kind,
          score,
          scores: {
            comedy: kind === "comedy" ? score : 25,
            action: kind === "action" ? score : 25,
            reaction: kind === "reaction" ? score : 25,
            story: kind === "story" ? score : 25
          },
          lowMotion: false,
          transcript: `Benzersiz kesit act ${act} item ${j}`,
          reasons: []
        });
      }
    }

    const analysis = {
      schemaVersion: 2,
      mediaId: "m-3h",
      fileSize: 1024 * 1024,
      mtimeMs: Date.now(),
      audioProfile: "auto",
      language: "tr",
      waveform: [],
      moments,
      stats: {
        durationSec: threeHours,
        tracksAnalyzed: [0],
        motionScanned: true,
        whisperUsed: false,
        whisperModelPath: null,
        lowMotionFilteredCount: 0,
        candidateCount: moments.length
      },
      analyzedAt: new Date().toISOString()
    };

    const blueprint = {
      id: "bp-single-long",
      channelId: "ch-1",
      name: "30dk Single Mode Blueprint",
      kind: "video",
      targetDurationSec: 1800,
      splitMode: "single",
      structure: [
        { id: "b-cold", type: "cold_open", label: "Cold Open", durationSec: 30, notes: "En komik an" },
        { id: "b-intro", type: "intro", label: "Intro", durationSec: 6, notes: "Kanal intro", assetPath: introFile },
        { id: "b-ch", type: "chapter", label: "Ana Bölüm", durationSec: 1764, notes: "25-30 dk highlight" }
      ],
      rulesText: "25-30 dk",
      audioSfxNotes: "",
      isDefault: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const media = [{
      id: "m-3h",
      projectId: "p-1",
      filename: "stream.mp4",
      originalName: "stream.mp4",
      filePath: join(dir, "stream.mp4"),
      mimeType: "video/mp4",
      bytes: 1024 * 1024,
      durationSec: threeHours,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
      hasThumbnail: false,
      role: "raw",
      parentMediaId: null,
      blueprintId: null,
      createdAt: new Date().toISOString()
    }];

    const segments = buildSegmentsFromMedia(
      media,
      3,
      "long",
      "balanced",
      "tr",
      null,
      blueprint,
      media[0].id,
      analysis
    );

    assert.ok(segments.length >= 60, `expected many combined highlights, got ${segments.length}`);
    assert.ok(segments.length <= 96, `expected <= 96 segments, got ${segments.length}`);

    const montage = buildSegmentsFromMedia(media, 3, "long", "balanced", "tr", null,
      { ...blueprint, rulesText: "Önizlemede 2-3 farklı sahne kullan." }, media[0].id, analysis);
    assert.equal(montage[3].assetPath, introFile);
    for (const shot of montage.slice(0, 3)) {
      assert.ok(analysis.moments.some(m => m.peakSec >= shot.startSec && m.peakSec < shot.endSec));
    }
    assert.equal(new Set(montage.slice(0, 3).map(seg => seg.startSec)).size, 3);
    assert.equal(montage.slice(0, 3).reduce((sum, seg) => sum + seg.endSec - seg.startSec, 0), 30);

    // Exact blueprint ordering: cold_open -> intro asset -> chronological highlights
    assert.equal(segments[0].label, "Cold Open");
    assert.equal(segments[0].assetPath, null);
    assert.ok(segments[0].endSec - segments[0].startSec <= 30);

    assert.equal(segments[1].label, "Intro");
    assert.equal(segments[1].assetPath, introFile);
    assert.equal(segments[1].startSec, 0);
    assert.equal(segments[1].endSec, 6);

    const bodySegments = segments.slice(2);
    assert.ok(bodySegments.length >= 58);
    assert.ok(bodySegments.every(s => !s.assetPath && (s.endSec - s.startSec) <= 120));

    // Strictly sequential orderIndex and chronological non-overlapping body segments
    for (let i = 0; i < segments.length; i += 1) {
      assert.equal(segments[i].orderIndex, i);
    }
    for (let i = 1; i < bodySegments.length; i += 1) {
      assert.ok(
        bodySegments[i].startSec >= bodySegments[i - 1].endSec,
        `expected chronological non-overlapping highlights at index ${i}`
      );
    }

    // All 8 acts covered in body
    const coveredActs = new Set(bodySegments.map(s => Math.floor(((s.startSec + s.endSec) / 2) / 1350)));
    assert.equal(coveredActs.size, 8, `expected all 8 acts covered, got ${[...coveredActs].join(",")}`);

    // Total duration reaches 25-30 minutes
    const totalSec = segments.reduce((sum, s) => sum + (s.endSec - s.startSec), 0);
    assert.ok(totalSec >= 1500 && totalSec <= 1800, `expected 1500..1800s total, got ${totalSec}s`);

    // AI override guard rejects degenerate CLI outputs and accepts valid long-form plans
    assert.equal(
      shouldRejectLongFormCliSegments(
        [
          { startSec: 100, endSec: 130, assetPath: null },
          { startSec: 500, endSec: 2264, assetPath: null }
        ],
        blueprint,
        analysis
      ),
      true
    );
    assert.equal(
      shouldRejectLongFormCliSegments(
        [
          { startSec: 100, endSec: 124, assetPath: null },
          { startSec: 500, endSec: 524, assetPath: null }
        ],
        blueprint,
        analysis
      ),
      true
    );
    assert.equal(
      shouldRejectLongFormCliSegments(
        segments.map(s => ({ startSec: s.startSec, endSec: s.endSec, assetPath: s.assetPath ?? null })),
        blueprint,
        analysis
      ),
      false
    );
  });

  it("renders >16 segments mixed with an external intro asset via chunked concat without temp leaks", async (t) => {
    const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status === 0;
    if (!hasFfmpeg) {
      t.skip("ffmpeg not available in PATH");
      return;
    }

    const { dir, origin, token } = await boot();
    const mainVideo = join(dir, "main-long.mp4");
    const introVideo = join(dir, "intro-short.mp4");

    const genMain = spawnSync("ffmpeg", [
      "-y",
      "-f", "lavfi", "-i", "testsrc=size=320x180:rate=25:duration=20",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=20:sample_rate=48000",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-shortest", mainVideo
    ], { windowsHide: true });
    assert.equal(genMain.status, 0);

    const genIntro = spawnSync("ffmpeg", [
      "-y",
      "-f", "lavfi", "-i", "color=c=red:s=320x180:rate=25:d=1",
      "-f", "lavfi", "-i", "sine=frequency=660:duration=1:sample_rate=48000",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-shortest", introVideo
    ], { windowsHide: true });
    assert.equal(genIntro.status, 0);

    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Chunked Render Test",
      format: "long"
    })).json();
    const imp = await (await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [mainVideo],
      mode: "copy"
    })).json();
    const mediaId = imp.media[0].id;

    // Build 1 cold_open + 1 external intro + 17 main highlights = 19 segments (>16 triggers chunked path)
    const segs = [
      { id: "seg-cold", mediaId, label: "Cold Open", startSec: 0, endSec: 0.8, aspectRatio: "16:9", hookScore: 95, included: true, orderIndex: 0 },
      { id: "seg-intro", mediaId, assetPath: introVideo, label: "Intro", startSec: 0, endSec: 0.8, aspectRatio: "16:9", hookScore: 88, included: true, orderIndex: 1 }
    ];
    for (let i = 0; i < 17; i += 1) {
      segs.push({
        id: `seg-h-${i}`,
        mediaId,
        label: `Highlight #${i + 1}`,
        startSec: 1 + i,
        endSec: 1.6 + i,
        aspectRatio: "16:9",
        hookScore: 80,
        included: true,
        orderIndex: i + 2
      });
    }

    const patchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, { segments: segs });
    assert.equal(patchRes.status, 200);

    const renderRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/render`, {
      segmentIds: segs.map(s => s.id),
      aspectRatio: "16:9",
      label: "Chunked Long Export"
    });
    assert.equal(renderRes.status, 202);
    const renderJob = await renderRes.json();

    let doneRender = null;
    for (let i = 0; i < 900; i += 1) {
      const { jobs } = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`)).json();
      const found = jobs.find(j => j.id === renderJob.id);
      if (found && (found.status === "completed" || found.status === "failed")) {
        doneRender = found;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    assert.equal(doneRender?.status, "completed", `chunked render failed: ${doneRender?.error ?? "timeout"}`);

    const finalProj = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    const readyExport = finalProj.exports.find(e => e.status === "ready");
    assert.ok(readyExport);
    assert.ok(readyExport.bytes > 1000);
  });

  it("allows >300 KB youtubePackage PATCH and preserves thumbnails on lean PATCH", async () => {
    const { origin, token } = await boot();
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Large Package Test",
      format: "shorts"
    })).json();

    const largeThumbDataUrl = `data:image/png;base64,${"A".repeat(400_000)}`;
    const thumbOption = {
      id: "thumb-large-1",
      label: "Large Option",
      style: "custom",
      dataUrl: largeThumbDataUrl
    };

    const bigPatchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      youtubePackage: {
        title: "Large Thumb Title",
        description: "desc",
        tags: ["test"],
        isShorts: true,
        privacyStatus: "private",
        publishAt: null,
        categoryId: "22",
        thumbnailDataUrl: largeThumbDataUrl,
        thumbnailOptions: [thumbOption]
      }
    });
    assert.equal(bigPatchRes.status, 200);
    const afterBig = await bigPatchRes.json();
    assert.equal(afterBig.youtubePackage.thumbnailDataUrl, largeThumbDataUrl);
    assert.equal(afterBig.youtubePackage.thumbnailOptions.length, 1);
    assert.equal(afterBig.youtubePackage.thumbnailOptions[0].id, "thumb-large-1");

    // Lean PATCH omitting thumbnailOptions & thumbnailDataUrl must preserve existing thumbnails
    const leanPatchRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      youtubePackage: {
        title: "Updated Title Only",
        description: "updated desc",
        tags: ["test", "lean"],
        isShorts: true,
        privacyStatus: "unlisted",
        publishAt: null,
        categoryId: "22"
      }
    });
    assert.equal(leanPatchRes.status, 200);
    const afterLean = await leanPatchRes.json();
    assert.equal(afterLean.youtubePackage.title, "Updated Title Only");
    assert.equal(afterLean.youtubePackage.privacyStatus, "unlisted");
    assert.equal(afterLean.youtubePackage.thumbnailDataUrl, largeThumbDataUrl);
    assert.equal(afterLean.youtubePackage.thumbnailOptions.length, 1);
    assert.equal(afterLean.youtubePackage.thumbnailOptions[0].id, "thumb-large-1");
  });

  it("deletes matching export and managed mp4 when deleting produced media", async () => {
    const { dir, origin, token } = await boot();
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Delete Produced Media Test",
      format: "long"
    })).json();

    const dbPath = join(dir, "v2-studio.sqlite");
    const store = new V2Store(dbPath, join(dir, "workspace"));
    const workspace = new WorkspaceManager(store);
    try {
      const dirs = await workspace.ensureProjectDirs(project.id);
      const exportFile = join(dirs.exports, "produced-video.mp4");
      await writeFile(exportFile, Buffer.from("PRODUCED_VIDEO_BYTES"));

      const produced = store.addMedia({
        id: "media-produced-1",
        projectId: project.id,
        filename: "produced-video.mp4",
        originalName: "produced-video.mp4",
        filePath: exportFile,
        mimeType: "video/mp4",
        bytes: 20,
        durationSec: 12,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        role: "produced"
      });

      const exp = store.addExport({
        id: "exp-produced-1",
        projectId: project.id,
        label: "Produced Export",
        filePath: exportFile,
        aspectRatio: "16:9",
        bytes: 20,
        durationSec: 12,
        segmentIds: [],
        status: "ready",
        error: null
      });

      assert.equal(store.listExports(project.id)[0].fileExists, true);

      const delRes = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/media/${produced.id}`);
      assert.equal(delRes.status, 200);
      const body = await delRes.json();
      assert.equal(body.ok, true);
      assert.equal(body.deletedMediaId, produced.id);
      assert.deepEqual(body.deletedExportIds, [exp.id]);
      assert.deepEqual(body.fileErrors, []);

      assert.equal(store.listExports(project.id).length, 0);
      await assert.rejects(() => readFile(exportFile));
    } finally {
      store.close();
    }
  });

  it("deletes export, matching produced media, and managed file via DELETE /exports/:id, and guards unmanaged files", async () => {
    const { dir, origin, token } = await boot();
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Delete Export Endpoint Test",
      format: "long"
    })).json();

    const dbPath = join(dir, "v2-studio.sqlite");
    const store = new V2Store(dbPath, join(dir, "workspace"));
    const workspace = new WorkspaceManager(store);
    try {
      const dirs = await workspace.ensureProjectDirs(project.id);
      const managedFile = join(dirs.exports, "export-to-delete.mp4");
      const unmanagedFile = join(dir, "external-keep.mp4");
      await writeFile(managedFile, Buffer.from("MANAGED_EXPORT_BYTES"));
      await writeFile(unmanagedFile, Buffer.from("KEEP_ME"));

      assert.equal(workspace.isManagedProjectFile(project.id, managedFile), true);
      assert.equal(workspace.isManagedProjectFile(project.id, unmanagedFile), false);

      const skipRes = await workspace.removeMediaFile(unmanagedFile, { projectId: project.id });
      assert.equal(skipRes.deleted, false);
      assert.equal(skipRes.skippedUnmanaged, true);
      assert.equal((await readFile(unmanagedFile)).toString(), "KEEP_ME");

      const produced = store.addMedia({
        id: "media-produced-exp",
        projectId: project.id,
        filename: "export-to-delete.mp4",
        originalName: "export-to-delete.mp4",
        filePath: managedFile,
        mimeType: "video/mp4",
        bytes: 20,
        durationSec: 15,
        width: 1920,
        height: 1080,
        fps: 30,
        hasAudio: true,
        role: "produced"
      });

      const exp = store.addExport({
        id: "exp-delete-1",
        projectId: project.id,
        label: "Export 1",
        filePath: managedFile,
        aspectRatio: "16:9",
        bytes: 20,
        durationSec: 15,
        segmentIds: [],
        status: "ready",
        error: null
      });

      const delRes = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/exports/${exp.id}`);
      assert.equal(delRes.status, 200);
      const body = await delRes.json();
      assert.equal(body.ok, true);
      assert.equal(body.deletedExportId, exp.id);
      assert.ok(body.deletedMediaIds.includes(produced.id));
      assert.deepEqual(body.fileErrors, []);

      assert.equal(store.listExports(project.id).length, 0);
      assert.equal(store.getMedia(project.id, produced.id), null);
      await assert.rejects(() => readFile(managedFile));

      const missingDel = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/exports/nonexistent`);
      assert.equal(missingDel.status, 404);
    } finally {
      store.close();
    }
  });

  it("reports fileExists: false in listExports when export file is missing from disk", async () => {
    const { dir, origin, token } = await boot();
    const project = await (await request(origin, token, "POST", "/api/v2/projects", {
      title: "Missing Export File Test",
      format: "shorts"
    })).json();

    const dbPath = join(dir, "v2-studio.sqlite");
    const store = new V2Store(dbPath, join(dir, "workspace"));
    try {
      const missingPath = join(dir, "workspace", "projects", project.id, "exports", "gone.mp4");
      store.addExport({
        id: "exp-missing-1",
        projectId: project.id,
        label: "Gone Export",
        filePath: missingPath,
        aspectRatio: "9:16",
        bytes: 123,
        durationSec: 10,
        segmentIds: [],
        status: "ready",
        error: null
      });
      const exportsList = store.listExports(project.id);
      assert.equal(exportsList.length, 1);
      assert.equal(exportsList[0].fileExists, false);
    } finally {
      store.close();
    }
  });

  it("saves per-channel uploadDefaults, inherits them on new projects, preserves them on upsertChannel, and exposes them in /youtube/hub", async () => {
    const { dir, origin, token } = await boot();

    const chRes = await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "Oynexa",
      handle: "@oynexa"
    });
    assert.equal(chRes.status, 201);
    const channel = await chRes.json();

    const missingDefaultsRes = await request(origin, token, "PATCH", "/api/v2/youtube/channels/missing-channel-id/defaults", {
      categoryId: "20"
    });
    assert.equal(missingDefaultsRes.status, 404);

    const defaultsPayload = {
      categoryId: "20",
      defaultLanguage: "tr",
      privacyStatus: "unlisted",
      madeForKids: false,
      containsSyntheticMedia: true,
      defaultTags: ["Oynexa", "PlateUp"],
      defaultPlaylistIds: ["pl_1"]
    };

    const patchRes = await request(origin, token, "PATCH", `/api/v2/youtube/channels/${channel.id}/defaults`, defaultsPayload);
    assert.equal(patchRes.status, 200);
    const updatedChannel = await patchRes.json();
    assert.equal("vaultRef" in updatedChannel, false);
    assert.deepEqual(updatedChannel.uploadDefaults, defaultsPayload);

    // GET /api/v2/youtube/hub returns uploadDefaults on the channel
    const hubRes = await request(origin, token, "GET", "/api/v2/youtube/hub");
    assert.equal(hubRes.status, 200);
    const hub = await hubRes.json();
    const hubChannel = hub.channels.find(c => c.id === channel.id);
    assert.ok(hubChannel);
    assert.deepEqual(hubChannel.uploadDefaults, defaultsPayload);

    // Creating a NEW project under that channel inherits all saved uploadDefaults
    const projRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "PlateUp Episode 1",
      format: "long",
      channelId: channel.id
    });
    assert.equal(projRes.status, 201);
    const proj = await projRes.json();
    assert.equal(proj.youtubePackage.categoryId, "20");
    assert.equal(proj.youtubePackage.defaultLanguage, "tr");
    assert.equal(proj.youtubePackage.privacyStatus, "unlisted");
    assert.equal(proj.youtubePackage.madeForKids, false);
    assert.equal(proj.youtubePackage.containsSyntheticMedia, true);
    assert.deepEqual(proj.youtubePackage.tags, ["Oynexa", "PlateUp"]);
    assert.deepEqual(proj.youtubePackage.playlistIds, ["pl_1"]);

    // upsertChannel (without uploadDefaults) preserves existing uploadDefaults
    const dbPath = join(dir, "v2-studio.sqlite");
    const store = new V2Store(dbPath, join(dir, "workspace"));
    try {
      const refreshed = store.upsertChannel({
        id: channel.id,
        title: "Oynexa Refreshed",
        handle: "@oynexa",
        avatarUrl: null,
        subscriberCount: 4200,
        videoCount: 50,
        status: "connected",
        permissions: updatedChannel.permissions,
        vaultRef: null,
        lastCheckedAt: new Date().toISOString(),
        tokenExpiresAt: null
      });
      assert.equal(refreshed.title, "Oynexa Refreshed");
      assert.deepEqual(refreshed.uploadDefaults, defaultsPayload);
    } finally {
      store.close();
    }
  });

  it("Shorts Studio 2.0: multi-generate, patch, AI revise, batch render 9:16 MP4s, delete lifecycle, and Blueprint AI tune", {
    skip: spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status !== 0
  }, async () => {
    const { dir, origin, token } = await boot();

    // Create channel & blueprint for AI tune
    const chRes = await request(origin, token, "POST", "/api/v2/youtube/channels/local", {
      title: "ShortsLab",
      handle: "@shortslab"
    });
    assert.equal(chRes.status, 201);
    const channel = await chRes.json();

    const bpRes = await request(origin, token, "POST", `/api/v2/youtube/channels/${channel.id}/blueprints`, {
      name: "Viral Shorts Base",
      kind: "short",
      targetDurationSec: 30,
      splitMode: "single",
      structure: [{ id: "b1", type: "chapter", label: "Main Highlight", durationSec: 30, notes: "Fast cut" }],
      rulesText: "[Framing] smart_follow\n[Zoom Style] punch\n[SFX] subtle",
      audioSfxNotes: "Light whoosh on opener.",
      isDefault: true
    });
    assert.equal(bpRes.status, 201);
    const bp = await bpRes.json();

    // 5) POST /api/v2/blueprints/:id/ai-tune
    const tuneRes = await request(origin, token, "POST", `/api/v2/blueprints/${bp.id}/ai-tune`, {
      instruction: "bulanık arka plan yap, crash zoom kullan, güçlü sfx ekle, 6 short üret, 45 saniye"
    });
    assert.equal(tuneRes.status, 200);
    const tunedBp = await tuneRes.json();
    assert.match(tunedBp.rulesText, /\[Framing\]\s+blur_bg/i);
    assert.match(tunedBp.rulesText, /\[Zoom Style\]\s+crash/i);
    assert.match(tunedBp.rulesText, /\[SFX\]\s+punchy/i);
    assert.match(tunedBp.rulesText, /\[Shorts Count\]\s+6/i);
    assert.equal(tunedBp.targetDurationSec, 45);
    assert.match(tunedBp.audioSfxNotes, /punchy/i);

    // Create synthetic 10s 16:9 video fixture with audio
    const fixturePath = join(dir, "fixture-long.mp4");
    const ff = spawnSync("ffmpeg", [
      "-y", "-v", "error",
      "-f", "lavfi", "-i", "testsrc=duration=10:size=640x360:rate=30",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=10",
      "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-ar", "48000", "-ac", "2",
      fixturePath
    ], { windowsHide: true });
    assert.equal(ff.status, 0);

    // Create project & import media
    const projRes = await request(origin, token, "POST", "/api/v2/projects", {
      title: "Shorts Studio Test",
      format: "long",
      channelId: channel.id
    });
    assert.equal(projRes.status, 201);
    const project = await projRes.json();

    const impRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/media/import-paths`, {
      paths: [fixturePath]
    });
    assert.equal(impRes.status, 201);
    const imported = await impRes.json();
    const sourceMedia = imported.media[0];
    assert.ok(sourceMedia);

    // Add an existing long-form segment and ensure shorts/generate does NOT wipe it
    const segRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}`, {
      segments: [{
        mediaId: sourceMedia.id,
        label: "Long Cut 1",
        startSec: 0,
        endSec: 8,
        orderIndex: 0,
        hookScore: 0.9,
        included: true,
        aspectRatio: "16:9"
      }]
    });
    assert.equal(segRes.status, 200);

    const waitForJob = async (jobId) => {
      for (let i = 0; i < 120; i++) {
        const res = await request(origin, token, "GET", `/api/v2/projects/${project.id}/jobs`);
        const data = await res.json();
        const found = data.jobs.find(j => j.id === jobId);
        if (found && (found.status === "completed" || found.status === "failed" || found.status === "cancelled")) {
          return found;
        }
        await new Promise(r => setTimeout(r, 150));
      }
      throw new Error(`Job ${jobId} timed out`);
    };

    // 1) POST /api/v2/projects/:id/shorts/generate
    const genRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/generate`, {
      count: 4,
      sourceMediaId: sourceMedia.id,
      blueprintId: tunedBp.id,
      framingMode: "blur_bg",
      zoomStyle: "crash",
      sfx: "punchy"
    });
    assert.equal(genRes.status, 202);
    const genJob = await waitForJob((await genRes.json()).id);
    assert.equal(genJob.status, "completed", `shorts generate failed: ${genJob.error}`);

    const listRes = await request(origin, token, "GET", `/api/v2/projects/${project.id}/shorts`);
    assert.equal(listRes.status, 200);
    const { shorts } = await listRes.json();
    assert.ok(shorts.length >= 2, `expected >= 2 drafts, got ${shorts.length}`);
    assert.equal(shorts[0].framingMode, "blur_bg");
    assert.equal(shorts[0].zoomStyle, "crash");
    assert.equal(shorts[0].sfx, "punchy");

    // Existing long-form segment MUST remain untouched
    const projAfterGen = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(projAfterGen.segments.length, 1);
    assert.equal(projAfterGen.segments[0].label, "Long Cut 1");
    assert.equal(projAfterGen.shorts.length, shorts.length);

    // 2) PATCH & POST /revise
    const targetShort = shorts[0];
    const patchShortRes = await request(origin, token, "PATCH", `/api/v2/projects/${project.id}/shorts/${targetShort.id}`, {
      framingMode: "center_crop",
      zoomStyle: "smooth_hold",
      zoomStrength: 1.25,
      zoomFocusX: 0.35,
      zoomFocusY: 0.45,
      sfx: "subtle",
      startSec: 0,
      endSec: 2.5
    });
    assert.equal(patchShortRes.status, 200);
    const patchedShort = await patchShortRes.json();
    assert.equal(patchedShort.framingMode, "center_crop");
    assert.equal(patchedShort.zoomStyle, "smooth_hold");
    assert.equal(patchedShort.zoomStrength, 1.25);
    assert.equal(patchedShort.zoomFocusX, 0.35);
    assert.equal(patchedShort.zoomFocusY, 0.45);
    assert.equal(patchedShort.sfx, "subtle");
    assert.equal(patchedShort.endSec, 2.5);

    const reviseRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${targetShort.id}/revise`, {
      instruction: "bulanık arka plan yap, zoom'u crash yap, güçlü sfx ekle"
    });
    assert.equal(reviseRes.status, 200);
    const revisedShort = await reviseRes.json();
    assert.equal(revisedShort.framingMode, "blur_bg");
    assert.equal(revisedShort.zoomStyle, "crash");
    assert.equal(revisedShort.sfx, "punchy");

    // 3) POST /api/v2/projects/:id/shorts/batch-render for 2 selected Shorts
    const secondShort = shorts[1];
    await request(origin, token, "PATCH", `/api/v2/projects/${project.id}/shorts/${secondShort.id}`, {
      startSec: 2,
      endSec: 4.5,
      framingMode: "center_crop",
      zoomStyle: "punch",
      sfx: "off"
    });

    const batchRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/batch-render`, {
      shortIds: [targetShort.id, secondShort.id]
    });
    assert.equal(batchRes.status, 202);
    const { jobs: renderJobs } = await batchRes.json();
    assert.equal(renderJobs.length, 2);

    for (const rj of renderJobs) {
      const done = await waitForJob(rj.id);
      assert.equal(done.status, "completed", `batch short render failed: ${done.error}`);
    }

    const projAfterRender = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    const shortExports = projAfterRender.exports.filter(e => e.aspectRatio === "9:16" && e.status === "ready");
    assert.equal(shortExports.length, 2);
    const shortMedia = projAfterRender.media.filter(m => m.role === "short");
    assert.equal(shortMedia.length, 2);

    const readyShort1 = projAfterRender.shorts.find(s => s.id === targetShort.id);
    const readyShort2 = projAfterRender.shorts.find(s => s.id === secondShort.id);
    assert.equal(readyShort1.status, "ready");
    assert.ok(readyShort1.exportId && readyShort1.mediaId);
    assert.equal(readyShort2.status, "ready");
    assert.ok(readyShort2.exportId && readyShort2.mediaId);

    const deletedExportPath = projAfterRender.exports.find(e => e.id === readyShort1.exportId).filePath;
    const { existsSync } = await import("node:fs");
    assert.equal(existsSync(deletedExportPath), true);

    // 4) DELETE /api/v2/projects/:id/shorts/:shortId removes draft, export, and file on disk
    const delRes = await request(origin, token, "DELETE", `/api/v2/projects/${project.id}/shorts/${targetShort.id}`);
    assert.equal(delRes.status, 200);
    assert.equal(existsSync(deletedExportPath), false);

    const projAfterDel = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    assert.equal(projAfterDel.shorts.some(s => s.id === targetShort.id), false);
    assert.equal(projAfterDel.exports.some(e => e.id === readyShort1.exportId), false);
    assert.equal(projAfterDel.media.some(m => m.id === readyShort1.mediaId), false);

    // 5) v1.1.6 Shorts Studio 2.1: roomy_crop lock, preset, trackingTarget, POST /track, NLP revise & graceful missing-Whisper render
    const gen2Res = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/generate`, {
      count: 2,
      sourceMediaId: sourceMedia.id,
      shortsPreset: "komedi",
      framingMode: "roomy_crop",
      zoomStyle: "punch",
      sfx: "punchy",
      captions: "important",
      animatedCaptions: true,
      showHookBanner: true,
      trackingTarget: "pembe aşçı",
      replaceExisting: true
    });
    assert.equal(gen2Res.status, 202);
    const gen2Job = await waitForJob((await gen2Res.json()).id);
    assert.equal(gen2Job.status, "completed", `v1.1.6 shorts generate failed: ${gen2Job.error}`);

    const list2 = (await (await request(origin, token, "GET", `/api/v2/projects/${project.id}/shorts`)).json()).shorts;
    assert.ok(list2.length >= 1);
    const s2 = list2[0];
    assert.equal(s2.framingMode, "roomy_crop");
    assert.equal(s2.trackingTarget, "pembe aşçı");
    assert.equal(s2.showHookBanner, true);
    assert.equal(s2.animatedCaptions, true);
    assert.ok(Array.isArray(s2.trackWaypoints) && s2.trackWaypoints.length > 0);

    // Dedicated AI/motion character tracking endpoint
    const trackRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${s2.id}/track`, {
      target: "kırmızı karakter"
    });
    assert.equal(trackRes.status, 200);
    const tracked = await trackRes.json();
    assert.equal(tracked.trackingTarget, "kırmızı karakter");
    assert.ok(Array.isArray(tracked.trackWaypoints) && tracked.trackWaypoints.length > 0);

    // Natural-language revise with roomy_crop + character tracking + hook toggle
    const rev2Res = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${s2.id}/revise`, {
      instruction: "yanlardan kırp tam ekran olmasın, mavi aşçıyı takip et, kanca kapat"
    });
    assert.equal(rev2Res.status, 200);
    const rev2 = await rev2Res.json();
    assert.equal(rev2.framingMode, "roomy_crop");
    assert.equal(rev2.showHookBanner, false);
    assert.ok((rev2.trackingTarget || "").toLowerCase().includes("mavi"));
    assert.ok(Array.isArray(rev2.trackWaypoints) && rev2.trackWaypoints.length > 0);

    // Re-enable hook banner and render roomy_crop with captions="important" even without Whisper installed
    await request(origin, token, "PATCH", `/api/v2/projects/${project.id}/shorts/${s2.id}`, {
      startSec: 0,
      endSec: 2.5,
      hookText: "YİNE YETİŞMİYOR!",
      showHookBanner: true,
      captions: "important",
      animatedCaptions: true
    });
    const br2Res = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/batch-render`, {
      shortIds: [s2.id]
    });
    assert.equal(br2Res.status, 202);
    const { jobs: br2Jobs } = await br2Res.json();
    const br2Done = await waitForJob(br2Jobs[0].id);
    assert.equal(br2Done.status, "completed", `roomy_crop render failed without whisper: ${br2Done.error}`);

    const projFinal = await (await request(origin, token, "GET", `/api/v2/projects/${project.id}`)).json();
    const readyRoomy = projFinal.shorts.find(s => s.id === s2.id);
    assert.equal(readyRoomy.status, "ready");
    assert.ok(readyRoomy.exportId);
    const roomyExp = projFinal.exports.find(e => e.id === readyRoomy.exportId);
    assert.equal(existsSync(roomyExp.filePath), true);

    // 6) v1.1.6 Creative Suite: 5s Fast Preview, Transcribe Words, Freeze-Frame, Caption Theme, HUD PiP, Story Clips & Heatmap From-Moment
    const revCreative = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${s2.id}/revise`, {
      instruction: "altyazıyı aşağı al, neon tema yap, zirvede dondur, minimap aç"
    });
    assert.equal(revCreative.status, 200);
    const revCreativeBody = await revCreative.json();
    assert.equal(revCreativeBody.captionY, 0.78);
    assert.equal(revCreativeBody.captionTheme, "neon_cyber");
    assert.equal(revCreativeBody.freezeEffect, "bw_boom");
    assert.equal(revCreativeBody.hudPip?.enabled, true);

    const transcribeRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${s2.id}/transcribe`, {});
    assert.equal(transcribeRes.status, 200);
    const transcribed = await transcribeRes.json();
    assert.ok(Array.isArray(transcribed.captionWords) && transcribed.captionWords.length > 0);

    const previewRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/${s2.id}/preview`, {});
    assert.equal(previewRes.status, 200);
    const previewBody = await previewRes.json();
    assert.ok(previewBody.previewUrl.includes("/preview"));
    assert.ok(previewBody.durationSec > 0);

    const previewStream = await fetch(`${origin}${previewBody.previewUrl}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(previewStream.status, 200);
    const previewBytes = await previewStream.arrayBuffer();
    assert.ok(previewBytes.byteLength > 1000, "5s preview MP4 should be non-empty");

    const fromMomentRes = await request(origin, token, "POST", `/api/v2/projects/${project.id}/shorts/from-moment`, {
      sourceMediaId: sourceMedia.id,
      startSec: 0.5,
      endSec: 4.0,
      peakSec: 2.0,
      hookText: "EFSANE AN!",
      kind: "comedy",
      score: 92
    });
    assert.equal(fromMomentRes.status, 201);
    const fromMoment = await fromMomentRes.json();
    assert.equal(fromMoment.framingMode, "roomy_crop");
    assert.equal(fromMoment.captionY, 0.76);
    assert.equal(fromMoment.captionTheme, "viral_yellow");
  });
});
