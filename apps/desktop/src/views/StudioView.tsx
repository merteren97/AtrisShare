import { BlueprintWorkshop } from "../components/BlueprintWorkshop.tsx";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { apiRequest } from "../lib/api.ts";
import { ShortsStudioPanel } from "../components/ShortsStudioPanel.tsx";
import { ProTimeline } from "../components/ProTimeline.tsx";
import { RetentionPanel } from "../components/RetentionPanel.tsx";
import { CutPreview } from "../components/CutPreview.tsx";
import { EditControls, EditReview, type Advice } from "../components/EditControls.tsx";
﻿import { useEffect, useRef, useState, type DragEvent } from "react";
import { AnimatePresence, LayoutGroup, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  History,
  ImagePlus,
  Layers,
  Link2,
  ListVideo,
  Loader2,
  MessageSquareText,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Save,
  Search,
  ShieldCheck,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Upload,
  UploadCloud,
  Volume2,
  VolumeX,
  Wand2,
  X,
  XCircle,
  Youtube
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import {
  analyzeMedia,
  captureVideoThumbnail,
  createChannelPlaylist,
  createShortFromMoment,
  getChannelPlaylists,
  getMediaAnalysis,
  getMediaQc,
  getMediaStreamUrl,
  getMediaThumbUrl,
  getProject,
  getSegmentStreamUrl,
  getSegmentThumbUrl,
  getTimelineLint,
  listBlueprints,
  openExternalUrl,
  runMediaQc,
  uploadCustomThumbnail
} from "../lib/api.ts";
import { clamp, formatBytes, formatDuration, formatRelativeDate, formatTimecode } from "../lib/format.ts";
import {
  composeThumbnailWithText,
  type ThumbnailOverlayPosition,
  type ThumbnailOverlayStyle
} from "../lib/thumbnailCanvas.ts";
import type {
  AppSettings,
  AspectRatio,
  ChannelPlaylist,
  ChannelUploadDefaults,
  ExportItem,
  JobItem,
  Language,
  MediaAnalysisResult,
  MediaItem,
  MediaMomentCandidate,
  MediaRole,
  MomentKind,
  PaceMode,
  PackageAiTarget,
  PrivacyStatus,
  ProjectDetail,
  ProjectFormat,
  ProjectSummary,
  QualityReport,
  RevisionPreset,
  RevisionTargetType,
  ShortDraft,
  StudioLayoutMode,
  StudioStep,
  TimelineLintResult,
  TimelineSegment,
  ToastMessage,
  UpdateProjectPatch,
  V2Blueprint,
  YouTubeChannel,
  YouTubePackage,
  YouTubePackagePatch
} from "../lib/types.ts";

function toLocalDateTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function defaultTomorrowEveningIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(19, 0, 0, 0);
  return d.toISOString();
}

function plusHoursIso(hours: number): string {
  const d = new Date(Date.now() + hours * 3600_000);
  d.setSeconds(0, 0);
  return d.toISOString();
}

const REVISION_PRESETS: RevisionPreset[] = [
  "tighter_hook",
  "faster_pace",
  "add_captions",
  "punchier_audio",
  "reframe_9_16"
];

const YOUTUBE_CATEGORIES: Array<{ id: string; tr: string; en: string }> = [
  { id: "20", tr: "20 · Oyun", en: "20 · Gaming" },
  { id: "28", tr: "28 · Bilim & Teknoloji", en: "28 · Science & Technology" },
  { id: "22", tr: "22 · Kişiler & Bloglar", en: "22 · People & Blogs" },
  { id: "24", tr: "24 · Eğlence", en: "24 · Entertainment" },
  { id: "27", tr: "27 · Eğitim", en: "27 · Education" },
  { id: "26", tr: "26 · Nasıl Yapılır & Stil", en: "26 · Howto & Style" },
  { id: "10", tr: "10 · Müzik", en: "10 · Music" },
  { id: "17", tr: "17 · Spor", en: "17 · Sports" },
  { id: "25", tr: "25 · Haber & Politika", en: "25 · News & Politics" }
];

const VIDEO_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: "tr", label: "Türkçe (tr)" },
  { code: "en", label: "English (en)" },
  { code: "de", label: "Deutsch (de)" },
  { code: "es", label: "Español (es)" },
  { code: "fr", label: "Français (fr)" }
];

const textEncoder = new TextEncoder();
function utf8Bytes(value: string): number {
  return textEncoder.encode(value).length;
}

interface StudioViewProps {
  dict: Dictionary;
  language: Language;
  settings: AppSettings | null;
  project: ProjectDetail;
  siblingProjects: ProjectSummary[];
  jobs: JobItem[];
  activeChannel: YouTubeChannel | null;
  step: StudioStep;
  layoutMode: StudioLayoutMode;
  busyAction: string | null;
  onStepChange: (step: StudioStep) => void;
  onUpdateProject: (patch: UpdateProjectPatch) => Promise<void>;
  onProjectUpdated: (project: ProjectDetail) => void;
  onUploadFiles: (files: File[]) => Promise<void>;
  onPickVideos: () => Promise<void>;
  onDeleteMedia: (mediaId: string) => Promise<void>;
  onDeleteExport: (exportId: string) => Promise<void>;
  onCheckChannel: (channelId: string) => Promise<void>;
  onConnectYouTube: () => Promise<void>;
  onSaveChannelDefaults: (
    channelId: string,
    defaults: ChannelUploadDefaults,
    options?: { silent?: boolean }
  ) => Promise<void>;
  channelActionBusy?: boolean;
  onGenerateAi: (payload: {
    format: ProjectFormat;
    targetClips: number;
    pace: PaceMode;
    blueprintId?: string | null;
    sourceMediaId?: string | null;
    note?: string | null;
    autoRender?: boolean;
    temporaryBlueprint?: import("../lib/types.ts").V2Blueprint;
    memoryChannelId?:string;
    alternative?: boolean;
    visualReview?: boolean;
    reviewFirst?: boolean;
    approvedChannelId?: string;
    shortTargetSec?: number;
  }) => Promise<void>;
  onGeneratePackagePart: (payload: { target: PackageAiTarget; brief?: string }) => Promise<void>;
  onRender: (payload: { segmentIds: string[]; aspectRatio: AspectRatio; label: string }) => Promise<void>;
  onPublish: (payload: { exportIds: string[]; channelId: string; approved: boolean }) => Promise<void>;
  onCreateRevision: (payload: {
    targetType: RevisionTargetType;
    targetId: string;
    instruction?: string;
    preset?: RevisionPreset | null;
    timestampSec?: number | null;
  }) => Promise<void>;
  onActivateRevision: (revisionId: string) => Promise<void>;
  onDeleteRevision: (revisionId: string) => Promise<void>;
  onNotify: (kind: ToastMessage["kind"], text: string) => void;
}

export function StudioView({
  dict,
  language,
  settings,
  project,
  siblingProjects,
  jobs,
  activeChannel,
  step,
  layoutMode,
  busyAction,
  onStepChange,
  onUpdateProject,
  onProjectUpdated,
  onUploadFiles,
  onPickVideos,
  onDeleteMedia,
  onDeleteExport,
  onCheckChannel,
  onConnectYouTube,
  onSaveChannelDefaults,
  channelActionBusy = false,
  onGenerateAi,
  onGeneratePackagePart,
  onRender,
  onPublish,
  onCreateRevision,
  onActivateRevision,
  onDeleteRevision,
  onNotify
}: StudioViewProps) {
  const [dragging, setDragging] = useState(false);

  // Workbench Left Rail tab: Videos vs Shorts
  const [shelfTab, setShelfTab] = useState<"videos" | "shorts">("videos");

  // AI Card state
  const [aiFormat, setAiFormat] = useState<ProjectFormat>(project.format ?? "shorts");
  const [aiTargetClips, setAiTargetClips] = useState<number>(project.targetClips ?? 3);
  const [aiPace, setAiPace] = useState<PaceMode>(project.pace ?? "fast");
  const [aiNote, setAiNote] = useState<string>("");
  const [pro,setPro]=useState(false);
  const [alternative,setAlternative]=useState(false);
  const [autoRender, setAutoRender] = useState(false);
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [visualReview,setVisualReview]=useState(false);
  const [previewStart,setPreviewStart]=useState(0);
  const [preview, setPreview] = useState<TimelineSegment[] | null>(null);
  const [blueprints, setBlueprints] = useState<V2Blueprint[]>([]);
  const [videoBlueprintId, setVideoBlueprintId] = useState<string>("");
  const [shortsBlueprintId, setShortsBlueprintId] = useState<string>("");

  // Player & Timeline state
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(project.media[0]?.id ?? null);
  const [selectedSegmentId, setSelectedSegmentId] = useState<string | null>(project.segments[0]?.id ?? null);
  const [segmentsDraft, setSegmentsDraft] = useState<TimelineSegment[]>([]);
  const [segmentsDirty, setSegmentsDirty] = useState(false);
  const [frameRatio, setFrameRatio] = useState<AspectRatio>(project.format === "shorts" ? "9:16" : "16:9");
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopActiveClip, setLoopActiveClip] = useState(false);
  const [previewShortLoop, setPreviewShortLoop] = useState<ShortDraft | null>(null);
  const [activeShortPreview, setActiveShortPreview] = useState<ShortDraft | null>(null);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [focusPickMode, setFocusPickMode] = useState(false);
  const [focusConfirmVisible, setFocusConfirmVisible] = useState(false);
  const focusConfirmTimerRef = useRef<number | null>(null);
  const [externalFocusPoint, setExternalFocusPoint] = useState<{ shortId: string; x: number; y: number } | null>(null);
  const [externalLayoutPatch, setExternalLayoutPatch] = useState<{ shortId: string; captionY?: number; hookY?: number; seq: number } | null>(null);
  const [shortPreviewVideo, setShortPreviewVideo] = useState<{ shortId: string; url: string; startSec: number; endSec: number } | null>(null);
  const [draggingOverlay, setDraggingOverlay] = useState<"hook" | "caption" | null>(null);
  const stageFrameRef = useRef<HTMLDivElement | null>(null);
  const [selectedHeatmapMoment, setSelectedHeatmapMoment] = useState<MediaMomentCandidate | null>(null);
  const [creatingFromMoment, setCreatingFromMoment] = useState(false);
  const [shortsWorkshopOpen, setShortsWorkshopOpen] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);
  const [muted, setMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const pendingPlayRef = useRef<boolean>(false);
  const prevStreamUrlRef = useRef<string>("");
  const prevReviseRunningRef = useRef<boolean>(false);
  const prevAnalyzeRunningRef = useRef<boolean>(false);
  const prevShortsGenRunningRef = useRef<boolean>(false);
  const prevRenderRunningRef = useRef<boolean>(false);

  // Media Analysis & Moment Swapper state
  const [analysisByMedia, setAnalysisByMedia] = useState<Record<string, MediaAnalysisResult | null>>({});
  const [analyzeBusyMediaId, setAnalyzeBusyMediaId] = useState<string | null>(null);
  const [momentFilter, setMomentFilter] = useState<MomentKind | "all">("all");
  const [thumbFallbackIds, setThumbFallbackIds] = useState<Record<string, boolean>>({});

  // Non-AI QC state
  const [qcOpen, setQcOpen] = useState(false);
  const [timelineLint, setTimelineLint] = useState<TimelineLintResult | null>(null);
  const [qcByMedia, setQcByMedia] = useState<Record<string, QualityReport | null>>({});
  const [qcBusyMediaId, setQcBusyMediaId] = useState<string | null>(null);

  // Step 3 Package state
  const [step3Tab, setStep3Tab] = useState<"copy" | "visuals" | "settings">("copy");
  const [pkgDraft, setPkgDraft] = useState<YouTubePackage>(project.youtubePackage);
  const [tagInput, setTagInput] = useState("");
  const [pkgDirty, setPkgDirty] = useState(false);
  const [thumbBusy, setThumbBusy] = useState<"upload" | "capture" | null>(null);
  const customThumbInputRef = useRef<HTMLInputElement | null>(null);
  const [composerHeadline, setComposerHeadline] = useState("");
  const [composerBadge, setComposerBadge] = useState("");
  const [composerPosition, setComposerPosition] = useState<ThumbnailOverlayPosition>("bottom");
  const [composerStyle, setComposerStyle] = useState<ThumbnailOverlayStyle>("crimson");
  const [composerBusy, setComposerBusy] = useState(false);
  const [composerHintActive, setComposerHintActive] = useState(false);
  const composerBaseImageRef = useRef<string | null>(null);
  const composerInputRef = useRef<HTMLInputElement | null>(null);
  const [playlists, setPlaylists] = useState<ChannelPlaylist[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistSearch, setPlaylistSearch] = useState("");
  const [newPlaylistTitle, setNewPlaylistTitle] = useState("");
  const [newPlaylistPrivacy, setNewPlaylistPrivacy] = useState<"public" | "unlisted" | "private">("public");
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [saveAsChannelDefaults, setSaveAsChannelDefaults] = useState(true);
  const [savingChannelDefaults, setSavingChannelDefaults] = useState(false);

  // Step 4 Publish state
  const [selectedExportIds, setSelectedExportIds] = useState<string[]>([]);
  const [deletingExportId, setDeletingExportId] = useState<string | null>(null);
  const [approved, setApproved] = useState(false);

  // Revision / Versioning state
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionPreset, setRevisionPreset] = useState<RevisionPreset | null>(null);
  const [revisionNote, setRevisionNote] = useState("");
  const [revisionTimestamp, setRevisionTimestamp] = useState<number | null>(null);

  useEffect(() => {
    setAdvice(null);
    setAutoRender(false);
    setPreview(null);
    setAiNote("");
    setAiFormat(project.format);
    setAiTargetClips(clamp(project.targetClips || 3, 1, 12));
    setAiPace(project.pace || "fast");
    setVideoBlueprintId("");
    setShortsBlueprintId("");
    setActiveShortPreview(null);
    setPreviewShortLoop(null);
    setFocusPickMode(false);
    setExternalFocusPoint(null);
    const initialMedia = project.media[0] ?? null;
    const initialRole: MediaRole = initialMedia?.role ?? (project.format === "shorts" ? "short" : "raw");
    setFrameRatio(initialRole === "short" ? "9:16" : "16:9");
    composerBaseImageRef.current = null;
    setComposerHintActive(false);
    setComposerHeadline("");
    setComposerBadge("");
  }, [project.id]);

  useEffect(() => {

    setSegmentsDraft([...project.segments].sort((a, b) => a.orderIndex - b.orderIndex));
    setSegmentsDirty(false);
    setPkgDraft(project.youtubePackage);
    setPkgDirty(false);
    setSelectedMediaId((prev) =>
      prev && project.media.some((m) => m.id === prev) ? prev : (project.media[0]?.id ?? null)
    );
    setSelectedSegmentId((prev) =>
      prev && project.segments.some((s) => s.id === prev) ? prev : (project.segments[0]?.id ?? null)
    );
    setSelectedExportIds((prev) => {
      const selectableIds = new Set(
        project.exports
          .filter((e) => e.status === "ready" && e.fileExists !== false)
          .map((e) => e.id)
      );
      const valid = prev.filter((id) => selectableIds.has(id));
      if (valid.length > 0) return valid;
      const latest = project.exports.find(
        (e) => e.status === "ready" && e.fileExists !== false
      );
      return latest ? [latest.id] : [];
    });
  }, [project.id, project.updatedAt]);

  useEffect(() => {
    const selectableIds = new Set(
      project.exports
        .filter((e) => e.status === "ready" && e.fileExists !== false)
        .map((e) => e.id)
    );
    setSelectedExportIds((prev) => {
      const next = prev.filter((id) => selectableIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [project.exports]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = muted ? 0 : volume;
  }, [volume, muted]);

  // Step 2 Media Keyboard Shortcuts (Space, J, K, L)
  useEffect(() => {
    if (step !== 2) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[role="dialog"]')) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.tagName === "BUTTON" || active.tagName === "SUMMARY" || active.tagName === "INPUT" ||
          active.tagName === "TEXTAREA" ||
          active.tagName === "SELECT" ||
          active.isContentEditable)
      ) {
        return;
      }
      const el = videoRef.current;
      if (!el) return;
      const key = e.key.toLowerCase();
      if (e.code === "Space") {
        e.preventDefault();
        if (el.paused) {
          void el.play().catch(() => {});
        } else {
          el.pause();
        }
      } else if (key === "j") {
        e.preventDefault();
        const next = clamp(el.currentTime - 5, 0, el.duration || 0);
        el.currentTime = next;
        setCurrentTime(next);
      } else if (key === "k") {
        e.preventDefault();
        el.pause();
      } else if (key === "l") {
        e.preventDefault();
        const next = clamp(el.currentTime + 5, 0, el.duration || 0);
        el.currentTime = next;
        setCurrentTime(next);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [step]);

  useEffect(() => {
    if (step !== 3 || !activeChannel?.id) {
      if (!activeChannel?.id) setPlaylists([]);
      return;
    }
    let cancelled = false;
    setPlaylistsLoading(true);
    void getChannelPlaylists(activeChannel.id)
      .then((list) => {
        if (!cancelled) setPlaylists(list);
      })
      .catch(() => {
        if (!cancelled) setPlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setPlaylistsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step, activeChannel?.id]);

  const effectiveChannelId = project.channelId ?? activeChannel?.id ?? null;
  useEffect(() => {
    if (!effectiveChannelId) {
      setBlueprints([]);
      setVideoBlueprintId("");
      setShortsBlueprintId("");
      return;
    }
    let cancelled = false;
    void listBlueprints(effectiveChannelId)
      .then((list) => {
        if (!cancelled) setBlueprints(list);
      })
      .catch(() => {
        if (!cancelled) setBlueprints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveChannelId]);

  const releaseWorkbenchVideoHandle = async () => {
    const el = videoRef.current;
    if (!el || (!el.getAttribute("src") && !el.currentSrc)) return;
    el.pause();
    el.removeAttribute("src");
    el.load();
    await new Promise((resolve) => window.setTimeout(resolve, 60));
  };

  const handleRequestDeleteMedia = async (media: MediaItem) => {
    const role = media.role ?? "raw";
    let confirmMsg = dict.studio.step2.confirmDeleteRaw;
    if (role === "raw") {
      const hasProduced = project.media.some((item) => item.role === "produced");
      if (hasProduced) {
        confirmMsg = dict.studio.step2.confirmDeleteRawWithProduced;
      }
    } else if (role === "produced") {
      const childCount = project.media.filter(
        (item) => item.role === "short" && item.parentMediaId === media.id
      ).length;
      if (childCount > 0) {
        confirmMsg = dict.studio.step2.confirmDeleteProducedCascade.replace(
          "{count}",
          String(childCount)
        );
      }
    } else if (role === "short") {
      confirmMsg = dict.studio.step2.confirmDeleteShort;
    }
    if (!window.confirm(confirmMsg)) return;
    await releaseWorkbenchVideoHandle();
    await onDeleteMedia(media.id);
  };

  const handleRequestDeleteExport = async (exp: ExportItem) => {
    if (!window.confirm(dict.studio.step4.deleteExportConfirm)) return;
    setDeletingExportId(exp.id);
    try {
      await releaseWorkbenchVideoHandle();
      await onDeleteExport(exp.id);
    } finally {
      setDeletingExportId((prev) => (prev === exp.id ? null : prev));
    }
  };

  const selectedMedia: MediaItem | null =
    project.media.find((m) => m.id === selectedMediaId) || project.media[0] || null;
  const activeSegment = segmentsDraft.find((s) => s.id === selectedSegmentId) ?? null;
  const activeMedia: MediaItem | null =
    (activeSegment && project.media.find((m) => m.id === activeSegment.mediaId)) ||
    selectedMedia ||
    null;

  const isSelectedMediaProduced = selectedMedia?.role === "produced";
  const timelineSegments = (() => {
    if (!selectedMedia) return segmentsDraft;
    if (selectedMedia.role === "produced" || selectedMedia.role === "short") {
      return segmentsDraft.filter(
        (s) => s.mediaId === selectedMedia.id || s.parentMediaId === selectedMedia.id
      );
    }
    return segmentsDraft.filter(
      (s) => s.mediaId === selectedMedia.id || (!s.parentMediaId && s.aspectRatio === "16:9")
    );
  })();

  const selectedRole: MediaRole = selectedSegmentId
    ? activeSegment?.aspectRatio === "9:16"
      ? "short"
      : "produced"
    : activeMedia?.role ?? "raw";
  const isRawSelected = !selectedSegmentId && selectedRole === "raw";
  const isProducedSelected = !selectedSegmentId && selectedRole === "produced";
  const isShortSelected = selectedRole === "short";

  const videoBlueprints = blueprints.filter((bp) => bp.kind === "video");
  const shortBlueprints = blueprints.filter((bp) => bp.kind === "short");
  const filteredRawBlueprints = aiFormat === "shorts" ? shortBlueprints : videoBlueprints;

  const selectedBlueprint = filteredRawBlueprints.find(bp =>
    bp.id === (aiFormat === "shorts" ? shortsBlueprintId : videoBlueprintId)
  );
  const selectedBlueprintId = selectedBlueprint?.id ?? "";
  const setSelectedBlueprintId = aiFormat === "shorts" ? setShortsBlueprintId : setVideoBlueprintId;

  const forShorts = isProducedSelected || aiFormat === "shorts";
  const targetBlueprint = isProducedSelected ? shortsBlueprintId : selectedBlueprintId;
  const selectedPlan=blueprints.find(b=>b.id===targetBlueprint);
  const temporaryBlueprint=selectedPlan?.id.startsWith("session:") ? selectedPlan : null;
  const reviewRequired=/^\[Approval\] Review\s*$/im.test(selectedPlan?.rulesText ?? "");
  const automatic=autoRender && !reviewRequired && !alternative;
  const usePlan=(bp:V2Blueprint,once:boolean)=>{
    if(!isProducedSelected) setAiFormat(bp.kind==="short"?"shorts":"long");
    const id=once?"session:"+crypto.randomUUID():bp.id;
    setBlueprints(prev=>[...prev.filter(p=>p.id!==id && !(once && p.kind===bp.kind && p.id.startsWith("session:"))),
      {...bp,id,name:once?(language==="tr"?"Bu video · ":"This video · ")+bp.name:bp.name}]);
    (bp.kind==="short"?setShortsBlueprintId:setVideoBlueprintId)(id);
  };
  const scope = JSON.stringify([project.id, project.channelId, activeMedia?.id, forShorts, targetBlueprint]);
  useEffect(() => {setAdvice(null); setVisualReview(false); setAlternative(false); setAutoRender(false);}, [scope,settings?.aiProvider]);
  type Memory = { votes:Record<string,number>;scores:Record<string,number>;count:number };
  const votePath=project.channelId && activeMedia ? "/api/v2/projects/"+encodeURIComponent(project.id)+"/media/"+encodeURIComponent(activeMedia.id)+"/votes/"+(forShorts?"shorts":"long") : "";
  const [memory,setMemory]=useState<Memory|null>(null);
  const [useMemory,setUseMemory]=useState(false);
  const [voting,setVoting]=useState(false);
  const [voteError,setVoteError]=useState(false);
  const memoryKey=useRef(scope);
  useEffect(()=>{
    memoryKey.current=scope;
    setMemory(null);setUseMemory(false);setVoteError(false);
    let valid=true;
    if(votePath)void apiRequest<Memory>(votePath).then(data=>{if(valid && data?.votes)setMemory(data)}).catch(()=>{});
    return ()=>{valid=false};
  },[scope,votePath]);
  const rateScene=async(peakMs:number,value:number)=>{
    setVoting(true);setVoteError(false);
    try{
      const vote=memory?.votes[peakMs]===value?0:value;
      const data=await apiRequest<Memory>(votePath,{method:"POST",body:JSON.stringify({peakMs,vote,channelId:project.channelId})});
      if(memoryKey.current===scope){setMemory(data);setUseMemory(false)}
    }catch{if(memoryKey.current===scope)setVoteError(true)}finally{setVoting(false)}
  };
  const approvedAdvice = advice?.key === scope ? advice : null;
  const controls = <>
    {memory && memory.count>0 && <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-[var(--bg-elevated)] p-2 text-[11px]">
      <input type="checkbox" checked={useMemory} onChange={e=>setUseMemory(e.target.checked)}/>
      <span>{language==="tr"?"Bu kurguda sahne tercihlerimi kullan":"Use my scene ratings for this edit"} · {memory.count}
      <small className="block text-[var(--text-secondary)]">{Object.entries(memory.scores).filter(([,v])=>v!==0).map(([k,v])=>dict.studio.step2.momentKinds[k as keyof typeof dict.studio.step2.momentKinds]+" "+(v>0?"+":"")+v).join(" · ")}</small></span>
    </label>}
    {project.channelId && <BlueprintWorkshop key={scope+"-workshop"} language={language} channelId={project.channelId}
      kind={forShorts?"short":"video"} project={project} onUse={bp=>usePlan(bp,true)} onSaved={bp=>usePlan(bp,false)}/>}
    <label className="flex cursor-pointer gap-2 text-[11px] text-[var(--text-secondary)]">
      <input type="checkbox" checked={alternative} onChange={e=>{setAlternative(e.target.checked);setAutoRender(false)}}/>
      {language==="tr"?"Daha kısa bir alternatif de hazırla":"Also prepare a tighter cut"}
    </label>
    <EditControls key={scope} language={language} channelId={project.channelId ?? null}
    shorts={forShorts} blueprint={!!targetBlueprint} scope={scope} auto={automatic} locked={reviewRequired || alternative}
    provider={settings?.aiProvider ?? "local"} visual={visualReview} setVisual={setVisualReview}
    setAuto={setAutoRender} advice={approvedAdvice} onAdvice={setAdvice} /></>;
  const generate = (mediaId: string | null) => {
    setVisualReview(false);
    setUseMemory(false);
    void onGenerateAi({
      ...(useMemory && project.channelId ? {memoryChannelId:project.channelId}:{}),
      visualReview,
      format: forShorts ? "shorts" : "long",
      targetClips: aiTargetClips,
      pace: approvedAdvice?.pace ?? aiPace,
      blueprintId: temporaryBlueprint ? null : targetBlueprint || null,
      ...(temporaryBlueprint ? {temporaryBlueprint} : {}), alternative,
      sourceMediaId: mediaId,
      note: aiNote.trim() || null,
      autoRender:automatic,
      reviewFirst: !automatic,
      ...(approvedAdvice && !approvedAdvice.historyOnly && project.channelId ? { approvedChannelId: project.channelId } : {}),
      ...(approvedAdvice?.seconds ? {shortTargetSec: approvedAdvice.seconds} : {})
    });
    setAdvice(null);
  };

  const streamUrl = activeSegment?.assetPath
    ? getSegmentStreamUrl(project.id, activeSegment.id)
    : activeMedia
      ? getMediaStreamUrl(project.id, activeMedia.id)
      : "";

  const activeAnalysis: MediaAnalysisResult | null = activeMedia
    ? (analysisByMedia[activeMedia.id] ?? null)
    : null;
  useEffect(() => setMomentFilter("all"), [activeMedia?.id]);
  const analyzedModel = activeAnalysis?.stats.whisperUsed
    ? activeAnalysis.stats.whisperModelPath?.split(/[\\/]/).pop()?.replace(/^ggml-|\.bin$/gi, "")
    : null;
  const activeQcReport: QualityReport | null = activeMedia
    ? (qcByMedia[activeMedia.id] ?? null)
    : null;
  const isAnalyzeJobRunning = jobs.some(
    (j) =>
      (j.type === "analyze_media" || j.type === "media_analyze" || j.type === "analyze") &&
      (j.status === "queued" || j.status === "running")
  );
  const isAnalyzingActive =
    isAnalyzeJobRunning || (activeMedia !== null && analyzeBusyMediaId === activeMedia.id);

  // Track streamUrl changes so pendingSeekRef applies reliably on metadata load
  useEffect(() => {
    prevStreamUrlRef.current = streamUrl;
  }, [streamUrl]);

  // Fetch cached analysis & QC report when active media or project updates in Step 2
  useEffect(() => {
    if (step !== 2 || !activeMedia) return;
    const mediaId = activeMedia.id;
    let cancelled = false;
    void getMediaAnalysis(project.id, mediaId)
      .then((res) => {
        if (!cancelled) {
          setAnalysisByMedia((prev) => ({ ...prev, [mediaId]: res.analysis ?? null }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAnalysisByMedia((prev) => (mediaId in prev ? prev : { ...prev, [mediaId]: null }));
        }
      });
    void getMediaQc(project.id, mediaId)
      .then((res) => {
        if (!cancelled) {
          setQcByMedia((prev) => ({ ...prev, [mediaId]: res.report ?? null }));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQcByMedia((prev) => (mediaId in prev ? prev : { ...prev, [mediaId]: null }));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [step, project.id, activeMedia?.id, project.updatedAt]);

  // Poll analysis until ready whenever user manually triggers analysis
  useEffect(() => {
    if (!analyzeBusyMediaId) return;
    const mediaId = analyzeBusyMediaId;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void getMediaAnalysis(project.id, mediaId)
        .then((res) => {
          if (cancelled) return;
          if (res.analysis) {
            setAnalysisByMedia((prev) => ({ ...prev, [mediaId]: res.analysis }));
            setAnalyzeBusyMediaId((cur) => (cur === mediaId ? null : cur));
          }
        })
        .catch(() => {});
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [analyzeBusyMediaId, project.id]);

  // Refresh analysis when background analyze job completes
  useEffect(() => {
    const wasRunning = prevAnalyzeRunningRef.current;
    prevAnalyzeRunningRef.current = isAnalyzeJobRunning;
    if (wasRunning && !isAnalyzeJobRunning && activeMedia) {
      const mediaId = activeMedia.id;
      void getMediaAnalysis(project.id, mediaId)
        .then((res) => {
          setAnalysisByMedia((prev) => ({ ...prev, [mediaId]: res.analysis ?? null }));
          setAnalyzeBusyMediaId((cur) => (cur === mediaId ? null : cur));
        })
        .catch(() => {
          setAnalyzeBusyMediaId((cur) => (cur === mediaId ? null : cur));
        });
    }
  }, [isAnalyzeJobRunning, project.id, activeMedia?.id]);

  // Fetch deterministic timeline lint on Step 2 load and after project/segment saves
  useEffect(() => {
    if (step !== 2) return;
    let cancelled = false;
    void getTimelineLint(project.id)
      .then((res) => {
        if (!cancelled) setTimelineLint(res);
      })
      .catch(() => {
        if (!cancelled) setTimelineLint(null);
      });
    return () => {
      cancelled = true;
    };
  }, [step, project.id, project.updatedAt]);

  const handleRunAnalyze = async (mediaId: string, force = false) => {
    setAnalyzeBusyMediaId(mediaId);
    try {
      await analyzeMedia(project.id, mediaId, force);
    } catch (err) {
      setAnalyzeBusyMediaId((cur) => (cur === mediaId ? null : cur));
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleRunMediaQc = async (mediaId: string, force = false) => {
    setQcBusyMediaId(mediaId);
    try {
      const report = await runMediaQc(project.id, mediaId, force);
      setQcByMedia((prev) => ({ ...prev, [mediaId]: report }));
      setQcOpen(true);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setQcBusyMediaId((cur) => (cur === mediaId ? null : cur));
    }
  };

  const handleSelectSegment = (seg: TimelineSegment, autoPlay = false) => {
    const nextUrl = seg.assetPath
      ? getSegmentStreamUrl(project.id, seg.id)
      : getMediaStreamUrl(project.id, seg.mediaId);
    const targetTime = seg.assetPath ? 0 : seg.startSec;
    setSelectedSegmentId(seg.id);
    setSelectedMediaId(seg.mediaId);
    setFrameRatio(seg.aspectRatio === "9:16" ? "9:16" : "16:9");
    if (nextUrl && nextUrl !== prevStreamUrlRef.current) {
      pendingSeekRef.current = targetTime;
      pendingPlayRef.current = autoPlay;
    } else {
      handleSeek(targetTime);
      if (autoPlay && videoRef.current) {
        void videoRef.current.play().catch(() => {});
      }
    }
  };

  const handleSeekAndPlay = (targetSec: number) => {
    const el = videoRef.current;
    if (!el || activeSegment?.assetPath) {
      pendingSeekRef.current = targetSec;
      pendingPlayRef.current = true;
      return;
    }
    const clamped = clamp(targetSec, 0, duration || targetSec);
    el.currentTime = clamped;
    setCurrentTime(clamped);
    void el.play().catch(() => {});
  };

  const handleJumpToTime = (targetSec: number) => {
    const el = videoRef.current;
    if (!el) return;
    const clamped = clamp(targetSec, 0, duration || targetSec);
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files).filter(
      (f) => f.type.startsWith("video/") || /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(f.name)
    );
    if (files.length > 0) void onUploadFiles(files);
  };

  const handleTogglePlay = async () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      if (
        loopActiveClip &&
        activeSegment &&
        (el.currentTime < activeSegment.startSec || el.currentTime >= activeSegment.endSec)
      ) {
        el.currentTime = activeSegment.startSec;
      }
      try {
        await el.play();
      } catch {
        // autoplay rejected
      }
    } else {
      el.pause();
    }
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    setCurrentTime(el.currentTime);
    if (previewShortLoop && el.currentTime >= previewShortLoop.endSec) {
      el.currentTime = previewShortLoop.startSec;
      return;
    }
    if (loopActiveClip && activeSegment && el.currentTime >= activeSegment.endSec) {
      el.currentTime = activeSegment.startSec;
    }
  };

  const refreshProjectFromServer = async () => {
    try {
      const fresh = await getProject(project.id);
      onProjectUpdated(fresh);
    } catch {
      // ignore transient refresh error
    }
  };

  const handleSeekToShort = (short: ShortDraft) => {
    setPreviewShortLoop(short);
    setActiveShortPreview(short);
    setFrameRatio("9:16");
    setSelectedSegmentId(null);
    const hasSource = project.media.some((m) => m.id === short.sourceMediaId);
    const targetMediaId = hasSource ? short.sourceMediaId : selectedMediaId;
    if (targetMediaId && targetMediaId !== selectedMediaId) {
      pendingSeekRef.current = short.startSec;
      pendingPlayRef.current = true;
      setSelectedMediaId(targetMediaId);
    } else {
      const el = videoRef.current;
      if (el) {
        el.currentTime = short.startSec;
        setCurrentTime(short.startSec);
        void el.play().catch(() => {});
      } else {
        pendingSeekRef.current = short.startSec;
        pendingPlayRef.current = true;
      }
    }
  };

  const handleSeek = (nextTime: number) => {
    const el = videoRef.current;
    if (!el) return;
    const clamped = clamp(nextTime, 0, duration || 0);
    el.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const jumpSegment = (delta: -1 | 1) => {
    if (segmentsDraft.length === 0) return;
    const idx = segmentsDraft.findIndex((s) => s.id === selectedSegmentId);
    const nextIdx = clamp((idx < 0 ? 0 : idx) + delta, 0, segmentsDraft.length - 1);
    const seg = segmentsDraft[nextIdx];
    if (seg) {
      handleSelectSegment(seg);
    }
  };

  const updateSegment = (id: string, patch: Partial<TimelineSegment>) => {
    setSegmentsDraft((prev) => prev.map((seg) => (seg.id === id ? { ...seg, ...patch } : seg)));
    setSegmentsDirty(true);
  };

  const moveSegment = (index: number, delta: -1 | 1) => {
    const nextIndex = index + delta;
    if (nextIndex < 0 || nextIndex >= segmentsDraft.length) return;
    const copy = [...segmentsDraft];
    const [item] = copy.splice(index, 1);
    if (!item) return;
    copy.splice(nextIndex, 0, item);
    setSegmentsDraft(copy.map((s, idx) => ({ ...s, orderIndex: idx })));
    setSegmentsDirty(true);
  };

  const removeSegment = (id: string) => {
    const next = segmentsDraft
      .filter((s) => s.id !== id)
      .map((s, idx) => ({ ...s, orderIndex: idx }));
    setSegmentsDraft(next);
    setSegmentsDirty(true);
    if (selectedSegmentId === id) {
      setSelectedSegmentId(next[0]?.id ?? null);
    }
  };

  const addSegment = () => {
    const targetMedia = isSelectedMediaProduced ? selectedMedia : (activeMedia ?? project.media[0]);
    if (!targetMedia) return;
    const end = Math.min(Math.max(targetMedia.durationSec || 15, 5), 15);
    const created: TimelineSegment = {
      id: `seg-${Date.now().toString(36)}`,
      mediaId: targetMedia.id,
      label: `${dict.studio.step2.newSegmentDefault} ${segmentsDraft.length + 1}`,
      startSec: 0,
      endSec: Number(end.toFixed(1)),
      aspectRatio: frameRatio,
      hookScore: 80,
      included: true,
      orderIndex: segmentsDraft.length
    };
    setSegmentsDraft((prev) => [...prev, created]);
    setSelectedSegmentId(created.id);
    setSegmentsDirty(true);
  };

  const handleSaveSegments = async () => {
    await onUpdateProject({ segments: segmentsDraft });
    setSegmentsDirty(false);
  };

  const handleRenderNow = async () => {
    if (segmentsDirty) {
      await onUpdateProject({ segments: segmentsDraft });
      setSegmentsDirty(false);
    }
    const includedIds = segmentsDraft.filter((s) => s.included).map((s) => s.id);
    await onRender({
      segmentIds: includedIds,
      aspectRatio: frameRatio,
      label: `${project.title} (${frameRatio})`
    });
  };

  const addTag = () => {
    const t = tagInput.trim().replace(/^#/, "");
    if (!t || pkgDraft.tags.includes(t)) return;
    setPkgDraft((prev) => ({ ...prev, tags: [...prev.tags, t] }));
    setTagInput("");
    setPkgDirty(true);
  };

  const removeTag = (tag: string) => {
    setPkgDraft((prev) => ({ ...prev, tags: prev.tags.filter((x) => x !== tag) }));
    setPkgDirty(true);
  };

  const handleCleanTags = () => {
    const seen = new Set<string>();
    const cleaned: string[] = [];
    for (const raw of pkgDraft.tags) {
      const t = raw.trim().replace(/^#+/, "").trim();
      if (!t) continue;
      const key = t.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(t);
    }
    setPkgDraft((prev) => ({ ...prev, tags: cleaned }));
    setPkgDirty(true);
    onNotify("success", dict.studio.step3.tagsCleaned);
  };

  const handleCopyText = async (text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      onNotify("success", dict.studio.step3.copied);
    } catch {
      onNotify("error", dict.errors.generic);
    }
  };

  const handleCustomThumbnailUpload = async (file: File) => {
    if (file.size > 4 * 1024 * 1024) {
      onNotify("error", dict.studio.step3.thumbnailTooLarge);
      return;
    }
    setThumbBusy("upload");
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.onerror = () => reject(new Error("File read failed"));
        reader.readAsDataURL(file);
      });
      if (!dataUrl.startsWith("data:image/")) {
        throw new Error("Invalid image data");
      }
      const res = await uploadCustomThumbnail(project.id, {
        dataUrl,
        label: file.name.replace(/\.[^.]+$/, "").slice(0, 40)
      });
      composerBaseImageRef.current = res.project.youtubePackage.thumbnailDataUrl;
      setComposerHintActive(false);
      onProjectUpdated(res.project);
      setPkgDraft((prev) => ({
        ...prev,
        thumbnailDataUrl: res.project.youtubePackage.thumbnailDataUrl,
        thumbnailOptions: res.project.youtubePackage.thumbnailOptions
      }));
      onNotify("success", dict.studio.step3.thumbnailUploaded);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setThumbBusy(null);
    }
  };

  const handleCapturePlayerFrame = async () => {
    if (!activeMedia) {
      onNotify("error", dict.studio.step3.captureFrameNoMedia);
      return;
    }
    setThumbBusy("capture");
    try {
      const ts = videoRef.current ? videoRef.current.currentTime : currentTime;
      const res = await captureVideoThumbnail(project.id, {
        mediaId: activeMedia.id,
        timestampSec: Number(Math.max(0, ts).toFixed(2))
      });
      composerBaseImageRef.current = res.project.youtubePackage.thumbnailDataUrl;
      setComposerHintActive(true);
      onProjectUpdated(res.project);
      setPkgDraft((prev) => ({
        ...prev,
        thumbnailDataUrl: res.project.youtubePackage.thumbnailDataUrl,
        thumbnailOptions: res.project.youtubePackage.thumbnailOptions
      }));
      onNotify("success", dict.studio.step3.frameCaptured);
      window.setTimeout(() => {
        composerInputRef.current?.focus();
        composerInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setThumbBusy(null);
    }
  };

  const handleSuggestComposerHeadline = () => {
    const raw = (pkgDraft.title || project.title || "").trim();
    if (!raw) return;
    const cleaned = raw
      .replace(/[#|–—:()[\]{}"'“”’]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    const stopWords = new Set([
      "ile", "ve", "bir", "bu", "şu", "o", "için", "da", "de", "mi", "mu", "mı", "mü",
      "bölüm", "episode", "shorts", "the", "a", "an", "of", "in", "on", "to", "with", "and"
    ]);
    const words = cleaned.split(" ").filter(Boolean);
    const meaningful = words.filter((w) => !stopWords.has(w.toLocaleLowerCase("tr-TR")));
    const picked = (meaningful.length >= 2 ? meaningful : words).slice(0, 4).join(" ");
    const hook = picked.toLocaleUpperCase("tr-TR");
    setComposerHeadline(hook.endsWith("!") || hook.endsWith("?") ? hook : `${hook}!`);
  };

  const handleApplyTextOverlay = async () => {
    const baseSrc = composerBaseImageRef.current || pkgDraft.thumbnailDataUrl;
    if (!baseSrc) {
      onNotify("error", dict.studio.step3.composerNoBase);
      return;
    }
    const headline = composerHeadline.trim();
    if (!headline) {
      onNotify("error", dict.studio.step3.composerEmptyHeadline);
      composerInputRef.current?.focus();
      return;
    }
    // Lock the base source on first compose so subsequent style tweaks stay clean
    if (!composerBaseImageRef.current) {
      composerBaseImageRef.current = baseSrc;
    }
    setComposerBusy(true);
    try {
      const composedDataUrl = await composeThumbnailWithText({
        sourceDataUrl: composerBaseImageRef.current,
        headline,
        ...(composerBadge.trim() ? { badgeText: composerBadge.trim() } : {}),
        aspectRatio: pkgDraft.isShorts ? "9:16" : "16:9",
        style: composerStyle,
        position: composerPosition
      });
      const res = await uploadCustomThumbnail(project.id, {
        dataUrl: composedDataUrl,
        label: headline.slice(0, 32)
      });
      onProjectUpdated(res.project);
      setPkgDraft((prev) => ({
        ...prev,
        thumbnailDataUrl: res.project.youtubePackage.thumbnailDataUrl,
        thumbnailOptions: res.project.youtubePackage.thumbnailOptions
      }));
      setComposerHintActive(false);
      onNotify("success", dict.studio.step3.composerApplied);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setComposerBusy(false);
    }
  };

  const descBytes = utf8Bytes(pkgDraft.description);
  const tagsBytes = utf8Bytes(pkgDraft.tags.join(","));
  const titleHasAngleBracket = /[<>]/.test(pkgDraft.title);
  const descHasAngleBracket = /[<>]/.test(pkgDraft.description);

  const buildChannelDefaultsFromDraft = (): ChannelUploadDefaults => ({
    categoryId: pkgDraft.categoryId || "22",
    defaultLanguage: pkgDraft.defaultLanguage || "tr",
    privacyStatus: pkgDraft.privacyStatus,
    madeForKids: Boolean(pkgDraft.madeForKids),
    containsSyntheticMedia: Boolean(pkgDraft.containsSyntheticMedia),
    defaultTags: pkgDraft.tags,
    defaultPlaylistIds: pkgDraft.playlistIds
  });

  const handleSavePackage = async () => {
    const {
      thumbnailOptions: _omitThumbnailOptions,
      thumbnailDataUrl,
      ...restPkg
    } = pkgDraft;
    const patch: YouTubePackagePatch =
      thumbnailDataUrl !== project.youtubePackage.thumbnailDataUrl
        ? { ...restPkg, thumbnailDataUrl }
        : restPkg;
    await onUpdateProject({ youtubePackage: patch });
    setPkgDirty(false);
    if (saveAsChannelDefaults && activeChannel) {
      try {
        await onSaveChannelDefaults(activeChannel.id, buildChannelDefaultsFromDraft(), {
          silent: true
        });
      } catch {
        // non-blocking auto-save for channel defaults
      }
    }
  };

  const togglePlaylistSelection = (playlistId: string) => {
    setPkgDraft((prev) => {
      const current = prev.playlistIds ?? [];
      if (current.includes(playlistId)) {
        return { ...prev, playlistIds: current.filter((id) => id !== playlistId) };
      }
      if (current.length >= 10) return prev;
      return { ...prev, playlistIds: [...current, playlistId] };
    });
    setPkgDirty(true);
  };

  const handleAddPlaylist = async () => {
    const title = newPlaylistTitle.trim();
    if (!title || !activeChannel?.id || creatingPlaylist) return;
    setCreatingPlaylist(true);
    try {
      const created = await createChannelPlaylist(activeChannel.id, {
        title,
        privacy: newPlaylistPrivacy
      });
      setPlaylists((prev) => [created, ...prev.filter((p) => p.id !== created.id)]);
      setPkgDraft((prev) => {
        const current = prev.playlistIds ?? [];
        if (current.includes(created.id) || current.length >= 10) return prev;
        return { ...prev, playlistIds: [...current, created.id] };
      });
      setPkgDirty(true);
      setNewPlaylistTitle("");
      onNotify("success", dict.studio.step3.playlistAdded);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setCreatingPlaylist(false);
    }
  };

  const privacyShortLabel = (privacy: "public" | "unlisted" | "private") => {
    if (privacy === "unlisted") return dict.studio.step3.privacyUnlisted;
    if (privacy === "private") return dict.studio.step3.privacyPrivate;
    return dict.studio.step3.privacyPublic;
  };

  const videoMediaItems = project.media.filter((m) => m.role !== "short");
  const shortMediaItems = project.media.filter((m) => m.role === "short");
  const shortSegments = segmentsDraft.filter((s) => s.aspectRatio === "9:16");
  const isAiRunning = jobs.some(
    (j) => (j.type === "ai_generate" || j.type === "ai-generate") && (j.status === "queued" || j.status === "running")
  );
  const isGeneratingShorts = jobs.some(
    (j) => (j.type === "shorts_generate" || j.type === "shorts-generate") && (j.status === "queued" || j.status === "running")
  );
  const isPackageAiRunning =
    Boolean(busyAction?.startsWith("package-")) ||
    jobs.some((j) => j.type === "package_ai" && (j.status === "queued" || j.status === "running"));
  const isRenderRunning = jobs.some(
    (j) => j.type === "render" && (j.status === "queued" || j.status === "running")
  );
  const isReviseRunning = jobs.some(
    (j) => j.type === "revise" && (j.status === "queued" || j.status === "running")
  );
  const activePublishJob =
    jobs.find((j) => j.type === "publish" && (j.status === "running" || j.status === "queued")) ?? null;

  // Refresh project automatically when Shorts generation or render completes
  useEffect(() => {
    const wasGen = prevShortsGenRunningRef.current;
    prevShortsGenRunningRef.current = isGeneratingShorts;
    const wasRender = prevRenderRunningRef.current;
    prevRenderRunningRef.current = isRenderRunning;
    if ((wasGen && !isGeneratingShorts) || (wasRender && !isRenderRunning)) {
      void refreshProjectFromServer();
    }
  }, [isGeneratingShorts, isRenderRunning, project.id]);

  // Auto-seek player to active segment's updated startSec after revision finishes
  useEffect(() => {
    const wasRunning = prevReviseRunningRef.current;
    prevReviseRunningRef.current = isReviseRunning;
    if (wasRunning && !isReviseRunning && activeSegment && !activeSegment.assetPath) {
      handleSeek(activeSegment.startSec);
    }
  }, [isReviseRunning, activeSegment?.id, activeSegment?.startSec]);
  const filteredPlaylists = playlists.filter((pl) =>
    pl.title.toLowerCase().includes(playlistSearch.trim().toLowerCase())
  );
  const selectedPlaylistIds = pkgDraft.playlistIds ?? [];
  const selectedPlaylists = playlists.filter((pl) => selectedPlaylistIds.includes(pl.id));
  const playheadPct = duration > 0 ? clamp((currentTime / duration) * 100, 0, 100) : 0;

  // Active revision target & history for selected Video or Short
  const revisionTargetType: RevisionTargetType | null = activeSegment
    ? activeSegment.aspectRatio === "9:16"
      ? "short"
      : "video"
    : activeMedia
      ? "video"
      : null;
  const revisionTargetId = activeSegment ? activeSegment.id : activeMedia ? activeMedia.id : null;
  const targetRevisions = (project.revisions ?? [])
    .filter(
      (r) =>
        revisionTargetType !== null &&
        revisionTargetId !== null &&
        r.targetType === revisionTargetType &&
        r.targetId === revisionTargetId
    )
    .sort((a, b) => a.versionNumber - b.versionNumber);
  const activeRevision =
    targetRevisions.find((r) => r.isActive) ??
    targetRevisions[targetRevisions.length - 1] ??
    null;
  const nextVersionNumber =
    targetRevisions.length > 0
      ? Math.max(...targetRevisions.map((r) => r.versionNumber)) + 1
      : 2;

  const handleCaptureTimestamp = () => {
    const t = videoRef.current ? videoRef.current.currentTime : currentTime;
    setRevisionTimestamp(Number(Math.max(0, t).toFixed(1)));
  };

  const handleSubmitRevision = async () => {
    if (!revisionTargetType || !revisionTargetId) return;
    await onCreateRevision({
      targetType: revisionTargetType,
      targetId: revisionTargetId,
      instruction: revisionNote.trim(),
      preset: revisionPreset,
      timestampSec: revisionTimestamp
    });
    setRevisionNote("");
    setRevisionPreset(null);
    setRevisionTimestamp(null);
  };

  return (
    <div className="studio-shell flex flex-1 min-h-0 flex-col overflow-hidden p-3">
      {preview && <CutPreview projectId={project.id} segments={preview} language={language} initialTimeSec={previewStart} onClose={() => {setPreview(null);setPreviewStart(0);}} />}
      <AnimatePresence mode="wait" initial={false}>
        {/* ─────────────────────── STEP 1: MEDYA ─────────────────────── */}
        {step === 1 && (
          <motion.div
            key="step-1"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="flex flex-1 min-h-0 flex-col gap-3 overflow-hidden"
          >
            <div className="studio-island flex flex-wrap items-center justify-between gap-3 px-4 py-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {dict.studio.step1.title}
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {dict.studio.step1.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  {settings?.importMode === "move" ? dict.importMode.move : dict.importMode.copy}
                </span>
                <button
                  type="button"
                  disabled={busyAction === "upload"}
                  onClick={() => void onPickVideos()}
                  className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {dict.studio.step1.pickFiles}
                </button>
                <button
                  type="button"
                  onClick={() => onStepChange(2)}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold"
                >
                  {dict.studio.step1.goToStudio}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 overflow-hidden lg:grid-cols-[minmax(280px,340px)_minmax(0,1fr)]">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!dragging) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`studio-island flex flex-col items-center justify-center border-dashed p-6 text-center transition-colors ${
                  dragging
                    ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                    : "hover:border-[var(--accent)]/60"
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_0_20px_-6px_rgba(244,63,94,0.5)]">
                  <UploadCloud className="h-6 w-6" />
                </div>
                <p className="mt-3 text-[14px] font-semibold text-[var(--text-primary)]">
                  {dict.studio.step1.dropTitle}
                </p>
                <p className="mt-1 text-[11.5px] text-[var(--text-muted)]">
                  {dict.studio.step1.dropHint}
                </p>
                <button
                  type="button"
                  disabled={busyAction === "upload"}
                  onClick={() => void onPickVideos()}
                  className="btn-crimson mt-4 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                >
                  {dict.studio.step1.pickFiles}
                </button>
              </div>

              {/* Scrollable Media Gallery */}
              <div className="studio-island flex-1 min-h-0 overflow-y-auto p-4">
                {project.media.length === 0 ? (
                  <div className="flex h-full flex-col items-center justify-center text-center text-[var(--text-muted)]">
                    <Film className="h-8 w-8 opacity-60" />
                    <p className="mt-2 text-[13px]">{dict.studio.step1.emptyMedia}</p>
                  </div>
                ) : (
                  <div className="media-gallery-grid">
                    {project.media.map((m) => {
                      const thumbUrl = m.hasThumbnail ? getMediaThumbUrl(project.id, m.id) : "";
                      return (
                        <div
                          key={m.id}
                          className="group flex flex-col overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] transition-colors hover:border-[var(--accent)]/60"
                        >
                          <div className="poster-fallback relative flex aspect-video items-center justify-center overflow-hidden">
                            {thumbUrl ? (
                              <img src={thumbUrl} alt={m.originalName || m.filename} className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <Film className="h-7 w-7 text-white/30" />
                            )}
                            <span className="absolute bottom-2 right-2 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums text-white backdrop-blur-sm">
                              {formatDuration(m.durationSec)}
                            </span>
                          </div>
                        <div className="flex items-start justify-between gap-2 p-3">
                          <div className="min-w-0">
                            <p className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                              {m.originalName || m.filename}
                            </p>
                            <div className="mt-1 flex flex-wrap gap-1.5 text-[10.5px] tabular-nums text-[var(--text-muted)]">
                              <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5">
                                {formatBytes(m.sizeBytes)}
                              </span>
                              {m.width && m.height && (
                                <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5">
                                  {m.width}×{m.height}
                                </span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => void handleRequestDeleteMedia(m)}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                            title={dict.studio.step1.remove}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* ─────────────────────── STEP 2: STÜDYO & TIMELINE (Oynexa Workbench) ─────────────────────── */}
        {step === 2 && (
          <motion.div
            key="step-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className={`workbench-grid flex-1 min-h-0 ${
              frameRatio === "9:16"
                ? "workbench-shorts"
                : layoutMode === "gallery"
                  ? "workbench-gallery"
                  : layoutMode === "timeline"
                    ? "workbench-timeline"
                    : "workbench-balanced"
            }`}
          >
            {/* LEFT RAIL: SHELF ISLAND */}
            <aside className="wb-shelf studio-island flex flex-col overflow-hidden">
              <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] p-2.5">
                <div className="flex w-full gap-1 rounded-xl bg-[var(--bg-elevated)] p-0.5">
                  {(["videos", "shorts"] as const).map((tab) => {
                    const active = shelfTab === tab;
                    return (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setShelfTab(tab)}
                        className={`relative flex-1 rounded-lg py-1.5 text-[11.5px] font-semibold transition-colors ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {tab === "videos" ? dict.studio.step2.shelfVideos : dict.studio.step2.shelfShorts}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-2.5">
                {shelfTab === "videos" ? (
                  videoMediaItems.length === 0 ? (
                    <p className="p-4 text-center text-[12px] text-[var(--text-muted)]">
                      {dict.studio.step2.emptyShelf}
                    </p>
                  ) : (
                    <div
                      className={
                        layoutMode === "gallery"
                          ? "grid grid-cols-2 gap-2"
                          : "flex flex-col gap-2"
                      }
                    >
                      {videoMediaItems.map((m) => {
                        const selected = activeMedia?.id === m.id && !selectedSegmentId;
                        const thumbUrl = m.hasThumbnail ? getMediaThumbUrl(project.id, m.id) : "";
                        const role = m.role ?? "raw";
                        const roleBadgeClass =
                          role === "produced"
                            ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                            : role === "short"
                              ? "border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                              : "border-slate-500/30 bg-slate-500/10 text-slate-600 dark:text-slate-300";
                        const roleLabel =
                          role === "produced"
                            ? dict.studio.step2.roleProduced
                            : role === "short"
                              ? dict.studio.step2.roleShort
                              : dict.studio.step2.roleRaw;
                        return (
                          <div
                            key={m.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setSelectedMediaId(m.id);
                              setSelectedSegmentId(null);
                              setFrameRatio(role === "short" ? "9:16" : "16:9");
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setSelectedMediaId(m.id);
                                setSelectedSegmentId(null);
                                setFrameRatio(role === "short" ? "9:16" : "16:9");
                              }
                            }}
                            className={`group flex cursor-pointer text-left transition-all rounded-xl border p-2 ${
                              layoutMode === "gallery" ? "flex-col gap-1.5" : "items-center gap-2.5"
                            } ${
                              selected
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_16px_-6px_rgba(244,63,94,0.55)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 hover:border-[var(--border-strong)]"
                            }`}
                          >
                            <div
                              className={`poster-fallback relative flex shrink-0 items-center justify-center overflow-hidden rounded-lg ${
                                layoutMode === "gallery" ? "aspect-video w-full" : "h-12 w-[72px]"
                              }`}
                            >
                              {thumbUrl ? (
                                <img src={thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                              ) : (
                                <Film className="h-4 w-4 text-white/35" />
                              )}
                              <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[9.5px] tabular-nums text-white backdrop-blur-sm">
                                {formatDuration(m.durationSec)}
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1">
                                <p className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                  {m.originalName || m.filename}
                                </p>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRequestDeleteMedia(m);
                                  }}
                                  title={dict.studio.step2.deleteMedia}
                                  aria-label={dict.studio.step2.deleteMedia}
                                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-all hover:bg-red-500/15 hover:text-red-500 group-hover:opacity-100"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                                <span className="tabular-nums">{formatBytes(m.sizeBytes)}</span>
                                <span className={`rounded-full border px-1.5 py-0 text-[9.5px] font-semibold ${roleBadgeClass}`}>
                                  {roleLabel}
                                </span>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : shortMediaItems.length === 0 && shortSegments.length === 0 ? (
                  <p className="p-4 text-center text-[12px] text-[var(--text-muted)]">
                    {dict.studio.step2.emptyShelf}
                  </p>
                ) : (
                  <div
                    className={
                      layoutMode === "gallery"
                        ? "grid grid-cols-2 gap-2"
                        : "flex flex-col gap-2"
                    }
                  >
                    {shortMediaItems.map((m) => {
                      const selected = activeMedia?.id === m.id && !selectedSegmentId;
                      const thumbUrl = m.hasThumbnail ? getMediaThumbUrl(project.id, m.id) : "";
                      return (
                        <div
                          key={m.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setSelectedMediaId(m.id);
                            setSelectedSegmentId(null);
                            setFrameRatio("9:16");
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setSelectedMediaId(m.id);
                              setSelectedSegmentId(null);
                              setFrameRatio("9:16");
                            }
                          }}
                          className={`group flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_16px_-6px_rgba(244,63,94,0.55)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="poster-fallback relative flex h-12 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-lg">
                            {thumbUrl ? (
                              <img src={thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <Film className="h-4 w-4 text-white/35" />
                            )}
                            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[9.5px] tabular-nums text-white backdrop-blur-sm">
                              {formatDuration(m.durationSec)}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-1">
                              <p className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                {m.originalName || m.filename}
                              </p>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRequestDeleteMedia(m);
                                }}
                                title={dict.studio.step2.deleteMedia}
                                aria-label={dict.studio.step2.deleteMedia}
                                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-all hover:bg-red-500/15 hover:text-red-500 group-hover:opacity-100"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                              <span className="tabular-nums">{formatBytes(m.sizeBytes)}</span>
                              <span className="rounded-full border border-rose-500/35 bg-rose-500/12 px-1.5 py-0 text-[9.5px] font-semibold text-rose-600 dark:text-rose-400">
                                {dict.studio.step2.roleShort}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                    {shortSegments.map((seg) => {
                      const selected = selectedSegmentId === seg.id;
                      const segMedia = project.media.find((m) => m.id === seg.mediaId);
                      const thumbUrl = segMedia?.hasThumbnail
                        ? getMediaThumbUrl(project.id, segMedia.id)
                        : "";
                      return (
                        <button
                          key={seg.id}
                          type="button"
                          onClick={() => handleSelectSegment(seg)}
                          className={`flex items-center gap-2.5 rounded-xl border p-2 text-left transition-all ${
                            selected
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_16px_-6px_rgba(244,63,94,0.55)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <div className="poster-fallback relative flex h-12 w-[72px] shrink-0 items-center justify-center overflow-hidden rounded-lg">
                            {thumbUrl ? (
                              <img src={thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                            ) : (
                              <Film className="h-4 w-4 text-white/35" />
                            )}
                            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 font-mono text-[9.5px] tabular-nums text-white backdrop-blur-sm">
                              {formatDuration(Math.max(0, seg.endSec - seg.startSec))}
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-[12px] font-semibold text-[var(--text-primary)]">
                                {seg.label}
                              </span>
                              <span className={`shrink-0 rounded-full px-1.5 py-0 font-mono text-[10px] font-semibold tabular-nums ${
                                seg.hookScore >= 90
                                  ? "bg-emerald-500/15 text-emerald-500"
                                  : "bg-[var(--accent-soft)] text-[var(--accent)]"
                              }`}>
                                {seg.hookScore}
                              </span>
                            </div>
                            <div className="mt-1 flex items-center justify-between text-[10px] tabular-nums text-[var(--text-muted)]">
                              <span>
                                {formatTimecode(seg.startSec)}–{formatTimecode(seg.endSec)}
                              </span>
                              <span
                                className={`rounded-full px-1.5 py-0 text-[9.5px] font-semibold ${
                                  seg.included
                                    ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                                    : "bg-amber-500/12 text-amber-500"
                                }`}
                              >
                                {seg.included ? dict.status.ready : dict.status.draft}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </aside>

            {/* CENTER STAGE: AMBIENT CINEMA ISLAND + FLOATING GLASS TRANSPORT */}
            <section className="wb-stage studio-island stage-cinema relative flex flex-col overflow-hidden border-white/10">
              {/* Floating Top Bar: Active Title + Version Switcher Pills + Aspect Pill */}
              <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex items-center justify-between gap-2">
                <div className="pointer-events-auto flex min-w-0 items-center gap-1.5">
                  <span className="truncate rounded-full border border-white/10 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/85 backdrop-blur-md">
                    {activeSegment ? activeSegment.label : activeMedia ? (activeMedia.originalName || activeMedia.filename) : project.title}
                  </span>
                  {revisionTargetId && (
                    <div className="flex shrink-0 items-center gap-0.5 rounded-full border border-white/12 bg-black/60 p-0.5 backdrop-blur-md">
                      {targetRevisions.length > 0 ? (
                        targetRevisions.map((rev) => {
                          const isActive = activeRevision?.id === rev.id;
                          return (
                            <button
                              key={rev.id}
                              type="button"
                              disabled={busyAction === "revise-switch"}
                              onClick={() => {
                                if (!isActive) void onActivateRevision(rev.id);
                              }}
                              title={rev.label}
                              className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums transition-colors ${
                                isActive
                                  ? "bg-[var(--accent)] text-white shadow-sm"
                                  : "text-white/65 hover:bg-white/12 hover:text-white"
                              }`}
                            >
                              v{rev.versionNumber}
                            </button>
                          );
                        })
                      ) : (
                        <span className="rounded-full bg-white/15 px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-white/90">
                          v1
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
                  {frameRatio === "9:16" && (
                    <button
                      type="button"
                      onClick={() => setShowSafeZone((prev) => !prev)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md transition-colors ${
                        showSafeZone
                          ? "border-[var(--accent)]/60 bg-[var(--accent)]/25 text-white"
                          : "border-white/12 bg-black/60 text-white/70 hover:text-white"
                      }`}
                      title={dict.shortsStudio.safeZoneToggle}
                    >
                      {showSafeZone ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      <span className="hidden sm:inline">{dict.shortsStudio.safeZoneToggle}</span>
                    </button>
                  )}
                  {frameRatio === "9:16" && activeShortPreview && (
                    <button
                      type="button"
                      onClick={() => setFocusPickMode((prev) => !prev)}
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold backdrop-blur-md transition-colors ${
                        focusPickMode
                          ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                          : "border-white/12 bg-black/60 text-white/70 hover:text-white"
                      }`}
                      title={dict.shortsStudio.clickStageHint}
                    >
                      <Crosshair className="h-3 w-3" />
                      <span>{language === "tr" ? "Odak Seç" : "Pick Focus"}</span>
                    </button>
                  )}
                  <div className="flex shrink-0 items-center gap-0.5 rounded-full border border-white/12 bg-black/60 p-0.5 backdrop-blur-md">
                    {(["16:9", "9:16"] as AspectRatio[]).map((ratio) => (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => {
                          setFrameRatio(ratio);
                          if (ratio === "9:16") {
                            setAiFormat("shorts");
                          } else {
                            setAiFormat("long");
                            setPreviewShortLoop(null);
                            setFocusPickMode(false);
                            setShortPreviewVideo(null);
                          }
                        }}
                        className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors ${
                          frameRatio === ratio ? "bg-white/20 text-white" : "text-white/60 hover:text-white"
                        }`}
                      >
                        {ratio === "16:9" ? dict.studio.step2.frame169 : dict.studio.step2.frame916}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Ambient Glow Video Canvas */}
              <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden px-4 pt-11 pb-2">
                {activeMedia && streamUrl ? (() => {
                  const stageShort = activeShortPreview ?? previewShortLoop;
                  const shortMode = stageShort?.framingMode ?? "roomy_crop";
                  const focusX = clamp(stageShort?.zoomFocusX ?? 0.5, 0.05, 0.95);
                  const focusY = clamp(stageShort?.zoomFocusY ?? 0.5, 0.05, 0.95);
                  const captionY = clamp(stageShort?.captionY ?? 0.76, 0.4, 0.88);
                  const hookY = clamp(stageShort?.hookY ?? 0.20, 0.08, 0.4);
                  const captionTheme = stageShort?.captionTheme ?? "viral_yellow";
                  const isRenderedPreviewActive = Boolean(
                    frameRatio === "9:16" && shortPreviewVideo && stageShort && shortPreviewVideo.shortId === stageShort.id
                  );
                  const activeVideoSrc = isRenderedPreviewActive && shortPreviewVideo ? shortPreviewVideo.url : streamUrl;
                  const isBlurredFrame =
                    !isRenderedPreviewActive &&
                    frameRatio === "9:16" &&
                    (shortMode === "blur_bg" || shortMode === "roomy_crop" || shortMode === "action_crop");
                  const innerFrameClass =
                    isRenderedPreviewActive
                      ? "relative h-full w-full"
                      : frameRatio !== "9:16"
                        ? "relative h-full w-full"
                        : shortMode === "blur_bg"
                          ? "relative z-10 w-full aspect-video overflow-hidden shadow-2xl ring-1 ring-white/15"
                          : shortMode === "roomy_crop"
                            ? "relative z-10 w-full aspect-[4/3] overflow-hidden shadow-2xl ring-1 ring-white/15"
                            : shortMode === "action_crop"
                              ? "relative z-10 w-full aspect-[9/10] overflow-hidden shadow-2xl ring-1 ring-white/15"
                              : "relative h-full w-full";
                  const videoClassName =
                    isRenderedPreviewActive
                      ? "h-full w-full cursor-pointer object-contain"
                      : frameRatio === "9:16" && shortMode === "full_fit"
                        ? "h-full w-full cursor-pointer object-contain"
                        : frameRatio === "9:16"
                          ? "h-full w-full cursor-pointer object-cover"
                          : "h-full w-full cursor-pointer object-contain";

                  const handleOverlayPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
                    if (!draggingOverlay || !stageFrameRef.current || !activeShortPreview) return;
                    const rect = stageFrameRef.current.getBoundingClientRect();
                    if (rect.height <= 0) return;
                    const ratio = clamp((e.clientY - rect.top) / rect.height, 0.05, 0.92);
                    if (draggingOverlay === "hook") {
                      const nextHookY = Math.round(clamp(ratio, 0.08, 0.4) * 100) / 100;
                      setActiveShortPreview((prev) => (prev && prev.id === activeShortPreview.id ? { ...prev, hookY: nextHookY } : prev));
                      setExternalLayoutPatch({ shortId: activeShortPreview.id, hookY: nextHookY, seq: Date.now() });
                    } else {
                      const nextCapY = Math.round(clamp(ratio, 0.4, 0.88) * 100) / 100;
                      setActiveShortPreview((prev) => (prev && prev.id === activeShortPreview.id ? { ...prev, captionY: nextCapY } : prev));
                      setExternalLayoutPatch({ shortId: activeShortPreview.id, captionY: nextCapY, seq: Date.now() });
                    }
                  };

                  const hookColorClass =
                    captionTheme === "neon_cyber"
                      ? "text-cyan-300"
                      : captionTheme === "cinematic_clean"
                        ? "text-white"
                        : "text-[#ffef00]";
                  const karaokeActiveClass =
                    captionTheme === "neon_cyber"
                      ? "text-cyan-300"
                      : captionTheme === "cinematic_clean"
                        ? "text-amber-200"
                        : "text-[#ffef00]";
                  const karaokeBoxClass =
                    captionTheme === "pop_box"
                      ? "rounded-md bg-[#14101c]/90 px-2.5 py-0.5 ring-1 ring-rose-500/50"
                      : "";
                  const hookBoxClass =
                    captionTheme === "pop_box"
                      ? "rounded-md bg-[#14101c]/90 px-2.5 py-0.5 ring-1 ring-amber-400/50"
                      : "";

                  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
                    if (frameRatio !== "9:16" || !activeShortPreview || isRenderedPreviewActive) return;
                    if (!e.altKey && !focusPickMode) return;
                    e.preventDefault();
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width <= 0 || rect.height <= 0) return;
                    const x = Math.round(clamp((e.clientX - rect.left) / rect.width, 0.05, 0.95) * 100) / 100;
                    const y = Math.round(clamp((e.clientY - rect.top) / rect.height, 0.05, 0.95) * 100) / 100;
                    setExternalFocusPoint({ shortId: activeShortPreview.id, x, y });
                    setActiveShortPreview((prev) =>
                      prev && prev.id === activeShortPreview.id
                        ? { ...prev, zoomFocusX: x, zoomFocusY: y }
                        : prev
                    );
                    setFocusPickMode(false);
                    setFocusConfirmVisible(true);
                    if (focusConfirmTimerRef.current !== null) {
                      window.clearTimeout(focusConfirmTimerRef.current);
                    }
                    focusConfirmTimerRef.current = window.setTimeout(() => {
                      setFocusConfirmVisible(false);
                      focusConfirmTimerRef.current = null;
                    }, 1800);
                  };

                  return (
                    <div
                      ref={stageFrameRef}
                      onPointerMove={handleOverlayPointerMove}
                      onPointerUp={() => setDraggingOverlay(null)}
                      onPointerLeave={() => setDraggingOverlay(null)}
                      className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-white/12 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.85),0_0_50px_-18px_rgba(244,63,94,0.28)] ${
                        frameRatio === "9:16"
                          ? "h-full max-h-full aspect-[9/16] bg-[#09090b]"
                          : "w-full h-full max-w-full max-h-full aspect-video bg-black"
                      }`}
                    >
                      {/* Real dark blurred studio backdrop for blur_bg / roomy_crop / action_crop */}
                      {isBlurredFrame && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0 overflow-hidden bg-[#120d14]"
                        >
                          <div className="absolute -inset-8 bg-[radial-gradient(circle_at_30%_25%,rgba(244,63,94,0.28),transparent_52%),radial-gradient(circle_at_75%_75%,rgba(99,102,241,0.26),transparent_54%),linear-gradient(180deg,rgba(15,15,20,0.92)_0%,rgba(24,18,28,0.65)_50%,rgba(12,12,16,0.94)_100%)] blur-2xl" />
                          <div className="absolute inset-0 bg-black/35 backdrop-blur-xl" />
                        </div>
                      )}

                      <div
                        className={`${innerFrameClass} ${focusPickMode && frameRatio === "9:16" ? "cursor-crosshair" : ""}`}
                        onClickCapture={handleStageClick}
                      >
                        <video
                          ref={videoRef}
                          key={activeVideoSrc}
                          src={activeVideoSrc}
                          onLoadedMetadata={(e) => {
                            const dur = e.currentTarget.duration || 0;
                            setDuration(dur);
                            if (pendingSeekRef.current !== null) {
                              const target = clamp(pendingSeekRef.current, 0, dur || pendingSeekRef.current);
                              e.currentTarget.currentTime = target;
                              setCurrentTime(target);
                              pendingSeekRef.current = null;
                            }
                            if (pendingPlayRef.current) {
                              pendingPlayRef.current = false;
                              void e.currentTarget.play().catch(() => {});
                            }
                          }}
                          onTimeUpdate={handleTimeUpdate}
                          onPlay={() => setIsPlaying(true)}
                          onPause={() => setIsPlaying(false)}
                          onClick={() => void handleTogglePlay()}
                          style={
                            frameRatio === "9:16" && shortMode !== "full_fit"
                              ? { objectPosition: `${Math.round(focusX * 100)}% ${Math.round(focusY * 100)}%` }
                              : undefined
                          }
                          className={videoClassName}
                        />

                        {/* Click-to-Track Crosshair Pin (only visible while picking focus or briefly confirming) */}
                        {frameRatio === "9:16" &&
                          activeShortPreview &&
                          !isRenderedPreviewActive &&
                          (focusPickMode || focusConfirmVisible) && (
                          <div
                            className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-opacity"
                            style={{ left: `${focusX * 100}%`, top: `${focusY * 100}%` }}
                          >
                            <div className="relative flex h-6 w-6 items-center justify-center rounded-full border border-[var(--accent)] bg-[var(--accent)]/20 shadow-[0_0_12px_rgba(244,63,94,0.6)]">
                              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                              <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[var(--accent)]/80" />
                              <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-[var(--accent)]/80" />
                            </div>
                            {activeShortPreview.trackingTarget && (
                              <span className="absolute left-7 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-[var(--accent)]/60 bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white backdrop-blur-sm">
                                {activeShortPreview.trackingTarget}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Split Zoom Guide Border */}
                      {frameRatio === "9:16" && shortMode === "split_zoom" && (
                        <div className="pointer-events-none absolute inset-0 z-20">
                          <div className="absolute inset-x-0 top-[55%] border-t-2 border-dashed border-[var(--accent)]/80" />
                          <span className="absolute left-2 top-8 rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-semibold text-white/90">
                            {language === "tr" ? "Üst 55% · Yakın Odak" : "Top 55% · Zoom Focus"}
                          </span>
                          <span className="absolute left-2 top-[57%] rounded bg-black/65 px-1.5 py-0.5 text-[9px] font-semibold text-white/90">
                            {language === "tr" ? "Alt 45% · Geniş Açı" : "Bottom 45% · Wide View"}
                          </span>
                        </div>
                      )}

                      {/* Real 5s Rendered Effect Preview Banner */}
                      {isRenderedPreviewActive && (
                        <div className="absolute inset-x-2 top-2 z-40 flex items-center justify-between gap-2 rounded-lg border border-emerald-400/50 bg-black/80 px-2.5 py-1 text-[10px] font-semibold text-emerald-300 backdrop-blur-md">
                          <span>{language === "tr" ? "5 sn Gerçek Efekt Önizlemesi" : "5s Real Effect Preview"}</span>
                          <button
                            type="button"
                            onClick={() => setShortPreviewVideo(null)}
                            className="rounded bg-white/15 px-1.5 py-0.5 text-[9.5px] font-bold text-white hover:bg-white/25"
                          >
                            {language === "tr" ? "Ham Kayda Dön" : "Back to Raw"}
                          </button>
                        </div>
                      )}

                      {/* Active Framing Mode Badge */}
                      {!isRenderedPreviewActive && frameRatio === "9:16" && stageShort && (
                        <div className="pointer-events-none absolute inset-x-0 top-2 z-30 flex justify-center px-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/65 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                            <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                            {dict.shortsStudio.framing[shortMode]}
                          </span>
                        </div>
                      )}

                      {/* Live HUD PiP Corner Preview */}
                      {!isRenderedPreviewActive && frameRatio === "9:16" && stageShort?.hudPip?.enabled && (
                        <div
                          className={`pointer-events-none absolute z-[26] flex h-12 w-20 items-center justify-center rounded-md border-2 border-white/75 bg-black/75 text-[8.5px] font-bold uppercase tracking-wider text-amber-300 shadow-lg ${
                            stageShort.hudPip.corner === "top_left"
                              ? "left-2.5 top-[15%]"
                              : stageShort.hudPip.corner === "bottom_left"
                                ? "bottom-[36%] left-2.5"
                                : stageShort.hudPip.corner === "bottom_right"
                                  ? "bottom-[36%] right-9"
                                  : "right-2.5 top-[15%]"
                          }`}
                        >
                          HUD PiP
                        </div>
                      )}

                      {/* Draggable Live Top Hook Banner Preview */}
                      {!isRenderedPreviewActive && frameRatio === "9:16" && stageShort && stageShort.showHookBanner !== false && stageShort.hookText.trim().length > 0 && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDraggingOverlay("hook");
                          }}
                          title={language === "tr" ? "Yukarı / aşağı sürükleyerek kanca konumunu ayarla" : "Drag vertically to adjust hook position"}
                          style={{ top: `${Math.round(hookY * 100)}%` }}
                          className="absolute inset-x-3 z-[27] flex -translate-y-1/2 cursor-ns-resize select-none justify-center px-2 text-center"
                        >
                          <span
                            className={`line-clamp-2 text-[13px] font-black uppercase tracking-wide ${hookColorClass} ${hookBoxClass}`}
                            style={{
                              textShadow:
                                "-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 6px rgba(0,0,0,0.9)"
                            }}
                          >
                            {stageShort.hookText.trim().slice(0, 44).toLocaleUpperCase("tr-TR")}
                          </span>
                        </div>
                      )}

                      {/* Draggable Live Kinetic Karaoke Placement Preview (default lower bokeh shelf 76% Y!) */}
                      {!isRenderedPreviewActive && frameRatio === "9:16" && stageShort && stageShort.captions !== "off" && stageShort.animatedCaptions && (
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDraggingOverlay("caption");
                          }}
                          title={language === "tr" ? "Yukarı / aşağı sürükleyerek altyazı yüksekliğini ayarla" : "Drag vertically to adjust subtitle height"}
                          style={{ top: `${Math.round(captionY * 100)}%` }}
                          className="absolute inset-x-3 z-[27] flex -translate-y-1/2 cursor-ns-resize select-none justify-center px-3 text-center"
                        >
                          <span
                            className={`text-[13px] font-black uppercase tracking-wide text-white ${karaokeBoxClass}`}
                            style={{
                              textShadow:
                                "-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 6px rgba(0,0,0,0.9)"
                            }}
                          >
                            <span className={`mr-1.5 inline-block scale-110 ${karaokeActiveClass}`}>KARAOKE</span>
                            <span>ALTYAZI</span>
                          </span>
                        </div>
                      )}

                      {/* Pick Focus Mode Banner */}
                      {frameRatio === "9:16" && focusPickMode && (
                        <div className="pointer-events-none absolute inset-x-2 bottom-2 z-30 flex justify-center">
                          <span className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[9.5px] font-semibold text-white shadow-lg">
                            {language === "tr" ? "Karakterin üstüne tıkla" : "Click on the character"}
                          </span>
                        </div>
                      )}

                      {/* Optional YouTube Shorts Safe-Zone Overlay */}
                      {frameRatio === "9:16" && showSafeZone && (
                        <div className="pointer-events-none absolute inset-0 z-[25]">
                          <div className="absolute inset-x-0 top-0 h-[20%] border-b border-dashed border-amber-400/75 bg-amber-400/10">
                            <span className="absolute bottom-1 left-2 text-[8.5px] font-semibold uppercase tracking-wide text-amber-300">
                              {language === "tr" ? "Hook Alanı (20%)" : "Hook Zone (20%)"}
                            </span>
                          </div>
                          <div className="absolute bottom-[35%] right-0 top-[20%] w-[18%] border-l border-dashed border-rose-400/75 bg-rose-400/10">
                            <span className="absolute right-1 top-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap text-[8px] font-semibold uppercase text-rose-300">
                              UI
                            </span>
                          </div>
                          <div className="absolute inset-x-0 bottom-0 h-[35%] border-t border-dashed border-rose-400/75 bg-rose-400/12">
                            <span className="absolute left-2 top-1 text-[8.5px] font-semibold uppercase tracking-wide text-rose-300">
                              {language === "tr" ? "YouTube UI (35%)" : "YouTube UI (35%)"}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })() : (
                  <div className="flex flex-col items-center gap-2.5 text-center text-white/65">
                    <Film className="h-10 w-10 opacity-40" />
                    <p className="text-[12.5px]">{dict.studio.step2.noPreviewMedia}</p>
                    <button
                      type="button"
                      onClick={() => onStepChange(1)}
                      className="btn-crimson mt-1 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold"
                    >
                      {dict.studio.steps[1]}
                    </button>
                  </div>
                )}
              </div>

              {/* Sleek Floating Glass Transport Bar */}
              <div className="mx-3 mb-3 flex shrink-0 flex-wrap items-center gap-2.5 rounded-xl border border-white/10 bg-black/55 px-3 py-2 text-white backdrop-blur-xl">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => jumpSegment(-1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
                    title="Previous"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTogglePlay()}
                    className="btn-crimson flex h-8 w-8 items-center justify-center rounded-full"
                    title="Play / Pause"
                  >
                    {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpSegment(1)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
                    title="Next"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>

                <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-white/90">
                  {formatTimecode(currentTime)} <span className="text-white/40">/</span> {formatTimecode(duration)}
                </span>

                <input
                  type="range"
                  min={0}
                  max={Math.max(duration, 1)}
                  step={0.1}
                  value={Math.min(currentTime, Math.max(duration, 1))}
                  onChange={(e) => handleSeek(Number(e.target.value))}
                  className="accent-slider min-w-[60px] flex-1 cursor-pointer"
                />

                <div className="stage-volume-wrap flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMuted((prev) => !prev)}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-white/75 hover:bg-white/10 hover:text-white"
                    title={dict.studio.step2.volume}
                  >
                    {muted || volume === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      setVolume(Number(e.target.value));
                      setMuted(false);
                    }}
                    className="accent-slider w-14 cursor-pointer"
                  />
                </div>

                <span className="hidden rounded-md border border-white/15 bg-white/8 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white/80 sm:inline">
                  {activeMedia?.height ? `${activeMedia.height}p` : "1080p"}
                </span>

                <button
                  type="button"
                  onClick={() => setLoopActiveClip((prev) => !prev)}
                  className={`flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                    loopActiveClip
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-white/15 text-white/75 hover:bg-white/10 hover:text-white"
                  }`}
                  title={loopActiveClip ? dict.studio.step2.stopLoop : dict.studio.step2.playClipLoop}
                >
                  <Repeat className="h-3 w-3" />
                </button>
              </div>
            </section>

            {/* RIGHT RAIL: CONTEXT-AWARE FLOATING ISLANDS */}
            <aside className="wb-tools flex flex-col gap-3 overflow-y-auto pr-0.5">
              <EditReview onPreview={cuts => { videoRef.current?.pause(); setPreview(cuts); }} jobs={jobs} project={project} language={language} dirty={segmentsDirty || pkgDirty} onApply={onProjectUpdated} />
              {project.channelId && segmentsDraft.some(s=>s.included) && <RetentionPanel project={project} key={project.channelId} channelId={project.channelId} language={language} segments={segmentsDraft.filter(s=>s.included)}
                onSeek={seconds=>{videoRef.current?.pause();setPreviewStart(seconds);setPreview(segmentsDraft);}}/>}
              {/* ── RAW RECORDING: Ham Kayıttan Üret FIRST, NO Revision card ── */}
              {isRawSelected && (
                <div className="studio-island shrink-0 space-y-2.5 p-4">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                      <Sparkles className="h-3.5 w-3.5" />
                    </div>
                    <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step2.rawGenerateTitle}
                    </h3>
                  </div>

                  {/* Two Unmistakable Tabs: Uzun Video Üret (16:9) | Shorts Üret (9:16) */}
                  <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setAiFormat("long");
                        setFrameRatio("16:9");
                      }}
                      className={`rounded-lg px-2 py-2 text-[11px] font-semibold leading-tight transition-colors ${
                        aiFormat !== "shorts"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {dict.studio.step2.rawTabLong}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiFormat("shorts");
                        setFrameRatio("9:16");
                      }}
                      className={`rounded-lg px-2 py-2 text-[11px] font-semibold leading-tight transition-colors ${
                        aiFormat === "shorts"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                          : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {dict.studio.step2.rawTabShorts}
                    </button>
                  </div>

                  {/* Filtered Blueprint Dropdown (long video only; Shorts uses ShortsStudioPanel below) */}
                  {aiFormat !== "shorts" && (
                  <>
                  <div>
                    <span className="flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                      <Layers className="h-3 w-3 text-[var(--text-muted)]" />
                      {dict.studio.step2.blueprintLabel}
                    </span>
                    <select
                      aria-label={dict.studio.step2.blueprintLabel}
                      title={selectedBlueprint?.name}
                      value={selectedBlueprintId}
                      onChange={(e) => setSelectedBlueprintId(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="">{dict.studio.step2.blueprintDefault}</option>
                      {filteredRawBlueprints.map((bp) => (
                        <option key={bp.id} value={bp.id}>
                          {bp.name}
                        </option>
                      ))}
                    </select>
                    {filteredRawBlueprints.length === 0 && (
                      <p className="mt-1 text-[10.5px] text-[var(--text-muted)]">
                        {dict.studio.step2.noFilteredBlueprints}
                      </p>
                    )}
                  </div>

                  {selectedBlueprint && (
                    <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 text-[11px] text-[var(--text-secondary)]">
                      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2">
                        <Clock className="size-3.5 text-[var(--accent)]" />
                        <strong className="tabular-nums text-[var(--text-primary)]">{formatDuration(selectedBlueprint.targetDurationSec)}</strong>
                        <span>{selectedBlueprint.structure.length} {language === "tr" ? "blok" : "blocks"}</span>
                        <ChevronDown className="ml-auto size-4 group-open:rotate-180" />
                      </summary>
                      <div className="space-y-1.5 px-3 pb-3">
                        {selectedBlueprint.structure.map(block => (
                          <div key={block.id} className="flex justify-between gap-2">
                            <span className="break-words">{block.label}</span>
                            <span className="shrink-0 tabular-nums">{block.durationSec ? formatDuration(block.durationSec) : "—"}</span>
                          </div>
                        ))}
                        <p className="max-h-20 overflow-y-auto whitespace-pre-wrap break-words border-t border-[var(--border-subtle)] pt-2">{selectedBlueprint.rulesText}</p>
                      </div>
                    </details>
                  )}

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1"><SlidersHorizontal className="size-3.5" />{dict.studio.step2.paceLabel}</span>
                    <div className="flex flex-1 rounded-lg bg-[var(--bg-elevated)] p-1">
                      {(["fast", "balanced", "story"] as const).map(pace => (
                        <button key={pace} type="button" aria-pressed={(approvedAdvice?.pace ?? aiPace) === pace} onClick={() => { setAdvice(null); setAiPace(pace); }}
                          className="flex-1 rounded-md px-2 py-1 font-medium hover:text-[var(--text-primary)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]">
                          {dict.pace[pace]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Optional Short Note Input */}
                  <div>
                    <input
                      type="text"
                      value={aiNote}
                      onChange={(e) => setAiNote(e.target.value)}
                      placeholder={dict.studio.step2.rawNotePlaceholder}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  {controls}

                  {project.media.length === 0 && (
                    <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                      {dict.studio.step2.needMediaWarning}
                    </p>
                  )}

                  {/* Analysis status / trigger row before AI Kurgu */}
                  {activeMedia && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                        <Activity className={`h-3.5 w-3.5 shrink-0 ${activeAnalysis ? "text-emerald-500" : "text-[var(--text-muted)]"}`} />
                        <span className="truncate font-medium text-[var(--text-secondary)]">
                          {activeAnalysis
                            ? `${dict.studio.step2.analysisReady} (${activeAnalysis.moments.length})`
                            : isAnalyzingActive
                              ? dict.studio.step2.analyzingVideo
                              : "Audio + Motion + Speech"}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isAnalyzingActive}
                        onClick={() => void handleRunAnalyze(activeMedia.id, Boolean(activeAnalysis))}
                        className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                      >
                        {isAnalyzingActive ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        {activeAnalysis ? dict.studio.step2.reanalyzeBtn : dict.studio.step2.analyzeVideoBtn}
                      </button>
                    </div>
                  )}

                  {activeAnalysis && activeAnalysis.moments.length > 0 && (
                    <details className="group text-[11px] text-[var(--text-secondary)]">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5">
                        <ListVideo className="size-4 text-[var(--accent)]" />
                        {language === "tr" ? "Sahneleri incele" : "Explore scenes"}
                        <span className="ml-auto truncate text-[10px]">{analyzedModel}</span>
                        <ChevronDown className="size-3.5 group-open:rotate-180" />
                      </summary>
                      <div className="my-2 flex flex-wrap gap-1">
                        {(["all", "comedy", "action", "reaction", "story"] as const).map(kind => {
                          const count = activeAnalysis.moments.filter(m => kind === "all" || m.kind === kind).length;
                          return (
                            <button type="button" key={kind} disabled={!count} aria-pressed={momentFilter === kind}
                              onClick={() => setMomentFilter(kind)}
                              className="rounded-md bg-[var(--bg-elevated)] px-2 py-1 disabled:opacity-50 aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]">
                              {dict.studio.step2.momentKinds[kind]} {count}
                            </button>
                          );
                        })}
                      </div>
                      {voteError && <p role="alert">{language==="tr"?"Tercih kaydedilemedi. Analizi yenile.":"Could not save this vote. Refresh the analysis."}</p>}
                      <div key={momentFilter} className="max-h-40 overflow-y-auto">
                        {activeAnalysis.moments.filter(m => momentFilter === "all" || m.kind === momentFilter).map(m => (
                          <div key={m.id} className="flex items-center gap-1">
                          <button type="button" onClick={() => handleSeekAndPlay(m.startSec)}
                            className="flex w-full items-center gap-2 border-t border-[var(--border-subtle)] py-2 text-left hover:text-[var(--accent)]">
                            <Play className="size-3 shrink-0" />
                            <span className="tabular-nums">{formatDuration(m.startSec)}</span>
                            {m.turns?.length ? <span className="block max-h-28 overflow-auto">{m.turns.map((turn,i)=><span key={i} className="block break-words py-0.5 text-[var(--text-primary)]"><strong className={turn.role==="mic"?"text-[var(--accent)]":"text-[var(--text-secondary)]"}>{turn.speakerLabel}{turn.uncertain ? " (?)" : ""}</strong> {turn.text}</span>)}</span> : <span className="line-clamp-2">{m.transcript || dict.studio.step2.momentKinds[m.kind]}</span>}
                            <span className="ml-auto tabular-nums">{m.score}</span>
                          </button>
                          {memory && <div className="flex shrink-0 flex-col">{[1,-1].map(value=>{
                            const peakMs=Math.round(m.peakSec*1000);
                            const Icon=value===1?ThumbsUp:ThumbsDown;
                            const title=language==="tr"?(value>0?"Buna benzer daha çok sahne":"Buna benzer daha az sahne"):(value>0?"More like this":"Less like this");
                            return <button key={value} type="button" title={title} aria-label={title} aria-pressed={memory.votes[peakMs]===value}
                              disabled={voting} className="rounded-md p-1.5 hover:bg-[var(--bg-elevated)] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]"
                              onClick={()=>void rateScene(peakMs,value)}><Icon className="size-3.5"/></button>
                          })}</div>}</div>
                        ))}
                      </div>
                    </details>
                  )}

                  {/* Dominant Crimson CTA + 1-line hint */}
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      disabled={busyAction === "ai" || isAiRunning || segmentsDirty || pkgDirty || isAnalyzingActive || project.media.length === 0}
                      onClick={() => {
                        generate(activeMedia?.id ?? null);
                      }}
                      className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
                    >
                      {isAiRunning ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Sparkles className="h-4 w-4" />
                      )}
                      {isAiRunning
                        ? dict.studio.step2.generating
                        : dict.studio.step2.rawCtaLong}
                    </button>
                    <p className="text-center text-[11px] leading-snug text-[var(--text-muted)]">
                      {dict.studio.step2.rawCtaHint}
                    </p>
                  </div>
                  </>
                  )}
                </div>
              )}

              {/* ── RAW RECORDING + SHORTS TAB: Shorts Director 3.0 ── */}
              {isRawSelected && (aiFormat === "shorts" || frameRatio === "9:16") && activeMedia && (
                <ShortsStudioPanel
                  project={project}
                  sourceMediaId={activeMedia.id}
                  blueprints={blueprints}
                  selectedBlueprintId={shortsBlueprintId}
                  onSelectBlueprintId={setShortsBlueprintId}
                  onOpenNewBlueprint={() => setShortsWorkshopOpen(true)}
                  currentTimeSec={currentTime}
                  language={language}
                  dict={dict}
                  isGeneratingShorts={isGeneratingShorts}
                  onSeekToShort={handleSeekToShort}
                  onProjectRefresh={refreshProjectFromServer}
                  onNotify={onNotify}
                  onActiveShortChange={setActiveShortPreview}
                  externalFocusPoint={externalFocusPoint}
                  externalLayoutPatch={externalLayoutPatch}
                  onPreviewVideoUrl={setShortPreviewVideo}
                />
              )}

              {/* ── Onay & İşlemler (strictly 16:9 long-video only; never competes with 9:16 Shorts Director) ── */}
              {frameRatio !== "9:16" && aiFormat !== "shorts" && (!isRawSelected || segmentsDraft.length > 0) && (
                <div className="studio-island shrink-0 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step2.actionsTitle}
                    </h3>
                    {segmentsDirty && (
                      <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-500">
                        •
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busyAction === "render" || isRenderRunning || project.media.length === 0}
                    onClick={() => void handleRenderNow()}
                    className="btn-crimson mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
                  >
                    {isRenderRunning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    {isRenderRunning ? dict.studio.step2.rendering : dict.studio.step2.renderButton}
                  </button>

                  <div className="mt-2.5 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!segmentsDirty}
                      onClick={() => void handleSaveSegments()}
                      className="flex items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-45"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {dict.studio.saveChanges}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStepChange(3)}
                      className="flex items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11.5px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {dict.studio.step2.goPackage}
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}

              {/* ── PRODUCED VIDEO: Shorts Studio 2.0 ── */}
              {isProducedSelected && activeMedia && (
                <ShortsStudioPanel
                  project={project}
                  sourceMediaId={activeMedia.id}
                  blueprints={blueprints}
                  selectedBlueprintId={shortsBlueprintId}
                  onSelectBlueprintId={setShortsBlueprintId}
                  onOpenNewBlueprint={() => setShortsWorkshopOpen(true)}
                  currentTimeSec={currentTime}
                  language={language}
                  dict={dict}
                  isGeneratingShorts={isGeneratingShorts}
                  onSeekToShort={handleSeekToShort}
                  onProjectRefresh={refreshProjectFromServer}
                  onNotify={onNotify}
                  onActiveShortChange={setActiveShortPreview}
                  externalFocusPoint={externalFocusPoint}
                  externalLayoutPatch={externalLayoutPatch}
                  onPreviewVideoUrl={setShortPreviewVideo}
                />
              )}

              {shortsWorkshopOpen && project.channelId && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
                  <div className="relative max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 shadow-2xl">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                        {language === "tr" ? "Yeni Shorts Blueprint" : "New Shorts Blueprint"}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShortsWorkshopOpen(false)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <BlueprintWorkshop
                      key="shorts-studio-workshop"
                      language={language}
                      channelId={project.channelId}
                      kind="short"
                      project={project}
                      onUse={(bp) => {
                        usePlan(bp, true);
                        setShortsWorkshopOpen(false);
                      }}
                      onSaved={(bp) => {
                        usePlan(bp, false);
                        setShortsWorkshopOpen(false);
                      }}
                    />
                  </div>
                </div>
              )}

              {/* ── SELECTED SEGMENT EDITOR & REAL MOMENTS SWAPPER ── */}
              {activeSegment && (
                <div className="studio-island shrink-0 space-y-3 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                      </div>
                      <h3 className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step2.segmentEditorTitle}
                      </h3>
                    </div>
                    {activeSegment.assetPath && (
                      <span className="shrink-0 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        {dict.studio.step2.assetBadge}
                      </span>
                    )}
                  </div>

                  {/* Editable Segment Name */}
                  <div>
                    <label className="text-[11px] font-medium text-[var(--text-secondary)]">
                      {dict.studio.step2.segmentLabel}
                    </label>
                    <input
                      type="text"
                      value={activeSegment.label}
                      onChange={(e) => updateSegment(activeSegment.id, { label: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>

                  {/* Start & End Controls with Playhead Capture */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-2">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="text-[var(--text-muted)]">{dict.studio.step2.segmentStart}</span>
                        <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatTimecode(activeSegment.startSec)}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {([-5, -1, 1, 5] as const).map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => {
                              const next = clamp(activeSegment.startSec + delta, 0, Math.max(0, activeSegment.endSec - 0.5));
                              updateSegment(activeSegment.id, { startSec: Number(next.toFixed(1)) });
                            }}
                            className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[9.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = clamp(currentTime, 0, Math.max(0, activeSegment.endSec - 0.5));
                          updateSegment(activeSegment.id, { startSec: Number(next.toFixed(1)) });
                        }}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 font-mono text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        {dict.studio.step2.setStartPlayhead}
                      </button>
                    </div>

                    <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-2">
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="text-[var(--text-muted)]">{dict.studio.step2.segmentEnd}</span>
                        <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                          {formatTimecode(activeSegment.endSec)}
                        </span>
                      </div>
                      <div className="flex items-center gap-0.5">
                        {([-5, -1, 1, 5] as const).map((delta) => (
                          <button
                            key={delta}
                            type="button"
                            onClick={() => {
                              const next = Math.max(activeSegment.startSec + 0.5, activeSegment.endSec + delta);
                              updateSegment(activeSegment.id, { endSec: Number(next.toFixed(1)) });
                            }}
                            className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[9.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const next = Math.max(activeSegment.startSec + 0.5, currentTime);
                          updateSegment(activeSegment.id, { endSec: Number(next.toFixed(1)) });
                        }}
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 font-mono text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        {dict.studio.step2.setEndPlayhead}
                      </button>
                    </div>
                  </div>

                  {/* External Asset Indicator OR Real Moments Swapper */}
                  {activeSegment.assetPath ? (
                    <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-600 dark:text-emerald-400">
                      <span className="font-semibold">{dict.studio.step2.assetBadge}:</span>{" "}
                      <span className="break-all font-mono text-[10px] opacity-90">
                        {activeSegment.assetPath.split(/[\\/]/).pop() || activeSegment.assetPath}
                      </span>
                    </div>
                  ) : (
                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--text-primary)]">
                        <Activity className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {dict.studio.step2.swapTitle}
                      </span>
                      {activeAnalysis && (
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {activeAnalysis.moments.length}
                          </span>
                          <button
                            type="button"
                            disabled={!activeMedia || isAnalyzingActive}
                            onClick={() => activeMedia && void handleRunAnalyze(activeMedia.id, true)}
                            title={dict.studio.step2.reanalyzeBtn}
                            className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                          >
                            {isAnalyzingActive ? (
                              <Loader2 className="h-2.5 w-2.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-2.5 w-2.5" />
                            )}
                            <span>{dict.studio.step2.reanalyzeBtn}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {!activeAnalysis ? (
                      <button
                        type="button"
                        disabled={!activeMedia || isAnalyzingActive}
                        onClick={() => activeMedia && void handleRunAnalyze(activeMedia.id)}
                        className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-[11.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                      >
                        {isAnalyzingActive ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {isAnalyzingActive
                          ? dict.studio.step2.analyzingVideo
                          : dict.studio.step2.analyzeVideoBtn}
                      </button>
                    ) : (
                      <>
                        {/* Category filter chips */}
                        <div className="flex flex-wrap gap-1">
                          {(["all", "comedy", "action", "reaction", "story"] as const).map((k) => {
                            const selected = momentFilter === k;
                            return (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setMomentFilter(k)}
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  selected
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {dict.studio.step2.momentKinds[k]}
                              </button>
                            );
                          })}
                        </div>

                        {/* Subtle stats row: Whisper model basename + per-category counts */}
                        {(() => {
                          const counts = { comedy: 0, action: 0, reaction: 0, story: 0 };
                          for (const item of activeAnalysis.moments) {
                            if (item.kind in counts) counts[item.kind] += 1;
                          }
                          const modelPath = activeAnalysis.stats.whisperUsed
                            ? activeAnalysis.stats.whisperModelPath
                            : null;
                          const modelBase = modelPath
                            ? modelPath.split(/[\\/]/).pop()?.replace(/\.bin$/i, "") ?? null
                            : null;
                          return (
                            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-lg bg-[var(--bg-elevated)]/40 px-2 py-1 text-[9.5px] tabular-nums text-[var(--text-muted)]">
                              <span className="truncate">
                                {dict.studio.step2.momentKinds.comedy}: {counts.comedy} ·{" "}
                                {dict.studio.step2.momentKinds.action}: {counts.action} ·{" "}
                                {dict.studio.step2.momentKinds.reaction}: {counts.reaction} ·{" "}
                                {dict.studio.step2.momentKinds.story}: {counts.story}
                              </span>
                              {modelBase && (
                                <span className="shrink-0 font-mono text-[9px] text-[var(--text-secondary)]">
                                  {dict.studio.step2.analysisModelLabel}: {modelBase}
                                </span>
                              )}
                            </div>
                          );
                        })()}

                        {(() => {
                          const filteredMoments = activeAnalysis.moments
                            .filter((m) => momentFilter === "all" || m.kind === momentFilter);
                          if (filteredMoments.length === 0) {
                            return (
                              <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-center text-[11px] text-[var(--text-muted)]">
                                {dict.studio.step2.analysisNoMoments}
                              </p>
                            );
                          }
                          return (
                            <div className="max-h-[210px] space-y-1.5 overflow-y-auto pr-0.5">
                              {filteredMoments.map((m) => (
                                <div
                                  key={m.id}
                                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2 space-y-1.5"
                                >
                                  <div className="flex items-center justify-between gap-1.5">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-primary)]">
                                        {formatTimecode(m.startSec)}
                                      </span>
                                      <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-1.5 py-0 text-[9.5px] font-semibold text-[var(--accent)]">
                                        {dict.studio.step2.momentKinds[m.kind]}
                                      </span>
                                      {m.lowMotion && (
                                        <span className="shrink-0 rounded bg-slate-500/15 px-1 py-0 text-[9px] text-[var(--text-muted)]">
                                          {dict.studio.step2.analysisLowMotion}
                                        </span>
                                      )}
                                    </div>
                                    <span className="shrink-0 font-mono text-[10px] font-bold tabular-nums text-emerald-500">
                                      {m.score}
                                    </span>
                                  </div>
                                  {m.transcript && (
                                    <p className="line-clamp-2 text-[10.5px] leading-snug text-[var(--text-secondary)]">
                                      “{m.transcript}”
                                    </p>
                                  )}
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleSeekAndPlay(m.startSec)}
                                      className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1 text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                    >
                                      <Play className="h-2.5 w-2.5" />
                                      {dict.studio.step2.watchMoment}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextStart = Number(m.startSec.toFixed(1));
                                        const nextEnd = Number(m.endSec.toFixed(1));
                                        const nextScore = Math.round(m.score);
                                        const nextSegments = segmentsDraft.map((seg) =>
                                          seg.id === activeSegment.id
                                            ? { ...seg, startSec: nextStart, endSec: nextEnd, hookScore: nextScore }
                                            : seg
                                        );
                                        setSegmentsDraft(nextSegments);
                                        setSegmentsDirty(false);
                                        void onUpdateProject({ segments: nextSegments });
                                        handleSeekAndPlay(nextStart);
                                        onNotify("success", dict.studio.step2.swappedToast);
                                      }}
                                      className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-[var(--accent)] py-1 text-[10.5px] font-semibold text-white hover:opacity-90"
                                    >
                                      <RefreshCw className="h-2.5 w-2.5" />
                                      {dict.studio.step2.swapMoment}
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          );
                        })()}
                      </>
                    )}
                  </div>
                  )}
                </div>
              )}

              {/* ── PRODUCED / SHORT ONLY: Collapsible Revision & Versioning ── */}
              {!isRawSelected && revisionTargetType && revisionTargetId && (
                <div className="studio-island shrink-0 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setRevisionOpen((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-elevated)]/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                        <Wand2 className="h-3.5 w-3.5" />
                      </div>
                      <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {isShortSelected
                          ? dict.studio.revision.shortCardTitle
                          : dict.studio.revision.cardTitle}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-secondary)]">
                        v{activeRevision?.versionNumber ?? 1}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                          revisionOpen ? "rotate-180" : ""
                        }`}
                      />
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {revisionOpen && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.16 }}
                        className="overflow-hidden border-t border-[var(--border-subtle)]"
                      >
                        <div className="space-y-3 p-3.5">
                          {/* Target info chip */}
                          <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 px-2.5 py-1.5">
                            <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                              {activeSegment
                                ? activeSegment.label
                                : activeMedia?.originalName || activeMedia?.filename}
                            </span>
                            <span className="shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              {revisionTargetType === "short"
                                ? dict.studio.revision.targetShort
                                : dict.studio.revision.targetVideo}{" "}
                              · v{activeRevision?.versionNumber ?? 1}
                            </span>
                          </div>

                          {/* One-click preset chips */}
                          <div className="flex flex-wrap gap-1.5">
                            {REVISION_PRESETS.map((preset) => {
                              const selected = revisionPreset === preset;
                              return (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    setRevisionPreset((prev) => (prev === preset ? null : preset))
                                  }
                                  className={`rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition-all ${
                                    selected
                                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                  }`}
                                >
                                  {dict.studio.revision.presets[preset]}
                                </button>
                              );
                            })}
                          </div>

                          {/* Revision note + timestamp capture */}
                          <div className="space-y-1.5">
                            <textarea
                              rows={2}
                              value={revisionNote}
                              onChange={(e) => setRevisionNote(e.target.value)}
                              placeholder={dict.studio.revision.notePlaceholder}
                              className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={handleCaptureTimestamp}
                                className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                              >
                                <Clock className="h-3 w-3 shrink-0" />
                                <span className="truncate">
                                  + {dict.studio.revision.markTimestamp} ({formatTimecode(currentTime)})
                                </span>
                              </button>
                              {revisionTimestamp !== null && (
                                <button
                                  type="button"
                                  onClick={() => setRevisionTimestamp(null)}
                                  title={dict.studio.revision.clearTimestamp}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                                >
                                  {formatTimecode(revisionTimestamp)}
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Primary Create New Version button */}
                          <button
                            type="button"
                            disabled={
                              busyAction === "revise" ||
                              isReviseRunning ||
                              (!revisionPreset && !revisionNote.trim())
                            }
                            onClick={() => void handleSubmitRevision()}
                            className="btn-crimson flex w-full items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-semibold"
                          >
                            {isReviseRunning || busyAction === "revise" ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="h-3.5 w-3.5" />
                            )}
                            {isReviseRunning || busyAction === "revise"
                              ? dict.studio.revision.creating
                              : `${dict.studio.revision.createButton} (v${nextVersionNumber})`}
                          </button>

                          {/* Version History list */}
                          <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                            <div className="flex items-center justify-between text-[10.5px] font-semibold text-[var(--text-secondary)]">
                              <span className="flex items-center gap-1">
                                <History className="h-3 w-3 text-[var(--text-muted)]" />
                                {dict.studio.revision.historyTitle}
                              </span>
                              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                                {targetRevisions.length || 1}
                              </span>
                            </div>

                            {targetRevisions.length === 0 ? (
                              <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-[10.5px] text-[var(--text-muted)]">
                                {dict.studio.revision.emptyHistory}
                              </p>
                            ) : (
                              <div className="max-h-[144px] space-y-1 overflow-y-auto pr-0.5">
                                {[...targetRevisions].reverse().map((rev) => {
                                  const isActive = activeRevision?.id === rev.id;
                                  const canDelete =
                                    rev.versionNumber > 1 && targetRevisions.length > 1;
                                  return (
                                    <div
                                      key={rev.id}
                                      onClick={() => {
                                        if (!isActive) void onActivateRevision(rev.id);
                                      }}
                                      className={`group flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition-all ${
                                        isActive
                                          ? "border-emerald-500/40 bg-emerald-500/10"
                                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 hover:border-[var(--border-strong)]"
                                      }`}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-1.5">
                                          <span
                                            className={`shrink-0 rounded px-1 py-0 font-mono text-[9.5px] font-bold tabular-nums ${
                                              isActive
                                                ? "bg-emerald-500 text-black"
                                                : "bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                            }`}
                                          >
                                            v{rev.versionNumber}
                                          </span>
                                          <span className="truncate text-[11px] font-medium text-[var(--text-primary)]">
                                            {rev.label}
                                          </span>
                                        </div>
                                      </div>
                                      <div className="flex shrink-0 items-center gap-1">
                                        <span
                                          className={`rounded-full px-1.5 py-0 font-mono text-[9.5px] font-semibold tabular-nums ${
                                            rev.hookScore >= 90
                                              ? "bg-emerald-500/15 text-emerald-500"
                                              : "bg-[var(--accent-soft)] text-[var(--accent)]"
                                          }`}
                                        >
                                          {rev.hookScore}
                                        </span>
                                        {isActive && (
                                          <span className="rounded-full bg-emerald-500/15 px-1.5 py-0 text-[9px] font-semibold text-emerald-600 dark:text-emerald-400">
                                            {dict.studio.revision.activeBadge}
                                          </span>
                                        )}
                                        {canDelete && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              void onDeleteRevision(rev.id);
                                            }}
                                            title={dict.studio.revision.deleteTitle}
                                            className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] opacity-60 transition-colors hover:bg-red-500/15 hover:text-red-500 hover:opacity-100"
                                          >
                                            <Trash2 className="h-3 w-3" />
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            {/* ── COLLAPSIBLE NON-AI QUALITY CONTROL (QC) ISLAND ── */}
              <div className="studio-island shrink-0 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setQcOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-elevated)]/40"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="h-3.5 w-3.5" />
                    </div>
                    <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step2.qcTitle}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {(() => {
                      const status = activeQcReport?.status ?? timelineLint?.status ?? null;
                      if (!status) return null;
                      const badgeCls =
                        status === "fail"
                          ? "bg-red-500/15 text-red-500"
                          : status === "warn"
                            ? "bg-amber-500/15 text-amber-500"
                            : "bg-emerald-500/15 text-emerald-500";
                      const badgeTxt =
                        status === "fail"
                          ? dict.studio.step2.qcFail
                          : status === "warn"
                            ? dict.studio.step2.qcWarn
                            : dict.studio.step2.qcPass;
                      return (
                        <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-semibold ${badgeCls}`}>
                          {badgeTxt}
                        </span>
                      );
                    })()}
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                        qcOpen ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {qcOpen && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.16 }}
                      className="overflow-hidden border-t border-[var(--border-subtle)]"
                    >
                      <div className="space-y-2.5 p-3.5">
                        {/* Instant Timeline Lint Summary */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                            <span>{dict.studio.step2.qcLintTitle}</span>
                            <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                              {timelineLint?.issues.length ?? 0}
                            </span>
                          </div>
                          {!timelineLint || timelineLint.issues.length === 0 ? (
                            <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                              {dict.studio.step2.qcLintPass}
                            </p>
                          ) : (
                            <div className="space-y-1">
                              {timelineLint.issues.map((issue) => (
                                <button
                                  key={issue.id}
                                  type="button"
                                  onClick={() => handleJumpToTime(issue.atSec)}
                                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 py-1.5 text-left text-[10.5px] transition-colors hover:border-[var(--accent)]"
                                >
                                  <span className="truncate text-[var(--text-primary)]">
                                    {language === "tr" ? issue.labelTr : issue.labelEn}
                                  </span>
                                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                                    {formatTimecode(issue.atSec)}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* 1-Click Run Media QC Button */}
                        <button
                          type="button"
                          disabled={!activeMedia || qcBusyMediaId === activeMedia.id}
                          onClick={() => activeMedia && void handleRunMediaQc(activeMedia.id, true)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                        >
                          {qcBusyMediaId === activeMedia?.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5" />
                          )}
                          {qcBusyMediaId === activeMedia?.id
                            ? dict.studio.step2.qcRunning
                            : dict.studio.step2.qcRunBtn}
                        </button>

                        {/* Media QC Report */}
                        {!activeQcReport ? (
                          <p className="text-center text-[10.5px] text-[var(--text-muted)]">
                            {dict.studio.step2.qcNotRun}
                          </p>
                        ) : (
                          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
                            <div className="flex flex-wrap gap-1 font-mono text-[10px] tabular-nums">
                              {activeQcReport.width > 0 && activeQcReport.height > 0 && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {activeQcReport.width}×{activeQcReport.height}
                                </span>
                              )}
                              {activeQcReport.fps !== null && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {activeQcReport.fps} fps
                                </span>
                              )}
                              {activeQcReport.sampleRate !== null && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {Math.round(activeQcReport.sampleRate / 1000)} kHz
                                </span>
                              )}
                              {activeQcReport.lufs !== null && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {activeQcReport.lufs.toFixed(1)} LUFS
                                </span>
                              )}
                              {activeQcReport.peakDbfs !== null && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[var(--text-secondary)]">
                                  {activeQcReport.peakDbfs.toFixed(1)} dBFS
                                </span>
                              )}
                            </div>

                            {activeQcReport.issues.length === 0 ? (
                              <p className="rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-2.5 py-1.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                                {dict.studio.step2.qcNoIssues}
                              </p>
                            ) : (
                              <div className="max-h-[140px] space-y-1 overflow-y-auto pr-0.5">
                                {activeQcReport.issues.map((issue) => (
                                  <button
                                    key={issue.id}
                                    type="button"
                                    onClick={() => handleJumpToTime(issue.atSec)}
                                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 py-1.5 text-left text-[10.5px] transition-colors hover:border-[var(--accent)]"
                                  >
                                    <span className="flex min-w-0 items-center gap-1.5">
                                      <span
                                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                          issue.severity === "error"
                                            ? "bg-red-500"
                                            : issue.severity === "warn"
                                              ? "bg-amber-500"
                                              : "bg-sky-500"
                                        }`}
                                      />
                                      <span className="truncate text-[var(--text-primary)]">
                                        {language === "tr" ? issue.labelTr : issue.labelEn}
                                      </span>
                                    </span>
                                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                                      {formatTimecode(issue.atSec)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </aside>

            {/* BOTTOM FLOATING TIMELINE ISLAND (16:9 only; hidden in 9:16 Shorts Director mode for max vertical stage) */}
            {frameRatio !== "9:16" && (
            <section
              className={`wb-tracks studio-island flex flex-col overflow-hidden ${
                layoutMode === "timeline" || pro ? "" : "max-h-[192px]"
              }`}
            >
              {/* Ruler & Header */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                    {dict.studio.step2.tracksTitle}
                  </span>
                  <button type="button" aria-pressed={pro} onClick={()=>setPro(v=>!v)}
                    className="flex items-center gap-1 rounded-md border border-[var(--border-subtle)] px-2 py-1 text-[11px] aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]">
                    <SlidersHorizontal className="size-3"/> {pro ? (language==="tr"?"Basit":"Simple") : "Pro"}
                  </button>
                  {pro && segmentsDirty && <button type="button" className="text-[11px] text-[var(--accent)]" onClick={()=>void handleSaveSegments()}>{language==="tr"?"Kaydet":"Save"}</button>}
                  <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {timelineSegments.length}
                  </span>
                  {segmentsDraft.some(seg => seg.included) && (
                    <button type="button" title={language === "tr" ? "Kurguyu izle" : "Preview edit"}
                      aria-label={language === "tr" ? "Kurguyu izle" : "Preview edit"}
                      onClick={() => { videoRef.current?.pause(); setPreview(segmentsDraft); }}
                      className="flex items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent)]">
                      <Play className="size-3.5"/><span className="hidden lg:inline">{language === "tr" ? "Önizle" : "Preview"}</span>
                    </button>
                  )}
                  {timelineSegments.length > 0 && (
                    <span className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                      <Clock className="size-3 text-[var(--accent)]" />
                      {language === "tr" ? "Kurgu" : "Edit"} {formatDuration(timelineSegments.reduce(
                        (total, segment) => total + (segment.included ? Math.max(0, segment.endSec - segment.startSec) : 0), 0
                      ))}
                    </span>
                  )}
                </div>
                <div className={pro?"hidden":"hidden flex-1 items-center justify-between px-6 font-mono text-[10px] tabular-nums text-[var(--text-muted)] md:flex"}>
                  <span>00:00</span>
                  <span>{formatTimecode(duration * 0.25)}</span>
                  <span>{formatTimecode(duration * 0.5)}</span>
                  <span>{formatTimecode(duration * 0.75)}</span>
                  <span>{formatTimecode(duration)}</span>
                </div>
                <button
                  type="button"
                  disabled={project.media.length === 0}
                  onClick={addSegment}
                  className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45"
                >
                  <Plus className="h-3 w-3" />
                  {dict.studio.step2.addSegment}
                </button>
              </div>

              {pro ? <ProTimeline key={project.id} project={project} language={language} segments={segmentsDraft} selectedId={selectedSegmentId}
                onSelect={id=>{const item=segmentsDraft.find(s=>s.id===id);if(item)handleSelectSegment(item);else setSelectedSegmentId(id);}}
                onChange={cuts=>{
                  setSegmentsDraft(cuts);
                  setSegmentsDirty(JSON.stringify(cuts)!==JSON.stringify([...project.segments].sort((a,b)=>a.orderIndex-b.orderIndex)));
                  setSelectedSegmentId(id=>cuts.some(item=>item.id===id)?id:cuts[0]?.id ?? null);
                }}
                onSeek={seconds=>{videoRef.current?.pause();setPreviewStart(seconds);setPreview(segmentsDraft);}}/> : <>
              {/* Track Lanes */}
              <div className="relative flex flex-1 min-h-0 flex-col gap-2 overflow-hidden px-3.5 py-2.5">
                {/* Lane 1: VIDEO 1 Filmstrip Track */}
                <div className="flex items-stretch gap-2.5 min-h-[76px]">
                  <div className="flex w-[66px] shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[10px] font-semibold tracking-wider text-[var(--text-muted)]">
                    VIDEO 1
                  </div>

                  {timelineSegments.length === 0 ? (
                    <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[var(--border-subtle)] px-4 text-center text-[12px] text-[var(--text-muted)]">
                      {isSelectedMediaProduced
                        ? dict.studio.step2.emptyProducedSegments
                        : dict.studio.step2.emptySegments}
                    </div>
                  ) : (
                    <div className="flex flex-1 items-stretch gap-2 overflow-x-auto pb-0.5">
                      {timelineSegments.map((seg, idx) => {
                        const fullIdx = segmentsDraft.findIndex((s) => s.id === seg.id);
                        const active = selectedSegmentId === seg.id;
                        const segMedia = project.media.find((m) => m.id === seg.mediaId);
                        const segThumbUrl = !thumbFallbackIds[seg.id]
                          ? getSegmentThumbUrl(project.id, seg.id, seg.assetPath ? "asset" : Math.round(seg.startSec * 10))
                          : segMedia?.hasThumbnail
                            ? getMediaThumbUrl(project.id, segMedia.id)
                            : "";
                        const isHighHook = seg.hookScore >= 90;
                        const segDurationSec = Math.max(0, Math.round(seg.endSec - seg.startSec));

                        return (
                          <div
                            key={seg.id}
                            onClick={() => handleSelectSegment(seg)}
                            className={`poster-fallback relative flex w-[236px] shrink-0 cursor-pointer flex-col justify-between overflow-hidden rounded-lg border p-2 transition-all ${
                              active
                                ? "border-[var(--accent)] shadow-[0_0_0_1px_var(--accent),0_0_18px_-6px_rgba(244,63,94,0.65)]"
                                : seg.included
                                  ? "border-white/15 hover:border-white/30"
                                  : "border-white/10 opacity-45"
                            }`}
                          >
                            {segThumbUrl && (
                              <img
                                src={segThumbUrl}
                                alt=""
                                loading="lazy"
                                onError={() =>
                                  setThumbFallbackIds((prev) =>
                                    prev[seg.id] ? prev : { ...prev, [seg.id]: true }
                                  )
                                }
                                className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-55"
                              />
                            )}
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-black/35 to-black/80" />

                            <div className="relative z-10 flex items-center justify-between gap-1.5">
                              <div className="flex min-w-0 items-center gap-1">
                                <span className="truncate text-[11px] font-semibold text-white drop-shadow">
                                  {seg.label}
                                </span>
                                {seg.assetPath && (
                                  <span className="shrink-0 rounded bg-emerald-500/85 px-1 py-0 text-[8.5px] font-bold text-black">
                                    {dict.studio.step2.assetBadge}
                                  </span>
                                )}
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums shadow ${
                                  isHighHook
                                    ? "bg-emerald-500 text-black"
                                    : "bg-[var(--accent)] text-white"
                                }`}
                              >
                                {seg.hookScore}
                              </span>
                            </div>

                            <div
                              className="relative z-10 flex items-center justify-between gap-1"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-white/95">
                                <span className="rounded bg-black/55 px-1.5 py-0.5 backdrop-blur-sm">
                                  {formatTimecode(seg.startSec)} – {formatTimecode(seg.endSec)}
                                </span>
                                <span className="rounded bg-white/15 px-1 py-0.5 text-[9px] text-white/85">
                                  {segDurationSec}s
                                </span>
                              </div>

                              <div className="flex items-center gap-0.5 rounded bg-black/55 p-0.5 backdrop-blur-sm">
                                <button
                                  type="button"
                                  disabled={idx === 0 || fullIdx <= 0}
                                  onClick={() => moveSegment(fullIdx, -1)}
                                  className="flex h-5 w-5 items-center justify-center rounded text-white/75 hover:bg-white/15 disabled:opacity-30"
                                  title={dict.studio.step2.moveLeft}
                                >
                                  <ChevronLeft className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === timelineSegments.length - 1 || fullIdx < 0 || fullIdx >= segmentsDraft.length - 1}
                                  onClick={() => moveSegment(fullIdx, 1)}
                                  className="flex h-5 w-5 items-center justify-center rounded text-white/75 hover:bg-white/15 disabled:opacity-30"
                                  title={dict.studio.step2.moveRight}
                                >
                                  <ChevronRight className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateSegment(seg.id, { included: !seg.included })}
                                  className="flex h-5 w-5 items-center justify-center rounded text-white/75 hover:bg-white/15"
                                  title={seg.included ? dict.studio.step2.included : dict.studio.step2.excluded}
                                >
                                  {seg.included ? <Eye className="h-3 w-3 text-emerald-400" /> : <EyeOff className="h-3 w-3 text-amber-400" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => removeSegment(seg.id)}
                                  className="flex h-5 w-5 items-center justify-center rounded text-white/75 hover:bg-red-500/40 hover:text-white"
                                  title={dict.studio.step2.deleteSegment}
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Lane 2: AUDIO 1 Dual-Tone Waveform + Retention Moment Heatmap + Crimson Playhead */}
                <div className="flex items-stretch gap-2.5 h-8 shrink-0">
                  <div className="flex w-[66px] shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[10px] font-semibold tracking-wider text-[var(--text-muted)]">
                    AUDIO 1
                  </div>
                  <div
                    className={`${
                      activeAnalysis?.waveform?.length && !activeSegment?.assetPath ? "" : "timeline-wave"
                    } relative flex-1 cursor-pointer overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/85`}
                    onClick={(e) => {
                      if (duration <= 0) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pct = clamp((e.clientX - rect.left) / rect.width, 0, 1);
                      handleSeek(pct * duration);
                    }}
                  >
                    {activeAnalysis?.waveform?.length && !activeSegment?.assetPath && (
                      <div className="pointer-events-none flex h-full w-full items-center gap-[1px] px-1">
                        {activeAnalysis.waveform.map((val, i) => {
                          const h = Math.max(8, Math.min(100, val));
                          const isPeak = val >= 75;
                          return (
                            <span
                              key={i}
                              className={`flex-1 rounded-[1px] ${
                                isPeak
                                  ? "bg-[var(--accent)]"
                                  : "bg-[var(--text-muted)]/45"
                              }`}
                              style={{ height: `${h}%` }}
                            />
                          );
                        })}
                      </div>
                    )}
                    {/* Colored Retention Moment Heatmap Markers */}
                    {activeAnalysis?.moments?.length && duration > 0 && !activeSegment?.assetPath && (
                      <div className="absolute inset-x-0 top-0 z-10 h-2.5">
                        {activeAnalysis.moments.slice(0, 24).map((m) => {
                          const leftPct = clamp((m.startSec / duration) * 100, 0, 98);
                          const widthPct = Math.max(1.2, clamp(((m.endSec - m.startSec) / duration) * 100, 1.2, 100 - leftPct));
                          const barColor =
                            m.kind === "comedy"
                              ? "bg-amber-400/90 hover:bg-amber-300"
                              : m.kind === "reaction"
                                ? "bg-rose-500/90 hover:bg-rose-400"
                                : m.kind === "action"
                                  ? "bg-cyan-400/90 hover:bg-cyan-300"
                                  : "bg-violet-400/90 hover:bg-violet-300";
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSeek(m.peakSec ?? m.startSec);
                                setSelectedHeatmapMoment(m);
                              }}
                              title={`${m.kind.toUpperCase()} (${Math.round(m.score)}) · ${m.transcript || formatTimecode(m.startSec)}`}
                              style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                              className={`absolute top-0 h-2 rounded-b-sm transition-opacity ${barColor}`}
                            />
                          );
                        })}
                      </div>
                    )}
                    <div
                      className="pointer-events-none absolute bottom-0 top-0 w-[2px] bg-[var(--accent)] shadow-[0_0_10px_2px_rgba(244,63,94,0.65)]"
                      style={{ left: `${playheadPct}%` }}
                    >
                      <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 rounded-b bg-[var(--accent)] px-1 font-mono text-[8.5px] font-bold tabular-nums text-white shadow">
                        {formatTimecode(currentTime)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Selected Heatmap Moment Quick Action Strip */}
                {selectedHeatmapMoment && activeMedia && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)]/30 px-2.5 py-1 text-[10.5px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${
                        selectedHeatmapMoment.kind === "comedy"
                          ? "bg-amber-400"
                          : selectedHeatmapMoment.kind === "reaction"
                            ? "bg-rose-500"
                            : selectedHeatmapMoment.kind === "action"
                              ? "bg-cyan-400"
                              : "bg-violet-400"
                      }`} />
                      <span className="font-mono text-[10px] font-bold text-[var(--accent)]">
                        {formatTimecode(selectedHeatmapMoment.startSec)}–{formatTimecode(selectedHeatmapMoment.endSec)}
                      </span>
                      <span className="truncate text-[var(--text-primary)]">
                        {selectedHeatmapMoment.transcript || selectedHeatmapMoment.reasons?.[0] || selectedHeatmapMoment.kind}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={creatingFromMoment}
                        onClick={async () => {
                          if (creatingFromMoment || !activeMedia) return;
                          setCreatingFromMoment(true);
                          try {
                            const created = await createShortFromMoment(project.id, {
                              sourceMediaId: activeMedia.id,
                              startSec: selectedHeatmapMoment.startSec,
                              endSec: selectedHeatmapMoment.endSec,
                              peakSec: selectedHeatmapMoment.peakSec,
                              hookText: selectedHeatmapMoment.transcript,
                              kind: selectedHeatmapMoment.kind,
                              score: selectedHeatmapMoment.score,
                              framingMode: "roomy_crop"
                            });
                            setFrameRatio("9:16");
                            setAiFormat("shorts");
                            setActiveShortPreview(created);
                            setSelectedHeatmapMoment(null);
                            onNotify("success", language === "tr" ? "Bu andan yeni Short taslağı oluşturuldu!" : "Created Short draft from moment!");
                            await refreshProjectFromServer();
                          } catch (err) {
                            onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
                          } finally {
                            setCreatingFromMoment(false);
                          }
                        }}
                        className="btn-crimson inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold disabled:opacity-50"
                      >
                        <Sparkles className="h-3 w-3" />
                        {language === "tr" ? "+ Bu Andan Short Oluştur" : "+ Create Short Here"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedHeatmapMoment(null)}
                        className="rounded px-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                )}
              </div>
              </>}
            </section>
            )}
          </motion.div>
        )}

        {/* ─────────────────────── STEP 3: BAŞLIK & KAPAK (2-Column Islands) ─────────────────────── */}
        {step === 3 && (
          <motion.div
            key="step-3"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="package-split flex-1 min-h-0"
          >
            {/* Left Island: AI Metadata + Playlists + Thumbnail Generator */}
            <div className="studio-island flex flex-col overflow-hidden p-5">
              <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="min-w-0">
                  <h2 className="text-[15.5px] font-semibold text-[var(--text-primary)]">
                    {dict.studio.step3.title}
                  </h2>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {dict.studio.step3.subtitle}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    disabled={isPackageAiRunning}
                    onClick={() => void onGeneratePackagePart({ target: "all" })}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-[12px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-55"
                  >
                    {isPackageAiRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {isPackageAiRunning
                      ? dict.studio.step3.regenerating
                      : dict.studio.step3.regenerateAll}
                  </button>
                  <button
                    type="button"
                    disabled={!pkgDirty}
                    onClick={() => void handleSavePackage()}
                    className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-45"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {dict.studio.step3.savePackage}
                  </button>
                </div>
              </div>

              {/* Step 3 Sub-Tabs Segmented Bar */}
              <div className="mb-3.5 shrink-0">
                <LayoutGroup id="step3-package-tabs">
                  <div className="inline-flex flex-wrap items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
                    {(
                      [
                        ["copy", dict.studio.step3.tabs.copy, Type],
                        ["visuals", dict.studio.step3.tabs.visuals, ImagePlus],
                        ["settings", dict.studio.step3.tabs.settings, SlidersHorizontal]
                      ] as const
                    ).map(([id, label, Icon]) => {
                      const active = step3Tab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setStep3Tab(id)}
                          className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                            active
                              ? "text-white"
                              : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {active && (
                            <motion.span
                              layoutId="step3-package-tab-pill"
                              style={{ borderRadius: 9999 }}
                              className="btn-crimson absolute inset-0"
                              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                            />
                          )}
                          <Icon className="relative z-10 h-3.5 w-3.5" />
                          <span className="relative z-10">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>
              </div>

              <div className="flex flex-1 min-h-0 flex-col gap-4 overflow-y-auto pr-1">
                {step3Tab === "copy" && (
                <div className="flex flex-col gap-4">
                {/* Video Title + Inline AI Button + Title Options */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.videoTitle}
                      </label>
                      <span className="font-mono text-[10.5px] tabular-nums text-[var(--text-muted)]">
                        {pkgDraft.title.length}/100
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isPackageAiRunning}
                      onClick={() => void onGeneratePackagePart({ target: "titles" })}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                    >
                      {busyAction === "package-titles" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                      )}
                      {dict.studio.step3.aiTitlesButton}
                    </button>
                  </div>
                  <input
                    type="text"
                    maxLength={100}
                    value={pkgDraft.title}
                    onChange={(e) => {
                      setPkgDraft((p) => ({ ...p, title: e.target.value }));
                      setPkgDirty(true);
                    }}
                    placeholder={dict.studio.step3.videoTitlePlaceholder}
                    className={`w-full rounded-xl border bg-[var(--bg-elevated)]/60 px-4 py-2.5 text-[16px] font-semibold text-[var(--text-primary)] focus:outline-none ${
                      titleHasAngleBracket
                        ? "border-amber-500/70 focus:border-amber-500"
                        : "border-[var(--border-subtle)] focus:border-[var(--accent)]"
                    }`}
                  />
                  {titleHasAngleBracket && (
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-500">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {dict.studio.step3.angleBracketWarning}
                    </p>
                  )}

                  {/* Spacious Alternative A / B / C / D Title Cards */}
                  {(pkgDraft.titleOptions ?? []).length > 0 && (
                    <div className="space-y-2 pt-1.5">
                      <div className="flex items-center justify-between text-[11.5px] text-[var(--text-muted)]">
                        <span className="font-semibold text-[var(--text-secondary)]">
                          {dict.studio.step3.titleOptionsLabel}
                        </span>
                        <span>{dict.studio.step3.titleOptionsHint}</span>
                      </div>
                      <div className="grid grid-cols-1 gap-2.5">
                        {pkgDraft.titleOptions.map((option, idx) => {
                          const selected = pkgDraft.title.trim() === option.trim();
                          const letter = String.fromCharCode(65 + idx);
                          const promoteTitle = () => {
                            setPkgDraft((p) => {
                              const prevMain = p.title.trim();
                              const nextOptions = [...(p.titleOptions ?? [])];
                              if (prevMain && prevMain !== option.trim()) {
                                nextOptions[idx] = prevMain;
                              }
                              return { ...p, title: option, titleOptions: nextOptions };
                            });
                            setPkgDirty(true);
                          };
                          return (
                            <div
                              key={`${idx}-${option}`}
                              className={`flex flex-col gap-2.5 rounded-2xl border p-3.5 transition-all sm:flex-row sm:items-center sm:justify-between ${
                                selected
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] shadow-[0_0_0_1px_var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 hover:border-[var(--border-strong)]"
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-bold tracking-wide ${
                                      selected
                                        ? "bg-[var(--accent)] text-white"
                                        : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                                    }`}
                                  >
                                    {dict.studio.step3.alternativeLabel} {letter}
                                  </span>
                                  <span
                                    className={`font-mono text-[10.5px] tabular-nums ${
                                      option.length > 100
                                        ? "font-semibold text-amber-500"
                                        : "text-[var(--text-muted)]"
                                    }`}
                                  >
                                    {option.length} / 100
                                  </span>
                                </div>
                                <p className="text-[14px] font-medium leading-snug text-[var(--text-primary)]">
                                  {option}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={promoteTitle}
                                className={`flex shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${
                                  selected
                                    ? "bg-[var(--accent)] text-white shadow-sm"
                                    : "border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                }`}
                              >
                                {selected && <Check className="h-3.5 w-3.5" />}
                                {selected
                                  ? dict.studio.step3.activeMainTitle
                                  : dict.studio.step3.makeMainTitle}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Description + UTF-8 Byte Counter + Inline AI Button */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.description}
                      </label>
                      <span
                        className={`font-mono text-[10.5px] tabular-nums ${
                          descBytes > 5000 ? "font-semibold text-amber-500" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {descBytes} / 5000 {dict.studio.step3.byteUnit}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isPackageAiRunning}
                      onClick={() => void onGeneratePackagePart({ target: "description" })}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                    >
                      {busyAction === "package-description" ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3 text-[var(--accent)]" />
                      )}
                      {dict.studio.step3.aiDescButton}
                    </button>
                  </div>
                  <textarea
                    rows={4}
                    value={pkgDraft.description}
                    onChange={(e) => {
                      setPkgDraft((p) => ({ ...p, description: e.target.value }));
                      setPkgDirty(true);
                    }}
                    placeholder={dict.studio.step3.descriptionPlaceholder}
                    className={`w-full rounded-xl border bg-[var(--bg-elevated)]/60 px-3.5 py-2.5 text-[12.5px] focus:outline-none ${
                      descHasAngleBracket || descBytes > 5000
                        ? "border-amber-500/70 focus:border-amber-500"
                        : "border-[var(--border-subtle)] focus:border-[var(--accent)]"
                    }`}
                  />
                  {descHasAngleBracket && (
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-amber-500">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      {dict.studio.step3.angleBracketWarning}
                    </p>
                  )}
                  {descBytes > 5000 && (
                    <p className="text-[11px] font-medium text-amber-500">
                      {dict.studio.step3.descOverLimit}
                    </p>
                  )}
                </div>

                {/* Pinned Comment + 1-click Copy */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                      <MessageSquareText className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                      {dict.studio.step3.pinnedComment}
                    </label>
                    <button
                      type="button"
                      disabled={!(pkgDraft.pinnedComment ?? "").trim()}
                      onClick={() => void handleCopyText(pkgDraft.pinnedComment ?? "")}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
                    >
                      <Copy className="h-3 w-3" />
                      {dict.studio.step3.copy}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={pkgDraft.pinnedComment ?? ""}
                    onChange={(e) => {
                      setPkgDraft((p) => ({ ...p, pinnedComment: e.target.value }));
                      setPkgDirty(true);
                    }}
                    placeholder={dict.studio.step3.pinnedCommentPlaceholder}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3.5 py-2 text-[12.5px] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                </div>
                )}

                {step3Tab === "settings" && (
                <div className="flex flex-col gap-4">
                {/* Tags + UTF-8 Byte Counter + Clean Tags Button */}
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="block text-[12px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.tags}
                      </label>
                      <span
                        className={`font-mono text-[10.5px] tabular-nums ${
                          tagsBytes > 500 ? "font-semibold text-amber-500" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {tagsBytes} / 500 {dict.studio.step3.byteUnit}
                      </span>
                    </div>
                    {pkgDraft.tags.length > 0 && (
                      <button
                        type="button"
                        onClick={handleCleanTags}
                        className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Sparkles className="h-3 w-3 text-[var(--accent)]" />
                        {dict.studio.step3.cleanTags}
                      </button>
                    )}
                  </div>
                  <div className="mt-1.5 flex gap-2">
                    <input
                      type="text"
                      value={tagInput}
                      onChange={(e) => setTagInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addTag();
                        }
                      }}
                      placeholder={dict.studio.step3.tagsPlaceholder}
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-1.5 text-[12.5px] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={addTag}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-[12px] font-medium hover:border-[var(--accent)]"
                    >
                      {dict.studio.step3.addTag}
                    </button>
                  </div>
                  {tagsBytes > 500 && (
                    <p className="mt-1 text-[11px] font-medium text-amber-500">
                      {dict.studio.step3.tagsOverLimit}
                    </p>
                  )}
                  {pkgDraft.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {pkgDraft.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]"
                        >
                          #{tag}
                          <button type="button" onClick={() => removeTag(tag)} className="opacity-70 hover:opacity-100">
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* YouTube Compliance & Metadata Grid */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5 space-y-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.category}
                      </label>
                      <select
                        value={pkgDraft.categoryId || "22"}
                        onChange={(e) => {
                          setPkgDraft((p) => ({ ...p, categoryId: e.target.value }));
                          setPkgDirty(true);
                        }}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      >
                        {YOUTUBE_CATEGORIES.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {language === "tr" ? cat.tr : cat.en}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.defaultLanguage}
                      </label>
                      <select
                        value={pkgDraft.defaultLanguage || "tr"}
                        onChange={(e) => {
                          setPkgDraft((p) => ({ ...p, defaultLanguage: e.target.value }));
                          setPkgDirty(true);
                        }}
                        className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      >
                        {VIDEO_LANGUAGES.map((lang) => (
                          <option key={lang.code} value={lang.code}>
                            {lang.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                      <input
                        type="checkbox"
                        checked={Boolean(pkgDraft.madeForKids)}
                        onChange={(e) => {
                          setPkgDraft((p) => ({ ...p, madeForKids: e.target.checked }));
                          setPkgDirty(true);
                        }}
                        className="accent-check mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                          {dict.studio.step3.madeForKids}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          {dict.studio.step3.madeForKidsHint}
                        </div>
                      </div>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                      <input
                        type="checkbox"
                        checked={Boolean(pkgDraft.containsSyntheticMedia)}
                        onChange={(e) => {
                          setPkgDraft((p) => ({ ...p, containsSyntheticMedia: e.target.checked }));
                          setPkgDirty(true);
                        }}
                        className="accent-check mt-0.5 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                          {dict.studio.step3.containsSyntheticMedia}
                        </div>
                        <div className="text-[10.5px] text-[var(--text-muted)]">
                          {dict.studio.step3.containsSyntheticMediaHint}
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Related Video / Episode Linking */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                      <Link2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {dict.studio.step3.relatedVideo}
                    </span>
                    <button
                      type="button"
                      disabled={!pkgDraft.relatedVideoTitle.trim()}
                      onClick={() => void handleCopyText(pkgDraft.relatedVideoTitle)}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-40"
                    >
                      <Copy className="h-3 w-3" />
                      {dict.studio.step3.relatedVideoCopyTitle}
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={
                        siblingProjects.some((sp) => sp.id === pkgDraft.relatedVideoId)
                          ? (pkgDraft.relatedVideoId ?? "")
                          : ""
                      }
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        const found = siblingProjects.find((sp) => sp.id === selectedId);
                        setPkgDraft((p) => ({
                          ...p,
                          relatedVideoId: selectedId || null,
                          relatedVideoTitle: found ? found.title : p.relatedVideoTitle
                        }));
                        setPkgDirty(true);
                      }}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="">{dict.studio.step3.relatedVideoNone}</option>
                      {siblingProjects.map((sp) => (
                        <option key={sp.id} value={sp.id}>
                          {sp.title}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={pkgDraft.relatedVideoId ?? ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        const found = siblingProjects.find((sp) => sp.id === val);
                        setPkgDraft((p) => ({
                          ...p,
                          relatedVideoId: val.trim() ? val : null,
                          ...(found ? { relatedVideoTitle: found.title } : {})
                        }));
                        setPkgDirty(true);
                      }}
                      placeholder={dict.studio.step3.relatedVideoCustomId}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Shorts Toggle & Privacy + Optional Schedule */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                    <input
                      type="checkbox"
                      checked={pkgDraft.isShorts}
                      onChange={(e) => {
                        setPkgDraft((p) => ({ ...p, isShorts: e.target.checked }));
                        setPkgDirty(true);
                      }}
                      className="accent-check mt-0.5"
                    />
                    <div>
                      <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                        {dict.studio.step3.shortsToggle}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {dict.studio.step3.shortsHint}
                      </div>
                    </div>
                  </label>

                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step3.privacy}
                    </label>
                    <select
                      value={pkgDraft.privacyStatus}
                      onChange={(e) => {
                        const nextPrivacy = e.target.value as PrivacyStatus;
                        setPkgDraft((p) => ({
                          ...p,
                          privacyStatus: nextPrivacy,
                          publishAt:
                            nextPrivacy === "scheduled"
                              ? p.publishAt && Date.parse(p.publishAt) > Date.now() + 60_000
                                ? p.publishAt
                                : defaultTomorrowEveningIso()
                              : null
                        }));
                        setPkgDirty(true);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-[12.5px] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="private">{dict.studio.step3.privacyPrivate}</option>
                      <option value="unlisted">{dict.studio.step3.privacyUnlisted}</option>
                      <option value="public">{dict.studio.step3.privacyPublic}</option>
                      <option value="scheduled">{dict.studio.step3.privacyScheduled}</option>
                    </select>
                  </div>
                </div>

                {pkgDraft.privacyStatus === "scheduled" && (
                  <div>
                    <label className="block text-[12px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step3.scheduleAt}
                    </label>
                    <input
                      type="datetime-local"
                      min={toLocalDateTimeInputValue(new Date(Date.now() + 5 * 60_000).toISOString())}
                      value={toLocalDateTimeInputValue(pkgDraft.publishAt)}
                      onChange={(e) => {
                        setPkgDraft((p) => ({
                          ...p,
                          publishAt: e.target.value ? new Date(e.target.value).toISOString() : null
                        }));
                        setPkgDirty(true);
                      }}
                      className="mt-1.5 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-2 text-[12.5px] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                )}

                {activeChannel && (
                  <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {dict.studio.step3.channelDefaultsTitle}
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                        {activeChannel.title}
                      </span>
                    </div>
                    <p className="text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                      {dict.studio.step3.channelDefaultsHint}
                    </p>
                    <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[var(--text-primary)]">
                      <input
                        type="checkbox"
                        checked={saveAsChannelDefaults}
                        onChange={(e) => setSaveAsChannelDefaults(e.target.checked)}
                        className="accent-check"
                      />
                      <span>{dict.studio.step3.channelDefaultsAutoSave}</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingChannelDefaults}
                        onClick={() => {
                          setSavingChannelDefaults(true);
                          void onSaveChannelDefaults(
                            activeChannel.id,
                            buildChannelDefaultsFromDraft()
                          ).finally(() => setSavingChannelDefaults(false));
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                      >
                        {savingChannelDefaults ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        {dict.studio.step3.channelDefaultsSaveBtn}
                      </button>
                      {activeChannel.uploadDefaults && (
                        <button
                          type="button"
                          onClick={() => {
                            const defs = activeChannel.uploadDefaults!;
                            setPkgDraft((p) => ({
                              ...p,
                              categoryId: defs.categoryId || p.categoryId,
                              defaultLanguage: defs.defaultLanguage || p.defaultLanguage,
                              privacyStatus: defs.privacyStatus || p.privacyStatus,
                              madeForKids: Boolean(defs.madeForKids),
                              containsSyntheticMedia: Boolean(defs.containsSyntheticMedia),
                              ...(defs.defaultTags.length > 0 ? { tags: [...defs.defaultTags] } : {}),
                              ...(defs.defaultPlaylistIds.length > 0
                                ? { playlistIds: [...defs.defaultPlaylistIds] }
                                : {})
                            }));
                            setPkgDirty(true);
                            onNotify("success", dict.studio.step3.channelDefaultsApplied);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                        >
                          <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {dict.studio.step3.channelDefaultsApplyBtn}
                        </button>
                      )}
                    </div>
                  </div>
                )}
                </div>
                )}

                {step3Tab === "visuals" && (
                <div className="flex flex-col gap-4">
                {/* YouTube Playlists Checklist */}
                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                      <ListVideo className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {dict.studio.step3.playlistsTitle}
                    </span>
                    <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-secondary)]">
                      {selectedPlaylistIds.length} / 10 {dict.studio.step3.playlistsSelected}
                    </span>
                  </div>

                  {!activeChannel ? (
                    <p className="text-[11.5px] text-[var(--text-muted)]">
                      {dict.studio.step3.playlistsNoChannel}
                    </p>
                  ) : (
                    <>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                        <input
                          type="text"
                          value={playlistSearch}
                          onChange={(e) => setPlaylistSearch(e.target.value)}
                          placeholder={dict.studio.step3.playlistsSearchPlaceholder}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-[12px] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>

                      {playlistsLoading ? (
                        <div className="flex items-center gap-2 py-2 text-[11.5px] text-[var(--text-muted)]">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                          {dict.studio.step3.playlistsLoading}
                        </div>
                      ) : filteredPlaylists.length === 0 ? (
                        <p className="py-1 text-[11.5px] text-[var(--text-muted)]">
                          {dict.studio.step3.playlistsEmpty}
                        </p>
                      ) : (
                        <div className="grid max-h-[144px] grid-cols-1 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                          {filteredPlaylists.map((pl) => {
                            const checked = selectedPlaylistIds.includes(pl.id);
                            const disabled = !checked && selectedPlaylistIds.length >= 10;
                            return (
                              <label
                                key={pl.id}
                                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-[12px] transition-colors ${
                                  disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"
                                } ${
                                  checked
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                                }`}
                              >
                                <span className="flex min-w-0 items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    disabled={disabled}
                                    onChange={() => togglePlaylistSelection(pl.id)}
                                    className="accent-check shrink-0"
                                  />
                                  <span className="truncate font-medium">{pl.title}</span>
                                </span>
                                <span className="shrink-0 rounded-full bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-muted)]">
                                  {privacyShortLabel(pl.privacy)}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {selectedPlaylistIds.length >= 10 && (
                        <p className="text-[10.5px] text-amber-500">
                          {dict.studio.step3.playlistsMaxHint}
                        </p>
                      )}

                      {/* Inline + Yeni Liste */}
                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border-subtle)] pt-2.5">
                        <input
                          type="text"
                          value={newPlaylistTitle}
                          onChange={(e) => setNewPlaylistTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void handleAddPlaylist();
                            }
                          }}
                          placeholder={dict.studio.step3.newPlaylistPlaceholder}
                          className="min-w-[140px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <select
                          value={newPlaylistPrivacy}
                          onChange={(e) =>
                            setNewPlaylistPrivacy(e.target.value as "public" | "unlisted" | "private")
                          }
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1.5 text-[11.5px] focus:border-[var(--accent)] focus:outline-none"
                        >
                          <option value="public">{dict.studio.step3.privacyPublic}</option>
                          <option value="unlisted">{dict.studio.step3.privacyUnlisted}</option>
                          <option value="private">{dict.studio.step3.privacyPrivate}</option>
                        </select>
                        <button
                          type="button"
                          disabled={!newPlaylistTitle.trim() || creatingPlaylist}
                          onClick={() => void handleAddPlaylist()}
                          className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45"
                        >
                          {creatingPlaylist ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Plus className="h-3 w-3" />
                          )}
                          {dict.studio.step3.addPlaylist}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                {/* AI Thumbnail Generator & Visual Picker Grid */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                      <ImagePlus className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {dict.studio.step3.thumbnailTitle}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      maxLength={2000}
                      value={pkgDraft.thumbnailBrief ?? ""}
                      onChange={(e) => {
                        setPkgDraft((p) => ({ ...p, thumbnailBrief: e.target.value }));
                        setPkgDirty(true);
                      }}
                      placeholder={dict.studio.step3.thumbnailBriefPlaceholder}
                      className="min-w-[180px] flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-3 py-1.5 text-[12px] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={isPackageAiRunning}
                      onClick={() =>
                        void onGeneratePackagePart({
                          target: "thumbnails",
                          ...((pkgDraft.thumbnailBrief ?? "").trim()
                            ? { brief: pkgDraft.thumbnailBrief.trim() }
                            : {})
                        })
                      }
                      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                    >
                      {busyAction === "package-thumbnails" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {dict.studio.step3.aiThumbnailButton}
                    </button>

                    <input
                      ref={customThumbInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) void handleCustomThumbnailUpload(file);
                      }}
                    />
                    <button
                      type="button"
                      disabled={thumbBusy !== null}
                      onClick={() => customThumbInputRef.current?.click()}
                      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                    >
                      {thumbBusy === "upload" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5" />
                      )}
                      {dict.studio.step3.uploadThumbnail}
                    </button>
                    <button
                      type="button"
                      disabled={thumbBusy !== null || !activeMedia}
                      onClick={() => void handleCapturePlayerFrame()}
                      className="flex shrink-0 items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
                    >
                      {thumbBusy === "capture" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Camera className="h-3.5 w-3.5" />
                      )}
                      {dict.studio.step3.captureFrame}
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {dict.studio.step3.thumbnailLimitHint}
                  </p>

                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
                    {/* Extracted video frames */}
                    {project.media.slice(0, 3).map((m, idx) => {
                      const thumbUrl = m.hasThumbnail ? getMediaThumbUrl(project.id, m.id) : "";
                      const isActive = thumbUrl
                        ? pkgDraft.thumbnailDataUrl === thumbUrl
                        : idx === 0 && !pkgDraft.thumbnailDataUrl && (pkgDraft.thumbnailOptions ?? []).length === 0;
                      return (
                        <button
                          key={`frame-${m.id}`}
                          type="button"
                          onClick={() => {
                            if (thumbUrl) {
                              composerBaseImageRef.current = thumbUrl;
                              setComposerHintActive(false);
                              setPkgDraft((p) => ({ ...p, thumbnailDataUrl: thumbUrl }));
                              setPkgDirty(true);
                            }
                          }}
                          className={`poster-fallback relative aspect-video overflow-hidden rounded-xl border-2 text-left transition-all ${
                            isActive
                              ? "border-[var(--accent)] shadow-[0_0_16px_-4px_rgba(244,63,94,0.6)]"
                              : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          {thumbUrl ? (
                            <img src={thumbUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center">
                              <Film className="h-5 w-5 text-white/30" />
                            </div>
                          )}
                          <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9.5px] font-medium text-white backdrop-blur-sm">
                            {dict.studio.step3.frameLabel} {idx + 1}
                          </span>
                          {isActive && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {/* AI generated thumbnail options */}
                    {(pkgDraft.thumbnailOptions ?? []).map((opt) => {
                      const isActive = pkgDraft.thumbnailDataUrl === opt.dataUrl;
                      const isAiCover = opt.style === "ai-generated";
                      const isFrameOpt = opt.style === "frame";
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            if (opt.style !== "custom") {
                              composerBaseImageRef.current = opt.dataUrl;
                            }
                            setComposerHintActive(false);
                            setPkgDraft((p) => ({ ...p, thumbnailDataUrl: opt.dataUrl }));
                            setPkgDirty(true);
                          }}
                          className={`poster-fallback relative aspect-video overflow-hidden rounded-xl border-2 bg-[#09090B] text-left transition-all ${
                            isActive
                              ? "border-[var(--accent)] shadow-[0_0_16px_-4px_rgba(244,63,94,0.6)]"
                              : "border-[var(--border-subtle)] hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <img
                            src={opt.dataUrl}
                            alt={opt.label}
                            className={`h-full w-full ${pkgDraft.isShorts ? "object-contain" : "object-cover"}`}
                          />
                          {isAiCover && (
                            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-[9px] font-bold text-white shadow">
                              <Sparkles className="h-2.5 w-2.5" />
                              {dict.studio.step3.aiCoverBadge}
                            </span>
                          )}
                          {isFrameOpt && (
                            <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/65 px-1.5 py-0.5 text-[9px] font-semibold text-white backdrop-blur-sm">
                              {dict.studio.step3.videoFrameBadge}
                            </span>
                          )}
                          <span className="absolute bottom-1 left-1 max-w-[85%] truncate rounded bg-black/75 px-1.5 py-0.5 text-[9.5px] font-semibold text-white backdrop-blur-sm">
                            {isAiCover
                              ? opt.label || dict.studio.step3.aiCoverBadge
                              : isFrameOpt
                                ? opt.label || dict.studio.step3.videoFrameBadge
                                : opt.label || opt.style}
                          </span>
                          {isActive && (
                            <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Frame Text Overlay Designer (High-DPI Canvas Composer) */}
                  {pkgDraft.thumbnailDataUrl && (
                    <div
                      className={`mt-3 space-y-3 rounded-2xl border p-3.5 transition-all ${
                        composerHintActive
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/35 ring-1 ring-[var(--accent)]/35"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                          <Type className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {dict.studio.step3.composerTitle}
                        </span>
                        <span className="text-[10.5px] text-[var(--text-muted)]">
                          {dict.studio.step3.composerHint}
                        </span>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-[1fr_180px]">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                            {dict.studio.step3.composerHeadlineLabel}
                          </label>
                          <div className="flex items-center gap-1.5">
                            <input
                              ref={composerInputRef}
                              type="text"
                              value={composerHeadline}
                              onChange={(e) => setComposerHeadline(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void handleApplyTextOverlay();
                                }
                              }}
                              placeholder={dict.studio.step3.composerHeadlinePlaceholder}
                              className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={handleSuggestComposerHeadline}
                              title={dict.studio.step3.composerSuggest}
                              aria-label={dict.studio.step3.composerSuggest}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[var(--text-secondary)]">
                            {dict.studio.step3.composerBadgeLabel}
                          </label>
                          <input
                            type="text"
                            value={composerBadge}
                            onChange={(e) => setComposerBadge(e.target.value)}
                            placeholder={dict.studio.step3.composerBadgePlaceholder}
                            className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                              {dict.studio.step3.composerPositionLabel}:
                            </span>
                            <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                              {(["bottom", "center", "top"] as ThumbnailOverlayPosition[]).map(
                                (pos) => (
                                  <button
                                    key={pos}
                                    type="button"
                                    onClick={() => setComposerPosition(pos)}
                                    className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                                      composerPosition === pos
                                        ? "bg-[var(--accent)] text-white"
                                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    }`}
                                  >
                                    {dict.studio.step3.composerPositions[pos]}
                                  </button>
                                )
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                              {dict.studio.step3.composerStyleLabel}:
                            </span>
                            <div className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                              {(["crimson", "gold", "clean"] as ThumbnailOverlayStyle[]).map(
                                (st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={() => setComposerStyle(st)}
                                    className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                                      composerStyle === st
                                        ? st === "gold"
                                          ? "bg-amber-400 text-zinc-950"
                                          : st === "clean"
                                            ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-950"
                                            : "bg-[var(--accent)] text-white"
                                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                    }`}
                                  >
                                    {dict.studio.step3.composerStyles[st]}
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={composerBusy || !composerHeadline.trim()}
                          onClick={() => void handleApplyTextOverlay()}
                          className="btn-crimson inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-[11.5px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-55"
                        >
                          {composerBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          {composerBusy
                            ? dict.studio.step3.composerApplying
                            : dict.studio.step3.composerApply}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                </div>
                )}
              </div>
            </div>

            {/* Right Island: Live YouTube Preview + Playlists Summary + Ready Badge + Glowing CTA */}
            <div className="studio-island flex flex-col justify-between gap-4 overflow-y-auto p-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.studio.step3.previewTitle}
                  </span>
                  <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                    {pkgDraft.isShorts ? "9:16 Shorts" : "16:9"}
                  </span>
                </div>
                <div
                  className={`stage-cinema mx-auto flex items-center justify-center overflow-hidden rounded-xl border border-white/10 shadow-xl ${
                    pkgDraft.isShorts ? "aspect-[9/16] max-h-[280px]" : "aspect-video w-full"
                  }`}
                >
                  {pkgDraft.thumbnailDataUrl ? (
                    <img src={pkgDraft.thumbnailDataUrl} alt="" className="h-full w-full object-cover" />
                  ) : project.media[0]?.hasThumbnail ? (
                    <img
                      src={getMediaThumbUrl(project.id, project.media[0].id)}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Youtube className="h-11 w-11 text-[var(--accent)]/80" />
                  )}
                </div>
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[var(--accent-soft)] text-[12px] font-bold text-[var(--accent)]">
                    {activeChannel?.avatarUrl ? (
                      <img src={activeChannel.avatarUrl} alt="" className="h-full w-full object-cover" />
                    ) : (
                      activeChannel?.title?.slice(0, 2).toUpperCase() || "YT"
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="line-clamp-2 text-[14.5px] font-semibold text-[var(--text-primary)]">
                      {pkgDraft.title || project.title}
                    </h3>
                    <p className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                      {activeChannel?.title ?? dict.studio.step3.previewChannelFallback} • {dict.studio.step3.previewJustNow}
                    </p>
                  </div>
                </div>
                {pkgDraft.description && (
                  <p className="line-clamp-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3 text-[11.5px] text-[var(--text-secondary)]">
                    {pkgDraft.description}
                  </p>
                )}

                {selectedPlaylistIds.length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-3">
                    <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
                      <span className="flex items-center gap-1">
                        <ListVideo className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {dict.studio.step3.playlistsTitle}
                      </span>
                      <span className="font-mono tabular-nums text-[var(--text-muted)]">
                        {selectedPlaylistIds.length}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(selectedPlaylists.length > 0 ? selectedPlaylists : selectedPlaylistIds.map((id) => ({ id, title: id }))).map((pl) => (
                        <span
                          key={pl.id}
                          className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)]"
                        >
                          {pl.title}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                <div className="flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/12 px-3 py-1 text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {dict.studio.step3.approvalTitle}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={!pkgDirty}
                  onClick={() => void handleSavePackage()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-45"
                >
                  <Save className="h-3.5 w-3.5" />
                  {dict.studio.step3.savePackage}
                </button>
                <button
                  type="button"
                  onClick={() => onStepChange(4)}
                  className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-[13.5px] font-semibold"
                >
                  {dict.studio.step3.goPublish}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* ─────────────────────── STEP 4: YAYINLA ─────────────────────── */}
        {step === 4 && (
          <motion.div
            key="step-4"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16 }}
            className="studio-island flex flex-1 min-h-0 flex-col overflow-hidden p-5"
          >
            <div className="mb-3 shrink-0 border-b border-[var(--border-subtle)] pb-3">
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                {dict.studio.step4.title}
              </h2>
              <p className="text-[12px] text-[var(--text-secondary)]">
                {dict.studio.step4.subtitle}
              </p>
            </div>

            <div className="publish-split flex-1 min-h-0 overflow-hidden">
              {/* Left: Package Summary + Export Queue */}
              <div className="flex flex-col gap-3 overflow-y-auto pr-1">
                {/* Package Summary Preview Card */}
                {(() => {
                  const categoryEntry = YOUTUBE_CATEGORIES.find((c) => c.id === pkgDraft.categoryId);
                  const categoryLabel = categoryEntry
                    ? language === "tr"
                      ? categoryEntry.tr
                      : categoryEntry.en
                    : pkgDraft.categoryId || "22";
                  const langEntry = VIDEO_LANGUAGES.find((l) => l.code === pkgDraft.defaultLanguage);
                  const langLabel = langEntry ? langEntry.label : pkgDraft.defaultLanguage || "tr";
                  const privacyLabel =
                    pkgDraft.privacyStatus === "public"
                      ? dict.studio.step3.privacyPublic
                      : pkgDraft.privacyStatus === "unlisted"
                        ? dict.studio.step3.privacyUnlisted
                        : pkgDraft.privacyStatus === "scheduled"
                          ? dict.studio.step3.privacyScheduled
                          : dict.studio.step3.privacyPrivate;
                  const scheduledDate =
                    pkgDraft.privacyStatus === "scheduled" && pkgDraft.publishAt
                      ? (() => {
                          const d = new Date(pkgDraft.publishAt);
                          return Number.isNaN(d.getTime())
                            ? null
                            : d.toLocaleString(language === "tr" ? "tr-TR" : "en-US", {
                                dateStyle: "short",
                                timeStyle: "short"
                              });
                        })()
                      : null;
                  const summaryPlaylists =
                    selectedPlaylists.length > 0
                      ? selectedPlaylists
                      : selectedPlaylistIds.map((id) => ({ id, title: id }));
                  const visibleTags = pkgDraft.tags.slice(0, 5);
                  const extraTagCount = Math.max(0, pkgDraft.tags.length - visibleTags.length);

                  return (
                    <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                          <CheckCircle2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                          {dict.studio.step4.packageSummaryTitle}
                        </h3>
                        <button
                          type="button"
                          onClick={() => onStepChange(3)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        >
                          {dict.studio.step4.packageSummaryEdit}
                        </button>
                      </div>

                      {pkgDirty && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] text-amber-800 dark:text-amber-200">
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            {dict.studio.step4.packageUnsavedWarning}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleSavePackage()}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-500/25 dark:text-amber-100"
                          >
                            <Save className="h-3 w-3" />
                            {dict.studio.step4.packageSaveNow}
                          </button>
                        </div>
                      )}

                      <div className="flex items-start gap-3">
                        <div
                          className={`relative shrink-0 overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] ${
                            pkgDraft.isShorts ? "aspect-[9/16] w-20" : "aspect-video w-40"
                          }`}
                        >
                          {pkgDraft.thumbnailDataUrl ? (
                            <>
                              <img
                                src={pkgDraft.thumbnailDataUrl}
                                alt=""
                                className="h-full w-full object-cover"
                              />
                              <span className="absolute bottom-1 left-1 rounded-full bg-emerald-600/90 px-1.5 py-0.5 text-[9.5px] font-semibold text-white shadow-sm">
                                {dict.studio.step4.packageThumbReady}
                              </span>
                            </>
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-1.5 text-center text-[10px] text-[var(--text-muted)]">
                              <ImagePlus className="h-4 w-4 opacity-70" />
                              <span className="leading-tight">
                                {dict.studio.step4.packageNoThumb}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <p className="line-clamp-2 text-[13.5px] font-semibold leading-snug text-[var(--text-primary)]">
                            {pkgDraft.title.trim() || dict.studio.step4.packageNoTitle}
                          </p>
                          <p className="line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-secondary)]">
                            {pkgDraft.description.trim() || dict.studio.step4.packageNoDescription}
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)]">
                              {privacyLabel}
                              {scheduledDate ? ` · ${scheduledDate}` : ""}
                            </span>
                            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                              {categoryLabel}
                            </span>
                            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                              {langLabel}
                            </span>
                            {pkgDraft.isShorts && (
                              <span className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                                9:16 Shorts
                              </span>
                            )}
                            {pkgDraft.madeForKids && (
                              <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-[10.5px] font-medium text-sky-700 dark:text-sky-300">
                                {dict.studio.step3.madeForKids}
                              </span>
                            )}
                            {pkgDraft.containsSyntheticMedia && (
                              <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[10.5px] font-medium text-violet-700 dark:text-violet-300">
                                {dict.studio.step3.containsSyntheticMedia}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5 text-[10.5px]">
                            <div className="flex flex-wrap items-center gap-1">
                              <ListVideo className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                              {summaryPlaylists.length > 0 ? (
                                summaryPlaylists.map((pl) => (
                                  <span
                                    key={pl.id}
                                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-medium text-[var(--text-primary)]"
                                  >
                                    {pl.title}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[var(--text-muted)]">
                                  {dict.studio.step4.packageNoPlaylists}
                                </span>
                              )}
                            </div>

                            {visibleTags.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                {visibleTags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]"
                                  >
                                    #{tag}
                                  </span>
                                ))}
                                {extraTagCount > 0 && (
                                  <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-primary)]">
                                    +{extraTagCount}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  {dict.studio.step4.rendersTitle}
                </h3>
                {project.exports.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-strong)] p-8 text-center">
                    <Film className="h-7 w-7 text-[var(--text-muted)]" />
                    <p className="mt-2 text-[12.5px] text-[var(--text-secondary)]">
                      {dict.studio.step4.noRenders}
                    </p>
                    <button
                      type="button"
                      onClick={() => onStepChange(2)}
                      className="mt-3 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-semibold text-white"
                    >
                      {dict.studio.step4.goRender}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {project.exports.map((exp) => {
                      const fileMissing = exp.fileExists === false;
                      const isDeleting = deletingExportId === exp.id;
                      const checked = !fileMissing && selectedExportIds.includes(exp.id);
                      return (
                        <div
                          key={exp.id}
                          className={`flex items-center justify-between gap-3 rounded-xl border p-3 transition-colors ${
                            checked
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]"
                          }`}
                        >
                          <label
                            className={`flex min-w-0 flex-1 items-center gap-3 ${
                              fileMissing || isDeleting
                                ? "cursor-not-allowed opacity-65"
                                : "cursor-pointer"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={fileMissing || isDeleting}
                              onChange={() => {
                                if (fileMissing || isDeleting) return;
                                setSelectedExportIds((prev) =>
                                  prev.includes(exp.id)
                                    ? prev.filter((id) => id !== exp.id)
                                    : [...prev, exp.id]
                                );
                              }}
                              className="accent-check"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                                {exp.label}
                              </p>
                              <p className="text-[11px] tabular-nums text-[var(--text-muted)]">
                                {exp.aspectRatio} • {formatDuration(exp.durationSec)} • {formatBytes(exp.sizeBytes)}
                              </p>
                            </div>
                          </label>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {fileMissing ? (
                              <span
                                title={dict.studio.step4.fileMissingHint}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300"
                              >
                                <AlertTriangle className="h-3 w-3" />
                                {dict.studio.step4.fileMissing}
                              </span>
                            ) : (
                              <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10.5px] font-medium text-emerald-600 dark:text-emerald-400">
                                {dict.status[exp.status] || exp.status}
                              </span>
                            )}
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleRequestDeleteExport(exp);
                              }}
                              title={dict.studio.step4.deleteExport}
                              aria-label={dict.studio.step4.deleteExport}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-[var(--text-muted)] transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-500 disabled:opacity-50"
                            >
                              {isDeleting ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Channel Permission + Approval + Publish */}
              <div className="flex flex-col gap-3 overflow-y-auto pl-0.5">
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Youtube className="h-4.5 w-4.5 text-[var(--accent)]" />
                    <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {dict.studio.step4.channelCardTitle}
                    </h3>
                  </div>

                  {activeChannel ? (
                    <>
                      <div className="flex items-center justify-between gap-2 text-[13px] font-medium">
                        <span className="truncate">{activeChannel.title}</span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                            activeChannel.status === "connected"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                              : activeChannel.status === "expired" ||
                                  activeChannel.status === "missing_permissions"
                                ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                                : "bg-rose-500/10 text-rose-700 dark:text-rose-400"
                          }`}
                        >
                          {dict.status[activeChannel.status] ?? dict.status.disconnected}
                        </span>
                      </div>
                      {!activeChannel.isLocal && activeChannel.status !== "connected" && (
                        <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3">
                          <p className="text-[11.5px] leading-relaxed text-amber-800 dark:text-amber-200">
                            {activeChannel.status === "expired"
                              ? dict.studio.step4.channelExpiredNotice
                              : dict.studio.step4.channelDisconnectedNotice}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={channelActionBusy}
                              onClick={() => void onCheckChannel(activeChannel.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
                            >
                              {channelActionBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              {dict.studio.step4.checkChannelButton}
                            </button>
                            <button
                              type="button"
                              disabled={channelActionBusy}
                              onClick={() => void onConnectYouTube()}
                              className="btn-crimson inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold disabled:opacity-60"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              {dict.studio.step4.reconnectChannelButton}
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            ["read", activeChannel.permissions.read],
                            ["upload", activeChannel.permissions.upload],
                            ["thumbnails", activeChannel.permissions.thumbnails]
                          ] as const
                        ).map(([k, ok]) => (
                          <span
                            key={k}
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                              ok
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                            }`}
                          >
                            {ok ? <Check className="h-2.5 w-2.5" /> : <XCircle className="h-2.5 w-2.5" />}
                            {dict.permissions[k]}
                          </span>
                        ))}
                      </div>
                    </>
                  ) : (
                    <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-600 dark:text-amber-400">
                      {dict.studio.step4.noChannelWarning}
                    </p>
                  )}

                  {/* YouTube-style Visibility & Schedule Picker right inside Step 4 */}
                  {(() => {
                    const isScheduledMode = pkgDraft.privacyStatus === "scheduled";
                    const hasValidFutureSchedule =
                      Boolean(pkgDraft.publishAt) &&
                      Number.isFinite(Date.parse(pkgDraft.publishAt!)) &&
                      Date.parse(pkgDraft.publishAt!) > Date.now() + 60_000;
                    const scheduleInvalid = isScheduledMode && !hasValidFutureSchedule;
                    const visibilityOptions: Array<{
                      value: PrivacyStatus;
                      label: string;
                      desc: string;
                    }> = [
                      {
                        value: "private",
                        label: dict.studio.step3.privacyPrivate,
                        desc: dict.studio.step4.visibilityPrivateDesc
                      },
                      {
                        value: "unlisted",
                        label: dict.studio.step3.privacyUnlisted,
                        desc: dict.studio.step4.visibilityUnlistedDesc
                      },
                      {
                        value: "public",
                        label: dict.studio.step3.privacyPublic,
                        desc: dict.studio.step4.visibilityPublicDesc
                      },
                      {
                        value: "scheduled",
                        label: dict.studio.step3.privacyScheduled,
                        desc: dict.studio.step4.visibilityScheduledDesc
                      }
                    ];
                    return (
                      <>
                        <div className="space-y-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                              <Clock className="h-3.5 w-3.5 text-[var(--accent)]" />
                              {dict.studio.step4.visibilityTitle}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {visibilityOptions.map((opt) => {
                              const active = pkgDraft.privacyStatus === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => {
                                    setPkgDraft((p) => ({
                                      ...p,
                                      privacyStatus: opt.value,
                                      publishAt:
                                        opt.value === "scheduled"
                                          ? p.publishAt && Date.parse(p.publishAt) > Date.now() + 60_000
                                            ? p.publishAt
                                            : defaultTomorrowEveningIso()
                                          : null
                                    }));
                                    setPkgDirty(true);
                                  }}
                                  className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                                    active
                                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/70 text-[var(--text-primary)]"
                                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1 text-[11.5px] font-semibold text-[var(--text-primary)]">
                                    <span>{opt.label}</span>
                                    {active && <Check className="h-3 w-3 shrink-0 text-[var(--accent)]" />}
                                  </div>
                                  <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[var(--text-muted)]">
                                    {opt.desc}
                                  </p>
                                </button>
                              );
                            })}
                          </div>

                          {isScheduledMode && (
                            <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <label className="text-[11px] font-semibold text-[var(--text-primary)]">
                                  {dict.studio.step4.scheduleTimeLabel}
                                </label>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPkgDraft((p) => ({ ...p, publishAt: plusHoursIso(2) }));
                                      setPkgDirty(true);
                                    }}
                                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    {dict.studio.step4.scheduleQuickPlus2h}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPkgDraft((p) => ({ ...p, publishAt: defaultTomorrowEveningIso() }));
                                      setPkgDirty(true);
                                    }}
                                    className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    {dict.studio.step4.scheduleQuickTomorrow}
                                  </button>
                                </div>
                              </div>
                              <input
                                type="datetime-local"
                                min={toLocalDateTimeInputValue(new Date(Date.now() + 5 * 60_000).toISOString())}
                                value={toLocalDateTimeInputValue(pkgDraft.publishAt)}
                                onChange={(e) => {
                                  setPkgDraft((p) => ({
                                    ...p,
                                    publishAt: e.target.value ? new Date(e.target.value).toISOString() : null
                                  }));
                                  setPkgDirty(true);
                                }}
                                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                              />
                              {scheduleInvalid && (
                                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                  {dict.studio.step4.scheduleFutureRequired}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-[12px]">
                          <input
                            type="checkbox"
                            checked={approved}
                            onChange={(e) => setApproved(e.target.checked)}
                            className="accent-check mt-0.5"
                          />
                          <span className="text-[var(--text-secondary)]">{dict.studio.step4.approvalLabel}</span>
                        </label>

                        <button
                          type="button"
                          disabled={
                            !approved ||
                            !activeChannel ||
                            selectedExportIds.length === 0 ||
                            scheduleInvalid ||
                            busyAction === "publish" ||
                            Boolean(activePublishJob)
                          }
                          onClick={async () => {
                            if (!activeChannel || scheduleInvalid) return;
                            if (pkgDirty) {
                              await handleSavePackage();
                            }
                            await onPublish({
                              exportIds: selectedExportIds,
                              channelId: activeChannel.id,
                              approved
                            });
                          }}
                          className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
                        >
                          {busyAction === "publish" || activePublishJob ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Youtube className="h-4 w-4" />
                          )}
                          {activePublishJob
                            ? `${dict.studio.step4.uploadingProgress} %${activePublishJob.progress}`
                            : busyAction === "publish"
                              ? dict.studio.step4.publishing
                              : dict.studio.step4.publishButton}
                        </button>
                      </>
                    );
                  })()}
                </div>

                {/* Compact Read-Only Pinned Comment + Copy on Step 4 */}
                {(pkgDraft.pinnedComment ?? "").trim().length > 0 && (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text-primary)]">
                        <MessageSquareText className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {dict.studio.step4.pinnedCommentTitle}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopyText(pkgDraft.pinnedComment ?? "")}
                        className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Copy className="h-3 w-3" />
                        {dict.studio.step3.copy}
                      </button>
                    </div>
                    <p className="whitespace-pre-wrap rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 text-[12px] text-[var(--text-secondary)]">
                      {pkgDraft.pinnedComment}
                    </p>
                  </div>
                )}

                {/* Live queue items for this project */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
                  <h3 className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                    {dict.studio.step4.receiptsTitle}
                  </h3>
                  {jobs.length === 0 ? (
                    <p className="mt-2 text-[12px] text-[var(--text-muted)]">
                      {dict.studio.step4.noReceipts}
                    </p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      {jobs.slice(0, 5).map((j) => {
                        type PublishResult = {
                          videoId?: string;
                          watchUrl?: string;
                          studioUrl?: string;
                          thumbnailUploaded?: boolean;
                          playlistsAdded?: number;
                          warnings?: string[];
                        };
                        let parsedPublish: PublishResult | null = null;
                        if (j.type === "publish" && j.status === "completed" && j.resultJson) {
                          try {
                            const parsed = JSON.parse(j.resultJson) as unknown;
                            if (parsed && typeof parsed === "object") {
                              parsedPublish = parsed as PublishResult;
                            }
                          } catch {
                            parsedPublish = null;
                          }
                        }

                        const statusLabel =
                          j.status === "completed"
                            ? j.type === "publish"
                              ? dict.studio.step4.jobCompleted
                              : dict.status.completed
                            : j.status === "running"
                              ? `${j.progress}%`
                              : j.status === "queued"
                                ? dict.studio.step4.jobQueued
                                : dict.studio.step4.jobFailed;

                        const statusClass =
                          j.status === "completed"
                            ? "border border-emerald-500/30 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : j.status === "running"
                              ? "border border-[var(--accent)]/35 bg-[var(--accent)]/12 text-[var(--accent)]"
                              : j.status === "queued"
                                ? "border border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300"
                                : "border border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300";

                        const secondaryText =
                          j.status === "failed"
                            ? j.message || j.error
                            : j.message && j.message !== j.stage
                              ? j.message
                              : null;

                        const warnings =
                          Array.isArray(parsedPublish?.warnings) && parsedPublish.warnings.length > 0
                            ? parsedPublish.warnings
                            : [];

                        return (
                          <div
                            key={j.id}
                            className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[11.5px]"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${statusClass}`}
                                >
                                  {statusLabel}
                                </span>
                                <span className="truncate font-medium text-[var(--text-primary)]">
                                  {j.stage || j.type}
                                </span>
                              </div>
                              <span className="shrink-0 tabular-nums text-[var(--text-muted)]">
                                {formatRelativeDate(j.updatedAt, language)}
                              </span>
                            </div>

                            {secondaryText && (
                              <p
                                className={`break-words text-[11px] leading-snug ${
                                  j.status === "failed"
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-[var(--text-secondary)]"
                                }`}
                              >
                                {secondaryText}
                              </p>
                            )}

                            {j.status === "running" && (
                              <div className="h-1.5 overflow-hidden rounded-full bg-[var(--border-subtle)]">
                                <div
                                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                                  style={{ width: `${Math.max(4, Math.min(100, j.progress))}%` }}
                                />
                              </div>
                            )}

                            {parsedPublish && (parsedPublish.watchUrl || parsedPublish.studioUrl) && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {parsedPublish.watchUrl && (
                                  <button
                                    type="button"
                                    onClick={() => void openExternalUrl(parsedPublish!.watchUrl!)}
                                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    {dict.studio.step4.openOnYouTube}
                                  </button>
                                )}
                                {parsedPublish.studioUrl && (
                                  <button
                                    type="button"
                                    onClick={() => void openExternalUrl(parsedPublish!.studioUrl!)}
                                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                    {dict.studio.step4.openInStudio}
                                  </button>
                                )}
                              </div>
                            )}

                            {warnings.length > 0 && (
                              <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-800 dark:text-amber-200">
                                <span className="font-semibold">{dict.studio.step4.uploadWarnings}:</span>{" "}
                                {warnings.join(" • ")}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
