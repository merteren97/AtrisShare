import {overlayList,overlayPath,overlayImport,overlayDelete} from "./overlay-library.js";
import { importSound, removeSound, resolveSound } from "./sound-library.js";
import { createReadStream, existsSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { WorkspaceError } from "../../../../packages/storage/src/config.js";
import type { AiEngine } from "./ai-engine.js";
import { getQueueForStore } from "./queue.js";
import type { V2Store } from "./store.js";
import {
  aiGenerateSchema,
  aiTuneBlueprintSchema,
  analyzeMediaRequestSchema,
  batchRenderShortsSchema,
  channelUploadDefaultsSchema,
  createBlueprintSchema,
  createLocalChannelSchema,
  createPlaylistSchema,
  createProjectSchema,
  createRevisionSchema,
  createShortFromMomentSchema,
  generateBlueprintSchema,
  generateShortsSchema,
  importPathsSchema,
  installToolSchema,
  liveVideoAiSuggestSchema,
  packageGenerateRequestSchema,
  publishRequestSchema,
  qcMediaRequestSchema,
  renderRequestSchema,
  reviseShortDraftSchema,
  thumbnailCaptureSchema,
  thumbnailUploadSchema,
  trackShortSubjectSchema,
  updateBlueprintSchema,
  updateLiveVideoSchema,
  updateProjectSchema,
  updateQueueLimitsSchema,
  updateSettingsSchema,
  updateShortDraftSchema,
  youtubeClientPayloadSchema
} from "./types.js";
import { mimeTypeForPath, resolveSegmentSourcePath, streamMediaRange, type WorkspaceManager } from "./workspace.js";
import type { YouTubeHubService } from "./youtube-hub.js";

export interface V2RouteContext {
  store: V2Store;
  workspace: WorkspaceManager;
  aiEngine: AiEngine;
  youtubeHub: YouTubeHubService;
  origin: () => string;
  readJson: (limit?: number) => Promise<unknown>;
  sendJson: (status: number, payload: unknown) => void;
}

export async function handleV2Route(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  ctx: V2RouteContext
): Promise<boolean> {
  const path = url.pathname;
  if (!path.startsWith("/api/v2/")) return false;

  const method = req.method ?? "GET";

  if (path==="/api/v2/overlays" && method==="GET") {
    ctx.sendJson(200,await overlayList(ctx.store)); return true;
  }
  if (path==="/api/v2/overlays" && method==="POST") {
    ctx.sendJson(201,await overlayImport(ctx.store,ctx.workspace.getFfmpegBin(),await ctx.readJson(12*1024*1024))); return true;
  }
  const overlay=/^\/api\/v2\/overlays\/([a-f0-9-]{36})(\/stream)?$/.exec(path);
  if (overlay && overlay[2] && method==="GET") {
    const file=await overlayPath(ctx.store,overlay[1]!);
    streamMediaRange(req,res,file,file.endsWith(".gif")?"image/gif":"image/webp"); return true;
  }
  if (overlay && !overlay[2] && method==="DELETE") {
    await overlayDelete(ctx.store,overlay[1]!); ctx.sendJson(200,{ok:true}); return true;
  }
  if (path === "/api/v2/sounds" && method === "GET") {
    ctx.sendJson(200, ctx.store.listSounds());
    return true;
  }
  if (path === "/api/v2/sounds" && method === "POST") {
    ctx.sendJson(201, await importSound(ctx.store, ctx.workspace.getFfmpegBin(), await ctx.readJson(17 * 1024 * 1024)));
    return true;
  }
  const sound = /^\/api\/v2\/sounds\/([a-f0-9-]{36})(\/stream)?$/.exec(path);
  if (sound && sound[2] && method === "GET") {
    streamMediaRange(req, res, resolveSound(ctx.store, sound[1]!), "audio/wav");
    return true;
  }
  if (sound && !sound[2] && method === "DELETE") {
    await removeSound(ctx.store, sound[1]!);
    ctx.sendJson(200, {ok:true});
    return true;
  }
  const retention = /^\/api\/v2\/youtube\/channels\/([^/]+)\/retention\/([^/]+)$/.exec(path);
  if (retention && method === "GET") {
    ctx.sendJson(200, await ctx.youtubeHub.getRetention(decodeURIComponent(retention[1]!), decodeURIComponent(retention[2]!)));
    return true;
  }

  // ---- Settings ----
  if (path === "/api/v2/settings") {
    if (method === "GET") {
      ctx.sendJson(200, {
        ...ctx.store.getSettings(),
        mediaTools: ctx.workspace.getMediaToolsStatus()
      });
      return true;
    }
    if (method === "PATCH") {
      const input = updateSettingsSchema.parse(await ctx.readJson());
      ctx.sendJson(200, {
        ...ctx.store.updateSettings(input),
        mediaTools: ctx.workspace.getMediaToolsStatus()
      });
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }

  // ---- Media Tools 1-Click Install ----
  if (path === "/api/v2/tools/install" && method === "POST") {
    const input = installToolSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.startToolInstall(input.tool, input.whisperModel);
    ctx.sendJson(202, job);
    return true;
  }

  // ---- AI Providers & Models ----
  if (path === "/api/v2/ai/providers" && method === "GET") {
    const refreshParam = url.searchParams.get("refresh");
    const forceRefresh = refreshParam === "1" || refreshParam === "true";
    ctx.sendJson(200, await ctx.aiEngine.discoverProviders(forceRefresh));
    return true;
  }

  // ---- Unified AI Context ----
  if (path === "/api/v2/ai/context" && method === "GET") {
    const settings = ctx.store.getSettings();
    const projectIdParam = url.searchParams.get("projectId");
    const channelIdParam = url.searchParams.get("channelId");
    const project = projectIdParam ? ctx.store.getProject(projectIdParam) : null;
    const resolvedChannelId = channelIdParam || project?.channelId || settings.activeChannelId || null;
    const rawChannel = resolvedChannelId ? ctx.store.getChannel(resolvedChannelId) : null;
    const activeChannel = rawChannel
      ? (() => {
          const { vaultRef: _vaultRef, ...pub } = rawChannel;
          return pub;
        })()
      : null;
    const analytics = activeChannel ? ctx.youtubeHub.getChannelAnalytics(activeChannel.id) : null;
    const blueprints = activeChannel ? ctx.store.listBlueprints(activeChannel.id) : [];
    ctx.sendJson(200, { settings, activeChannel, analytics, blueprints, project });
    return true;
  }

  // ---- Smart Queue ----
  if (path === "/api/v2/queue" && method === "GET") {
    const queue = getQueueForStore(ctx.store);
    ctx.sendJson(200, queue.getSnapshot());
    return true;
  }
  if (path === "/api/v2/queue/limits" && method === "PATCH") {
    const input = updateQueueLimitsSchema.parse(await ctx.readJson());
    const queue = getQueueForStore(ctx.store);
    ctx.sendJson(200, queue.updateLimits(input));
    return true;
  }
  const cancelQueueMatch = /^\/api\/v2\/queue\/([^/]+)\/cancel$/.exec(path);
  if (cancelQueueMatch && method === "POST") {
    const queue = getQueueForStore(ctx.store);
    ctx.sendJson(200, queue.cancel(decodeURIComponent(cancelQueueMatch[1]!)));
    return true;
  }
  const retryQueueMatch = /^\/api\/v2\/queue\/([^/]+)\/retry$/.exec(path);
  if (retryQueueMatch && method === "POST") {
    const queue = getQueueForStore(ctx.store);
    ctx.sendJson(202, queue.retry(decodeURIComponent(retryQueueMatch[1]!)));
    return true;
  }

  // ---- YouTube Hub ----
  if (path === "/api/v2/youtube/hub" && method === "GET") {
    ctx.sendJson(200, await ctx.youtubeHub.getHub());
    return true;
  }
  if (path === "/api/v2/youtube/channels/local" && method === "POST") {
    const input = createLocalChannelSchema.parse(await ctx.readJson());
    ctx.sendJson(201, ctx.youtubeHub.createLocalChannel(input));
    return true;
  }
  if (path === "/api/v2/youtube/client" && method === "POST") {
    const raw = youtubeClientPayloadSchema.parse(await ctx.readJson());
    ctx.sendJson(200, await ctx.youtubeHub.saveClient(raw));
    return true;
  }
  if (path === "/api/v2/youtube/connect" && method === "POST") {
    ctx.sendJson(200, await ctx.youtubeHub.startConnect(ctx.origin()));
    return true;
  }
  const selectChannelMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/select$/.exec(path);
  if (selectChannelMatch && method === "POST") {
    ctx.sendJson(200, ctx.youtubeHub.selectChannel(decodeURIComponent(selectChannelMatch[1]!)));
    return true;
  }
  const channelDefaultsMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/defaults$/.exec(path);
  if (channelDefaultsMatch && method === "PATCH") {
    const channelId = decodeURIComponent(channelDefaultsMatch[1]!);
    const input = channelUploadDefaultsSchema.parse(await ctx.readJson());
    const updated = ctx.store.updateChannelDefaults(channelId, input);
    if (!updated) throw new WorkspaceError(404, "channel_not_found");
    const { vaultRef: _vaultRef, ...pub } = updated as typeof updated & { vaultRef?: string | null };
    ctx.sendJson(200, pub);
    return true;
  }
  const checkChannelMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/check$/.exec(path);
  if (checkChannelMatch && method === "POST") {
    ctx.sendJson(200, await ctx.youtubeHub.checkChannel(decodeURIComponent(checkChannelMatch[1]!)));
    return true;
  }
  const syncChannelMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/sync$/.exec(path);
  if (syncChannelMatch && method === "POST") {
    const job = ctx.youtubeHub.syncChannelAnalytics(decodeURIComponent(syncChannelMatch[1]!));
    ctx.sendJson(202, { job });
    return true;
  }
  const channelAnalyticsMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/analytics$/.exec(path);
  if (channelAnalyticsMatch && method === "GET") {
    const id = decodeURIComponent(channelAnalyticsMatch[1]!);
    const analytics = ctx.youtubeHub.getChannelAnalytics(id);
    ctx.sendJson(200, { ...analytics, editHistory: ctx.store.editHistory(id) });
    return true;
  }
  const liveVideoAiSuggestMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/videos\/([^/]+)\/ai-suggest$/.exec(path);
  if (liveVideoAiSuggestMatch && method === "POST") {
    const channelId = decodeURIComponent(liveVideoAiSuggestMatch[1]!);
    const videoId = decodeURIComponent(liveVideoAiSuggestMatch[2]!);
    const input = liveVideoAiSuggestSchema.parse(await ctx.readJson(256 * 1024));
    const result = await ctx.aiEngine.suggestLiveVideoPackage(
      channelId,
      videoId,
      input,
      ctx.youtubeHub.getChannelAnalytics(channelId)
    );
    ctx.sendJson(200, result);
    return true;
  }
  const liveVideoMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/videos\/([^/]+)$/.exec(path);
  if (liveVideoMatch) {
    const channelId = decodeURIComponent(liveVideoMatch[1]!);
    const videoId = decodeURIComponent(liveVideoMatch[2]!);
    if (method === "GET") {
      const detail = await ctx.youtubeHub.getLiveVideoDetails(channelId, videoId);
      ctx.sendJson(200, detail);
      return true;
    }
    if (method === "PATCH") {
      const input = updateLiveVideoSchema.parse(await ctx.readJson(12 * 1024 * 1024));
      const result = await ctx.youtubeHub.updateLiveVideo(channelId, videoId, input);
      ctx.sendJson(200, result);
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }
  const channelPlaylistsMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/playlists$/.exec(path);
  if (channelPlaylistsMatch) {
    const channelId = decodeURIComponent(channelPlaylistsMatch[1]!);
    if (method === "GET") {
      const playlists = await ctx.youtubeHub.listChannelPlaylists(channelId);
      ctx.sendJson(200, { playlists });
      return true;
    }
    if (method === "POST") {
      const input = createPlaylistSchema.parse(await ctx.readJson());
      ctx.sendJson(201, ctx.youtubeHub.createChannelPlaylist(channelId, input));
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }
  const channelBlueprintsGenerateMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/blueprints\/generate$/.exec(path);
  if (channelBlueprintsGenerateMatch && method === "POST") {
    const channelId = decodeURIComponent(channelBlueprintsGenerateMatch[1]!);
    if (!ctx.store.getChannel(channelId)) throw new WorkspaceError(404, "channel_not_found");
    const input = generateBlueprintSchema.parse(await ctx.readJson());
    const analytics = ctx.youtubeHub.getChannelAnalytics(channelId);
    const blueprint = await ctx.aiEngine.generateBlueprint(channelId, input, analytics);
    ctx.sendJson(input.previewOnly ? 200 : 201, blueprint);
    return true;
  }
  const channelBlueprintsMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)\/blueprints$/.exec(path);
  if (channelBlueprintsMatch) {
    const channelId = decodeURIComponent(channelBlueprintsMatch[1]!);
    if (!ctx.store.getChannel(channelId)) throw new WorkspaceError(404, "channel_not_found");
    if (method === "GET") {
      ctx.sendJson(200, { blueprints: ctx.store.listBlueprints(channelId) });
      return true;
    }
    if (method === "POST") {
      const input = createBlueprintSchema.parse(await ctx.readJson());
      const created = ctx.store.createBlueprint({ channelId, ...input });
      ctx.sendJson(201, created);
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }
  const blueprintAiTuneMatch = /^\/api\/v2\/blueprints\/([^/]+)\/ai-tune$/.exec(path);
  if (blueprintAiTuneMatch && method === "POST") {
    const blueprintId = decodeURIComponent(blueprintAiTuneMatch[1]!);
    const input = aiTuneBlueprintSchema.parse(await ctx.readJson());
    const updated = await ctx.aiEngine.tuneBlueprintWithAi(blueprintId, input.instruction);
    ctx.sendJson(200, updated);
    return true;
  }
  const blueprintItemMatch = /^\/api\/v2\/blueprints\/([^/]+)$/.exec(path);
  if (blueprintItemMatch) {
    const blueprintId = decodeURIComponent(blueprintItemMatch[1]!);
    if (method === "PATCH") {
      const input = updateBlueprintSchema.parse(await ctx.readJson());
      const updated = ctx.store.updateBlueprint(blueprintId, input);
      if (!updated) throw new WorkspaceError(404, "blueprint_not_found");
      ctx.sendJson(200, updated);
      return true;
    }
    if (method === "DELETE") {
      const deleted = ctx.store.deleteBlueprint(blueprintId);
      if (!deleted) throw new WorkspaceError(404, "blueprint_not_found");
      ctx.sendJson(200, { ok: true });
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }
  const deleteChannelMatch = /^\/api\/v2\/youtube\/channels\/([^/]+)$/.exec(path);
  if (deleteChannelMatch && method === "DELETE") {
    const deleted = await ctx.youtubeHub.deleteChannel(decodeURIComponent(deleteChannelMatch[1]!));
    if (!deleted) throw new WorkspaceError(404, "channel_not_found");
    ctx.sendJson(200, { deleted: true });
    return true;
  }

  // ---- Projects ----
  if (path === "/api/v2/projects") {
    if (method === "GET") {
      const channelId = url.searchParams.get("channelId") ?? undefined;
      ctx.sendJson(200, { projects: ctx.store.listProjects(channelId) });
      return true;
    }
    if (method === "POST") {
      const input = createProjectSchema.parse(await ctx.readJson());
      const project = ctx.store.createProject(input);
      await ctx.workspace.ensureProjectDirs(project.id);
      ctx.sendJson(201, project);
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }

  const projectMatch = /^\/api\/v2\/projects\/([^/]+)$/.exec(path);
  if (projectMatch) {
    const projectId = decodeURIComponent(projectMatch[1]!);
    if (method === "GET") {
      const project = ctx.store.getProject(projectId);
      if (!project) throw new WorkspaceError(404, "project_not_found");
      ctx.sendJson(200, project);
      return true;
    }
    if (method === "PATCH") {
      const input = updateProjectSchema.parse(await ctx.readJson(32 * 1024 * 1024));
      const existing = ctx.store.getProject(projectId);
      if (!existing) throw new WorkspaceError(404, "project_not_found");
      if (input.segments !== undefined) {
        ctx.store.replaceSegments(projectId, input.segments);
      }
      const updated = ctx.store.updateProject(projectId, {
        title: input.title,
        channelId: input.channelId,
        format: input.format,
        aspectRatio: input.aspectRatio,
        youtubePackage: input.youtubePackage
      });
      ctx.sendJson(200, updated);
      return true;
    }
    if (method === "DELETE") {
      const deleted = ctx.store.deleteProject(projectId);
      if (!deleted) throw new WorkspaceError(404, "project_not_found");
      await ctx.workspace.removeProjectDirs(projectId);
      ctx.sendJson(200, { deleted: true });
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }

  // ---- Media Import / Upload / Delete / Stream ----
  const importPathsMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/import-paths$/.exec(path);
  if (importPathsMatch && method === "POST") {
    const projectId = decodeURIComponent(importPathsMatch[1]!);
    const input = importPathsSchema.parse(await ctx.readJson(128 * 1024));
    const media = await ctx.workspace.importLocalPaths(projectId, input.paths, input.mode);
    ctx.sendJson(201, { media });
    return true;
  }

  const uploadMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/upload$/.exec(path);
  if (uploadMatch && method === "POST") {
    const projectId = decodeURIComponent(uploadMatch[1]!);
    const filename = url.searchParams.get("filename") ?? "upload.mp4";
    const media = await ctx.workspace.importRawUpload(projectId, filename, req);
    ctx.sendJson(201, media);
    return true;
  }

  const streamMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/stream$/.exec(path);
  if (streamMatch && method === "GET") {
    const projectId = decodeURIComponent(streamMatch[1]!);
    const mediaId = decodeURIComponent(streamMatch[2]!);
    const media = ctx.store.getMedia(projectId, mediaId);
    if (!media) throw new WorkspaceError(404, "media_not_found");
    streamMediaRange(req, res, media.filePath, media.mimeType);
    return true;
  }

  const thumbMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/thumb$/.exec(path);
  if (thumbMatch && method === "GET") {
    const projectId = decodeURIComponent(thumbMatch[1]!);
    const mediaId = decodeURIComponent(thumbMatch[2]!);
    const media = ctx.store.getMedia(projectId, mediaId);
    if (!media) throw new WorkspaceError(404, "media_not_found");
    const thumbPath = ctx.workspace.getThumbPath(projectId, mediaId);
    if (!existsSync(thumbPath)) throw new WorkspaceError(404, "thumbnail_not_found");
    const info = statSync(thumbPath);
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": info.size,
      "Cache-Control": "private, max-age=3600"
    });
    createReadStream(thumbPath).pipe(res);
    return true;
  }

  // ---- Segment stream & thumbnail ----
  const segmentStreamMatch = /^\/api\/v2\/projects\/([^/]+)\/segments\/([^/]+)\/stream$/.exec(path);
  if (segmentStreamMatch && method === "GET") {
    const projectId = decodeURIComponent(segmentStreamMatch[1]!);
    const segmentId = decodeURIComponent(segmentStreamMatch[2]!);
    const project = ctx.store.getProject(projectId);
    if (!project) throw new WorkspaceError(404, "project_not_found");
    let segment = project.segments.find(s => s.id === segmentId);
    const preview = /^proposal:([^:]+):(\d+)$/.exec(segmentId);
    if (!segment && preview) {
      const job = ctx.store.getJob(preview[1]!);
      if (job?.projectId === projectId && job.channelId === project.channelId &&
          job.kind === "ai_generate" && job.status === "completed" && job.resultJson) {
        const plan = JSON.parse(job.resultJson).proposal;
        if (plan?.baseUpdatedAt === project.updatedAt) segment = plan.segments[Number(preview[2])];
      }
    }
    if (!segment) throw new WorkspaceError(404, "segment_not_found");
    const sourcePath = resolveSegmentSourcePath(project, segment);
    if (!sourcePath) throw new WorkspaceError(404, "media_not_found");
    const mimeType = segment.assetPath && existsSync(segment.assetPath)
      ? mimeTypeForPath(sourcePath)
      : (project.media.find(m => m.id === segment.mediaId)?.mimeType ?? mimeTypeForPath(sourcePath));
    streamMediaRange(req, res, sourcePath, mimeType);
    return true;
  }

  const segmentThumbMatch = /^\/api\/v2\/projects\/([^/]+)\/segments\/([^/]+)\/thumb$/.exec(path);
  if (segmentThumbMatch && method === "GET") {
    const projectId = decodeURIComponent(segmentThumbMatch[1]!);
    const segmentId = decodeURIComponent(segmentThumbMatch[2]!);
    const project = ctx.store.getProject(projectId);
    if (!project) throw new WorkspaceError(404, "project_not_found");
    const segment = project.segments.find(s => s.id === segmentId);
    if (!segment) throw new WorkspaceError(404, "segment_not_found");
    const sourcePath = resolveSegmentSourcePath(project, segment);
    if (!sourcePath) throw new WorkspaceError(404, "media_not_found");
    const isExternalAsset = Boolean(segment.assetPath && existsSync(segment.assetPath));
    const seekSec = isExternalAsset ? 0.5 : Math.max(0, segment.startSec + 0.5);
    const extracted = await ctx.workspace.extractSegmentThumbnail(projectId, segmentId, sourcePath, seekSec);
    const fallbackThumb = ctx.workspace.getThumbPath(projectId, segment.mediaId);
    const servePath = extracted && existsSync(extracted)
      ? extracted
      : (!isExternalAsset && existsSync(fallbackThumb) ? fallbackThumb : null);
    if (!servePath) throw new WorkspaceError(404, "thumbnail_not_found");
    const info = statSync(servePath);
    res.writeHead(200, {
      "Content-Type": "image/jpeg",
      "Content-Length": info.size,
      "Cache-Control": "private, max-age=300"
    });
    createReadStream(servePath).pipe(res);
    return true;
  }

  // ---- Media Analysis & QC ----
  const link=/^\/api\/v2\/projects\/([^/]+)\/retention-link\/([^/]+)$/.exec(path);
  if (link && (method==="GET" || method==="POST")) {
    const body=method==="POST" ? await ctx.readJson() as {exportId?:unknown}|null : null;
    const id=body?.exportId;
    if (method==="POST" && id!==null && (typeof id!=="string" || !id.trim())) throw new WorkspaceError(400,"invalid_export");
    const result=ctx.store.retentionLink(decodeURIComponent(link[1]!),decodeURIComponent(link[2]!),typeof id==="string" || id===null ? id : undefined);
    if (!result) throw new WorkspaceError(404,"matching_export_or_video_not_found");
    ctx.sendJson(200,result);return true;
  }

  const votes=/^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/votes\/(shorts|long)$/.exec(path);
  if(votes && (method==="GET" || method==="POST")) {
    const projectId=decodeURIComponent(votes[1]!);
    const mediaId=decodeURIComponent(votes[2]!);
    const format=votes[3]==="shorts"?"shorts":"long";
    const project=ctx.store.getProject(projectId);
    if(!project?.channelId || !project.media.some(m=>m.id===mediaId))throw new WorkspaceError(404,"media_not_found");
    if(method==="GET"){
      ctx.sendJson(200,ctx.store.sceneMemory(project.channelId,format,mediaId));return true;
    }
    const data=await ctx.readJson() as {peakMs?:unknown;vote?:unknown;channelId?:unknown}|null;
    const vote=data?.vote;
    if(data?.channelId!==project.channelId || (vote!==0 && vote!==1 && vote!==-1))throw new WorkspaceError(400,"invalid_vote");
    const analysis=await ctx.aiEngine.getMediaAnalysis(projectId,mediaId);
    const scene=analysis?.moments.find(m=>Math.round(m.peakSec*1000)===data.peakMs);
    if(!scene)throw new WorkspaceError(409,"scene_changed");
    ctx.sendJson(200,ctx.store.voteForScene(project.channelId,format,mediaId,Math.round(scene.peakSec*1000),scene.kind,vote));return true;
  }

  const waveform = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/waveform$/.exec(path);
  if (waveform && method==="GET") {
    const analysis=await ctx.aiEngine.getMediaAnalysis(decodeURIComponent(waveform[1]!),decodeURIComponent(waveform[2]!));
    ctx.sendJson(200,{peaks:analysis?.waveform.map(v=>Math.min(1,Math.max(0,v/100))) ?? []});
    return true;
  }

  const mediaAnalysisMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/analysis$/.exec(path);
  if (mediaAnalysisMatch && method === "GET") {
    const projectId = decodeURIComponent(mediaAnalysisMatch[1]!);
    const mediaId = decodeURIComponent(mediaAnalysisMatch[2]!);
    const analysis = await ctx.aiEngine.getMediaAnalysis(projectId, mediaId);
    ctx.sendJson(200, { analysis });
    return true;
  }

  const mediaAnalyzeMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/analyze$/.exec(path);
  if (mediaAnalyzeMatch && method === "POST") {
    const projectId = decodeURIComponent(mediaAnalyzeMatch[1]!);
    const mediaId = decodeURIComponent(mediaAnalyzeMatch[2]!);
    const rawBody = await ctx.readJson().catch(() => ({}));
    const input = analyzeMediaRequestSchema.parse(rawBody ?? {});
    const job = ctx.aiEngine.startMediaAnalysis(projectId, mediaId, { force: input.force });
    ctx.sendJson(202, { job });
    return true;
  }

  const qcLintMatch = /^\/api\/v2\/projects\/([^/]+)\/qc\/lint$/.exec(path);
  if (qcLintMatch && method === "GET") {
    const projectId = decodeURIComponent(qcLintMatch[1]!);
    const result = ctx.aiEngine.lintProjectTimeline(projectId);
    ctx.sendJson(200, result);
    return true;
  }

  const mediaQcMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)\/qc$/.exec(path);
  if (mediaQcMatch) {
    const projectId = decodeURIComponent(mediaQcMatch[1]!);
    const mediaId = decodeURIComponent(mediaQcMatch[2]!);
    if (method === "GET") {
      const report = await ctx.aiEngine.getCachedMediaQc(projectId, mediaId);
      ctx.sendJson(200, { report });
      return true;
    }
    if (method === "POST") {
      const rawBody = await ctx.readJson().catch(() => ({}));
      const input = qcMediaRequestSchema.parse(rawBody ?? {});
      const report = await ctx.aiEngine.runMediaQc(projectId, mediaId, Boolean(input.force));
      ctx.sendJson(200, report);
      return true;
    }
  }

  const deleteMediaMatch = /^\/api\/v2\/projects\/([^/]+)\/media\/([^/]+)$/.exec(path);
  if (deleteMediaMatch && method === "DELETE") {
    const projectId = decodeURIComponent(deleteMediaMatch[1]!);
    const mediaId = decodeURIComponent(deleteMediaMatch[2]!);
    const result = ctx.store.deleteMediaLifecycle(projectId, mediaId);
    if (!result) throw new WorkspaceError(404, "media_not_found");
    const pathsToRemove = new Set<string>();
    for (const removed of result.deletedMedia) {
      if (removed.filePath) pathsToRemove.add(removed.filePath);
      pathsToRemove.add(ctx.workspace.getThumbPath(projectId, removed.id));
    }
    for (const exp of result.deletedExports) {
      if (exp.filePath) pathsToRemove.add(exp.filePath);
    }
    const fileErrors: string[] = [];
    for (const targetPath of pathsToRemove) {
      const removedFile = await ctx.workspace.removeMediaFile(targetPath, { projectId });
      if (removedFile.error) fileErrors.push(removedFile.error);
    }
    ctx.sendJson(200, {
      ok: true,
      deletedMediaId: mediaId,
      deletedMediaIds: result.deletedMediaIds,
      deletedExportIds: result.deletedExportIds,
      fileErrors
    });
    return true;
  }

  const deleteExportMatch = /^\/api\/v2\/projects\/([^/]+)\/exports\/([^/]+)$/.exec(path);
  if (deleteExportMatch && method === "DELETE") {
    const projectId = decodeURIComponent(deleteExportMatch[1]!);
    const exportId = decodeURIComponent(deleteExportMatch[2]!);
    const result = ctx.store.deleteExportLifecycle(projectId, exportId);
    if (!result) throw new WorkspaceError(404, "export_not_found");
    const pathsToRemove = new Set<string>();
    if (result.deletedExport.filePath) pathsToRemove.add(result.deletedExport.filePath);
    for (const removed of result.deletedMedia) {
      if (removed.filePath) pathsToRemove.add(removed.filePath);
      pathsToRemove.add(ctx.workspace.getThumbPath(projectId, removed.id));
    }
    const fileErrors: string[] = [];
    for (const targetPath of pathsToRemove) {
      const removedFile = await ctx.workspace.removeMediaFile(targetPath, { projectId });
      if (removedFile.error) fileErrors.push(removedFile.error);
    }
    ctx.sendJson(200, {
      ok: true,
      deletedExportId: exportId,
      deletedMediaIds: result.deletedMediaIds,
      fileErrors
    });
    return true;
  }

  // ---- Shorts Studio 2.0 ----
  const shortsListMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts$/.exec(path);
  if (shortsListMatch && method === "GET") {
    const projectId = decodeURIComponent(shortsListMatch[1]!);
    if (!ctx.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    ctx.sendJson(200, { shorts: ctx.store.listShortDrafts(projectId) });
    return true;
  }

  const shortsGenerateMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/generate$/.exec(path);
  if (shortsGenerateMatch && method === "POST") {
    const projectId = decodeURIComponent(shortsGenerateMatch[1]!);
    const input = generateShortsSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.startMultiShortsGeneration(projectId, input);
    ctx.sendJson(202, job);
    return true;
  }

  const shortsBatchRenderMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/batch-render$/.exec(path);
  if (shortsBatchRenderMatch && method === "POST") {
    const projectId = decodeURIComponent(shortsBatchRenderMatch[1]!);
    const input = batchRenderShortsSchema.parse(await ctx.readJson());
    const jobs = ctx.aiEngine.startBatchRenderShorts(projectId, input.shortIds);
    ctx.sendJson(202, { jobs });
    return true;
  }

  const shortReviseMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/([^/]+)\/revise$/.exec(path);
  if (shortReviseMatch && method === "POST") {
    const projectId = decodeURIComponent(shortReviseMatch[1]!);
    const shortId = decodeURIComponent(shortReviseMatch[2]!);
    const input = reviseShortDraftSchema.parse(await ctx.readJson());
    const updated = await ctx.aiEngine.reviseShortDraft(projectId, shortId, input.instruction);
    ctx.sendJson(200, updated);
    return true;
  }

  const shortTrackMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/([^/]+)\/track$/.exec(path);
  if (shortTrackMatch && method === "POST") {
    const projectId = decodeURIComponent(shortTrackMatch[1]!);
    const shortId = decodeURIComponent(shortTrackMatch[2]!);
    const input = trackShortSubjectSchema.parse(await ctx.readJson());
    const updated = await ctx.aiEngine.trackShortCharacter(projectId, shortId, input.target);
    ctx.sendJson(200, updated);
    return true;
  }

  const shortPreviewMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/([^/]+)\/preview$/.exec(path);
  if (shortPreviewMatch) {
    const projectId = decodeURIComponent(shortPreviewMatch[1]!);
    const shortId = decodeURIComponent(shortPreviewMatch[2]!);
    if (method === "POST") {
      const result = await ctx.aiEngine.previewShortDraft(projectId, shortId);
      ctx.sendJson(200, result);
      return true;
    }
    if (method === "GET") {
      const previewPath = ctx.aiEngine.getShortPreviewFilePath(projectId, shortId);
      if (!existsSync(previewPath)) throw new WorkspaceError(404, "short_preview_not_found");
      streamMediaRange(req, res, previewPath, "video/mp4");
      return true;
    }
  }

  const shortTranscribeMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/([^/]+)\/transcribe$/.exec(path);
  if (shortTranscribeMatch && method === "POST") {
    const projectId = decodeURIComponent(shortTranscribeMatch[1]!);
    const shortId = decodeURIComponent(shortTranscribeMatch[2]!);
    const updated = await ctx.aiEngine.transcribeShortDraft(projectId, shortId);
    ctx.sendJson(200, updated);
    return true;
  }

  const shortsFromMomentMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/from-moment$/.exec(path);
  if (shortsFromMomentMatch && method === "POST") {
    const projectId = decodeURIComponent(shortsFromMomentMatch[1]!);
    const input = createShortFromMomentSchema.parse(await ctx.readJson());
    const created = ctx.aiEngine.createShortFromMoment(projectId, input);
    ctx.sendJson(201, created);
    return true;
  }

  const shortItemMatch = /^\/api\/v2\/projects\/([^/]+)\/shorts\/([^/]+)$/.exec(path);
  if (shortItemMatch) {
    const projectId = decodeURIComponent(shortItemMatch[1]!);
    const shortId = decodeURIComponent(shortItemMatch[2]!);
    if (method === "PATCH") {
      const input = updateShortDraftSchema.parse(await ctx.readJson());
      const existing = ctx.store.getShortDraft(projectId, shortId);
      if (!existing) throw new WorkspaceError(404, "short_not_found");
      const nextStart = input.startSec ?? existing.startSec;
      const nextEnd = input.endSec ?? existing.endSec;
      if (nextEnd <= nextStart) {
        throw new WorkspaceError(400, "invalid_short_range");
      }
      const updated = ctx.store.updateShortDraft(projectId, shortId, input);
      if (!updated) throw new WorkspaceError(404, "short_not_found");
      ctx.sendJson(200, updated);
      return true;
    }
    if (method === "DELETE") {
      const deleted = ctx.store.deleteShortDraft(projectId, shortId);
      if (!deleted) throw new WorkspaceError(404, "short_not_found");
      if (deleted.exportId) {
        const exportResult = ctx.store.deleteExportLifecycle(projectId, deleted.exportId);
        if (exportResult) {
          const pathsToRemove = new Set<string>();
          if (exportResult.deletedExport.filePath) pathsToRemove.add(exportResult.deletedExport.filePath);
          for (const removed of exportResult.deletedMedia) {
            if (removed.filePath) pathsToRemove.add(removed.filePath);
            pathsToRemove.add(ctx.workspace.getThumbPath(projectId, removed.id));
          }
          for (const targetPath of pathsToRemove) {
            await ctx.workspace.removeMediaFile(targetPath, { projectId });
          }
        }
      }
      ctx.sendJson(200, { ok: true, deletedShortId: shortId });
      return true;
    }
    throw new WorkspaceError(405, "method_not_allowed");
  }

  // ---- Revisions ----
  const revisionsMatch = /^\/api\/v2\/projects\/([^/]+)\/revisions$/.exec(path);
  if (revisionsMatch && method === "POST") {
    const projectId = decodeURIComponent(revisionsMatch[1]!);
    const input = createRevisionSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.createRevision(projectId, input);
    ctx.sendJson(202, { job });
    return true;
  }

  const activateRevisionMatch = /^\/api\/v2\/projects\/([^/]+)\/revisions\/([^/]+)\/activate$/.exec(path);
  if (activateRevisionMatch && method === "POST") {
    const projectId = decodeURIComponent(activateRevisionMatch[1]!);
    const revisionId = decodeURIComponent(activateRevisionMatch[2]!);
    if (!ctx.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    const activated = ctx.store.activateRevision(projectId, revisionId);
    if (!activated) throw new WorkspaceError(404, "revision_not_found");
    ctx.sendJson(200, ctx.store.getProject(projectId));
    return true;
  }

  const deleteRevisionMatch = /^\/api\/v2\/projects\/([^/]+)\/revisions\/([^/]+)$/.exec(path);
  if (deleteRevisionMatch && method === "DELETE") {
    const projectId = decodeURIComponent(deleteRevisionMatch[1]!);
    const revisionId = decodeURIComponent(deleteRevisionMatch[2]!);
    if (!ctx.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    const result = ctx.store.deleteRevision(projectId, revisionId);
    if (!result.deleted) {
      if (result.error === "last_revision") {
        throw new WorkspaceError(400, "cannot_delete_last_revision");
      }
      throw new WorkspaceError(404, "revision_not_found");
    }
    ctx.sendJson(200, { ok: true });
    return true;
  }

  // ---- AI Generate / Jobs / Render / Publish ----
  const decision = /^\/api\/v2\/projects\/([^/]+)\/ai\/([^/]+)\/(accept|accept-alternative|dismiss)$/.exec(path);
  if (decision && method === "POST") {
    const detail = ctx.store.decideEdit(decodeURIComponent(decision[1]!), decodeURIComponent(decision[2]!), decision[3] !== "dismiss", decision[3] === "accept-alternative");
    if (!detail) throw new WorkspaceError(409, "edit_proposal_stale");
    ctx.sendJson(200, detail);
    return true;
  }

  const aiGenMatch = /^\/api\/v2\/projects\/([^/]+)\/ai\/generate$/.exec(path);
  if (aiGenMatch && method === "POST") {
    const projectId = decodeURIComponent(aiGenMatch[1]!);
    const input = aiGenerateSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.startAiGeneration(projectId, input);
    ctx.sendJson(202, job);
    return true;
  }

  const packageGenMatch = /^\/api\/v2\/projects\/([^/]+)\/package\/generate$/.exec(path);
  if (packageGenMatch && method === "POST") {
    const projectId = decodeURIComponent(packageGenMatch[1]!);
    const input = packageGenerateRequestSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.generatePackage(projectId, input);
    ctx.sendJson(202, { job });
    return true;
  }

  const thumbUploadMatch = /^\/api\/v2\/projects\/([^/]+)\/thumbnail\/upload$/.exec(path);
  if (thumbUploadMatch && method === "POST") {
    const projectId = decodeURIComponent(thumbUploadMatch[1]!);
    const input = thumbnailUploadSchema.parse(await ctx.readJson(8 * 1024 * 1024));
    const result = await ctx.workspace.saveCustomThumbnail(projectId, input.dataUrl, input.label);
    ctx.sendJson(201, result);
    return true;
  }

  const thumbCaptureMatch = /^\/api\/v2\/projects\/([^/]+)\/thumbnail\/capture$/.exec(path);
  if (thumbCaptureMatch && method === "POST") {
    const projectId = decodeURIComponent(thumbCaptureMatch[1]!);
    const input = thumbnailCaptureSchema.parse(await ctx.readJson());
    const result = await ctx.workspace.capturePlayheadThumbnail(projectId, input.mediaId, input.timestampSec);
    ctx.sendJson(201, result);
    return true;
  }

  const jobsMatch = /^\/api\/v2\/projects\/([^/]+)\/jobs$/.exec(path);
  if (jobsMatch && method === "GET") {
    const projectId = decodeURIComponent(jobsMatch[1]!);
    if (!ctx.store.getProject(projectId)) throw new WorkspaceError(404, "project_not_found");
    ctx.sendJson(200, { jobs: ctx.store.listJobs(projectId) });
    return true;
  }

  const renderMatch = /^\/api\/v2\/projects\/([^/]+)\/render$/.exec(path);
  if (renderMatch && method === "POST") {
    const projectId = decodeURIComponent(renderMatch[1]!);
    const input = renderRequestSchema.parse(await ctx.readJson());
    const job = ctx.aiEngine.startRenderExport(projectId, input);
    ctx.sendJson(202, job);
    return true;
  }

  const publishMatch = /^\/api\/v2\/projects\/([^/]+)\/publish$/.exec(path);
  if (publishMatch && method === "POST") {
    const projectId = decodeURIComponent(publishMatch[1]!);
    const input = publishRequestSchema.parse(await ctx.readJson());
    const job = await ctx.youtubeHub.publishProject(projectId, input);
    ctx.sendJson(job.status === "failed" ? 200 : 202, job);
    return true;
  }

  throw new WorkspaceError(404, "not_found");
}
