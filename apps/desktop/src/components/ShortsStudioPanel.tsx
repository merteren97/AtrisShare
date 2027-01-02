import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clapperboard,
  Crosshair,
  Eye,
  Film,
  Layers,
  Loader2,
  MessageSquare,
  Monitor,
  Plus,
  Save,
  Send,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Wand2,
  XCircle,
  Zap
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import {
  apiRequest,
  batchRenderShorts,
  deleteShortDraft,
  generateMultiShorts,
  listSounds,
  previewShortDraft,
  reviseShortDraft,
  trackShortCharacter,
  transcribeShortDraft,
  updateShortDraft
} from "../lib/api.ts";
import {
  clampShortsCount,
  clampZoomStrength,
  DEFAULT_SHORTS_COUNT,
  MAX_ZOOM_STRENGTH,
  MIN_ZOOM_STRENGTH,
  parseEditPreferences
} from "../lib/editPreferences.ts";
import { formatDuration } from "../lib/format.ts";
import type {
  CaptionsMode,
  CaptionTheme,
  FreezeEffectMode,
  HudPipConfig,
  HudPipCorner,
  Language,
  ProjectDetail,
  SfxLevel,
  ShortCaptionWord,
  ShortDraft,
  ShortDraftStatus,
  ShortsStylePreset,
  ShortStoryClip,
  V2Blueprint,
  VerticalFramingMode,
  ZoomStyle
} from "../lib/types.ts";

export interface ShortsStudioPanelProps {
  project: ProjectDetail;
  sourceMediaId: string | null;
  blueprints: V2Blueprint[];
  selectedBlueprintId: string;
  onSelectBlueprintId: (id: string) => void;
  onOpenNewBlueprint: () => void;
  currentTimeSec: number;
  language: Language;
  dict: Dictionary;
  isGeneratingShorts: boolean;
  onSeekToShort: (short: ShortDraft) => void;
  onProjectRefresh: () => Promise<void>;
  onJobsRefresh?: () => Promise<void>;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
  onActiveShortChange?: (short: ShortDraft | null) => void;
  externalFocusPoint?: { shortId: string; x: number; y: number } | null;
  externalLayoutPatch?: { shortId: string; captionY?: number; hookY?: number; seq: number } | null;
  onPreviewVideoUrl?: (preview: { shortId: string; url: string; startSec: number; endSec: number } | null) => void;
}

interface ChatEntry {
  id: string;
  role: "user" | "ai";
  text: string;
}

interface SoundItem { id: string; name: string; }
interface OverlayItem { id: string; name: string; }

const COUNT_CHOICES = [1, 3, 5, 8] as const;

const DIRECTOR_STYLES: readonly { id: ShortsStylePreset; labelTr: string; labelEn: string }[] = [
  { id: "auto", labelTr: "AI Otomatik", labelEn: "AI Auto" },
  { id: "komedi", labelTr: "Komik Anlar", labelEn: "Comedy" },
  { id: "komik_aksiyon", labelTr: "Komik Aksiyon", labelEn: "Funny Action" },
  { id: "olay_arki", labelTr: "Mini Hikâye (50sn)", labelEn: "Story Arc (50s)" },
  { id: "tepki", labelTr: "Büyük Tepkiler", labelEn: "Big Reactions" }
];

const ALL_FRAMING_MODES: readonly VerticalFramingMode[] = [
  "action_crop",
  "roomy_crop",
  "blur_bg",
  "smart_follow",
  "center_crop",
  "full_fit",
  "split_zoom"
];

const CAPTION_THEMES: readonly { id: CaptionTheme; labelTr: string; labelEn: string; swatch: string }[] = [
  { id: "viral_yellow", labelTr: "Viral Sarı", labelEn: "Viral Yellow", swatch: "bg-[#ffef00]" },
  { id: "neon_cyber", labelTr: "Neon Siber", labelEn: "Neon Cyber", swatch: "bg-cyan-400" },
  { id: "cinematic_clean", labelTr: "Sinematik", labelEn: "Cinematic", swatch: "bg-amber-200" },
  { id: "pop_box", labelTr: "Kutu Vurgu", labelEn: "Pop Box", swatch: "bg-rose-500" }
];

const CAPTION_Y_PRESETS: readonly { value: number; labelTr: string; labelEn: string }[] = [
  { value: 0.76, labelTr: "Alt Bant", labelEn: "Lower Shelf" },
  { value: 0.68, labelTr: "Oyun Altı", labelEn: "Bottom Edge" },
  { value: 0.56, labelTr: "Orta", labelEn: "Center" }
];

const FREEZE_MODES: readonly { id: FreezeEffectMode; labelTr: string; labelEn: string }[] = [
  { id: "off", labelTr: "Kapalı", labelEn: "Off" },
  { id: "bw_boom", labelTr: "Siyah-Beyaz + Boom", labelEn: "B&W + Boom" },
  { id: "red_flash", labelTr: "Kırmızı Panik", labelEn: "Red Flash" }
];

const HUD_PIP_PRESETS: readonly { id: string; labelTr: string; labelEn: string; config: HudPipConfig | null }[] = [
  { id: "off", labelTr: "Kapalı", labelEn: "Off", config: null },
  { id: "bl", labelTr: "Sol Alt HUD", labelEn: "Bottom-Left", config: { enabled: true, srcX: 0.02, srcY: 0.74, srcW: 0.25, srcH: 0.24, corner: "top_left" } },
  { id: "br", labelTr: "Sağ Alt Harita", labelEn: "Bottom-Right", config: { enabled: true, srcX: 0.74, srcY: 0.74, srcW: 0.24, srcH: 0.24, corner: "top_right" } },
  { id: "tl", labelTr: "Sol Üst Skor", labelEn: "Top-Left", config: { enabled: true, srcX: 0.02, srcY: 0.02, srcW: 0.26, srcH: 0.20, corner: "top_left" } }
];

const ZOOM_STYLES: readonly ZoomStyle[] = ["punch", "crash", "dramatic", "smooth_hold", "off"];
const SFX_LEVELS: readonly SfxLevel[] = ["punchy", "subtle", "off"];
const CAPTIONS_MODES: readonly CaptionsMode[] = ["important", "always", "off"];

function round1(v: number): number { return Math.round(v * 10) / 10; }
function round2(v: number): number { return Math.round(v * 100) / 100; }
function clampVal(v: number, min: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min;
}

function StatusPill({ status, label }: { status: ShortDraftStatus; label: string }) {
  if (status === "rendering") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-600 dark:text-amber-300">
        <Loader2 className="h-2.5 w-2.5 animate-spin" />
        {label}
      </span>
    );
  }
  if (status === "ready") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-300">
        <CheckCircle2 className="h-2.5 w-2.5" />
        {label}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-rose-600 dark:text-rose-300">
        <XCircle className="h-2.5 w-2.5" />
        {label}
      </span>
    );
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--text-muted)]">
      {label}
    </span>
  );
}

export function ShortsStudioPanel({
  project,
  sourceMediaId,
  blueprints,
  selectedBlueprintId,
  onSelectBlueprintId,
  onOpenNewBlueprint,
  currentTimeSec,
  language,
  dict,
  isGeneratingShorts,
  onSeekToShort,
  onProjectRefresh,
  onJobsRefresh,
  onNotify,
  onActiveShortChange,
  externalFocusPoint,
  externalLayoutPatch,
  onPreviewVideoUrl
}: ShortsStudioPanelProps) {
  const isTr = language === "tr";
  const ss = dict.shortsStudio;
  const shorts = useMemo(() => project.shorts ?? [], [project.shorts]);

  // Default to Drafts tab if drafts already exist, else Generate tab
  const [activeTab, setActiveTab] = useState<"generate" | "manage">(shorts.length > 0 ? "manage" : "generate");
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);
  const [drawerTab, setDrawerTab] = useState<"captions" | "fx">("captions");

  const selectableBlueprints = useMemo(() => {
    const shortOnly = blueprints.filter((bp) => bp.kind === "short");
    return shortOnly.length > 0 ? shortOnly : blueprints;
  }, [blueprints]);

  // ── Generator State (AI-First: framing & tracking auto-chosen unless overridden!) ──
  const [shortsPreset, setShortsPreset] = useState<ShortsStylePreset>("auto");
  const [count, setCount] = useState<number>(DEFAULT_SHORTS_COUNT);
  const [goalNote, setGoalNote] = useState<string>("");
  const [framingOverride, setFramingOverride] = useState<VerticalFramingMode | "auto">("auto");
  const [captionTheme, setCaptionTheme] = useState<CaptionTheme>("viral_yellow");
  const [showHookBanner, setShowHookBanner] = useState<boolean>(true);
  const [replaceExisting, setReplaceExisting] = useState<boolean>(false);
  const [startingGen, setStartingGen] = useState<boolean>(false);

  // ── Library Options (loaded lazily for drawer) ──
  const [sounds, setSounds] = useState<SoundItem[]>([]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  useEffect(() => {
    let active = true;
    void listSounds().then((items) => { if (active && Array.isArray(items)) setSounds(items); }).catch(() => {});
    void apiRequest<OverlayItem[]>("/api/v2/overlays").then((items) => { if (active && Array.isArray(items)) setOverlays(items); }).catch(() => {});
    return () => { active = false; };
  }, []);

  // ── Deck & Editor State ──
  const prevShortsLenRef = useRef<number>(shorts.length);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeShortId, setActiveShortId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShortDraft | null>(null);
  const [draftDirty, setDraftDirty] = useState<boolean>(false);
  const [savingDraft, setSavingDraft] = useState<boolean>(false);
  const [batchRendering, setBatchRendering] = useState<boolean>(false);
  const [renderingOne, setRenderingOne] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // ── AI Director Chat State ──
  const [chatInput, setChatInput] = useState<string>("");
  const [chatHistoryByShort, setChatHistoryByShort] = useState<Record<string, ChatEntry[]>>({});
  const [aiRevising, setAiRevising] = useState<boolean>(false);
  const [trackingBusy, setTrackingBusy] = useState<boolean>(false);
  const [previewBusy, setPreviewBusy] = useState<boolean>(false);
  const [transcribeBusy, setTranscribeBusy] = useState<boolean>(false);
  const [editingWordIdx, setEditingWordIdx] = useState<number | null>(null);
  const [editingWordText, setEditingWordText] = useState<string>("");

  const lastExternalFocusRef = useRef<{ shortId: string; x: number; y: number } | null>(null);
  const lastLayoutSeqRef = useRef<number>(-1);

  useEffect(() => {
    if (shorts.length > prevShortsLenRef.current) setActiveTab("manage");
    prevShortsLenRef.current = shorts.length;
  }, [shorts.length]);

  useEffect(() => {
    const validIds = new Set(shorts.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    if (activeShortId && !validIds.has(activeShortId)) {
      const fb = shorts[0] ?? null;
      setActiveShortId(fb?.id ?? null);
      setDraft(fb);
      setDraftDirty(false);
    } else if (!activeShortId && shorts.length > 0) {
      setActiveShortId(shorts[0]!.id);
      setDraft(shorts[0]!);
      setDraftDirty(false);
    } else if (activeShortId && !draftDirty) {
      const fresh = shorts.find((s) => s.id === activeShortId) ?? null;
      if (fresh) setDraft(fresh);
    }
  }, [shorts, activeShortId, draftDirty]);

  useEffect(() => {
    onActiveShortChange?.(draft);
  }, [draft, onActiveShortChange]);

  useEffect(() => {
    if (!externalFocusPoint || lastExternalFocusRef.current === externalFocusPoint) return;
    lastExternalFocusRef.current = externalFocusPoint;
    if (!draft || draft.id !== externalFocusPoint.shortId) return;
    setDraft((prev) =>
      prev
        ? { ...prev, zoomFocusX: round2(clampVal(externalFocusPoint.x, 0.05, 0.95)), zoomFocusY: round2(clampVal(externalFocusPoint.y, 0.05, 0.95)) }
        : prev
    );
    setDraftDirty(true);
  }, [externalFocusPoint, draft]);

  useEffect(() => {
    if (!externalLayoutPatch || externalLayoutPatch.seq === lastLayoutSeqRef.current) return;
    lastLayoutSeqRef.current = externalLayoutPatch.seq;
    if (!draft || draft.id !== externalLayoutPatch.shortId) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            ...(externalLayoutPatch.captionY !== undefined ? { captionY: round2(clampVal(externalLayoutPatch.captionY, 0.4, 0.88)) } : {}),
            ...(externalLayoutPatch.hookY !== undefined ? { hookY: round2(clampVal(externalLayoutPatch.hookY, 0.08, 0.4)) } : {})
          }
        : prev
    );
    setDraftDirty(true);
  }, [externalLayoutPatch, draft]);

  const handleBlueprintChange = (nextId: string) => {
    onSelectBlueprintId(nextId);
    const bp = blueprints.find((b) => b.id === nextId);
    if (!bp) return;
    const prefs = parseEditPreferences(bp.rulesText);
    setCount(clampShortsCount(prefs.shortsCount));
  };

  const allSelected = shorts.length > 0 && selectedIds.length === shorts.length;
  const toggleSelectAll = () => setSelectedIds(allSelected ? [] : shorts.map((s) => s.id));
  const toggleSelectOne = (id: string) => setSelectedIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  const handlePickShort = (short: ShortDraft) => {
    setActiveShortId(short.id);
    setDraft(short);
    setDraftDirty(false);
    setEditingWordIdx(null);
    onPreviewVideoUrl?.(null);
    onSeekToShort(short);
    onActiveShortChange?.(short);
  };

  const patchDraft = (patch: Partial<ShortDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
    setDraftDirty(true);
  };

  const appendChat = (shortId: string, role: "user" | "ai", text: string) => {
    setChatHistoryByShort((prev) => ({
      ...prev,
      [shortId]: [...(prev[shortId] ?? []).slice(-7), { id: `${Date.now()}-${Math.random()}`, role, text }]
    }));
  };

  // ── Actions ──
  const handleGenerate = async () => {
    if (startingGen || isGeneratingShorts) return;
    if (!sourceMediaId) {
      onNotify("error", dict.studio.step2.needMediaWarning);
      return;
    }
    setStartingGen(true);
    try {
      const bpId = selectedBlueprintId && !selectedBlueprintId.startsWith("session:") ? selectedBlueprintId : null;
      await generateMultiShorts(project.id, {
        count: clampShortsCount(count),
        sourceMediaId,
        blueprintId: bpId,
        shortsPreset,
        ...(framingOverride !== "auto" ? { framingMode: framingOverride } : {}),
        showHookBanner,
        captionY: 0.76,
        hookY: 0.20,
        captionTheme,
        captions: "important",
        animatedCaptions: true,
        sfx: "punchy",
        ...(goalNote.trim() ? { goalNote: goalNote.trim() } : {}),
        replaceExisting
      });
      onNotify("info", isTr ? `AI Yönetmen ${clampShortsCount(count)} Short hazırlıyor...` : `AI Director preparing ${clampShortsCount(count)} Shorts...`);
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setStartingGen(false);
    }
  };

  const handleSaveDraft = async (): Promise<ShortDraft | null> => {
    if (!draft || savingDraft) return null;
    setSavingDraft(true);
    try {
      const updated = await updateShortDraft(project.id, draft.id, {
        title: draft.title.trim() || draft.title,
        hookText: draft.hookText,
        startSec: round1(Math.max(0, draft.startSec)),
        endSec: round1(Math.max(draft.startSec + 1, draft.endSec)),
        framingMode: draft.framingMode,
        zoomStyle: draft.zoomStyle,
        zoomStrength: clampZoomStrength(draft.zoomStrength),
        zoomHoldSec: round1(clampVal(draft.zoomHoldSec, 0.3, 2.5)),
        zoomAtSec: draft.zoomAtSec === null ? null : round1(Math.max(0, draft.zoomAtSec)),
        zoomFocusX: round2(clampVal(draft.zoomFocusX, 0.05, 0.95)),
        zoomFocusY: round2(clampVal(draft.zoomFocusY, 0.05, 0.95)),
        trackingTarget: draft.trackingTarget?.trim() || null,
        ...(draft.trackWaypoints !== undefined ? { trackWaypoints: draft.trackWaypoints } : {}),
        showHookBanner: draft.showHookBanner !== false,
        captionY: round2(clampVal(draft.captionY ?? 0.76, 0.4, 0.88)),
        hookY: round2(clampVal(draft.hookY ?? 0.20, 0.08, 0.4)),
        captionTheme: draft.captionTheme ?? "viral_yellow",
        freezeEffect: draft.freezeEffect ?? "off",
        hudPip: draft.hudPip ?? null,
        ...(draft.captionWords !== undefined ? { captionWords: draft.captionWords } : {}),
        ...(draft.storyClips !== undefined ? { storyClips: draft.storyClips } : {}),
        captions: draft.captions,
        animatedCaptions: draft.animatedCaptions,
        sfx: draft.sfx,
        customSoundId: draft.customSoundId,
        overlayId: draft.overlayId,
        autoReplay: draft.autoReplay
      });
      setDraft(updated);
      setDraftDirty(false);
      onNotify("success", isTr ? "Değişiklikler kaydedildi." : "Changes saved.");
      await onProjectRefresh();
      return updated;
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
      return null;
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFastPreview = async () => {
    if (!draft || previewBusy) return;
    setPreviewBusy(true);
    try {
      let targetId = draft.id;
      if (draftDirty) {
        const saved = await handleSaveDraft();
        if (!saved) { setPreviewBusy(false); return; }
        targetId = saved.id;
      }
      const res = await previewShortDraft(project.id, targetId);
      onPreviewVideoUrl?.({ shortId: targetId, url: res.previewUrl, startSec: res.startSec, endSec: res.endSec });
      onNotify("success", isTr ? `${res.durationSec.toFixed(1)} sn 60fps önizleme hazır!` : `${res.durationSec.toFixed(1)}s 60fps preview ready!`);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setPreviewBusy(false);
    }
  };

  const handleRenderOne = async () => {
    if (!draft || renderingOne) return;
    setRenderingOne(true);
    try {
      let targetId = draft.id;
      if (draftDirty) {
        const saved = await handleSaveDraft();
        if (!saved) { setRenderingOne(false); return; }
        targetId = saved.id;
      }
      await batchRenderShorts(project.id, [targetId]);
      onNotify("info", isTr ? "Tek-geçişli 60fps GPU render başladı!" : "Single-pass 60fps GPU render started!");
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setRenderingOne(false);
    }
  };

  const handleBatchRender = async () => {
    if (selectedIds.length === 0 || batchRendering) return;
    setBatchRendering(true);
    try {
      if (draftDirty && draft) {
        const saved = await handleSaveDraft();
        if (!saved) { setBatchRendering(false); return; }
      }
      await batchRenderShorts(project.id, selectedIds);
      onNotify("info", isTr ? `${selectedIds.length} Short 60fps GPU kuyruğuna eklendi.` : `Queued ${selectedIds.length} Shorts.`);
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBatchRendering(false);
    }
  };

  const handleDeleteShort = async (shortId: string) => {
    if (deletingId) return;
    setDeletingId(shortId);
    try {
      await deleteShortDraft(project.id, shortId);
      setSelectedIds((prev) => prev.filter((id) => id !== shortId));
      onNotify("success", isTr ? "Short silindi." : "Short deleted.");
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setDeletingId(null);
    }
  };

  const summarizeDiff = (before: ShortDraft, after: ShortDraft): string => {
    const parts: string[] = [];
    if (after.framingMode !== before.framingMode) parts.push(`${ss.framing[after.framingMode]}`);
    if (after.trackingTarget && after.trackingTarget !== before.trackingTarget) {
      parts.push(isTr ? `"${after.trackingTarget}" takip edildi (${after.trackWaypoints?.length ?? 0} nokta)` : `Tracked "${after.trackingTarget}"`);
    }
    if (after.startSec !== before.startSec || after.endSec !== before.endSec) {
      parts.push(`${formatDuration(after.startSec)}–${formatDuration(after.endSec)}`);
    }
    if (after.hookText !== before.hookText) parts.push(isTr ? `Kanca: "${after.hookText}"` : `Hook: "${after.hookText}"`);
    if (after.captionTheme !== before.captionTheme) parts.push(isTr ? `Tema güncellendi` : `Theme updated`);
    if (after.freezeEffect !== before.freezeEffect) parts.push(isTr ? `Freeze: ${after.freezeEffect}` : `Freeze: ${after.freezeEffect}`);
    if ((after.captionWords?.length ?? 0) !== (before.captionWords?.length ?? 0)) {
      parts.push(isTr ? `${after.captionWords?.length ?? 0} kelime AI ile düzeltildi` : `${after.captionWords?.length ?? 0} words proofread`);
    }
    return parts.length > 0 ? parts.join(" · ") : (isTr ? "Short güncellendi." : "Short updated.");
  };

  const handleChatSend = async (overrideInstruction?: string) => {
    const instruction = (overrideInstruction ?? chatInput).trim();
    if (!draft || !instruction || aiRevising) return;
    const before = draft;
    appendChat(draft.id, "user", instruction);
    if (!overrideInstruction) setChatInput("");
    setAiRevising(true);
    try {
      if (draftDirty) {
        const saved = await handleSaveDraft();
        if (!saved) { setAiRevising(false); return; }
      }
      const updated = await reviseShortDraft(project.id, draft.id, instruction);
      setDraft(updated);
      setDraftDirty(false);
      appendChat(draft.id, "ai", summarizeDiff(before, updated));
      await onProjectRefresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : dict.errors.generic;
      appendChat(draft.id, "ai", msg);
      onNotify("error", msg);
    } finally {
      setAiRevising(false);
    }
  };

  const handleTrackCharacter = async () => {
    if (!draft || trackingBusy) return;
    const target = (draft.trackingTarget ?? "").trim();
    if (!target) {
      onNotify("error", isTr ? "Takip edilecek karakteri yaz." : "Enter target to track.");
      return;
    }
    setTrackingBusy(true);
    try {
      const updated = await trackShortCharacter(project.id, draft.id, target);
      setDraft(updated);
      setDraftDirty(false);
      appendChat(draft.id, "ai", isTr ? `"${target}" için ${updated.trackWaypoints?.length ?? 0} takip noktası oluşturuldu.` : `Tracked "${target}".`);
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setTrackingBusy(false);
    }
  };

  const handleTranscribeShort = async () => {
    if (!draft || transcribeBusy) return;
    setTranscribeBusy(true);
    try {
      if (draftDirty) await handleSaveDraft();
      const updated = await transcribeShortDraft(project.id, draft.id);
      setDraft(updated);
      setDraftDirty(false);
      appendChat(draft.id, "ai", isTr ? `İzole Mic/Discord + AI düzeltme tamamlandı (${updated.captionWords?.length ?? 0} kelime).` : `Isolated STT + AI proofread complete (${updated.captionWords?.length ?? 0} words).`);
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setTranscribeBusy(false);
    }
  };

  const updateWordAt = (idx: number, patch: Partial<ShortCaptionWord>) => {
    if (!draft) return;
    const list = [...(draft.captionWords ?? [])];
    if (!list[idx]) return;
    list[idx] = { ...list[idx]!, ...patch };
    patchDraft({ captionWords: list });
  };

  const buildAutoStoryArc = () => {
    if (!draft) return;
    const span = Math.max(2, draft.endSec - draft.startSec);
    const peak = draft.zoomAtSec ?? (draft.startSec + span * 0.65);
    const hookDur = Math.min(2.4, Math.max(1.2, span * 0.14));
    const hookStart = round1(clampVal(peak - 0.5, draft.startSec, Math.max(draft.startSec, draft.endSec - hookDur)));
    const setupEnd = round1(Math.min(draft.endSec - 2, draft.startSec + span * 0.3));
    const payoffStart = round1(Math.max(setupEnd, Math.min(draft.endSec - 2, peak - 2.5)));
    const clips: ShortStoryClip[] = [
      { startSec: hookStart, endSec: round1(Math.min(draft.endSec, hookStart + hookDur)), role: "hook_preview", speed: 1 },
      { startSec: round1(draft.startSec), endSec: setupEnd, role: "setup", speed: 1 }
    ];
    if (payoffStart - setupEnd >= 1.2) clips.push({ startSec: setupEnd, endSec: payoffStart, role: "escalation", speed: 3 });
    clips.push({ startSec: payoffStart, endSec: round1(draft.endSec), role: "payoff", speed: 1 });
    patchDraft({ storyClips: clips });
  };

  const busyGen = startingGen || isGeneratingShorts;
  const activeDuration = draft ? Math.max(0, draft.endSec - draft.startSec) : 0;
  const activeChat = draft ? (chatHistoryByShort[draft.id] ?? []) : [];

  const quickDirectorCommands = isTr
    ? [
        { label: "Altyazıyı AI ile Düzelt", cmd: "Altyazıyı yeniden çıkar ve Türkçe bağlama göre düzelt" },
        { label: "Son 3 sn Kes", cmd: "Son 3 saniyeyi kes" },
        { label: "Zirvede Dondur", cmd: "Zirve anında siyah beyaz dondur + boom ekle" },
        { label: "9:10 / 4:3 Değiştir", cmd: draft?.framingMode === "action_crop" ? "Yanlardan kırp + bulanık (4:3) yap" : "Dikey kutu + bulanık (9:10) yap" }
      ]
    : [
        { label: "AI Fix Subtitles", cmd: "Fix subtitles and retranscribe" },
        { label: "Trim Last 3s", cmd: "Shorten by 3 seconds" },
        { label: "Freeze Peak", cmd: "Add black and white freeze boom at peak" },
        { label: "Toggle 9:10 / 4:3", cmd: draft?.framingMode === "action_crop" ? "Switch to roomy_crop 4:3" : "Switch to action_crop 9:10" }
      ];

  return (
    <div className="space-y-3">
      {/* ── Clean AI Director Header & 2 Tabs ── */}
      <div className="studio-island shrink-0 space-y-2 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clapperboard className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
              {isTr ? "AI Shorts Yönetmeni" : "AI Shorts Director"}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-300">
            <Zap className="h-2.5 w-2.5" />
            60fps GPU
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
          <button
            type="button"
            onClick={() => setActiveTab("generate")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              activeTab === "generate"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{isTr ? "Keşfet & Üret" : "Discover"}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("manage")}
            className={`flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              activeTab === "manage"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{`${isTr ? "Taslaklar" : "Drafts"} (${shorts.length})`}</span>
          </button>
        </div>
      </div>

      {/* ── TAB 1: Zero-Clutter AI Director Generator ── */}
      {activeTab === "generate" && (
        <div className="studio-island shrink-0 space-y-3.5 p-3.5">
          <div className="space-y-1.5">
            <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--text-primary)]">
              <Wand2 className="h-3.5 w-3.5 text-[var(--accent)]" />
              {isTr ? "AI Yönetmene Ne İstediğini Yaz" : "Tell AI Director What to Cut"}
            </span>
            <textarea
              rows={3}
              maxLength={1000}
              value={goalNote}
              onChange={(e) => setGoalNote(e.target.value)}
              placeholder={
                isTr
                  ? "Örn: En komik panik anlarını bul, pembe karakteri ekranda tut, son menü ekranlarını kes..."
                  : "e.g. Find the funniest panic moments, keep the main character centered, trim end menus..."
              }
              className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-2 text-[11.5px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1">
              {DIRECTOR_STYLES.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  aria-pressed={shortsPreset === st.id}
                  onClick={() => setShortsPreset(st.id)}
                  className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                    shortsPreset === st.id
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {isTr ? st.labelTr : st.labelEn}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--text-secondary)]">{isTr ? "Kaç Short Hazırlansın?" : "How Many Shorts?"}</span>
              <span className="font-mono font-bold text-[var(--accent)]">{count} Shorts</span>
            </div>
            <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-elevated)] p-1">
              {COUNT_CHOICES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`flex-1 rounded-lg py-1 font-mono text-[11px] font-semibold transition-colors ${
                    count === n ? "bg-[var(--accent)] text-white shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>

          <p className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2 text-[10.5px] leading-snug text-[var(--text-secondary)]">
            {isTr
              ? "AI otomatik olarak en uygun kadrajı (9:10 veya 4:3) seçer, karakteri takip eder, izole Mic/Discord kanallarından Türkçe düzeltmeli renkli altyazı üretir ve tek geçişte 60fps GPU ile render alır."
              : "AI automatically selects framing (9:10 or 4:3), tracks subjects, extracts isolated voice subtitles with AI proofreading, and renders in a single 60fps GPU pass."}
          </p>

          {/* Optional Startup Preferences (Hidden by default!) */}
          <details className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="h-3 w-3 text-[var(--accent)]" />
                {isTr ? "Başlangıç Tercihleri (Opsiyonel)" : "Optional Overrides"}
              </span>
              <span className="text-[9.5px] text-[var(--text-muted)]">▼</span>
            </summary>
            <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-2.5">
              {/* Blueprint */}
              <div className="flex items-center gap-1.5">
                <Layers className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                <select
                  value={selectedBlueprintId}
                  onChange={(e) => handleBlueprintChange(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                >
                  <option value="">{dict.studio.step2.blueprintDefault}</option>
                  {selectableBlueprints.map((bp) => <option key={bp.id} value={bp.id}>{bp.name}</option>)}
                </select>
                <button
                  type="button"
                  onClick={onOpenNewBlueprint}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)]"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>

              {/* Framing Override */}
              <div className="space-y-1">
                <span className="text-[10px] text-[var(--text-secondary)]">{isTr ? "Kadraj Tercihi" : "Framing"}</span>
                <select
                  value={framingOverride}
                  onChange={(e) => setFramingOverride(e.target.value as VerticalFramingMode | "auto")}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                >
                  <option value="auto">{isTr ? "AI Otomatik (Önerilen: 9:10 / 4:3)" : "AI Auto (Recommended)"}</option>
                  {ALL_FRAMING_MODES.map((m) => <option key={m} value={m}>{ss.framing[m]}</option>)}
                </select>
              </div>

              {/* Caption Theme */}
              <div className="grid grid-cols-2 gap-1">
                {CAPTION_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCaptionTheme(t.id)}
                    className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold ${
                      captionTheme === t.id
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${t.swatch}`} />
                    <span>{isTr ? t.labelTr : t.labelEn}</span>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={showHookBanner} onChange={(e) => setShowHookBanner(e.target.checked)} className="h-3 w-3 rounded accent-[var(--accent)]" />
                  <span>{isTr ? "Üst Kanca Başlığı" : "Top Hook Banner"}</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={replaceExisting} onChange={(e) => setReplaceExisting(e.target.checked)} className="h-3 w-3 rounded accent-[var(--accent)]" />
                  <span>{isTr ? "Eskileri Temizle" : "Replace Old"}</span>
                </label>
              </div>
            </div>
          </details>

          <button
            type="button"
            disabled={busyGen || !sourceMediaId}
            onClick={() => void handleGenerate()}
            className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {busyGen ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busyGen ? (isTr ? "AI Yönetmen Hazırlıyor..." : "AI Preparing...") : (isTr ? `AI ile ${count} Short Hazırla` : `Prepare ${count} Shorts with AI`)}
          </button>
        </div>
      )}

      {/* ── TAB 2: Drafts + AI Director Chat + Single Clean Fine-Tuning Drawer ── */}
      {activeTab === "manage" && (
        <div className="space-y-3">
          {/* Compact Short Deck */}
          <div className="studio-island shrink-0 space-y-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                  {isTr ? "Hazır Taslaklar" : "Prepared Drafts"}
                </span>
                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent)]">
                  {shorts.length}
                </span>
              </div>
              {shorts.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)]"
                >
                  <Check className="h-3 w-3" />
                  {ss.selectAll}
                </button>
              )}
            </div>

            {selectedIds.length > 0 && (
              <button
                type="button"
                disabled={batchRendering}
                onClick={() => void handleBatchRender()}
                className="btn-crimson flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold disabled:opacity-45"
              >
                {batchRendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                {isTr ? `Seçilileri 60fps GPU Render Al (${selectedIds.length})` : `Batch Render (${selectedIds.length})`}
              </button>
            )}

            {shorts.length === 0 ? (
              <div className="space-y-2 rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-4 text-center">
                <p className="text-[11px] text-[var(--text-muted)]">{ss.emptyDrafts}</p>
                <button
                  type="button"
                  onClick={() => setActiveTab("generate")}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2.5 py-1 text-[10.5px] font-semibold text-[var(--accent)]"
                >
                  <Sparkles className="h-3 w-3" />
                  {isTr ? "AI ile Short Hazırla" : "Prepare with AI"}
                </button>
              </div>
            ) : (
              <div className="max-h-[160px] space-y-1.5 overflow-y-auto pr-0.5">
                {shorts.map((s) => {
                  const isSelected = activeShortId === s.id;
                  const isChecked = selectedIds.includes(s.id);
                  const dur = Math.max(0, Math.round(s.endSec - s.startSec));
                  return (
                    <div
                      key={s.id}
                      onClick={() => handlePickShort(s)}
                      className={`cursor-pointer rounded-xl border p-2 transition-colors ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                          : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectOne(s.id)}
                          aria-label={s.title}
                          className="h-3.5 w-3.5 shrink-0 rounded accent-[var(--accent)]"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">{s.title}</span>
                            <StatusPill status={s.status} label={ss.status[s.status]} />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[9.5px] text-[var(--text-muted)]">
                            <span className="font-mono font-bold text-[var(--accent)]">{Math.round(s.score > 1 ? s.score : s.score * 100)}</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{formatDuration(s.startSec)}–{formatDuration(s.endSec)} ({dur}s)</span>
                            <span>·</span>
                            <span>{ss.framing[s.framingMode]}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === s.id}
                          onClick={(e) => { e.stopPropagation(); void handleDeleteShort(s.id); }}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-rose-500"
                        >
                          {deletingId === s.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Active Short: Primary Actions + AI Director Chat + Single Clean Drawer */}
          {draft && (
            <div className="studio-island shrink-0 space-y-3 p-3.5">
              {/* Top Action Row */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[12px] font-bold text-[var(--text-primary)]">{draft.title}</span>
                  <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {activeDuration.toFixed(1)}s
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={previewBusy}
                    onClick={() => void handleFastPreview()}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2.5 py-2 text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                  >
                    {previewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{isTr ? "5sn Önizle" : "5s Preview"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={renderingOne}
                    onClick={() => void handleRenderOne()}
                    className="btn-crimson flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-semibold disabled:opacity-50"
                  >
                    {renderingOne ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
                    <span>{isTr ? "Render Al" : "Render"}</span>
                  </button>
                  {draftDirty && (
                    <button
                      type="button"
                      disabled={savingDraft}
                      onClick={() => void handleSaveDraft()}
                      title={isTr ? "Kaydet" : "Save"}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/45 bg-amber-500/15 text-amber-500 hover:bg-amber-500 hover:text-white"
                    >
                      {savingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    </button>
                  )}
                </div>
              </div>

              {/* AI Director Chat Box */}
              <div className="space-y-2 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/25 p-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                    <MessageSquare className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {isTr ? "AI Yönetmen Sohbeti" : "AI Director Chat"}
                  </span>
                  {draft.trackingTarget && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-500">
                      🎯 {draft.trackingTarget}
                    </span>
                  )}
                </div>

                {activeChat.length > 0 && (
                  <div className="max-h-[110px] space-y-1.5 overflow-y-auto pr-0.5">
                    {activeChat.map((entry) => (
                      <div
                        key={entry.id}
                        className={`rounded-lg px-2.5 py-1.5 text-[10.5px] leading-snug ${
                          entry.role === "user"
                            ? "ml-6 bg-[var(--accent)] text-white"
                            : "mr-4 border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)]"
                        }`}
                      >
                        {entry.text}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-end gap-1.5">
                  <textarea
                    rows={2}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey && chatInput.trim() && !aiRevising) {
                        e.preventDefault();
                        void handleChatSend();
                      }
                    }}
                    placeholder={
                      isTr
                        ? "pembe karakteri takip et, son 3 sn kes, 'yemin' yerine 'yemeği' yaz, zirvede dondur..."
                        : "track pink character, trim last 3s, fix subtitles, freeze at peak..."
                    }
                    className="min-w-0 flex-1 resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!chatInput.trim() || aiRevising}
                    onClick={() => void handleChatSend()}
                    aria-label={isTr ? "Gönder" : "Send"}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white hover:opacity-90 disabled:opacity-45"
                  >
                    {aiRevising ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <div className="flex flex-wrap gap-1">
                  {quickDirectorCommands.map((q) => (
                    <button
                      key={q.label}
                      type="button"
                      disabled={aiRevising}
                      onClick={() => void handleChatSend(q.cmd)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      + {q.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Single Clean Collapsible Manual & Subtitle Drawer */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                <button
                  type="button"
                  onClick={() => setDrawerOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {isTr ? "Altyazı & Manuel İnce Ayar" : "Subtitles & Manual Fine-Tuning"}
                  </span>
                  <span className="text-[10px] text-[var(--text-muted)]">{drawerOpen ? "▲" : "▼"}</span>
                </button>

                {drawerOpen && (
                  <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-2.5">
                    <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-surface)] p-0.5">
                      <button
                        type="button"
                        onClick={() => setDrawerTab("captions")}
                        className={`rounded-md py-1 text-[10px] font-semibold ${
                          drawerTab === "captions" ? "bg-[var(--accent)] text-white" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <Type className="mr-1 inline h-3 w-3" />
                        {isTr ? "Altyazı & Kanca" : "Captions & Hook"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDrawerTab("fx")}
                        className={`rounded-md py-1 text-[10px] font-semibold ${
                          drawerTab === "fx" ? "bg-[var(--accent)] text-white" : "text-[var(--text-secondary)]"
                        }`}
                      >
                        <Monitor className="mr-1 inline h-3 w-3" />
                        {isTr ? "Kadraj & Efekt" : "Framing & FX"}
                      </button>
                    </div>

                    {drawerTab === "captions" && (
                      <div className="space-y-2.5">
                        {/* Hook Text + Toggle */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draft.hookText}
                            onChange={(e) => patchDraft({ hookText: e.target.value })}
                            placeholder={isTr ? "Üst kanca yazısı..." : "Top hook text..."}
                            className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                          />
                          <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[10px] font-semibold text-[var(--text-secondary)]">
                            <input
                              type="checkbox"
                              checked={draft.showHookBanner !== false}
                              onChange={(e) => patchDraft({ showHookBanner: e.target.checked })}
                              className="h-3 w-3 rounded accent-[var(--accent)]"
                            />
                            <span>{isTr ? "Kanca" : "Hook"}</span>
                          </label>
                        </div>

                        {/* Themes + Height */}
                        <div className="grid grid-cols-2 gap-1">
                          {CAPTION_THEMES.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => patchDraft({ captionTheme: t.id })}
                              className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-semibold ${
                                (draft.captionTheme ?? "viral_yellow") === t.id
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              }`}
                            >
                              <span className={`h-2 w-2 rounded-full ${t.swatch}`} />
                              <span>{isTr ? t.labelTr : t.labelEn}</span>
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1">
                          {CAPTION_Y_PRESETS.map((p) => (
                            <button
                              key={p.value}
                              type="button"
                              onClick={() => patchDraft({ captionY: p.value })}
                              className={`flex-1 rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                Math.abs((draft.captionY ?? 0.76) - p.value) < 0.03
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {isTr ? p.labelTr : p.labelEn}
                            </button>
                          ))}
                        </div>

                        {/* Isolated STT + AI Proofread Word Chips */}
                        <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-[var(--text-muted)]">
                              {isTr ? "Tıkla=Kırmızı · Çift tıkla=Düzelt" : "Click=Red · Double-click=Edit"}
                            </span>
                            <button
                              type="button"
                              disabled={transcribeBusy}
                              onClick={() => void handleTranscribeShort()}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] disabled:opacity-45"
                            >
                              {transcribeBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                              {isTr ? "Mic/Discord Çıkar + AI Düzelt" : "Extract & AI Fix"}
                            </button>
                          </div>

                          {(draft.captionWords ?? []).length > 0 ? (
                            <div className="flex max-h-[120px] flex-wrap gap-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5">
                              {(draft.captionWords ?? []).map((w, idx) =>
                                editingWordIdx === idx ? (
                                  <input
                                    key={idx}
                                    autoFocus
                                    value={editingWordText}
                                    onChange={(e) => setEditingWordText(e.target.value)}
                                    onBlur={() => { if (editingWordText.trim()) updateWordAt(idx, { text: editingWordText.trim() }); setEditingWordIdx(null); }}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") { if (editingWordText.trim()) updateWordAt(idx, { text: editingWordText.trim() }); setEditingWordIdx(null); }
                                      else if (e.key === "Escape") setEditingWordIdx(null);
                                    }}
                                    className="w-24 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-primary)]"
                                  />
                                ) : (
                                  <span
                                    key={idx}
                                    onClick={() => updateWordAt(idx, { emphasize: !w.emphasize })}
                                    onDoubleClick={() => { setEditingWordIdx(idx); setEditingWordText(w.text); }}
                                    className={`inline-flex cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                      w.muted
                                        ? "border-[var(--border-subtle)] text-[var(--text-muted)] line-through opacity-50"
                                        : w.emphasize
                                          ? "border-rose-500/60 bg-rose-500/20 text-rose-500 dark:text-rose-300"
                                          : w.speaker === "discord"
                                            ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300"
                                            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                                    }`}
                                  >
                                    <span>{w.text}</span>
                                    <button type="button" onClick={(e) => { e.stopPropagation(); updateWordAt(idx, { muted: !w.muted }); }} className="text-[9px] opacity-60 hover:opacity-100">×</button>
                                  </span>
                                )
                              )}
                            </div>
                          ) : (
                            <p className="text-center text-[10px] text-[var(--text-muted)]">
                              {isTr ? "Render sırasında izole Mic/Discord altyazıları otomatik hazırlanır; önceden görmek için yukarıdaki düğmeye tıkla." : "Isolated voice subtitles are prepared automatically on render."}
                            </p>
                          )}
                        </div>
                      </div>
                    )}

                    {drawerTab === "fx" && (
                      <div className="space-y-2.5">
                        {/* Framing */}
                        <div className="flex flex-wrap gap-1">
                          {ALL_FRAMING_MODES.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => patchDraft({ framingMode: m })}
                              className={`rounded-md border px-2 py-0.5 text-[9.5px] font-semibold ${
                                draft.framingMode === m
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {ss.framing[m]}
                            </button>
                          ))}
                        </div>

                        {/* Character Tracking */}
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={draft.trackingTarget ?? ""}
                            onChange={(e) => patchDraft({ trackingTarget: e.target.value })}
                            placeholder={ss.trackingTargetPlaceholder}
                            className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                          />
                          <button
                            type="button"
                            disabled={trackingBusy || !(draft.trackingTarget ?? "").trim()}
                            onClick={() => void handleTrackCharacter()}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)] disabled:opacity-45"
                          >
                            {trackingBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Crosshair className="h-3 w-3" />}
                            {ss.trackNowButton}
                          </button>
                        </div>

                        {/* Trim Start/End */}
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                            <span>{dict.studio.step2.segmentStart} (s)</span>
                            <input
                              type="number" step={0.5} min={0} value={round1(draft.startSec)}
                              onChange={(e) => { const v = Math.max(0, Number(e.target.value) || 0); patchDraft({ startSec: round1(v), endSec: Math.max(round1(v + 1), draft.endSec) }); }}
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-primary)]"
                            />
                          </label>
                          <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                            <span>{dict.studio.step2.segmentEnd} (s)</span>
                            <input
                              type="number" step={0.5} min={round1(draft.startSec + 1)} value={round1(draft.endSec)}
                              onChange={(e) => patchDraft({ endSec: Math.max(round1(draft.startSec + 1), Number(e.target.value) || draft.endSec) })}
                              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-primary)]"
                            />
                          </label>
                        </div>

                        {/* Freeze + Zoom + SFX */}
                        <div className="grid grid-cols-3 gap-1.5">
                          <select
                            value={draft.freezeEffect ?? "off"}
                            onChange={(e) => patchDraft({ freezeEffect: e.target.value as FreezeEffectMode })}
                            aria-label="Freeze"
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10px] text-[var(--text-primary)]"
                          >
                            {FREEZE_MODES.map((fm) => <option key={fm.id} value={fm.id}>{isTr ? fm.labelTr : fm.labelEn}</option>)}
                          </select>
                          <select
                            value={draft.zoomStyle}
                            onChange={(e) => patchDraft({ zoomStyle: e.target.value as ZoomStyle })}
                            aria-label="Zoom"
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10px] text-[var(--text-primary)]"
                          >
                            {ZOOM_STYLES.map((z) => <option key={z} value={z}>{ss.zoomStyles[z]}</option>)}
                          </select>
                          <select
                            value={draft.sfx}
                            onChange={(e) => patchDraft({ sfx: e.target.value as SfxLevel })}
                            aria-label="SFX"
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[10px] text-[var(--text-primary)]"
                          >
                            {SFX_LEVELS.map((lv) => <option key={lv} value={lv}>{ss.sfxLevels[lv]}</option>)}
                          </select>
                        </div>

                        {draft.zoomStyle !== "off" && (
                          <div className="flex items-center gap-2 text-[10px] text-[var(--text-secondary)]">
                            <span className="shrink-0">Zoom: {draft.zoomStrength.toFixed(2)}x</span>
                            <input
                              type="range" min={MIN_ZOOM_STRENGTH} max={MAX_ZOOM_STRENGTH} step={0.05} value={draft.zoomStrength}
                              onChange={(e) => patchDraft({ zoomStrength: clampZoomStrength(Number(e.target.value)) })}
                              className="flex-1 accent-[var(--accent)]"
                            />
                            <button
                              type="button"
                              onClick={() => patchDraft({ zoomAtSec: round1(clampVal(currentTimeSec, draft.startSec, draft.endSec)) })}
                              className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-semibold"
                            >
                              {formatDuration(draft.zoomAtSec ?? draft.startSec)}
                            </button>
                          </div>
                        )}

                        {/* HUD PiP & Story Arc */}
                        <div className="flex flex-wrap items-center gap-1 border-t border-[var(--border-subtle)] pt-2">
                          <Snowflake className="h-3 w-3 text-[var(--accent)]" />
                          <span className="text-[10px] font-semibold text-[var(--text-secondary)]">HUD PiP:</span>
                          {HUD_PIP_PRESETS.map((p) => {
                            const active = !p.config
                              ? !draft.hudPip?.enabled
                              : Boolean(draft.hudPip?.enabled && Math.abs((draft.hudPip.srcX ?? 0) - p.config.srcX) < 0.05 && Math.abs((draft.hudPip.srcY ?? 0) - p.config.srcY) < 0.05);
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => patchDraft({ hudPip: p.config ? { ...p.config } : null })}
                                className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                  active ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]" : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                }`}
                              >
                                {isTr ? p.labelTr : p.labelEn}
                              </button>
                            );
                          })}
                          {draft.hudPip?.enabled && (
                            <select
                              value={draft.hudPip.corner}
                              onChange={(e) => patchDraft({ hudPip: { ...draft.hudPip!, corner: e.target.value as HudPipCorner } })}
                              className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1 py-0.5 text-[9.5px]"
                            >
                              <option value="top_left">↖</option>
                              <option value="top_right">↗</option>
                              <option value="bottom_left">↙</option>
                              <option value="bottom_right">↘</option>
                            </select>
                          )}
                        </div>

                        <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2 text-[10px]">
                          <span className="text-[var(--text-secondary)]">
                            {isTr ? `Mini Hikâye Klipleri (${draft.storyClips?.length ?? 0})` : `Story Clips (${draft.storyClips?.length ?? 0})`}
                          </span>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={buildAutoStoryArc} className="rounded border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-0.5 font-semibold text-[var(--accent)]">
                              {isTr ? "Olay Arkı Kur" : "Build Arc"}
                            </button>
                            {(draft.storyClips?.length ?? 0) > 0 && (
                              <button type="button" onClick={() => patchDraft({ storyClips: [] })} className="rounded border border-[var(--border-subtle)] px-1.5 py-0.5 text-[var(--text-muted)]">
                                {isTr ? "Sıfırla" : "Clear"}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Captions Mode / Custom SFX / Overlay */}
                        <div className="grid grid-cols-3 gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                          <select
                            value={draft.captions}
                            onChange={(e) => patchDraft({ captions: e.target.value as CaptionsMode })}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[9.5px]"
                          >
                            {CAPTIONS_MODES.map((m) => (
                              <option key={m} value={m}>{m === "off" ? (isTr ? "Altyazı: Yok" : "Cap: Off") : m === "important" ? (isTr ? "Altyazı: Önemli" : "Cap: Key") : (isTr ? "Altyazı: Tümü" : "Cap: All")}</option>
                            ))}
                          </select>
                          <select
                            value={draft.customSoundId ?? ""}
                            onChange={(e) => patchDraft({ customSoundId: e.target.value || null })}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[9.5px]"
                          >
                            <option value="">{isTr ? "SFX: Sentez" : "SFX: Synth"}</option>
                            {sounds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                          </select>
                          <select
                            value={draft.overlayId ?? ""}
                            onChange={(e) => patchDraft({ overlayId: e.target.value || null })}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-1 text-[9.5px]"
                          >
                            <option value="">{isTr ? "Overlay: Yok" : "Overlay: None"}</option>
                            <option value="wow">WOW!</option>
                            <option value="oops">OOPS!</option>
                            {overlays.map((ov) => <option key={ov.id} value={ov.id}>{ov.name}</option>)}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
