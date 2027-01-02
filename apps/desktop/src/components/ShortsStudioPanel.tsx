import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  Clapperboard,
  Film,
  Layers,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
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
  reviseShortDraft,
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
  Language,
  ProjectDetail,
  SfxLevel,
  ShortDraft,
  ShortDraftStatus,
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
}

interface SoundItem {
  id: string;
  name: string;
}

interface OverlayItem {
  id: string;
  name: string;
}

const COUNT_PRESETS = [1, 3, 5, 8, 10] as const;

const FRAMING_MODES: readonly VerticalFramingMode[] = [
  "smart_follow",
  "blur_bg",
  "center_crop",
  "full_fit",
  "split_zoom"
];

const ZOOM_STYLES: readonly ZoomStyle[] = [
  "punch",
  "dramatic",
  "smooth_hold",
  "crash",
  "off"
];

const SFX_LEVELS: readonly SfxLevel[] = ["punchy", "subtle", "off"];

const CAPTIONS_MODES: readonly CaptionsMode[] = ["off", "important", "always"];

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
  onNotify
}: ShortsStudioPanelProps) {
  const isTr = language === "tr";
  const ss = dict.shortsStudio;

  // Short-kind blueprints (fall back to all if none are tagged "short")
  const selectableBlueprints = useMemo(() => {
    const shortOnly = blueprints.filter((bp) => bp.kind === "short");
    return shortOnly.length > 0 ? shortOnly : blueprints;
  }, [blueprints]);

  const selectedBlueprint = useMemo(
    () => blueprints.find((bp) => bp.id === selectedBlueprintId) ?? null,
    [blueprints, selectedBlueprintId]
  );

  // ── Generator State ──
  const [count, setCount] = useState<number>(DEFAULT_SHORTS_COUNT);
  const [framingMode, setFramingMode] = useState<VerticalFramingMode>("blur_bg");
  const [zoomStyle, setZoomStyle] = useState<ZoomStyle>("punch");
  const [zoomStrength, setZoomStrength] = useState<number>(DEFAULT_ZOOM_STRENGTH);
  const [sfx, setSfx] = useState<SfxLevel>("subtle");
  const [captions, setCaptions] = useState<CaptionsMode>("important");
  const [animatedCaptions, setAnimatedCaptions] = useState<boolean>(false);
  const [customSoundId, setCustomSoundId] = useState<string | null>(null);
  const [overlayId, setOverlayId] = useState<string | null>(null);
  const [autoReplay, setAutoReplay] = useState<boolean>(false);
  const [goalNote, setGoalNote] = useState<string>("");
  const [replaceExisting, setReplaceExisting] = useState<boolean>(false);
  const [startingGen, setStartingGen] = useState<boolean>(false);

  // ── Library Options (Sounds & Overlays) ──
  const [sounds, setSounds] = useState<SoundItem[]>([]);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);

  useEffect(() => {
    let active = true;
    void listSounds()
      .then((items) => {
        if (active && Array.isArray(items)) setSounds(items);
      })
      .catch(() => {
        // optional library list
      });
    void apiRequest<OverlayItem[]>("/api/v2/overlays")
      .then((items) => {
        if (active && Array.isArray(items)) setOverlays(items);
      })
      .catch(() => {
        // optional overlay list
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync generator defaults whenever Blueprint selection changes
  useEffect(() => {
    if (!selectedBlueprint) return;
    const prefs = parseEditPreferences(selectedBlueprint.rulesText);
    setCount(clampShortsCount(prefs.shortsCount));
    setFramingMode(prefs.framingMode);
    setZoomStyle(prefs.zoomStyle);
    setZoomStrength(clampZoomStrength(prefs.zoomStrength));
    setSfx(prefs.sfx ?? "off");
    setCaptions(mapEditCaptionsToCaptionsMode(prefs.captions));
    setAnimatedCaptions(Boolean(prefs.animatedCaptions));
    setCustomSoundId(prefs.customSoundId ?? null);
    setOverlayId(prefs.overlayId ?? null);
    setAutoReplay(Boolean(prefs.autoReplay));
  }, [selectedBlueprint?.id, selectedBlueprint?.rulesText]);

  // ── Deck & Selection State ──
  const shorts = useMemo(() => project.shorts ?? [], [project.shorts]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeShortId, setActiveShortId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShortDraft | null>(null);
  const [draftDirty, setDraftDirty] = useState<boolean>(false);
  const [savingDraft, setSavingDraft] = useState<boolean>(false);
  const [batchRendering, setBatchRendering] = useState<boolean>(false);
  const [renderingOne, setRenderingOne] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // AI Revise state
  const [aiReviseInstruction, setAiReviseInstruction] = useState<string>("");
  const [aiRevising, setAiRevising] = useState<boolean>(false);

  // Prune removed IDs from batch selection & keep active short synced
  useEffect(() => {
    const validIds = new Set(shorts.map((s) => s.id));
    setSelectedIds((prev) => prev.filter((id) => validIds.has(id)));
    if (activeShortId && !validIds.has(activeShortId)) {
      setActiveShortId(shorts[0]?.id ?? null);
      setDraft(shorts[0] ?? null);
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

  const allSelected = shorts.length > 0 && selectedIds.length === shorts.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(shorts.map((s) => s.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePickShort = (short: ShortDraft) => {
    setActiveShortId(short.id);
    setDraft(short);
    setDraftDirty(false);
    onSeekToShort(short);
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
      const bpId =
        selectedBlueprintId && !selectedBlueprintId.startsWith("session:")
          ? selectedBlueprintId
          : null;
      await generateMultiShorts(project.id, {
        count: clampShortsCount(count),
        sourceMediaId,
        blueprintId: bpId,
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
      onNotify(
        "info",
        isTr
          ? `${clampShortsCount(count)} Shorts üretimi başlatıldı...`
          : `Started generating ${clampShortsCount(count)} Shorts...`
      );
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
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
        captions: draft.captions,
        animatedCaptions: draft.animatedCaptions,
        sfx: draft.sfx,
        customSoundId: draft.customSoundId,
        overlayId: draft.overlayId,
        autoReplay: draft.autoReplay
      });
      setDraft(updated);
      setDraftDirty(false);
      onNotify(
        "success",
        isTr ? "Short değişiklikleri kaydedildi." : "Short changes saved."
      );
      await onProjectRefresh();
      return updated;
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
      return null;
    } finally {
      setSavingDraft(false);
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
      onNotify(
        "info",
        isTr ? "Short render kuyruğuna eklendi." : "Short queued for rendering."
      );
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
    } finally {
      setRenderingOne(false);
    }
  };

  const handleBatchRender = async () => {
    if (selectedIds.length === 0 || batchRendering) return;
    setBatchRendering(true);
    try {
      await batchRenderShorts(project.id, selectedIds);
      onNotify(
        "info",
        isTr
          ? `${selectedIds.length} Short toplu render kuyruğuna eklendi.`
          : `Queued ${selectedIds.length} Shorts for batch rendering.`
      );
      if (onJobsRefresh) await onJobsRefresh();
      await onProjectRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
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
      onNotify(
        "success",
        isTr ? "Short taslağı silindi." : "Short draft deleted."
      );
      await onProjectRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleAiRevise = async () => {
    if (!draft || !aiReviseInstruction.trim() || aiRevising) return;
    setAiRevising(true);
    try {
      const updated = await reviseShortDraft(
        project.id,
        draft.id,
        aiReviseInstruction.trim()
      );
      setDraft(updated);
      setDraftDirty(false);
      setAiReviseInstruction("");
      onNotify(
        "success",
        isTr ? "AI düzenlemesi Short'a uygulandı." : "AI revision applied to Short."
      );
      await onProjectRefresh();
    } catch (err) {
      onNotify(
        "error",
        err instanceof Error ? err.message : dict.errors.generic
      );
    } finally {
      setAiRevising(false);
    }
  };

  const busyGen = startingGen || isGeneratingShorts;
  const activeDuration = draft ? Math.max(0, draft.endSec - draft.startSec) : 0;

  return (
    <div className="space-y-3">
      {/* ── 1. Multi-Shorts Generator Header Card ── */}
      <div className="studio-island shrink-0 space-y-3 p-4">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
            <Clapperboard className="h-3.5 w-3.5" />
          </div>
          <h3 className="min-w-0 truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {ss.title}
          </h3>
        </div>

        {/* Blueprint dropdown + New Blueprint button */}
        <div className="space-y-1">
          <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]">
            <Layers className="h-3 w-3 text-[var(--text-muted)]" />
            {dict.studio.step2.blueprintLabel}
          </span>
          <div className="flex items-center gap-1.5">
            <select
              aria-label={dict.studio.step2.blueprintLabel}
              value={selectedBlueprintId}
              onChange={(e) => onSelectBlueprintId(e.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            >
              <option value="">{dict.studio.step2.blueprintDefault}</option>
              {selectableBlueprints.map((bp) => (
                <option key={bp.id} value={bp.id}>
                  {bp.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={onOpenNewBlueprint}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              title={isTr ? "Yeni Blueprint" : "New Blueprint"}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{isTr ? "Yeni" : "New"}</span>
            </button>
          </div>
        </div>

        {/* Count Selector: quick pills + number input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              {ss.countLabel}
            </span>
            <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
              {count} Shorts
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <div className="flex flex-1 items-center gap-1 rounded-xl bg-[var(--bg-elevated)] p-1">
              {COUNT_PRESETS.map((n) => (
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
            <input
              type="number"
              min={MIN_SHORTS_COUNT}
              max={MAX_SHORTS_COUNT}
              value={count}
              onChange={(e) => setCount(clampShortsCount(Number(e.target.value)))}
              aria-label={ss.countLabel}
              className="w-14 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1.5 text-center font-mono text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>
        </div>

        {/* Framing Mode (5 pills + live hint) */}
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            {ss.framingLabel}
          </span>
          <div className="flex flex-wrap gap-1">
            {FRAMING_MODES.map((mode) => {
              const active = framingMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFramingMode(mode)}
                  className={`truncate rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {ss.framing[mode]}
                </button>
              );
            })}
          </div>
          <p className="text-[10.5px] leading-snug text-[var(--text-muted)]">
            {ss.framingHints[framingMode]}
          </p>
        </div>

        {/* Quick Preset Row: Zoom Style + SFX */}
        <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-2.5">
          <div className="space-y-1">
            <span className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-secondary)]">
              <ZoomIn className="h-3 w-3 text-[var(--accent)]" />
              {ss.zoomStyleLabel}
            </span>
            <div className="flex flex-wrap gap-1">
              {ZOOM_STYLES.map((style) => {
                const active = zoomStyle === style;
                return (
                  <button
                    key={style}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setZoomStyle(style)}
                    className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {ss.zoomStyles[style]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <span className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-secondary)]">
              <Volume2 className="h-3 w-3 text-[var(--accent)]" />
              {ss.sfxLabel}
            </span>
            <div className="flex gap-1">
              {SFX_LEVELS.map((level) => {
                const active = sfx === level;
                return (
                  <button
                    key={level}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSfx(level)}
                    className={`flex-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {ss.sfxLevels[level]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Extra User Comment / AI Guidance for Shorts Generation */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-[var(--text-secondary)]">
              <Wand2 className="h-3 w-3 text-[var(--accent)]" />
              {isTr ? "AI'a Ek Yorum / Yönlendirme" : "Extra AI Note / Guidance"}
            </span>
            {goalNote.trim().length > 0 && (
              <button
                type="button"
                onClick={() => setGoalNote("")}
                className="text-[10px] font-medium text-[var(--text-muted)] hover:text-[var(--accent)]"
              >
                {isTr ? "Temizle" : "Clear"}
              </button>
            )}
          </div>
          <textarea
            rows={2}
            maxLength={1000}
            value={goalNote}
            onChange={(e) => setGoalNote(e.target.value)}
            placeholder={ss.goalPlaceholder}
            className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-2 text-[11.5px] leading-snug text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <div className="flex flex-wrap gap-1">
            {(isTr
              ? [
                  "Komik panik anları",
                  "Arkadaş atışmaları",
                  "En yüksek tepkiler",
                  "Son saniye kurtarışları"
                ]
              : [
                  "Funny panic moments",
                  "Friend banter",
                  "Biggest reactions",
                  "Clutch saves"
                ]
            ).map((chip) => (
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
                className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>

        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={(e) => setReplaceExisting(e.target.checked)}
            className="h-3.5 w-3.5 rounded border-[var(--border-subtle)] accent-[var(--accent)]"
          />
          <span>{ss.replaceExisting}</span>
        </label>

        {/* Primary Generate CTA */}
        <button
          type="button"
          disabled={busyGen || !sourceMediaId}
          onClick={() => void handleGenerate()}
          className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[12.5px] font-semibold disabled:opacity-50"
        >
          {busyGen ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="h-4 w-4" />
          )}
          {busyGen ? ss.generating : `${count} ${ss.generateButton}`}
        </button>
      </div>

      {/* ── 2. Generated Shorts Deck ── */}
      <div className="studio-island shrink-0 space-y-2.5 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Film className="h-3.5 w-3.5 text-[var(--accent)]" />
            <span className="text-[12px] font-semibold text-[var(--text-primary)]">
              {isTr ? "Shorts Taslakları" : "Shorts Deck"}
            </span>
            <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[var(--accent)]">
              {shorts.length}
            </span>
          </div>

          {shorts.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAll}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Check className="h-3 w-3" />
              {ss.selectAll}
            </button>
          )}
        </div>

        {shorts.length > 0 && (
          <button
            type="button"
            disabled={selectedIds.length === 0 || batchRendering}
            onClick={() => void handleBatchRender()}
            className="btn-crimson flex w-full items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[11.5px] font-semibold disabled:opacity-45"
          >
            {batchRendering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Scissors className="h-3.5 w-3.5" />
            )}
            {`${ss.batchRender} (${selectedIds.length})`}
          </button>
        )}

        {shorts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3 py-4 text-center text-[11.5px] text-[var(--text-muted)]">
            {ss.emptyDrafts}
          </p>
        ) : (
          <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-0.5">
            {shorts.map((s) => {
              const isSelected = activeShortId === s.id;
              const isChecked = selectedIds.includes(s.id);
              const dur = Math.max(0, Math.round(s.endSec - s.startSec));
              return (
                <div
                  key={s.id}
                  onClick={() => handlePickShort(s)}
                  className={`group cursor-pointer rounded-xl border p-2.5 transition-colors ${
                    isSelected
                      ? "border-[var(--accent)] bg-[var(--accent-soft)]/50"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 hover:border-[var(--border-strong)]"
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectOne(s.id)}
                      aria-label={s.title}
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-[var(--border-subtle)] accent-[var(--accent)]"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex min-w-0 items-center gap-1">
                          <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold tabular-nums text-[var(--accent)]">
                            {Math.round(s.score)}
                          </span>
                          <span className="shrink-0 rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium uppercase text-[var(--text-muted)]">
                            {dict.studio.step2.momentKinds[s.kind] ?? s.kind}
                          </span>
                        </div>
                        <StatusPill status={s.status} label={ss.status[s.status]} />
                      </div>

                      <p className="truncate text-[11.5px] font-semibold text-[var(--text-primary)]">
                        {s.title}
                      </p>

                      <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--text-muted)]">
                        <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                          {formatDuration(s.startSec)} – {formatDuration(s.endSec)} ({dur}s)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)]">
                          {ss.framing[s.framingMode]}
                        </span>
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)]">
                          {ss.zoomStyles[s.zoomStyle]}
                        </span>
                        <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-secondary)]">
                          SFX: {ss.sfxLevels[s.sfx]}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-col gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePickShort(s);
                        }}
                        title={ss.previewShort}
                        aria-label={ss.previewShort}
                        className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === s.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteShort(s.id);
                        }}
                        title={ss.deleteShort}
                        aria-label={ss.deleteShort}
                        className="flex h-6 w-6 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-500 disabled:opacity-40"
                      >
                        {deletingId === s.id ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Trash2 className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── 3. Selected Short & FX Editor ── */}
      {draft && (
        <div className="studio-island shrink-0 space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </div>
              <h3 className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                {ss.editorTitle}
              </h3>
            </div>
            {draftDirty && (
              <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-300">
                •
              </span>
            )}
          </div>

          {/* Editable Title */}
          <div>
            <label className="text-[10.5px] font-medium text-[var(--text-secondary)]">
              {isTr ? "Başlık" : "Title"}
            </label>
            <input
              type="text"
              value={draft.title}
              onChange={(e) => patchDraft({ title: e.target.value })}
              className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {/* Start / End Trim Controls */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="font-medium text-[var(--text-secondary)]">
                {isTr ? "Başlangıç / Bitiş" : "Start / End"}
              </span>
              <span className="font-mono tabular-nums text-[var(--text-muted)]">
                {activeDuration.toFixed(1)}s
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {/* Start */}
              <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {dict.studio.step2.segmentStart}
                  </span>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={draft.startSec}
                    onChange={(e) => {
                      const val = Math.max(0, Math.min(Number(e.target.value) || 0, Math.max(0, draft.endSec - 1)));
                      patchDraft({ startSec: round1(val) });
                    }}
                    className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-right font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => patchDraft({ startSec: round1(Math.max(0, draft.startSec - 1)) })}
                    className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  >
                    -1s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft({
                        startSec: round1(Math.min(draft.endSec - 1, draft.startSec + 1))
                      })
                    }
                    className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  >
                    +1s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft({
                        startSec: round1(Math.max(0, Math.min(currentTimeSec, draft.endSec - 1)))
                      })
                    }
                    className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-0.5 text-[9.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {ss.setCurrentTime}
                  </button>
                </div>
              </div>

              {/* End */}
              <div className="space-y-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-2">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    {dict.studio.step2.segmentEnd}
                  </span>
                  <input
                    type="number"
                    step={0.1}
                    min={draft.startSec + 1}
                    value={draft.endSec}
                    onChange={(e) => {
                      const val = Math.max(draft.startSec + 1, Number(e.target.value) || draft.startSec + 1);
                      patchDraft({ endSec: round1(val) });
                    }}
                    className="w-16 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-right font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft({
                        endSec: round1(Math.max(draft.startSec + 1, draft.endSec - 1))
                      })
                    }
                    className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  >
                    -1s
                  </button>
                  <button
                    type="button"
                    onClick={() => patchDraft({ endSec: round1(draft.endSec + 1) })}
                    className="flex-1 rounded bg-[var(--bg-surface)] py-0.5 font-mono text-[10px] font-medium text-[var(--text-secondary)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                  >
                    +1s
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchDraft({
                        endSec: round1(Math.max(draft.startSec + 1, currentTimeSec))
                      })
                    }
                    className="flex-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-0.5 text-[9.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {ss.setCurrentTime}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* 9:16 Framing Mode */}
          <div className="space-y-1">
            <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
              {ss.framingLabel}
            </span>
            <div className="flex flex-wrap gap-1">
              {FRAMING_MODES.map((mode) => {
                const active = draft.framingMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patchDraft({ framingMode: mode })}
                    className={`truncate rounded-lg border px-2 py-1 text-[10px] font-semibold transition-colors ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {ss.framing[mode]}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Zoom Controls */}
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-2.5">
            <div className="space-y-1">
              <span className="flex items-center gap-1 text-[10.5px] font-medium text-[var(--text-secondary)]">
                <ZoomIn className="h-3 w-3 text-[var(--accent)]" />
                {ss.zoomStyleLabel}
              </span>
              <div className="flex flex-wrap gap-1">
                {ZOOM_STYLES.map((style) => {
                  const active = draft.zoomStyle === style;
                  return (
                    <button
                      key={style}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patchDraft({ zoomStyle: style })}
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {ss.zoomStyles[style]}
                    </button>
                  );
                })}
              </div>
            </div>

            {draft.zoomStyle !== "off" && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
                {/* Zoom Strength Slider */}
                <label className="block space-y-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[var(--text-secondary)]">{ss.zoomStrengthLabel}</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {clampZoomStrength(draft.zoomStrength).toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min={MIN_ZOOM_STRENGTH}
                    max={MAX_ZOOM_STRENGTH}
                    step={0.05}
                    value={clampZoomStrength(draft.zoomStrength)}
                    onChange={(e) => patchDraft({ zoomStrength: clampZoomStrength(Number(e.target.value)) })}
                    className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
                  />
                </label>

                {/* Zoom Hold Duration Slider */}
                <label className="block space-y-0.5">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-[var(--text-secondary)]">{ss.zoomHoldLabel}</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {clampVal(draft.zoomHoldSec, 0.3, 2.5).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={2.5}
                    step={0.1}
                    value={clampVal(draft.zoomHoldSec, 0.3, 2.5)}
                    onChange={(e) => patchDraft({ zoomHoldSec: round1(clampVal(Number(e.target.value), 0.3, 2.5)) })}
                    className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
                  />
                </label>

                {/* Zoom Moment (zoomAtSec) */}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-[var(--text-secondary)]">
                    {ss.zoomAtLabel}:{" "}
                    <strong className="font-mono tabular-nums text-[var(--text-primary)]">
                      {draft.zoomAtSec === null ? ss.clearZoomPoint : formatDuration(draft.zoomAtSec)}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => patchDraft({ zoomAtSec: round1(Math.max(0, currentTimeSec)) })}
                      className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {ss.setCurrentTime}
                    </button>
                    <button
                      type="button"
                      onClick={() => patchDraft({ zoomAtSec: null })}
                      className="inline-flex items-center gap-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[9.5px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      {ss.clearZoomPoint}
                    </button>
                  </div>
                </div>

                {/* Focus Point 3x3 Grid */}
                <div className="flex items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <span className="block text-[10px] text-[var(--text-secondary)]">
                      {ss.zoomFocusLabel}
                    </span>
                    <span className="block font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                      X: {draft.zoomFocusX.toFixed(2)} · Y: {draft.zoomFocusY.toFixed(2)}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {FOCUS_GRID.map((fy) =>
                      FOCUS_GRID.map((fx) => {
                        const selectedCell =
                          Math.abs(draft.zoomFocusX - fx) < 0.08 &&
                          Math.abs(draft.zoomFocusY - fy) < 0.08;
                        return (
                          <button
                            key={`${fx}-${fy}`}
                            type="button"
                            onClick={() => patchDraft({ zoomFocusX: fx, zoomFocusY: fy })}
                            title={`X: ${fx}, Y: ${fy}`}
                            aria-label={`Focus X ${fx} Y ${fy}`}
                            className={`h-5 w-5 rounded border transition-colors ${
                              selectedCell
                                ? "border-[var(--accent)] bg-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent)]"
                            }`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* SFX, Captions, Auto-Replay & Overlay */}
          <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-2.5">
            {/* SFX Level */}
            <div className="space-y-1">
              <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                {ss.sfxLabel}
              </span>
              <div className="flex gap-1">
                {SFX_LEVELS.map((level) => {
                  const active = draft.sfx === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patchDraft({ sfx: level })}
                      className={`flex-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {ss.sfxLevels[level]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Custom SFX dropdown */}
            <label className="block space-y-0.5">
              <span className="text-[10px] text-[var(--text-secondary)]">
                {isTr ? "Özel SFX" : "Custom SFX"}
              </span>
              <select
                value={draft.customSoundId ?? ""}
                onChange={(e) => patchDraft({ customSoundId: e.target.value || null })}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="">{isTr ? "Varsayılan (sentez)" : "Default (synth)"}</option>
                {sounds.map((snd) => (
                  <option key={snd.id} value={snd.id}>
                    {snd.name}
                  </option>
                ))}
              </select>
            </label>

            {/* Captions Mode */}
            <div className="space-y-1">
              <span className="text-[10.5px] font-medium text-[var(--text-secondary)]">
                {ss.captionsLabel}
              </span>
              <div className="flex gap-1">
                {CAPTIONS_MODES.map((mode) => {
                  const active = draft.captions === mode;
                  const label =
                    mode === "off"
                      ? isTr ? "Kapalı" : "Off"
                      : mode === "important"
                        ? isTr ? "Önemli" : "Key"
                        : isTr ? "Tümü" : "All";
                  return (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={active}
                      onClick={() => patchDraft({ captions: mode })}
                      className={`flex-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                        active
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Karaoke & Auto Replay Toggles */}
            <div className="grid grid-cols-1 gap-1.5 pt-0.5">
              <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={draft.animatedCaptions}
                  onChange={(e) => patchDraft({ animatedCaptions: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-[var(--border-subtle)] accent-[var(--accent)]"
                />
                <span>{ss.animatedCaptions}</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-[10.5px] text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={draft.autoReplay}
                  onChange={(e) => patchDraft({ autoReplay: e.target.checked })}
                  className="h-3.5 w-3.5 rounded border-[var(--border-subtle)] accent-[var(--accent)]"
                />
                <span>{ss.autoReplay}</span>
              </label>
            </div>

            {/* Overlay dropdown */}
            <label className="block space-y-0.5">
              <span className="text-[10px] text-[var(--text-secondary)]">Overlay</span>
              <select
                value={draft.overlayId ?? ""}
                onChange={(e) => patchDraft({ overlayId: e.target.value || null })}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="">{isTr ? "Yok" : "None"}</option>
                <option value="wow">WOW!</option>
                <option value="oops">OOPS!</option>
                {overlays.map((ov) => (
                  <option key={ov.id} value={ov.id}>
                    {ov.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* AI Revise */}
          <div className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-2.5">
            <span className="flex items-center gap-1 text-[10.5px] font-semibold text-[var(--text-primary)]">
              <Wand2 className="h-3 w-3 text-[var(--accent)]" />
              {ss.aiReviseTitle}
            </span>
            <input
              type="text"
              value={aiReviseInstruction}
              onChange={(e) => setAiReviseInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && aiReviseInstruction.trim() && !aiRevising) {
                  e.preventDefault();
                  void handleAiRevise();
                }
              }}
              placeholder={ss.aiRevisePlaceholder}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              disabled={!aiReviseInstruction.trim() || aiRevising}
              onClick={() => void handleAiRevise()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-1.5 text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:opacity-45"
            >
              {aiRevising ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {ss.aiReviseButton}
            </button>
          </div>

          {/* Action Footer */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!draftDirty || savingDraft}
              onClick={() => void handleSaveDraft()}
              className="flex items-center justify-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-2 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45"
            >
              {savingDraft ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              {ss.saveShort}
            </button>
            <button
              type="button"
              disabled={renderingOne}
              onClick={() => void handleRenderOne()}
              className="btn-crimson flex items-center justify-center gap-1 rounded-xl px-2.5 py-2 text-[11px] font-semibold disabled:opacity-50"
            >
              {renderingOne ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Scissors className="h-3.5 w-3.5" />
              )}
              {ss.renderOne}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
