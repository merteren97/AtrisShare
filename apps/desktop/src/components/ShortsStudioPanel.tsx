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
  Monitor,
  Plus,
  Save,
  Scissors,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  Wand2,
  XCircle,
  ZoomIn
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
  DEFAULT_ZOOM_STRENGTH,
  MAX_SHORTS_COUNT,
  MAX_ZOOM_STRENGTH,
  MIN_SHORTS_COUNT,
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

interface SoundItem {
  id: string;
  name: string;
}

interface OverlayItem {
  id: string;
  name: string;
}

const SIMPLE_COUNTS = [1, 3, 5, 8] as const;
const ALL_COUNTS = [1, 3, 5, 8, 10] as const;

const SHORTS_PRESETS: readonly ShortsStylePreset[] = [
  "auto",
  "komedi",
  "komik_aksiyon",
  "olay_arki",
  "ani_hata",
  "tepki"
];

const SIMPLE_FRAMING_MODES: readonly VerticalFramingMode[] = [
  "roomy_crop",
  "blur_bg",
  "action_crop",
  "smart_follow"
];

const ALL_FRAMING_MODES: readonly VerticalFramingMode[] = [
  "roomy_crop",
  "blur_bg",
  "action_crop",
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
  { value: 0.76, labelTr: "Alt Bant (Önerilen)", labelEn: "Lower Shelf (Rec.)" },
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
  { id: "bl", labelTr: "Sol Alt HUD", labelEn: "Bottom-Left HUD", config: { enabled: true, srcX: 0.02, srcY: 0.74, srcW: 0.25, srcH: 0.24, corner: "top_left" } },
  { id: "br", labelTr: "Sağ Alt Harita", labelEn: "Bottom-Right Map", config: { enabled: true, srcX: 0.74, srcY: 0.74, srcW: 0.24, srcH: 0.24, corner: "top_right" } },
  { id: "tl", labelTr: "Sol Üst Skor", labelEn: "Top-Left Score", config: { enabled: true, srcX: 0.02, srcY: 0.02, srcW: 0.26, srcH: 0.20, corner: "top_left" } },
  { id: "tr", labelTr: "Sağ Üst Bilgi", labelEn: "Top-Right Info", config: { enabled: true, srcX: 0.74, srcY: 0.02, srcW: 0.24, srcH: 0.20, corner: "top_right" } }
];

const ZOOM_STYLES: readonly ZoomStyle[] = ["punch", "crash", "dramatic", "smooth_hold", "off"];
const SFX_LEVELS: readonly SfxLevel[] = ["punchy", "subtle", "off"];
const CAPTIONS_MODES: readonly CaptionsMode[] = ["important", "always", "off"];
const FOCUS_GRID = [0.2, 0.5, 0.8] as const;

function mapEditCaptionsToCaptionsMode(value: "off" | "important" | "all" | null): CaptionsMode {
  if (value === "off") return "off";
  if (value === "all") return "always";
  return "important";
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampVal(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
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

  // ── Simple vs Detailed UI Mode + 2 Tabs ──
  const [uiMode, setUiMode] = useState<"simple" | "detailed">("simple");
  const [activeTab, setActiveTab] = useState<"generate" | "manage">("generate");

  const selectableBlueprints = useMemo(() => {
    const shortOnly = blueprints.filter((bp) => bp.kind === "short");
    return shortOnly.length > 0 ? shortOnly : blueprints;
  }, [blueprints]);

  // ── Generator State ──
  const [shortsPreset, setShortsPreset] = useState<ShortsStylePreset>("auto");
  const [count, setCount] = useState<number>(DEFAULT_SHORTS_COUNT);
  const [framingMode, setFramingMode] = useState<VerticalFramingMode>("roomy_crop");
  const [captionTheme, setCaptionTheme] = useState<CaptionTheme>("viral_yellow");
  const [freezeEffect, setFreezeEffect] = useState<FreezeEffectMode>("off");
  const [zoomStyle, setZoomStyle] = useState<ZoomStyle>("punch");
  const [zoomStrength, setZoomStrength] = useState<number>(DEFAULT_ZOOM_STRENGTH);
  const [sfx, setSfx] = useState<SfxLevel>("punchy");
  const [captions, setCaptions] = useState<CaptionsMode>("important");
  const [animatedCaptions, setAnimatedCaptions] = useState<boolean>(true);
  const [showHookBanner, setShowHookBanner] = useState<boolean>(true);
  const [customSoundId, setCustomSoundId] = useState<string | null>(null);
  const [overlayId, setOverlayId] = useState<string | null>(null);
  const [autoReplay, setAutoReplay] = useState<boolean>(false);
  const [trackingTarget, setTrackingTarget] = useState<string>("");
  const [goalNote, setGoalNote] = useState<string>("");
  const [replaceExisting, setReplaceExisting] = useState<boolean>(false);
  const [startingGen, setStartingGen] = useState<boolean>(false);

  // ── Library Options ──
  const [sounds, setSounds] = useState<SoundItem[]>([]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);

  useEffect(() => {
    let active = true;
    void listSounds().then((items) => {
      if (active && Array.isArray(items)) setSounds(items);
    }).catch(() => {});
    void apiRequest<OverlayItem[]>("/api/v2/overlays").then((items) => {
      if (active && Array.isArray(items)) setOverlays(items);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const handleBlueprintSelectChange = (nextId: string) => {
    onSelectBlueprintId(nextId);
    const bp = blueprints.find((item) => item.id === nextId);
    if (!bp) return;
    const prefs = parseEditPreferences(bp.rulesText);
    setCount(clampShortsCount(prefs.shortsCount));
    setFramingMode(prefs.framingMode);
    setZoomStyle(prefs.zoomStyle);
    setZoomStrength(clampZoomStrength(prefs.zoomStrength));
    setSfx(prefs.sfx ?? "punchy");
    setCaptions(mapEditCaptionsToCaptionsMode(prefs.captions));
    setAnimatedCaptions(Boolean(prefs.animatedCaptions));
    setCustomSoundId(prefs.customSoundId ?? null);
    setOverlayId(prefs.overlayId ?? null);
    setAutoReplay(Boolean(prefs.autoReplay));
  };

  // ── Deck & Editor State ──
  const shorts = useMemo(() => project.shorts ?? [], [project.shorts]);
  const prevShortsLenRef = useRef<number>(shorts.length);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeShortId, setActiveShortId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShortDraft | null>(null);
  const [draftDirty, setDraftDirty] = useState<boolean>(false);
  const [savingDraft, setSavingDraft] = useState<boolean>(false);
  const [batchRendering, setBatchRendering] = useState<boolean>(false);
  const [renderingOne, setRenderingOne] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [aiReviseInstruction, setAiReviseInstruction] = useState<string>("");
  const [aiRevising, setAiRevising] = useState<boolean>(false);
  const [trackingBusy, setTrackingBusy] = useState<boolean>(false);
  const [previewBusy, setPreviewBusy] = useState<boolean>(false);
  const [transcribeBusy, setTranscribeBusy] = useState<boolean>(false);
  const [editingWordIdx, setEditingWordIdx] = useState<number | null>(null);
  const [editingWordText, setEditingWordText] = useState<string>("");

  const lastExternalFocusRef = useRef<{ shortId: string; x: number; y: number } | null>(null);
  const lastLayoutSeqRef = useRef<number>(-1);

  useEffect(() => {
    if (shorts.length > prevShortsLenRef.current) {
      setActiveTab("manage");
    }
    prevShortsLenRef.current = shorts.length;
  }, [shorts.length]);

  useEffect(() => {
    const validIds = new Set(shorts.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    if (activeShortId && !validIds.has(activeShortId)) {
      const fallback = shorts[0] ?? null;
      setActiveShortId(fallback?.id ?? null);
      setDraft(fallback);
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
        ? {
            ...prev,
            zoomFocusX: round2(clampVal(externalFocusPoint.x, 0.05, 0.95)),
            zoomFocusY: round2(clampVal(externalFocusPoint.y, 0.05, 0.95))
          }
        : prev
    );
    setDraftDirty(true);
  }, [externalFocusPoint, draft]);

  useEffect(() => {
    if (!externalLayoutPatch || externalLayoutPatch.seq === lastLayoutSeqRef.current) return;
    lastLayoutSeqRef.current = externalLayoutPatch.seq;
    if (!draft || draft.id !== externalLayoutPatch.shortId) return;
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        ...(externalLayoutPatch.captionY !== undefined ? { captionY: round2(clampVal(externalLayoutPatch.captionY, 0.4, 0.88)) } : {}),
        ...(externalLayoutPatch.hookY !== undefined ? { hookY: round2(clampVal(externalLayoutPatch.hookY, 0.08, 0.4)) } : {})
      };
    });
    setDraftDirty(true);
  }, [externalLayoutPatch, draft]);

  const allSelected = shorts.length > 0 && selectedIds.length === shorts.length;
  const toggleSelectAll = () => setSelectedIds(allSelected ? [] : shorts.map((s) => s.id));
  const toggleSelectOne = (id: string) =>
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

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
        trackingTarget: trackingTarget.trim() || null,
        showHookBanner,
        captionY: 0.76,
        hookY: 0.20,
        captionTheme,
        freezeEffect,
        framingMode,
        zoomStyle,
        zoomStrength: clampZoomStrength(zoomStrength),
        sfx,
        captions,
        animatedCaptions,
        customSoundId,
        overlayId,
        autoReplay,
        ...(goalNote.trim() ? { goalNote: goalNote.trim() } : {}),
        replaceExisting
      });
      onNotify("info", isTr ? `${clampShortsCount(count)} Short üretimi başlatıldı...` : `Generating ${clampShortsCount(count)} Shorts...`);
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
      onNotify("success", isTr ? "Short değişiklikleri kaydedildi." : "Short changes saved.");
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
        if (!saved) {
          setPreviewBusy(false);
          return;
        }
        targetId = saved.id;
      }
      const res = await previewShortDraft(project.id, targetId);
      onPreviewVideoUrl?.({
        shortId: targetId,
        url: res.previewUrl,
        startSec: res.startSec,
        endSec: res.endSec
      });
      onNotify(
        "success",
        isTr
          ? `${res.durationSec.toFixed(1)} sn gerçek efekt önizlemesi hazır!`
          : `${res.durationSec.toFixed(1)}s real effect preview ready!`
      );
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
        if (!saved) {
          setRenderingOne(false);
          return;
        }
        targetId = saved.id;
      }
      await batchRenderShorts(project.id, [targetId]);
      onNotify("info", isTr ? "Short render kuyruğuna eklendi." : "Short queued for rendering.");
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
        if (!saved) {
          setBatchRendering(false);
          return;
        }
      }
      await batchRenderShorts(project.id, selectedIds);
      onNotify("info", isTr ? `${selectedIds.length} Short toplu render kuyruğuna eklendi.` : `Queued ${selectedIds.length} Shorts.`);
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
      onNotify("success", isTr ? "Short taslağı silindi." : "Short draft deleted.");
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setDeletingId(null);
    }
  };

  const handleAiRevise = async (overrideInstruction?: string) => {
    const instruction = (overrideInstruction ?? aiReviseInstruction).trim();
    if (!draft || !instruction || aiRevising) return;
    setAiRevising(true);
    try {
      if (draftDirty) {
        const saved = await handleSaveDraft();
        if (!saved) {
          setAiRevising(false);
          return;
        }
      }
      const updated = await reviseShortDraft(project.id, draft.id, instruction);
      setDraft(updated);
      setDraftDirty(false);
      if (!overrideInstruction) setAiReviseInstruction("");
      onNotify("success", isTr ? "AI düzenlemesi Short'a uygulandı." : "AI revision applied.");
      await onProjectRefresh();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setAiRevising(false);
    }
  };

  const handleTrackCharacter = async () => {
    if (!draft || trackingBusy) return;
    const target = (draft.trackingTarget ?? "").trim();
    if (!target) {
      onNotify("error", isTr ? "Takip edilecek karakteri veya nesneyi yaz." : "Enter a target to track.");
      return;
    }
    setTrackingBusy(true);
    try {
      const updated = await trackShortCharacter(project.id, draft.id, target);
      setDraft(updated);
      setDraftDirty(false);
      onNotify("success", isTr ? `${updated.trackWaypoints?.length ?? 0} takip noktası oluşturuldu.` : `Created ${updated.trackWaypoints?.length ?? 0} tracking waypoints.`);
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
      onNotify("success", isTr ? `${updated.captionWords?.length ?? 0} kelime çıkarıldı.` : `Extracted ${updated.captionWords?.length ?? 0} words.`);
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

  const buildAutoStoryArcForDraft = () => {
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
    if (payoffStart - setupEnd >= 1.2) {
      clips.push({ startSec: setupEnd, endSec: payoffStart, role: "escalation", speed: 3 });
    }
    clips.push({ startSec: payoffStart, endSec: round1(draft.endSec), role: "payoff", speed: 1 });
    patchDraft({ storyClips: clips });
  };

  const busyGen = startingGen || isGeneratingShorts;
  const activeDuration = draft ? Math.max(0, draft.endSec - draft.startSec) : 0;

  const quickAiChips = isTr
    ? [
        { label: "Yan Kırp", prompt: "Kadrajı yanlardan kırp + bulanık (4:3) yap" },
        { label: "Zirvede Dondur", prompt: "Zirve anında siyah beyaz dondur + boom ekle" },
        { label: "Neon Stil", prompt: "Altyazı temasını neon siber yap" },
        { label: "Altyazıyı Aşağı Al", prompt: "Altyazıyı alt banda aşağı al" }
      ]
    : [
        { label: "Side Crop", prompt: "Switch framing to side crop + blur (4:3)" },
        { label: "Freeze Peak", prompt: "Add black and white freeze frame boom at peak" },
        { label: "Neon Theme", prompt: "Switch caption theme to neon cyber" },
        { label: "Lower Captions", prompt: "Move captions lower to bottom shelf" }
      ];

  const goalChips = isTr
    ? ["Komik panik anları", "Arkadaş atışmaları", "En yüksek tepkiler", "Mini hikâye"]
    : ["Funny panic", "Friend banter", "Biggest reactions", "Mini story"];

  const storyRoleLabel = (role: ShortStoryClip["role"]) => {
    if (role === "hook_preview") return isTr ? "Ön Kanca" : "Hook Preview";
    if (role === "setup") return isTr ? "Giriş" : "Setup";
    if (role === "escalation") return isTr ? "Geçiş" : "Bridge";
    return isTr ? "Final" : "Payoff";
  };

  return (
    <div className="space-y-3">
      {/* ── Top Bar: 2 Clean Tabs + Basit / Detaylı Mode Switch ── */}
      <div className="studio-island shrink-0 space-y-2 p-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clapperboard className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
              {isTr ? "Shorts Stüdyosu" : "Shorts Studio"}
            </span>
          </div>
          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
            <button
              type="button"
              aria-pressed={uiMode === "simple"}
              onClick={() => setUiMode("simple")}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                uiMode === "simple"
                  ? "bg-[var(--accent)] text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isTr ? "Basit" : "Simple"}
            </button>
            <button
              type="button"
              aria-pressed={uiMode === "detailed"}
              onClick={() => setUiMode("detailed")}
              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                uiMode === "detailed"
                  ? "bg-[var(--accent)] text-white shadow-sm"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {isTr ? "Detaylı" : "Detailed"}
            </button>
          </div>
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
            <span>{ss.tabGenerate}</span>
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
            <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span>{`${isTr ? "Taslaklar" : "Drafts"} (${shorts.length})`}</span>
          </button>
        </div>
      </div>

      {/* ── TAB 1: Shorts Generator (Simple = 4 clean blocks; Detailed = full power) ── */}
      {activeTab === "generate" && (
        <div className="studio-island shrink-0 space-y-3.5 p-3.5">
          {/* Detailed-only: Blueprint Selector */}
          {uiMode === "detailed" && (
            <div className="space-y-1">
              <span className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-secondary)]">
                <Layers className="h-3 w-3 text-[var(--text-muted)]" />
                {dict.studio.step2.blueprintLabel}
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  aria-label={dict.studio.step2.blueprintLabel}
                  value={selectedBlueprintId}
                  onChange={(e) => handleBlueprintSelectChange(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                >
                  <option value="">{dict.studio.step2.blueprintDefault}</option>
                  {selectableBlueprints.map((bp) => (
                    <option key={bp.id} value={bp.id}>{bp.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={onOpenNewBlueprint}
                  className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>{isTr ? "Yeni" : "New"}</span>
                </button>
              </div>
            </div>
          )}

          {/* 1. Tarz & Adet */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                {isTr ? "Tarz & Adet" : "Style & Count"}
              </span>
              <span className="font-mono text-[10.5px] font-bold tabular-nums text-[var(--accent)]">
                {count} Shorts
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {SHORTS_PRESETS.map((preset) => {
                const active = shortsPreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setShortsPreset(preset)}
                    className={`rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {ss.presets[preset]}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex flex-1 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] p-1">
                {(uiMode === "simple" ? SIMPLE_COUNTS : ALL_COUNTS).map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={count === n}
                    onClick={() => setCount(n)}
                    className={`flex-1 rounded-lg py-1 font-mono text-[11px] font-semibold tabular-nums transition-colors ${
                      count === n
                        ? "bg-[var(--accent)] text-white shadow-sm"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              {uiMode === "detailed" && (
                <input
                  type="number"
                  min={MIN_SHORTS_COUNT}
                  max={MAX_SHORTS_COUNT}
                  value={count}
                  onChange={(e) => setCount(clampShortsCount(Number(e.target.value)))}
                  aria-label={ss.countLabel}
                  className="w-14 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />
              )}
            </div>
          </div>

          {/* 2. Kadraj & Altyazı Stili */}
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-2.5">
            <span className="text-[10.5px] font-semibold text-[var(--text-secondary)]">
              {isTr ? "Kadraj" : "Framing"}
            </span>
            <div className="flex flex-wrap gap-1">
              {(uiMode === "simple" ? SIMPLE_FRAMING_MODES : ALL_FRAMING_MODES).map((mode) => {
                const active = framingMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFramingMode(mode)}
                    className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {ss.framing[mode]}
                  </button>
                );
              })}
            </div>

            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--text-secondary)]">
                  <Type className="h-3 w-3 text-[var(--accent)]" />
                  {isTr ? "Altyazı Teması" : "Caption Theme"}
                </span>
                <div className="flex items-center gap-2.5 text-[10px] font-semibold text-[var(--text-primary)]">
                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      checked={animatedCaptions}
                      onChange={(e) => setAnimatedCaptions(e.target.checked)}
                      className="h-3 w-3 rounded accent-[var(--accent)]"
                    />
                    <span>Karaoke</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-1">
                    <input
                      type="checkbox"
                      checked={showHookBanner}
                      onChange={(e) => setShowHookBanner(e.target.checked)}
                      className="h-3 w-3 rounded accent-[var(--accent)]"
                    />
                    <span>{isTr ? "Üst Kanca" : "Hook"}</span>
                  </label>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {CAPTION_THEMES.map((t) => {
                  const active = captionTheme === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setCaptionTheme(t.id)}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span className={`h-2 w-2 shrink-0 rounded-full ${t.swatch}`} />
                      <span className="truncate">{isTr ? t.labelTr : t.labelEn}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {uiMode === "detailed" && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
                {/* Zoom Style */}
                <div className="space-y-1">
                  <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                    <ZoomIn className="h-3 w-3 text-[var(--accent)]" />
                    {ss.zoomStyleLabel}
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {ZOOM_STYLES.map((style) => (
                      <button
                        key={style}
                        type="button"
                        aria-pressed={zoomStyle === style}
                        onClick={() => setZoomStyle(style)}
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                          zoomStyle === style
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                        }`}
                      >
                        {ss.zoomStyles[style]}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Freeze Effect & SFX */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                      <Snowflake className="h-3 w-3 text-[var(--accent)]" />
                      {isTr ? "Zirve Dondurma" : "Peak Freeze"}
                    </span>
                    <select
                      value={freezeEffect}
                      onChange={(e) => setFreezeEffect(e.target.value as FreezeEffectMode)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      {FREEZE_MODES.map((fm) => (
                        <option key={fm.id} value={fm.id}>{isTr ? fm.labelTr : fm.labelEn}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                      <Volume2 className="h-3 w-3 text-[var(--accent)]" />
                      {ss.sfxLabel}
                    </span>
                    <select
                      value={sfx}
                      onChange={(e) => setSfx(e.target.value as SfxLevel)}
                      className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      {SFX_LEVELS.map((lv) => (
                        <option key={lv} value={lv}>{ss.sfxLevels[lv]}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Character Tracking Target */}
                <div className="space-y-1">
                  <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                    <Crosshair className="h-3 w-3 text-[var(--accent)]" />
                    {ss.trackingTargetLabel}
                  </span>
                  <input
                    type="text"
                    value={trackingTarget}
                    onChange={(e) => setTrackingTarget(e.target.value)}
                    placeholder={ss.trackingTargetPlaceholder}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. AI Yönlendirme */}
          <div className="space-y-1.5">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              <Wand2 className="h-3 w-3 text-[var(--accent)]" />
              {isTr ? "AI'a Ne İstediğini Yaz" : "Tell AI What to Find"}
            </span>
            <textarea
              rows={2}
              maxLength={1000}
              value={goalNote}
              onChange={(e) => setGoalNote(e.target.value)}
              placeholder={
                isTr
                  ? "Örn: Komik panik anlarını bul, pembe karakteri ekranda tut..."
                  : ss.goalPlaceholder
              }
              className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-2 text-[11.5px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <div className="flex flex-wrap gap-1">
              {goalChips.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() =>
                    setGoalNote((prev) => {
                      const trimmed = prev.trim();
                      if (!trimmed) return chip;
                      if (trimmed.toLowerCase().includes(chip.toLowerCase())) return prev;
                      return `${trimmed}, ${chip}`.slice(0, 1000);
                    })
                  }
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          {uiMode === "detailed" && (
            <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-[var(--text-secondary)]">
              <input
                type="checkbox"
                checked={replaceExisting}
                onChange={(e) => setReplaceExisting(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
              />
              <span>{ss.replaceExisting}</span>
            </label>
          )}

          {/* 4. Primary Generate CTA */}
          <button
            type="button"
            disabled={busyGen || !sourceMediaId}
            onClick={() => void handleGenerate()}
            className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
          >
            {busyGen ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {busyGen ? ss.generating : `${count} ${ss.generateButton}`}
          </button>
        </div>
      )}

      {/* ── TAB 2: Drafts Deck + Simple / Detailed Editor ── */}
      {activeTab === "manage" && (
        <div className="space-y-3">
          {/* Compact Deck */}
          <div className="studio-island shrink-0 space-y-2 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="text-[11.5px] font-semibold text-[var(--text-primary)]">
                  {isTr ? "Shorts Taslakları" : "Shorts Deck"}
                </span>
                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--accent)]">
                  {shorts.length}
                </span>
              </div>
              {shorts.length > 0 && (
                <button
                  type="button"
                  onClick={toggleSelectAll}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Check className="h-3 w-3" />
                  {ss.selectAll}
                </button>
              )}
            </div>

            {shorts.length > 0 && selectedIds.length > 0 && (
              <button
                type="button"
                disabled={batchRendering}
                onClick={() => void handleBatchRender()}
                className="btn-crimson flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold disabled:opacity-45"
              >
                {batchRendering ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                {isTr ? `Seçilileri Toplu Render Al (${selectedIds.length})` : `${ss.batchRender} (${selectedIds.length})`}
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
                  {ss.tabGenerate}
                </button>
              </div>
            ) : (
              <div className="max-h-[180px] space-y-1.5 overflow-y-auto pr-0.5">
                {shorts.map((s) => {
                  const isSelected = activeShortId === s.id;
                  const isChecked = selectedIds.includes(s.id);
                  const dur = Math.max(0, Math.round(s.endSec - s.startSec));
                  return (
                    <div
                      key={s.id}
                      onClick={() => handlePickShort(s)}
                      className={`group cursor-pointer rounded-xl border p-2 transition-colors ${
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
                            <span className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                              {s.title}
                            </span>
                            <StatusPill status={s.status} label={ss.status[s.status]} />
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[9.5px] text-[var(--text-muted)]">
                            <span className="font-mono font-bold text-[var(--accent)]">{Math.round(s.score > 1 ? s.score : s.score * 100)}</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{formatDuration(s.startSec)}–{formatDuration(s.endSec)} ({dur}s)</span>
                            <span>·</span>
                            <span>{ss.framing[s.framingMode]}</span>
                            {s.storyClips && s.storyClips.length > 0 && (
                              <span className="rounded bg-violet-500/15 px-1 text-violet-500 dark:text-violet-300">
                                {s.storyClips.length} {isTr ? "klip" : "clips"}
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === s.id}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteShort(s.id);
                          }}
                          title={ss.deleteShort}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-rose-500/40 hover:text-rose-500"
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

          {/* Selected Short Editor */}
          {draft && (
            <div className="studio-island shrink-0 space-y-3 p-3.5">
              {/* Title + Hook + 3 Action Buttons */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    {isTr ? "Seçili Short" : "Selected Short"}
                    {draftDirty && <span className="ml-1.5 text-amber-500">•</span>}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {formatDuration(draft.startSec)} – {formatDuration(draft.endSec)} ({activeDuration.toFixed(1)}s)
                  </span>
                </div>

                <input
                  type="text"
                  value={draft.title}
                  onChange={(e) => patchDraft({ title: e.target.value })}
                  aria-label={isTr ? "Başlık" : "Title"}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                />

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={draft.hookText}
                    onChange={(e) => patchDraft({ hookText: e.target.value })}
                    placeholder={isTr ? "Üst kanca yazısı (örn: YİNE YETİŞMİYOR!)" : "Top hook headline"}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <label className="flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-2 py-1 text-[10px] font-semibold text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={draft.showHookBanner !== false}
                      onChange={(e) => patchDraft({ showHookBanner: e.target.checked })}
                      className="h-3 w-3 rounded accent-[var(--accent)]"
                    />
                    <span>{isTr ? "Kanca" : "Hook"}</span>
                  </label>
                </div>

                {/* Primary Actions: 5s Fast Preview + Render + Save */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={previewBusy}
                    onClick={() => void handleFastPreview()}
                    className="flex items-center justify-center gap-1 rounded-xl border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-2 text-[10.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-50"
                  >
                    {previewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                    <span>{isTr ? "5sn Önizle" : "5s Preview"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={renderingOne}
                    onClick={() => void handleRenderOne()}
                    className="btn-crimson flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-[10.5px] font-semibold disabled:opacity-50"
                  >
                    {renderingOne ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Scissors className="h-3.5 w-3.5" />}
                    <span>{isTr ? "Render Al" : "Render"}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!draftDirty || savingDraft}
                    onClick={() => void handleSaveDraft()}
                    className="flex items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-2 text-[10.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] disabled:opacity-45"
                  >
                    {savingDraft ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <span>{isTr ? "Kaydet" : "Save"}</span>
                  </button>
                </div>
              </div>

              {/* AI Direct Command Box (Always visible in both Simple & Detailed!) */}
              <div className="space-y-2 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/30 p-2.5">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text-primary)]">
                  <Wand2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {isTr ? "AI ile Tek Komutta Düzelt" : "AI Quick Edit"}
                </span>
                <textarea
                  rows={2}
                  value={aiReviseInstruction}
                  onChange={(e) => setAiReviseInstruction(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && aiReviseInstruction.trim() && !aiRevising) {
                      e.preventDefault();
                      void handleAiRevise();
                    }
                  }}
                  placeholder={
                    isTr
                      ? "kırmızı karakteri takip et, zirvede dondur, altyazıyı aşağı al, neon tema yap..."
                      : "track red character, freeze at peak, move captions lower, neon theme..."
                  }
                  className="w-full resize-none rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <div className="flex flex-wrap gap-1">
                  {quickAiChips.map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      disabled={aiRevising}
                      onClick={() => void handleAiRevise(chip.prompt)}
                      className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      + {chip.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={!aiReviseInstruction.trim() || aiRevising}
                  onClick={() => void handleAiRevise()}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-45"
                >
                  {aiRevising ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {isTr ? "AI ile Uygula" : "Apply with AI"}
                </button>
              </div>

              {/* Simple Mode Footer Prompt -> Switch to Detailed */}
              {uiMode === "simple" && (
                <button
                  type="button"
                  onClick={() => setUiMode("detailed")}
                  className="flex w-full items-center justify-between rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-2 text-[10.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <span className="flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {isTr ? "Metin düzenle, HUD PiP, Hikâye klipleri, Zoom/SFX..." : "Edit words, HUD PiP, Story clips, Zoom/SFX..."}
                  </span>
                  <span className="font-semibold text-[var(--accent)]">{isTr ? "Detaylı →" : "Detailed →"}</span>
                </button>
              )}

              {/* ── DETAILED MODE MODULES (Neatly Grouped Accordions) ── */}
              {uiMode === "detailed" && (
                <div className="space-y-2">
                  {/* Module 1: Kadraj, Altyazı Konumu & Tema */}
                  <details open className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)]">
                      <span className="flex items-center gap-1.5">
                        <Type className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {isTr ? "Kadraj, Altyazı Konumu & Tema" : "Framing, Caption Y & Theme"}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180">▼</span>
                    </summary>
                    <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-2.5">
                      <div className="flex flex-wrap gap-1">
                        {ALL_FRAMING_MODES.map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => patchDraft({ framingMode: mode })}
                            className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                              draft.framingMode === mode
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                            }`}
                          >
                            {ss.framing[mode]}
                          </button>
                        ))}
                      </div>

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

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)]">
                          <span>{isTr ? "Altyazı Yüksekliği (veya sahnede sürükle)" : "Caption Height (or drag on stage)"}</span>
                          <span className="font-mono font-bold text-[var(--accent)]">{Math.round((draft.captionY ?? 0.76) * 100)}%</span>
                        </div>
                        <div className="flex gap-1">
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
                      </div>
                    </div>
                  </details>

                  {/* Module 2: Metin & Kelime Düzenleyici (Transcript Editor) */}
                  <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)]">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {isTr ? `Metin & Kelime Vurgusu (${draft.captionWords?.length ?? 0})` : `Transcript & Highlights (${draft.captionWords?.length ?? 0})`}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180">▼</span>
                    </summary>
                    <div className="space-y-2 border-t border-[var(--border-subtle)] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] text-[var(--text-muted)]">
                          {isTr ? "Tıkla = Kırmızı vurgu · Çift tıkla = Kelimeyi düzelt" : "Click = Red highlight · Double-click = Edit word"}
                        </p>
                        <button
                          type="button"
                          disabled={transcribeBusy}
                          onClick={() => void handleTranscribeShort()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-1 text-[10px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white disabled:opacity-45"
                        >
                          {transcribeBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                          {isTr ? "Metni Çıkar" : "Extract"}
                        </button>
                      </div>

                      {(draft.captionWords ?? []).length > 0 ? (
                        <div className="flex max-h-[140px] flex-wrap gap-1 overflow-y-auto rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
                          {(draft.captionWords ?? []).map((w, idx) => (
                            editingWordIdx === idx ? (
                              <input
                                key={idx}
                                autoFocus
                                value={editingWordText}
                                onChange={(e) => setEditingWordText(e.target.value)}
                                onBlur={() => {
                                  if (editingWordText.trim()) updateWordAt(idx, { text: editingWordText.trim() });
                                  setEditingWordIdx(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    if (editingWordText.trim()) updateWordAt(idx, { text: editingWordText.trim() });
                                    setEditingWordIdx(null);
                                  } else if (e.key === "Escape") {
                                    setEditingWordIdx(null);
                                  }
                                }}
                                className="w-24 rounded border border-[var(--accent)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[var(--text-primary)] focus:outline-none"
                              />
                            ) : (
                              <span
                                key={idx}
                                onClick={() => updateWordAt(idx, { emphasize: !w.emphasize })}
                                onDoubleClick={() => {
                                  setEditingWordIdx(idx);
                                  setEditingWordText(w.text);
                                }}
                                className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-semibold transition-colors ${
                                  w.muted
                                    ? "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)] line-through opacity-50"
                                    : w.emphasize
                                      ? "border-rose-500/60 bg-rose-500/20 text-rose-500 dark:text-rose-300"
                                      : w.speaker === "discord"
                                        ? "border-cyan-500/40 bg-cyan-500/15 text-cyan-600 dark:text-cyan-300"
                                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--accent)]"
                                }`}
                              >
                                <span>{w.text}</span>
                                <button
                                  type="button"
                                  title={isTr ? "Gizle/Göster" : "Mute/Unmute"}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    updateWordAt(idx, { muted: !w.muted });
                                  }}
                                  className="text-[9px] opacity-60 hover:opacity-100"
                                >
                                  ×
                                </button>
                              </span>
                            )
                          ))}
                        </div>
                      ) : (
                        <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-2.5 py-2 text-center text-[10px] text-[var(--text-muted)]">
                          {isTr ? "Kelime bazlı düzeltme ve kırmızı vurgu için 'Metni Çıkar'a tıkla." : "Click 'Extract' to edit words and toggle red emphasis."}
                        </p>
                      )}
                    </div>
                  </details>

                  {/* Module 3: Mini Hikâye Klipleri (Olay Arkı) */}
                  <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)]">
                      <span className="flex items-center gap-1.5">
                        <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {isTr ? `Mini Hikâye / Olay Arkı (${draft.storyClips?.length ?? 0})` : `Story Arc Clips (${draft.storyClips?.length ?? 0})`}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180">▼</span>
                    </summary>
                    <div className="space-y-2 border-t border-[var(--border-subtle)] p-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] text-[var(--text-muted)]">
                          {isTr ? "0-3sn Ön Kanca + 3x Hızlandırma + Final" : "Flash-Forward Hook + 3x Bridge + Payoff"}
                        </span>
                        <button
                          type="button"
                          onClick={buildAutoStoryArcForDraft}
                          className="shrink-0 rounded-lg border border-[var(--accent)]/45 bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                        >
                          {isTr ? "Otomatik Kur" : "Auto Build"}
                        </button>
                      </div>
                      {(draft.storyClips ?? []).length > 0 && (
                        <div className="space-y-1">
                          {(draft.storyClips ?? []).map((clip, idx) => (
                            <div key={idx} className="flex items-center justify-between gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px]">
                              <span className="font-semibold text-[var(--accent)]">{storyRoleLabel(clip.role)}</span>
                              <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                                {formatDuration(clip.startSec)}–{formatDuration(clip.endSec)}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const nextSpeed = (clip.speed ?? 1) >= 3 ? 1 : (clip.speed ?? 1) === 1 ? 2 : 3;
                                    const next = [...(draft.storyClips ?? [])];
                                    next[idx] = { ...clip, speed: nextSpeed };
                                    patchDraft({ storyClips: next });
                                  }}
                                  className="rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-[var(--text-primary)]"
                                >
                                  {clip.speed ?? 1}x
                                </button>
                                <button
                                  type="button"
                                  onClick={() => patchDraft({ storyClips: (draft.storyClips ?? []).filter((_, i) => i !== idx) })}
                                  className="text-[var(--text-muted)] hover:text-rose-500"
                                >
                                  ×
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </details>

                  {/* Module 4: Karakter Takibi & HUD PiP */}
                  <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)]">
                      <span className="flex items-center gap-1.5">
                        <Monitor className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {isTr ? "Karakter Takibi & HUD Mini-Kutu (PiP)" : "Character Track & HUD PiP"}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180">▼</span>
                    </summary>
                    <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-2.5">
                      {/* AI Tracking */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold text-[var(--text-secondary)]">{ss.trackingTargetLabel}</span>
                          {draft.trackWaypoints && draft.trackWaypoints.length > 0 && (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-500">
                              {draft.trackWaypoints.length} {ss.trackingActive}
                            </span>
                          )}
                        </div>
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
                      </div>

                      {/* HUD PiP */}
                      <div className="space-y-1.5 border-t border-[var(--border-subtle)] pt-2">
                        <span className="text-[10px] font-semibold text-[var(--text-secondary)]">
                          {isTr ? "HUD / Can Barı / Harita Büyüteci (PiP)" : "HUD / Minimap Magnifier (PiP)"}
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {HUD_PIP_PRESETS.map((preset) => {
                            const active = !preset.config
                              ? !draft.hudPip?.enabled
                              : Boolean(draft.hudPip?.enabled && Math.abs((draft.hudPip.srcX ?? 0) - preset.config.srcX) < 0.05 && Math.abs((draft.hudPip.srcY ?? 0) - preset.config.srcY) < 0.05);
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => patchDraft({ hudPip: preset.config ? { ...preset.config } : null })}
                                className={`rounded-md border px-2 py-0.5 text-[9.5px] font-semibold ${
                                  active
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                }`}
                              >
                                {isTr ? preset.labelTr : preset.labelEn}
                              </button>
                            );
                          })}
                        </div>
                        {draft.hudPip?.enabled && (
                          <div className="flex items-center gap-1 pt-0.5">
                            <span className="text-[9.5px] text-[var(--text-muted)]">{isTr ? "Köşe:" : "Corner:"}</span>
                            {(["top_left", "top_right", "bottom_left", "bottom_right"] as HudPipCorner[]).map((c) => (
                              <button
                                key={c}
                                type="button"
                                onClick={() => patchDraft({ hudPip: { ...draft.hudPip!, corner: c } })}
                                className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold ${
                                  draft.hudPip?.corner === c
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                                }`}
                              >
                                {c === "top_left" ? "↖" : c === "top_right" ? "↗" : c === "bottom_left" ? "↙" : "↘"}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </details>

                  {/* Module 5: Freeze-Frame, Zoom, SFX, Altyazı & Zaman Kesimi */}
                  <details className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/35">
                    <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-semibold text-[var(--text-primary)]">
                      <span className="flex items-center gap-1.5">
                        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" />
                        {isTr ? "Freeze-Frame, Zoom, SFX & Süre" : "Freeze-Frame, Zoom, SFX & Trim"}
                      </span>
                      <span className="text-[10px] text-[var(--text-muted)] group-open:rotate-180">▼</span>
                    </summary>
                    <div className="space-y-2.5 border-t border-[var(--border-subtle)] p-2.5">
                      {/* Trim */}
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                          <span>{dict.studio.step2.segmentStart} (s)</span>
                          <input
                            type="number"
                            step={0.5}
                            min={0}
                            value={round1(draft.startSec)}
                            onChange={(e) => {
                              const next = Math.max(0, Number(e.target.value) || 0);
                              patchDraft({ startSec: round1(next), endSec: Math.max(round1(next + 1), draft.endSec) });
                            }}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-primary)]"
                          />
                        </label>
                        <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                          <span>{dict.studio.step2.segmentEnd} (s)</span>
                          <input
                            type="number"
                            step={0.5}
                            min={round1(draft.startSec + 1)}
                            value={round1(draft.endSec)}
                            onChange={(e) => patchDraft({ endSec: Math.max(round1(draft.startSec + 1), Number(e.target.value) || draft.endSec) })}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[10.5px] text-[var(--text-primary)]"
                          />
                        </label>
                      </div>

                      {/* Dramatic Freeze-Frame */}
                      <div className="space-y-1">
                        <span className="flex items-center gap-1 text-[10px] font-medium text-[var(--text-secondary)]">
                          <Snowflake className="h-3 w-3 text-[var(--accent)]" />
                          {isTr ? "Zirve Anında Dramatik Dondurma" : "Peak Dramatic Freeze-Frame"}
                        </span>
                        <div className="flex gap-1">
                          {FREEZE_MODES.map((fm) => (
                            <button
                              key={fm.id}
                              type="button"
                              onClick={() => patchDraft({ freezeEffect: fm.id })}
                              className={`flex-1 rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                (draft.freezeEffect ?? "off") === fm.id
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {isTr ? fm.labelTr : fm.labelEn}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Zoom & Focus Grid */}
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                          {ZOOM_STYLES.map((style) => (
                            <button
                              key={style}
                              type="button"
                              onClick={() => patchDraft({ zoomStyle: style })}
                              className={`rounded-md border px-2 py-0.5 text-[9.5px] font-semibold ${
                                draft.zoomStyle === style
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                              }`}
                            >
                              {ss.zoomStyles[style]}
                            </button>
                          ))}
                        </div>
                        {draft.zoomStyle !== "off" && (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex-1 space-y-1">
                              <span className="text-[10px] text-[var(--text-secondary)]">
                                {ss.zoomStrengthLabel}: {draft.zoomStrength.toFixed(2)}x
                              </span>
                              <input
                                type="range"
                                min={MIN_ZOOM_STRENGTH}
                                max={MAX_ZOOM_STRENGTH}
                                step={0.05}
                                value={draft.zoomStrength}
                                onChange={(e) => patchDraft({ zoomStrength: clampZoomStrength(Number(e.target.value)) })}
                                className="w-full accent-[var(--accent)]"
                              />
                              <button
                                type="button"
                                onClick={() => patchDraft({ zoomAtSec: round1(clampVal(currentTimeSec, draft.startSec, draft.endSec)) })}
                                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent)]"
                              >
                                {isTr ? "Zoom Anı: Şu Anki Sn" : "Zoom At Playhead"} ({formatDuration(draft.zoomAtSec ?? draft.startSec)})
                              </button>
                            </div>
                            <div className="grid grid-cols-3 gap-0.5">
                              {FOCUS_GRID.map((fy) =>
                                FOCUS_GRID.map((fx) => {
                                  const selected = Math.abs(draft.zoomFocusX - fx) < 0.16 && Math.abs(draft.zoomFocusY - fy) < 0.16;
                                  return (
                                    <button
                                      key={`${fx}-${fy}`}
                                      type="button"
                                      onClick={() => patchDraft({ zoomFocusX: fx, zoomFocusY: fy })}
                                      className={`h-4 w-4 rounded border ${
                                        selected ? "border-[var(--accent)] bg-[var(--accent)]" : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                                      }`}
                                    />
                                  );
                                })
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* SFX, Captions, Custom SFX & Overlay */}
                      <div className="grid grid-cols-2 gap-2">
                        <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                          <span>{ss.sfxLabel}</span>
                          <select
                            value={draft.sfx}
                            onChange={(e) => patchDraft({ sfx: e.target.value as SfxLevel })}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                          >
                            {SFX_LEVELS.map((lv) => <option key={lv} value={lv}>{ss.sfxLevels[lv]}</option>)}
                          </select>
                        </label>
                        <label className="space-y-0.5 text-[10px] text-[var(--text-secondary)]">
                          <span>{ss.captionsLabel}</span>
                          <select
                            value={draft.captions}
                            onChange={(e) => patchDraft({ captions: e.target.value as CaptionsMode })}
                            className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] text-[var(--text-primary)]"
                          >
                            {CAPTIONS_MODES.map((m) => (
                              <option key={m} value={m}>
                                {m === "off" ? (isTr ? "Kapalı" : "Off") : m === "important" ? (isTr ? "Önemli" : "Key") : (isTr ? "Tümü" : "All")}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={draft.customSoundId ?? ""}
                          onChange={(e) => patchDraft({ customSoundId: e.target.value || null })}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] text-[var(--text-primary)]"
                        >
                          <option value="">{isTr ? "SFX: Sentez" : "SFX: Synth"}</option>
                          {sounds.map((snd) => <option key={snd.id} value={snd.id}>{snd.name}</option>)}
                        </select>
                        <select
                          value={draft.overlayId ?? ""}
                          onChange={(e) => patchDraft({ overlayId: e.target.value || null })}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] text-[var(--text-primary)]"
                        >
                          <option value="">{isTr ? "Overlay: Yok" : "Overlay: None"}</option>
                          <option value="wow">WOW!</option>
                          <option value="oops">OOPS!</option>
                          {overlays.map((ov) => <option key={ov.id} value={ov.id}>{ov.name}</option>)}
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[10px] text-[var(--text-secondary)]">
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={draft.animatedCaptions}
                            onChange={(e) => patchDraft({ animatedCaptions: e.target.checked })}
                            className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                          />
                          <span>{ss.animatedCaptions}</span>
                        </label>
                        <label className="flex cursor-pointer items-center gap-1.5">
                          <input
                            type="checkbox"
                            checked={draft.autoReplay}
                            onChange={(e) => patchDraft({ autoReplay: e.target.checked })}
                            className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
                          />
                          <span>{ss.autoReplay}</span>
                        </label>
                      </div>
                    </div>
                  </details>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
