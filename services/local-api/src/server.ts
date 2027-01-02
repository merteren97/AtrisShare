import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { createReadStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { z, ZodError } from "zod";
import {
  APP_VERSION, contextSchema, createLocalAccountSchema, createMemorySchema, createProjectSchema,
  deleteMemorySchema, idSchema, updateMemorySchema, type VaultStatus, type WorkspaceContext
} from "../../../packages/domain/src/workspace.js";
import { resolveDataDirectory, WorkspaceError } from "../../../packages/storage/src/config.js";
import { WorkspaceStore } from "../../../packages/storage/src/store.js";
import { createCredentialVault, type CredentialVault } from "../../../packages/storage/src/vault.js";
import { startYouTubeSchema, youtubeAccountSchema } from "../../../packages/domain/src/youtube.js";
import { YouTubeService, type YouTubeOptions } from "./youtube.js";
import { StudioService, type StudioOptions } from "./studio.js";
import { publicationInputSchema, studioContextSchema } from "../../../packages/domain/src/studio.js";
import { editSchema } from "../../../packages/domain/src/media.js";
import { aiRequestSchema, aiScopeSchema } from "../../../packages/domain/src/ai.js";
import { AiService, type AiOptions } from "./ai.js";
import { TranscriptionService, type TranscriptionOptions } from "./transcription.js";
import { googleDesktopClientSchema } from "./youtube-provider.js";
import { ClipService, type ClipOptions } from "./clips.js";
import { clipCorrectionSchema, clipRequestSchema } from "../../../packages/domain/src/clips.js";
import { SocialService, type SocialOptions } from "./social.js";
import { socialRoute } from "./social-routes.js";
import { SocialTextService, type SocialTextOptions } from "./social-text.js";
import { Scheduler } from "./scheduler.js";
import { createScheduleSchema, scheduleActionSchema, updateScheduleSchema } from "../../../packages/domain/src/scheduling.js";
import twitterText from "twitter-text";
import { MediaTools, mediaToolsSchema } from "./media-tools.js";
import { TranscriptionEngine } from "../../../packages/media-engine/src/transcription.js";
import { ManagedMediaTools } from "./managed-media-tools.js";
import { OpenCodeBridge } from "../../../packages/ai-bridge/src/opencode.js";
import { aiConnectionRoute } from "./ai-connection-routes.js";
import { projectRoute } from "./project-routes.js";
import { SequenceService } from "./sequence.js";
import { sequenceRoute } from "./sequence-routes.js";
import { SequenceMcp, sequenceGrantSchema } from "./sequence-mcp.js";
import { resolveDefaultWorkspaceRoot, V2Store } from "./v2/store.js";
import { WorkspaceManager } from "./v2/workspace.js";
import { AiEngine } from "./v2/ai-engine.js";
import { YouTubeHubService } from "./v2/youtube-hub.js";
import { handleV2Route } from "./v2/routes.js";

export interface ApiOptions {
  dataDirectory?: string;
  token?: string;
  port?: number;
  allowedOrigins?: string[];
  /** Only used by tests that intentionally exercise unavailable vault behavior. */
  vaultStatus?: VaultStatus;
  /** Internal integration-test dependencies, not HTTP/runtime configuration. */
  credentialVault?: CredentialVault;
  youtube?: YouTubeOptions;
  studio?: StudioOptions;
  ai?: AiOptions;
  sequenceBridge?: ConstructorParameters<typeof SequenceService>[2];
  transcription?: TranscriptionOptions;
  clips?: ClipOptions;
  social?: Omit<SocialOptions, "mediaPath">;
  socialText?: SocialTextOptions;
  /** Product entry points enable background provisioning; embedded/test APIs stay offline. */
  managedMediaTools?: boolean;
  /** Product launch warms model discovery without blocking runtime readiness. */
  refreshAiModels?: boolean;
}
export const NATIVE_ORIGINS = ["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost"];
const MAX_BODY = 32 * 1024;
async function body(request: IncomingMessage, limit = MAX_BODY): Promise<unknown> {
  const contentType = request.headers["content-type"]?.split(";")[0]?.trim();
  if (contentType !== "application/json") throw new WorkspaceError(415, "json_required");
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    request.on("data", (chunk: Buffer) => {
      length += chunk.length;
      if (length > limit) { chunks.length = 0; reject(new WorkspaceError(413, "body_too_large")); }
      else chunks.push(chunk);
    });
    request.on("end", () => {
      if (length > limit) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown); }
      catch { reject(new WorkspaceError(400, "invalid_json")); }
    });
    request.on("error", () => reject(new WorkspaceError(400, "invalid_request")));
    request.on("aborted", () => reject(new WorkspaceError(400, "invalid_request")));
  });
}
function queryContext(url: URL): WorkspaceContext {
  if (!url.searchParams.has("accountId") || !url.searchParams.has("projectId")) throw new WorkspaceError(400, "context_required");
  return contextSchema.parse({ accountId: url.searchParams.get("accountId"), projectId: url.searchParams.get("projectId") || null });
}

export async function startApi(options: ApiOptions = {}) {
  const directory = resolveDataDirectory(options.dataDirectory);
  const token = options.token ?? randomBytes(32).toString("hex");
  if (token.length < 32) throw new Error("Runtime token is too short");
  const expected = createHash("sha256").update(`Bearer ${token}`).digest();
  const allowedOrigins = new Set(options.allowedOrigins ?? NATIVE_ORIGINS);
  const credentialVault: CredentialVault = options.credentialVault ?? (options.vaultStatus ? {
    status: options.vaultStatus,
    async get() { throw new Error("Vault unavailable"); }, async set() { throw new Error("Vault unavailable"); }, async delete() { throw new Error("Vault unavailable"); }
  } : await createCredentialVault(directory));
  const vault = credentialVault.status;
  const store = new WorkspaceStore(join(directory, "atris-share.sqlite"));
  const youtube = new YouTubeService(store, credentialVault, options.youtube);
  await youtube.loadLocalClient();
  const mediaTools = new MediaTools(directory);
  const savedToolPaths = await mediaTools.load();
  const managedTools = options.managedMediaTools ? new ManagedMediaTools(directory) : undefined;
  const toolPaths = managedTools ? await managedTools.initialize(savedToolPaths) : savedToolPaths;
  const studio = new StudioService(store, youtube, credentialVault, directory, { ...options.studio, engine: { ...toolPaths, ...options.studio?.engine } });
  const transcription = new TranscriptionService(store, studio, options.transcription ?? { engine: new TranscriptionEngine(toolPaths) });
  const aiBridge = new OpenCodeBridge({ catalogDirectory: join(directory, "ai", "opencode") });
  const ai = new AiService(store, studio, { bridge: aiBridge, preferenceDirectory: join(directory,"ai","preferences"), ...options.ai, transcription });
  const sequence = new SequenceService(store, studio, options.sequenceBridge ?? aiBridge,(context,model)=>ai.rememberSuccessfulModel(context,model));
  const sequenceMcp = new SequenceMcp(store,sequence);
  const clips = new ClipService(store, studio, transcription, { bridge: aiBridge, ...options.clips });
  const social = new SocialService(store.social, credentialVault, { validateXText: text => twitterText.parseTweet(text).valid,
    xTextMetrics: text => { const r = twitterText.parseTweet(text); return { weightedLength: r.weightedLength, valid: r.valid }; }, ...options.social, mediaPath: id => studio.engine.path(id) });
  const socialText = new SocialTextService(store, { bridge: aiBridge, ...options.socialText });
  const scheduler = new Scheduler(store, (kind, id, context, destinationId) => {
    if (kind === "youtube") studio.reconcile(id, context);
    else social.reconcile(id, { accountId: context.accountId, projectId: context.projectId!, destinationId });
  });
  const v2Store = new V2Store(join(directory, "v2-studio.sqlite"), resolveDefaultWorkspaceRoot(directory, Boolean(options.dataDirectory)));
  const v2Workspace = new WorkspaceManager(v2Store, toolPaths);
  const v2AiEngine = new AiEngine(v2Store, v2Workspace);
  const v2YouTubeHub = new YouTubeHubService(v2Store, credentialVault);
  let origin = "";
  let closePromise: Promise<void> | undefined;
  const send = (response: ServerResponse, status: number, payload: unknown) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(payload));
  };
  const server = createServer((request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    const handle = async () => {
      if (closePromise) throw new WorkspaceError(503, "runtime_closing");
      if (request.headers.host !== new URL(origin).host) throw new WorkspaceError(403, "host_forbidden");
      const requestOrigin = request.headers.origin;
      if (requestOrigin && !allowedOrigins.has(requestOrigin)) throw new WorkspaceError(403, "origin_forbidden");
      if (requestOrigin) {
        response.setHeader("Access-Control-Allow-Origin", requestOrigin);
        response.setHeader("Vary", "Origin");
      }
      if (request.method === "OPTIONS") {
        response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, X-File-Name");
        response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        response.writeHead(204); response.end(); return;
      }
      const url = new URL(request.url ?? "/", origin);
      // The sole unauthenticated callback uses one-use PKCE/state, not the runtime
      // bearer token. No arbitrary redirect, token response or caller text is rendered.
      if (request.method === "GET" && url.pathname === "/oauth/youtube/callback") {
        if (v2YouTubeHub.ownsOAuthState(url.searchParams.get("state"))) await v2YouTubeHub.handleCallback(url.searchParams);
        else await youtube.callback(url.searchParams, origin);
        response.writeHead(303, { Location: "/oauth/youtube/result" }); response.end(); return;
      }
      if (request.method === "GET" && url.pathname === "/oauth/youtube/result") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" });
        response.end(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AtrisShare — YouTube</title>
<style>
  *,*::before,*::after{box-sizing:border-box}
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#09090B;background-image:radial-gradient(circle at 50% 0%,rgba(225,29,72,.18),transparent 52%);color:#F4F4F5;font-family:"Segoe UI",system-ui,-apple-system,sans-serif;-webkit-font-smoothing:antialiased}
  .card{width:100%;max-width:440px;padding:36px 32px;border-radius:16px;background:rgba(24,24,29,.92);border:1px solid rgba(255,255,255,.08);box-shadow:0 24px 64px rgba(0,0,0,.65),0 0 0 1px rgba(225,29,72,.12);text-align:center}
  .badge{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;border-radius:999px;background:linear-gradient(90deg,rgba(225,29,72,.2),rgba(251,113,133,.12));border:1px solid rgba(244,63,94,.38);color:#FDA4AF;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;margin-bottom:20px}
  .dot{width:8px;height:8px;border-radius:50%;background:#E11D48;box-shadow:0 0 10px #E11D48}
  h1{margin:0 0 12px;font-size:26px;font-weight:800;letter-spacing:-.02em;color:#FFFFFF}
  .accent{display:block;width:56px;height:3px;margin:0 auto 20px;border-radius:99px;background:linear-gradient(90deg,#E11D48,#FB7185)}
  p{margin:0 0 12px;font-size:14px;line-height:1.6;color:#D4D4D8}
  p.secondary{margin-top:14px;padding-top:14px;border-top:1px solid rgba(255,255,255,.07);font-size:13px;color:#A1A1AA}
</style>
</head>
<body>
  <main class="card">
    <div class="badge"><span class="dot"></span>YouTube OAuth</div>
    <h1>AtrisShare</h1>
    <span class="accent" aria-hidden="true"></span>
    <p lang="tr">Bağlantı sonucunu görmek için AtrisShare’e dönün. Bu sekmeyi kapatabilirsiniz.</p>
    <p class="secondary" lang="en">Return to AtrisShare to see the connection result. You may close this tab.</p>
  </main>
</body>
</html>`); return;
      }
      const isV2MediaStream = request.method === "GET" && (/^\/api\/v2\/(?:sounds|overlays)\/[a-f0-9-]{36}\/stream$/.test(url.pathname) || /^\/api\/v2\/projects\/[^/]+\/(media|segments)\/[^/]+\/(stream|thumb)$/.test(url.pathname));
      if ([...url.searchParams.keys()].some(key => /token|secret|authorization/i.test(key) &&
        !(key === "pageToken" && url.pathname === "/api/youtube/catalog") &&
        !(key === "token" && isV2MediaStream))) throw new WorkspaceError(400, "credentials_in_url");
      // A short-lived MCP capability is accepted only on this dedicated surface.
      // It is never the desktop session bearer and grants no approval/vault access.
      if (url.pathname.startsWith("/api/mcp/")) {
        const auth=request.headers.authorization ?? "",mcp=sequenceMcp.owns(auth)?sequenceMcp:ai;
        if (request.method === "GET" && url.pathname === "/api/mcp/capabilities") send(response, 200, mcp.capabilities(auth));
        else if (request.method === "POST" && url.pathname === "/api/mcp/call") send(response, 200, await mcp.call(auth, await body(request,256*1024)));
        else throw new WorkspaceError(404, "not_found");
        return;
      }
      const authHeader = request.headers.authorization ?? (isV2MediaStream && url.searchParams.get("token") ? `Bearer ${url.searchParams.get("token")}` : "");
      const received = createHash("sha256").update(authHeader).digest();
      if (!timingSafeEqual(received, expected)) throw new WorkspaceError(401, "unauthorized");
      if (url.pathname.startsWith("/api/v2/")) {
        const handled = await handleV2Route(request, response, url, {
          store: v2Store,
          workspace: v2Workspace,
          aiEngine: v2AiEngine,
          youtubeHub: v2YouTubeHub,
          origin: () => origin,
          readJson: (limit) => body(request, limit),
          sendJson: (status, payload) => send(response, status, payload)
        });
        if (handled) return;
      }
      const route = `${request.method} ${url.pathname}`;
      if(route==="POST /api/sequence/grants"){send(response,201,sequenceMcp.create(sequenceGrantSchema.parse(await body(request)),origin));return;}
      if(route==="POST /api/sequence/grants/revoke"){const i=z.object({context:studioContextSchema,token:z.string()}).strict().parse(await body(request));send(response,200,sequenceMcp.revoke(i.token,i.context));return;}
      if (url.pathname === "/api/projects" || url.pathname.startsWith("/api/projects/")) {
        const result = await projectRoute(store, request.method ?? "", url, () => body(request));
        if (!result) throw new WorkspaceError(404,"not_found"); send(response,result.status,result.body); return;
      }
      if (url.pathname.startsWith("/api/ai/connection")) {
        const result = await aiConnectionRoute(ai,request.method ?? "",url,()=>body(request));
        if (!result) throw new WorkspaceError(404,"not_found"); send(response,result.status,result.body); return;
      }
      if (url.pathname === "/api/sequence" || url.pathname.startsWith("/api/sequence/")) {
        const result = await sequenceRoute(sequence,store,request.method ?? "",url,()=>body(request,256*1024));
        if (!result) throw new WorkspaceError(404,"not_found"); send(response,result.status,result.body); return;
      }
      if (url.pathname.startsWith("/api/social")) {
        const requestAbort = new AbortController();
        const abortSocial = () => { if (!response.writableEnded) requestAbort.abort(); };
        request.once("aborted", abortSocial); response.once("close", abortSocial);
        try {
          const result = await socialRoute(social, request.method ?? "", url, () => body(request, 128 * 1024), { text: socialText, signal: requestAbort.signal });
          if (!result) throw new WorkspaceError(404, "not_found");
          send(response, result.status, result.body); return;
        } finally { request.off("aborted", abortSocial); response.off("close", abortSocial); }
      }
      if (route === "GET /api/workspace") {
        const context = store.getContext();
        send(response, 200, { accounts: store.listAccounts(), context, projects: context ? store.listProjects(context.accountId) : [],
          vault, dataDirectory: directory, version: APP_VERSION });
      } else if (route === "POST /api/accounts") {
        send(response, 201, store.createAccount(createLocalAccountSchema.parse(await body(request))));
      } else if (route === "GET /api/settings/media-tools") {
        send(response, 200, { ...mediaTools.view(), tools: await studio.engine.status() });
      } else if (route === "POST /api/settings/media-tools") {
        send(response, 200, { ...await mediaTools.save(mediaToolsSchema.parse(await body(request))), tools: await studio.engine.status() });
      } else if (route === "POST /api/media/setup") {
        if (managedTools) void managedTools.retry();
        send(response, 202, managedTools?.view() ?? { state: "unsupported" });
      } else if (route === "GET /api/youtube") {
        send(response, 200, youtube.setup());
      } else if (route === "POST /api/youtube/config") {
        send(response, 200, await youtube.configure(googleDesktopClientSchema.parse(await body(request))));
      } else if (route === "POST /api/youtube/sessions") {
        send(response, 201, await youtube.start(startYouTubeSchema.parse(await body(request)), origin));
      } else if (request.method === "GET" && /^\/api\/youtube\/sessions\/[^/]+$/.test(url.pathname)) {
        send(response, 200, youtube.status(idSchema.parse(url.pathname.split("/").at(-1))));
      } else if (request.method === "POST" && /^\/api\/youtube\/sessions\/[^/]+\/select$/.test(url.pathname)) {
        const input = z.object({ channelId: z.string() }).strict().parse(await body(request));
        send(response, 200, await youtube.select(idSchema.parse(url.pathname.split("/").at(-2)), input.channelId));
      } else if (request.method === "POST" && /^\/api\/youtube\/sessions\/[^/]+\/(cancel|open)$/.test(url.pathname)) {
        const id = idSchema.parse(url.pathname.split("/").at(-2));
        send(response, 200, url.pathname.endsWith("/cancel") ? youtube.cancel(id) : await youtube.reopen(id));
      } else if (route === "POST /api/youtube/verify") {
        send(response, 200, await youtube.verify(youtubeAccountSchema.parse(await body(request))));
      } else if (route === "POST /api/youtube/disconnect") {
        const input = youtubeAccountSchema.extend({ revoke: z.boolean() }).strict().parse(await body(request));
        send(response, 200, await youtube.disconnect({ accountId: input.accountId, destinationId: input.destinationId }, input.revoke));
      } else if (route === "GET /api/studio") {
        send(response, 200, { ...await studio.snapshot(queryContext(url)), processing: managedTools?.view() });
      } else if (route === "GET /api/ai/setup") {
        send(response, 200, await ai.setup(url.searchParams.get("refresh") === "1"));
      } else if (route === "GET /api/ai/runs") {
        send(response, 200, ai.runs(idSchema.parse(url.searchParams.get("artifactId")), queryContext(url)));
      } else if (route === "POST /api/ai/runs") {
        send(response, 202, await ai.start(aiRequestSchema.parse(await body(request))));
      } else if (route === "POST /api/ai/grants") {
        const input = aiScopeSchema.extend({ includeMemory: z.boolean(), includeTranscript: z.boolean().default(false) }).strict().parse(await body(request));
        send(response, 201, ai.createGrant(input, origin));
      } else if (route === "POST /api/ai/grants/revoke") {
        const input = z.object({ context: studioContextSchema, token: z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(await body(request));
        send(response, 200, ai.revokeGrant(input.token, input.context));
      } else if (request.method === "POST" && /^\/api\/ai\/runs\/[^/]+\/(accept|reject|cancel|preview)$/.test(url.pathname)) {
        const id = idSchema.parse(url.pathname.split("/")[4]);
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        if (url.pathname.endsWith("/cancel")) send(response, 200, await ai.cancel(id, input.context));
        else if (url.pathname.endsWith("/preview")) send(response, 202, ai.preview(id, input.context));
        else send(response, 200, await ai.review(id, input.context, url.pathname.endsWith("/accept") ? "accept" : "reject"));
      } else if (route === "GET /api/clips") {
        send(response, 200, clips.list(idSchema.parse(url.searchParams.get("artifactId")), queryContext(url)));
      } else if (route === "POST /api/clips") {
        send(response, 202, await clips.start(clipRequestSchema.parse(await body(request))));
      } else if (request.method === "PUT" && /^\/api\/clips\/[^/]+$/.test(url.pathname)) {
        send(response, 200, await clips.correct(idSchema.parse(url.pathname.split("/")[3]), clipCorrectionSchema.parse(await body(request, 128 * 1024))));
      } else if (request.method === "POST" && /^\/api\/clips\/[^/]+\/(cancel|render|draft|captions)$/.test(url.pathname)) {
        const id = idSchema.parse(url.pathname.split("/")[3]);
        const base = z.object({ context: studioContextSchema });
        if (url.pathname.endsWith("/cancel")) {
          const input = base.strict().parse(await body(request)); send(response, 200, await clips.cancel(id, input.context));
        } else if (url.pathname.endsWith("/captions")) {
          const input = base.extend({ candidateId: idSchema, start: z.number().finite(), end: z.number().finite() }).strict().parse(await body(request));
          send(response, 200, clips.captions(id, input.context, input.candidateId, input.start, input.end));
        } else if (url.pathname.endsWith("/render")) {
          const input = base.extend({ expectedRevision: z.number().int().nonnegative(), candidateIds: z.array(idSchema).min(1).max(8) }).strict().parse(await body(request));
          send(response, 202, await clips.render(id, input.context, input.expectedRevision, input.candidateIds));
        } else {
          const input = base.extend({ expectedRevision: z.number().int().nonnegative(), candidateId: idSchema, title: publicationInputSchema.shape.title }).strict().parse(await body(request));
          send(response, 201, await clips.draft(id, input.context, input.expectedRevision, input.candidateId, input.title));
        }
      } else if (route === "POST /api/media/import") {
        if (Number(request.headers["content-length"] ?? 0) > 2 * 1024 ** 3) throw new WorkspaceError(413, "body_too_large");
        const filename = z.string().min(1).max(240).parse(url.searchParams.get("filename"));
        const abort = new AbortController(); const cancelled = () => abort.abort();
        request.on("aborted", cancelled); response.on("close", cancelled);
        request.setTimeout(120_000, cancelled);
        try { send(response, 201, await studio.import(queryContext(url), request, filename, abort.signal)); }
        finally { request.off("aborted", cancelled); response.off("close", cancelled); }
      } else if (route === "GET /api/transcription/setup") {
        send(response, 200, await transcription.setup());
      } else if (request.method === "POST" && /^\/api\/media\/[^/]+\/transcribe$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        send(response, 202, await transcription.start(idSchema.parse(url.pathname.split("/")[3]), input.context));
      } else if (request.method === "GET" && /^\/api\/media\/[^/]+\/transcript$/.test(url.pathname)) {
        send(response, 200, transcription.latest(idSchema.parse(url.pathname.split("/")[3]), queryContext(url)));
      } else if (request.method === "POST" && /^\/api\/transcripts\/[^/]+\/cancel$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        send(response, 200, await transcription.cancel(idSchema.parse(url.pathname.split("/")[3]), input.context));
      } else if (request.method === "GET" && /^\/api\/media\/[^/]+\/(content|download)$/.test(url.pathname)) {
        const artifact = store.studio.artifact(idSchema.parse(url.pathname.split("/")[3]), queryContext(url));
        // No bearer-bearing URLs. Browser playback uses a bounded authenticated Blob.
        if (url.pathname.endsWith("/content") && artifact.bytes > 256 * 1024 ** 2) throw new WorkspaceError(413, "studio_blob_limit");
        if (!await studio.engine.verify(artifact.id,artifact.sha256)) throw new WorkspaceError(409,"media_source_changed");
        store.studio.artifact(artifact.id,queryContext(url));
        response.writeHead(200, { "Content-Type": artifact.mimeType, "Content-Length": artifact.bytes, "Content-Disposition": "inline" });
        await pipeline(createReadStream(studio.engine.path(artifact.id)), response);
      } else if (route === "GET /api/youtube/catalog") {
        send(response, 200, await studio.catalog(idSchema.parse(url.searchParams.get("accountId")),
          z.string().parse(url.searchParams.get("destinationId")), z.string().max(4096).nullable().parse(url.searchParams.get("pageToken"))));
      } else if (request.method === "POST" && /^\/api\/media\/[^/]+\/link$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema, videoId: z.string().regex(/^[\w-]{11}$/) }).strict().parse(await body(request));
        send(response, 200, await studio.link(idSchema.parse(url.pathname.split("/")[3]), input.context, input.videoId));
      } else if (/^\/api\/media\/[^/]+\/timeline(?:\/(undo|redo))?$/.test(url.pathname)) {
        const id = idSchema.parse(url.pathname.split("/")[3]);
        if (request.method === "GET" && url.pathname.endsWith("/timeline")) send(response, 200, store.studio.timeline(id, queryContext(url)));
        else if (request.method === "PUT" && url.pathname.endsWith("/timeline")) {
          const input = z.object({ context: studioContextSchema, expectedRevision: z.number().int().nonnegative(), edit: editSchema }).strict().parse(await body(request));
          send(response, 200, store.studio.edit(id, input.context, input.expectedRevision, input.edit));
        } else if (request.method === "POST" && /\/(undo|redo)$/.test(url.pathname)) {
          const input = z.object({ context: studioContextSchema, expectedRevision: z.number().int().nonnegative() }).strict().parse(await body(request));
          send(response, 200, store.studio.edit(id, input.context, input.expectedRevision, undefined, url.pathname.endsWith("/undo") ? "undo" : "redo"));
        } else throw new WorkspaceError(405, "method_not_allowed");
      } else if (request.method === "POST" && /^\/api\/media\/[^/]+\/proxy$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        send(response, 202, studio.proxy(idSchema.parse(url.pathname.split("/")[3]), input.context));
      } else if (request.method === "POST" && /^\/api\/media\/[^/]+\/render$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema, expectedRevision: z.number().int().nonnegative() }).strict().parse(await body(request));
        send(response, 202, studio.render(idSchema.parse(url.pathname.split("/")[3]), input.context, input.expectedRevision));
      } else if (request.method === "POST" && /^\/api\/renders\/[^/]+\/cancel$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        send(response, 200, studio.cancelRender(idSchema.parse(url.pathname.split("/")[3]), input.context));
      } else if (route === "POST /api/publications") {
        send(response, 201, await studio.create(publicationInputSchema.parse(await body(request))));
      } else if (request.method === "POST" && /^\/api\/publications\/[^/]+\/(approve|cancel|reconcile)$/.test(url.pathname)) {
        const id = idSchema.parse(url.pathname.split("/")[3]);
        if (url.pathname.endsWith("/approve")) {
          const input = z.object({ context: studioContextSchema, digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict().parse(await body(request));
          send(response, 202, studio.approve(id, input.context, input.digest));
        } else {
          const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
          send(response, 202, url.pathname.endsWith("/cancel") ? studio.cancel(id, input.context) : studio.reconcile(id, input.context));
        }
      } else if (route === "GET /api/queue") {
        store.schedules.tick(); send(response, 200, { ...store.schedules.snapshot(queryContext(url)), ...scheduler.status() });
      } else if (route === "GET /api/queue/notifications") {
        const after = url.searchParams.has("afterId") ? z.object({ id: idSchema, dueAt: z.string().datetime() }).parse({ id: url.searchParams.get("afterId"), dueAt: url.searchParams.get("afterDueAt") }) : undefined;
        store.schedules.tick(); send(response, 200, { ...store.schedules.notificationPage(after), ...scheduler.status() });
      } else if (route === "POST /api/schedules") {
        send(response, 201, store.schedules.create(createScheduleSchema.parse(await body(request))));
      } else if (request.method === "PUT" && /^\/api\/schedules\/[^/]+$/.test(url.pathname)) {
        const input = updateScheduleSchema.parse(await body(request));
        send(response, 200, store.schedules.change(idSchema.parse(url.pathname.split("/")[3]), input.context, input.expectedRevision, "reschedule", input.rule));
      } else if (request.method === "POST" && /^\/api\/schedules\/[^/]+\/(pause|resume|cancel)$/.test(url.pathname)) {
        const input = scheduleActionSchema.parse(await body(request));
        send(response, 200, store.schedules.change(idSchema.parse(url.pathname.split("/")[3]), input.context, input.expectedRevision, url.pathname.split("/")[4] as "pause" | "resume" | "cancel"));
      } else if (request.method === "POST" && /^\/api\/queue\/[^/]+\/skip$/.test(url.pathname)) {
        const input = z.object({ context: studioContextSchema }).strict().parse(await body(request));
        send(response, 200, store.schedules.skip(idSchema.parse(url.pathname.split("/")[3]), input.context));
      } else if (route === "PUT /api/context") {
        send(response, 200, store.setContext(contextSchema.parse(await body(request))));
      } else if (route === "GET /api/projects") {
        send(response, 200, store.listProjects(idSchema.parse(url.searchParams.get("accountId"))));
      } else if (route === "POST /api/projects") {
        send(response, 201, store.createProject(createProjectSchema.parse(await body(request))));
      } else if (route === "GET /api/memory") {
        send(response, 200, store.listMemory(queryContext(url)));
      } else if (route === "POST /api/memory") {
        send(response, 201, store.createMemory(createMemorySchema.parse(await body(request))));
      } else if (request.method === "PATCH" && /^\/api\/memory\/[^/]+$/.test(url.pathname)) {
        send(response, 200, store.updateMemory(idSchema.parse(url.pathname.split("/").at(-1)), updateMemorySchema.parse(await body(request))));
      } else if (request.method === "DELETE" && /^\/api\/memory\/[^/]+$/.test(url.pathname)) {
        const input = deleteMemorySchema.parse(await body(request));
        store.deleteMemory(idSchema.parse(url.pathname.split("/").at(-1)), input.context, input.expectedRevision);
        send(response, 200, { deleted: true });
      } else if (route === "GET /api/audit") {
        send(response, 200, store.listAudit(queryContext(url)));
      } else if (route === "POST /api/internal/shutdown") {
        send(response, 200, { stopped: true });
        setImmediate(() => { void close(); });
      } else throw new WorkspaceError(404, "not_found");
    };
    void handle().catch(error => {
      if (response.headersSent || response.destroyed) return;
      if (error instanceof WorkspaceError) send(response, error.status, { error: error.code });
      else if (error instanceof ZodError) send(response, 400, { error: "invalid_input" });
      else send(response, 500, { error: "operation_failed" });
    });
  });
   server.requestTimeout = 30 * 60_000; // bounded 2 GiB media streaming; JSON keeps its small size limit.
  server.headersTimeout = 10_000;
  function close(): Promise<void> {
    scheduler.close();
    sequenceMcp.close();
    closePromise ??= Promise.all([managedTools?.close(), clips.close(), sequence.close(), v2AiEngine.close()]).then(() => Promise.all([ai.close(), transcription.close(), studio.close(), youtube.close(), social.close(), socialText.close()])).then(() => new Promise<void>((resolve, reject) => {
      server.close(error => { v2Store.close(); store.close(); if (error) reject(error); else resolve(); });
      server.closeIdleConnections();
    }));
    return closePromise;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(options.port ?? 0, "127.0.0.1", () => {
        const address = server.address();
        if (!address || typeof address === "string") { reject(new Error("No loopback address")); return; }
        origin = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  } catch (error) { scheduler.close(); await Promise.all([managedTools?.close(), clips.close(), sequence.close(), v2AiEngine.close(), ai.close(), transcription.close(), studio.close(), youtube.close(), social.close(), socialText.close()]); v2Store.close(); store.close(); throw error; }
  // Discovery only: no inference, browser login or media is sent at startup.
  // AiService owns cancellation and awaits this work during shutdown.
  if (options.refreshAiModels) void ai.setup(true).catch(() => undefined);
  return { origin, token, close, server };
}
