import { OverlayPicker } from "./OverlayPicker.tsx";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AudioLines,
  BookText,
  Captions,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Clock,
  Copy,
  Crop,
  Edit3,
  Film,
  FolderOpen,
  Hash,
  Layers,
  Loader2,
  Paperclip,
  Plus,
  Repeat2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
  ZoomIn
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import {
  createBlueprint,
  deleteBlueprint,
  generateBlueprintWithAi,
  listBlueprints,
  pickVideoFilesNative,
  tuneBlueprintWithAi,
  updateBlueprint
} from "../lib/api.ts";
import {
  applyEditPreferences,
  clampShortsCount,
  clampZoomStrength,
  defaultEditPreferencesForKind,
  EMPTY_EDIT_PREFERENCES,
  formatGlossaryInput,
  MAX_ZOOM_STRENGTH,
  MIN_ZOOM_STRENGTH,
  parseApprovalPolicy,
  parseEditPreferences,
  parseGlossaryInput,
  stripEditPreferences,
  type EditApproval,
  type EditCaptions,
  type EditPreferences,
  type EditSfx,
  type EditStyle
} from "../lib/editPreferences.ts";
import { SfxLibrary } from "./SfxLibrary.tsx";
import type {
  BlueprintBlock,
  BlueprintBlockType,
  BlueprintKind,
  BlueprintSplitMode,
  V2Blueprint,
  VerticalFramingMode,
  YouTubeChannel,
  ZoomStyle
} from "../lib/types.ts";

interface BlueprintsViewProps {
  dict: Dictionary;
  channel: YouTubeChannel | null;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
}

type BlueprintFilter = "all" | "video" | "short";

const BLOCK_TYPES: BlueprintBlockType[] = [
  "cold_open",
  "intro",
  "chapter",
  "effects_audio",
  "outro",
  "custom"
];

const FRAMING_MODES: VerticalFramingMode[] = [
  "smart_follow",
  "blur_bg",
  "center_crop",
  "full_fit",
  "split_zoom"
];

const ZOOM_STYLES: ZoomStyle[] = [
  "off",
  "punch",
  "dramatic",
  "smooth_hold",
  "crash"
];

const SHORTS_COUNT_PRESETS = [1, 3, 5, 8, 10];

function formatTargetDuration(sec: number, dict: Dictionary): string {
  if (sec >= 120) {
    const mins = Math.round(sec / 60);
    return `${mins} ${dict.blueprints.durationMin}`;
  }
  return `${Math.round(sec)} ${dict.blueprints.durationSec}`;
}

function getAssetBasename(assetPath: string): string {
  const trimmed = assetPath.trim();
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

function makeEmptyBlock(type: BlueprintBlockType, label: string): BlueprintBlock {
  return {
    id: `blk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    label,
    durationSec: type === "cold_open" ? 25 : type === "intro" ? 8 : type === "outro" ? 15 : null,
    notes: "",
    assetPath: null
  };
}

export function BlueprintsView({ dict, channel, onNotify }: BlueprintsViewProps) {
  const [blueprints, setBlueprints] = useState<V2Blueprint[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<BlueprintFilter>("all");

  // AI designer inline bar
  const [aiKind, setAiKind] = useState<BlueprintKind>("video");
  const [aiGoal, setAiGoal] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);

  // Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<BlueprintKind>("video");
  const [targetDurationSec, setTargetDurationSec] = useState(1500);
  const [splitMode, setSplitMode] = useState<BlueprintSplitMode>("chapters");
  const [structure, setStructure] = useState<BlueprintBlock[]>([]);
  const [audioSfxNotes, setAudioSfxNotes] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [editPrefs, setEditPrefs] = useState<EditPreferences>(EMPTY_EDIT_PREFERENCES);
  const [glossaryDraft, setGlossaryDraft] = useState("");
  const [captionsTouched, setCaptionsTouched] = useState(false);
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tuneInstruction, setTuneInstruction] = useState("");
  const [tuning, setTuning] = useState(false);

  const isTr = dict.blueprints.editor.cancel === "İptal";
  const prefCopy = isTr
    ? {
        title: "Kurgu tercihleri",
        hint: "Altyazı için yerel Whisper gerekir. Hafif efekt seçeneği uygun geçişlerde en fazla iki ses ekler.",
        unset: "Varsayılan",
        styleLabel: "Kurgu Stili",
        styles: {
          balanced: "Dengeli",
          gaming: "Oyun",
          dynamic: "Dinamik",
          natural: "Doğal"
        } as Record<EditStyle, string>,
        captionsLabel: "Altyazı",
        captions: {
          off: "Kapalı",
          important: "Önemli",
          all: "Tümü"
        } as Record<EditCaptions, string>,
        animatedCaptions: "Animasyonlu (karaoke)",
        animatedCaptionsHint: "Kelime vurgulu ASS altyazı (açık altyazı gerekir).",
        sfxLabel: "Ses efektleri",
        sfx: {
          off: "Kapalı",
          subtle: "Hafif",
          punchy: "Güçlü"
        } as Record<EditSfx, string>,
        effectsLabel: "Video efektleri",
        autoZoom: "Otomatik Zoom",
        autoReplay: "Otomatik Tekrar",
        shortsCountLabel: "Varsayılan Shorts Adedi",
        aiTuning: "Uygulanıyor...",
        aiTunedToast: "Blueprint AI ile güncellendi.",
        glossaryLabel: "Sözlük",
        glossaryPlaceholder: "AtrisShare, Whisper, özel terim (virgülle ayırın)",
        glossaryHint: "İsteğe bağlı: özel isimler veya teknik terimler.",
        approvalLabel: "Onay Politikası",
        approvalHint: "Kurgu çıktısının devam etmeden önce inceleme isteyip istemeyeceğini belirler.",
        approval: {
          review: "İnceleme (Review)",
          auto: "Otomatik (Auto)"
        } as Record<EditApproval, string>,
        approvalBadge: {
          review: "İnceleme",
          auto: "Otomatik"
        } as Record<EditApproval, string>,
        cloneVersion: "Yeni sürüm olarak klonla",
        clonedToast: "Yeni sürüm taslağı hazır — kaydetmeden kalıcı olmaz."
      }
    : {
        title: "Edit preferences",
        hint: "Captions require local Whisper. Subtle effects add up to two sounds at suitable cuts.",
        unset: "Not set",
        styleLabel: "Edit Style",
        styles: {
          balanced: "Balanced",
          gaming: "Gaming",
          dynamic: "Dynamic",
          natural: "Natural"
        } as Record<EditStyle, string>,
        captionsLabel: "Captions",
        captions: {
          off: "Off",
          important: "Important",
          all: "All"
        } as Record<EditCaptions, string>,
        animatedCaptions: "Animated (karaoke)",
        animatedCaptionsHint: "Word-emphasis ASS subtitles (requires captions enabled).",
        sfxLabel: "Sound effects",
        sfx: {
          off: "Off",
          subtle: "Subtle",
          punchy: "Punchy"
        } as Record<EditSfx, string>,
        effectsLabel: "Video effects",
        autoZoom: "Auto Punch Zoom",
        autoReplay: "Auto Replay",
        shortsCountLabel: "Default Shorts Count",
        aiTuning: "Applying...",
        aiTunedToast: "Blueprint updated with AI.",
        glossaryLabel: "Glossary",
        glossaryPlaceholder: "AtrisShare, Whisper, custom term (comma-separated)",
        glossaryHint: "Optional: proper nouns or domain terms.",
        approvalLabel: "Review policy",
        approvalHint: "Choose whether generated edits require manual review or proceed automatically.",
        approval: {
          review: "Review",
          auto: "Auto"
        } as Record<EditApproval, string>,
        approvalBadge: {
          review: "Review",
          auto: "Auto"
        } as Record<EditApproval, string>,
        cloneVersion: "Clone as new version",
        clonedToast: "New version draft ready — not saved until you click Save."
      };

  const loadBlueprints = useCallback(async () => {
    if (!channel?.id) {
      setBlueprints([]);
      return;
    }
    setLoading(true);
    try {
      const list = await listBlueprints(channel.id);
      setBlueprints(list);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setLoading(false);
    }
  }, [channel?.id, dict.errors.generic, onNotify]);

  useEffect(() => {
    void loadBlueprints();
  }, [loadBlueprints]);

  const openCreateEditor = () => {
    setEditingId(null);
    setName("");
    const short = filter === "short";
    setKind(short ? "short" : "video");
    setTargetDurationSec(short ? 30 : 1500);
    setSplitMode(short ? "single" : "chapters");
    setStructure(short ? [
      { ...makeEmptyBlock("cold_open", dict.blueprints.blockTypes.cold_open), durationSec: 3 },
      { ...makeEmptyBlock("chapter", dict.blueprints.blockTypes.chapter), durationSec: 27 }
    ] : [
      makeEmptyBlock("cold_open", dict.blueprints.blockTypes.cold_open),
      makeEmptyBlock("intro", dict.blueprints.blockTypes.intro),
      makeEmptyBlock("chapter", dict.blueprints.blockTypes.chapter),
      makeEmptyBlock("outro", dict.blueprints.blockTypes.outro)
    ]);
    setAudioSfxNotes("");
    setRulesText("");
    setEditPrefs(defaultEditPreferencesForKind(short ? "short" : "video"));
    setGlossaryDraft("");
    setCaptionsTouched(false);
    setIsDefault(false);
    setTuneInstruction("");
    setEditorOpen(true);
  };

  const bumpVersionName = (rawName: string): string => {
    const trimmed = rawName.trim() || "Blueprint";
    const match = /\s+v(\d+)$/i.exec(trimmed);
    if (match) {
      return trimmed.replace(/\s+v(\d+)$/i, ` v${Number(match[1]) + 1}`);
    }
    return `${trimmed} v2`;
  };

  const openCloneEditor = (bp: V2Blueprint) => {
    setEditingId(null);
    setName(bumpVersionName(bp.name));
    setKind(bp.kind);
    setTargetDurationSec(bp.targetDurationSec);
    setSplitMode(bp.splitMode);
    setStructure(
      bp.structure.map((b, i) => ({
        ...b,
        id: `blk-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 5)}`,
        label: b.label || b.title || "",
        notes: b.notes || b.instructions || ""
      }))
    );
    setAudioSfxNotes(bp.audioSfxNotes);
    const parsedPrefs = parseEditPreferences(bp.rulesText);
    setEditPrefs(parsedPrefs);
    setGlossaryDraft(formatGlossaryInput(parsedPrefs.glossary));
    setRulesText(stripEditPreferences(bp.rulesText));
    setCaptionsTouched(true);
    setIsDefault(false);
    setTuneInstruction("");
    setEditorOpen(true);
    onNotify("info", prefCopy.clonedToast);
  };

  const handleCloneCurrentInEditor = () => {
    setEditingId(null);
    setName((prev) => bumpVersionName(prev));
    setIsDefault(false);
    onNotify("info", prefCopy.clonedToast);
  };

  const openEditEditor = (bp: V2Blueprint) => {
    setEditingId(bp.id);
    setName(bp.name);
    setKind(bp.kind);
    setTargetDurationSec(bp.targetDurationSec);
    setSplitMode(bp.splitMode);
    setStructure(
      bp.structure.map((b) => ({
        ...b,
        label: b.label || b.title || "",
        notes: b.notes || b.instructions || ""
      }))
    );
    setAudioSfxNotes(bp.audioSfxNotes);
    const parsedPrefs = parseEditPreferences(bp.rulesText);
    setEditPrefs(parsedPrefs);
    setGlossaryDraft(formatGlossaryInput(parsedPrefs.glossary));
    setRulesText(stripEditPreferences(bp.rulesText));
    setCaptionsTouched(true);
    setIsDefault(bp.isDefault);
    setTuneInstruction("");
    setEditorOpen(true);
  };

  const handleSave = async () => {
    if (!channel?.id) return;
    const trimmed = name.trim();
    if (!trimmed) {
      onNotify("error", dict.blueprints.editor.nameRequired);
      return;
    }
    setSaving(true);
    try {
      const normalizedStructure = structure.map((b, i) => {
        const label = (b.label || b.title || "").trim() || dict.blueprints.blockTypes[b.type] || `Block ${i + 1}`;
        const notes = (b.notes || b.instructions || "").trim() || label;
        return {
          id: b.id || `blk-${i + 1}`,
          type: b.type,
          label,
          durationSec:
            b.durationSec !== null && b.durationSec !== undefined && Number.isFinite(Number(b.durationSec))
              ? Math.max(0, Number(b.durationSec))
              : 0,
          notes,
          assetPath: b.assetPath?.trim() ? b.assetPath.trim() : null
        };
      });
      const nextPrefs: EditPreferences = {
        ...editPrefs,
        glossary: parseGlossaryInput(glossaryDraft)
      };
      const payload = {
        name: trimmed,
        kind,
        targetDurationSec: Math.max(5, Number(targetDurationSec) || 30),
        splitMode,
        structure: normalizedStructure,
        audioSfxNotes,
        rulesText: applyEditPreferences(rulesText, nextPrefs),
        isDefault
      };
      if (editingId) {
        const updated = await updateBlueprint(editingId, payload);
        setBlueprints((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        onNotify("success", dict.blueprints.updatedToast);
      } else {
        const created = await createBlueprint(channel.id, payload);
        setBlueprints((prev) => [created, ...prev]);
        onNotify("success", dict.blueprints.createdToast);
      }
      setEditorOpen(false);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bp: V2Blueprint) => {
    if (!window.confirm(dict.blueprints.confirmDelete)) return;
    try {
      await deleteBlueprint(bp.id);
      setBlueprints((prev) => prev.filter((item) => item.id !== bp.id));
      onNotify("success", dict.blueprints.deletedToast);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleGenerateAi = async () => {
    if (!channel?.id || !aiGoal.trim() || aiGenerating) return;
    setAiGenerating(true);
    try {
      const created = await generateBlueprintWithAi(channel.id, {
        kind: aiKind,
        goal: aiGoal.trim()
      });
      setBlueprints((prev) => [created, ...prev]);
      setAiGoal("");
      onNotify("success", dict.blueprints.aiGeneratedToast);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setAiGenerating(false);
    }
  };

  const handleTuneCurrentBlueprint = async () => {
    if (!editingId || !tuneInstruction.trim() || tuning) return;
    setTuning(true);
    try {
      const tuned = await tuneBlueprintWithAi(editingId, tuneInstruction.trim());
      setName(tuned.name);
      setKind(tuned.kind);
      setTargetDurationSec(tuned.targetDurationSec);
      setSplitMode(tuned.splitMode);
      setStructure(
        (tuned.structure ?? []).map((b) => ({
          ...b,
          label: b.label || b.title || "",
          notes: b.notes || b.instructions || ""
        }))
      );
      setAudioSfxNotes(tuned.audioSfxNotes ?? "");
      const parsedPrefs = parseEditPreferences(tuned.rulesText ?? "");
      setEditPrefs(parsedPrefs);
      setGlossaryDraft(formatGlossaryInput(parsedPrefs.glossary));
      setRulesText(stripEditPreferences(tuned.rulesText ?? ""));
      setCaptionsTouched(true);
      setIsDefault(tuned.isDefault);
      setTuneInstruction("");
      setBlueprints((prev) => prev.map((b) => (b.id === tuned.id ? tuned : b)));
      onNotify("success", prefCopy.aiTunedToast);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setTuning(false);
    }
  };

  const updateBlock = (index: number, patch: Partial<BlueprintBlock>) => {
    setStructure((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= structure.length) return;
    setStructure((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      if (!item) return prev;
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeBlock = (index: number) => {
    setStructure((prev) => prev.filter((_, i) => i !== index));
  };

  const addBlock = () => {
    setStructure((prev) => [...prev, makeEmptyBlock("custom", dict.blueprints.blockTypes.custom)]);
  };

  const handlePickBlockAsset = async (index: number) => {
    try {
      const paths = await pickVideoFilesNative();
      if (paths && paths.length > 0 && paths[0]) {
        updateBlock(index, { assetPath: paths[0] });
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const visibleBlueprints = blueprints.filter((bp) => {
    if (filter === "video") return bp.kind === "video";
    if (filter === "short") return bp.kind === "short";
    return true;
  });

  if (!channel) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="studio-island flex max-w-md flex-col items-center p-8 text-center">
          <Layers className="h-9 w-9 text-[var(--text-muted)]/70" />
          <h3 className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
            {dict.blueprints.title}
          </h3>
          <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)]">
            {dict.blueprints.noChannelNotice}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-5 sm:px-6 md:px-8">
        {/* Header & Filter Bar */}
        <section className="studio-island flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Layers className="h-4.5 w-4.5 text-[var(--accent)]" />
                <h2 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                  {dict.blueprints.title}
                </h2>
              </div>
              <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
                {dict.blueprints.subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
                {(
                  [
                    ["all", dict.blueprints.filterAll],
                    ["video", dict.blueprints.filterVideo],
                    ["short", dict.blueprints.filterShort]
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-semibold transition-colors ${
                      filter === id
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-subtle)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={openCreateEditor}
                className="btn-crimson flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12px] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                {dict.blueprints.newButton.replace(/^\+\s*/, "")}
              </button>
            </div>
          </div>

          {/* Inline AI Blueprint Designer */}
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 p-3 sm:flex-row sm:items-center">
            <div className="flex shrink-0 items-center gap-1.5 text-[12px] font-semibold text-[var(--accent)]">
              <Wand2 className="h-3.5 w-3.5" />
              <span>{dict.blueprints.aiBarLabel}</span>
            </div>

            <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
              {(["video", "short"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setAiKind(k)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    aiKind === k
                      ? "bg-[var(--accent)] text-white"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {k === "video" ? dict.blueprints.kindVideo : dict.blueprints.kindShort}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={aiGoal}
              onChange={(e) => setAiGoal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleGenerateAi();
                }
              }}
              placeholder={dict.blueprints.aiGoalPlaceholder}
              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
            />

            <button
              type="button"
              disabled={!aiGoal.trim() || aiGenerating}
              onClick={() => void handleGenerateAi()}
              className="flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {aiGenerating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {aiGenerating ? dict.blueprints.aiGenerating : dict.blueprints.aiGenerateButton}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {aiGenerating && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.16 }}
                className="overflow-hidden"
              >
                <div className="flex items-center gap-2.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--accent)]">
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                  <span className="animate-pulse">{dict.blueprints.aiThinkingBanner}</span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Cards Grid */}
        {loading ? (
          <div className="studio-island flex items-center justify-center py-16 text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
          </div>
        ) : visibleBlueprints.length === 0 ? (
          <div className="studio-island flex flex-col items-center justify-center px-6 py-16 text-center">
            <Film className="h-9 w-9 text-[var(--text-muted)]/60" />
            <h3 className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
              {dict.blueprints.emptyTitle}
            </h3>
            <p className="mt-1 max-w-md text-[12.5px] text-[var(--text-secondary)]">
              {dict.blueprints.emptyDesc}
            </p>
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {visibleBlueprints.map((bp, idx) => (
              <motion.article
                key={bp.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, delay: Math.min(idx * 0.03, 0.15) }}
                className="studio-island flex flex-col gap-3.5 p-4 transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                          bp.kind === "short"
                            ? "border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                            : "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        }`}
                      >
                        {bp.kind === "short" ? dict.blueprints.kindShort : dict.blueprints.kindVideo}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-[var(--text-secondary)]">
                        <Clock className="h-2.5 w-2.5" />
                        {formatTargetDuration(bp.targetDurationSec, dict)}
                      </span>
                      <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                        {dict.blueprints.splitModes[bp.splitMode]}
                      </span>
                      {bp.isDefault && (
                        <span className="rounded-full border border-amber-500/35 bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                          {dict.blueprints.defaultBadge}
                        </span>
                      )}
                      {(() => {
                        const policy = parseApprovalPolicy(bp.rulesText);
                        if (!policy) return null;
                        return (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              policy === "auto"
                                ? "border-sky-500/35 bg-sky-500/12 text-sky-600 dark:text-sky-400"
                                : "border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400"
                            }`}
                          >
                            <ShieldCheck className="h-2.5 w-2.5" />
                            {prefCopy.approvalBadge[policy]}
                          </span>
                        );
                      })()}
                    </div>
                    <h3 className="mt-2 truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                      {bp.name}
                    </h3>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openCloneEditor(bp)}
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
                      title={prefCopy.cloneVersion}
                      aria-label={prefCopy.cloneVersion}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditEditor(bp)}
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      title={dict.blueprints.edit}
                      aria-label={dict.blueprints.edit}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(bp)}
                      className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-500"
                      title={dict.blueprints.delete}
                      aria-label={dict.blueprints.delete}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Visual Flow Chips */}
                {bp.structure.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-2.5">
                    {bp.structure.map((block, bIdx) => {
                      const hasAsset = Boolean(block.assetPath?.trim());
                      const assetName = hasAsset ? getAssetBasename(block.assetPath!) : "";
                      return (
                        <div key={block.id || `${bp.id}-${bIdx}`} className="flex items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)]">
                            <span>{block.label || block.title || dict.blueprints.blockTypes[block.type]}</span>
                            {block.durationSec ? (
                              <span className="font-mono text-[9.5px] text-[var(--text-muted)]">
                                {block.durationSec}s
                              </span>
                            ) : null}
                            {hasAsset && (
                              <span
                                title={`${dict.blueprints.assetAttached}: ${block.assetPath}`}
                                className="inline-flex items-center gap-0.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-emerald-600 dark:text-emerald-400"
                              >
                                <Paperclip className="h-2.5 w-2.5 shrink-0" />
                                <span className="max-w-[96px] truncate">{assetName}</span>
                              </span>
                            )}
                          </span>
                          {bIdx < bp.structure.length - 1 && (
                            <ArrowRight className="h-3 w-3 shrink-0 text-[var(--text-muted)]" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {(bp.audioSfxNotes || bp.rulesText) && (
                  <div className="grid grid-cols-1 gap-2 text-[11.5px] text-[var(--text-secondary)] sm:grid-cols-2">
                    {bp.audioSfxNotes && (
                      <p className="line-clamp-2 rounded-lg bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">SFX: </span>
                        {bp.audioSfxNotes}
                      </p>
                    )}
                    {bp.rulesText && (
                      <p className="line-clamp-2 rounded-lg bg-[var(--bg-elevated)]/50 px-2.5 py-1.5">
                        <span className="font-semibold text-[var(--text-primary)]">AI: </span>
                        {stripEditPreferences(bp.rulesText)}
                      </p>
                    )}
                  </div>
                )}
              </motion.article>
            ))}
          </section>
        )}
      </div>

      {/* Blueprint Editor Modal */}
      <AnimatePresence>
        {editorOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setEditorOpen(false);
            }}
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.16 }}
              className="studio-island flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3.5">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {editingId ? dict.blueprints.editor.editTitle : dict.blueprints.editor.createTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 min-h-0 space-y-4 overflow-y-auto p-5">
                {editingId && (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 p-3 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-semibold text-[var(--accent)]">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{dict.shortsStudio.aiTuneBlueprintTitle}</span>
                    </div>
                    <input
                      type="text"
                      value={tuneInstruction}
                      onChange={(e) => setTuneInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void handleTuneCurrentBlueprint();
                        }
                      }}
                      placeholder={dict.shortsStudio.aiTuneBlueprintPlaceholder}
                      className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!tuneInstruction.trim() || tuning}
                      onClick={() => void handleTuneCurrentBlueprint()}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {tuning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      {tuning ? prefCopy.aiTuning : dict.shortsStudio.aiTuneBlueprintButton}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block sm:col-span-2">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.nameLabel}
                    </span>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={dict.blueprints.editor.namePlaceholder}
                      className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.kindLabel}
                    </span>
                    <select
                      value={kind}
                      onChange={(e) => {
                        const next = e.target.value as BlueprintKind;
                        setKind(next);
                        if (!editingId) {
                          setTargetDurationSec(next === "short" ? 30 : 1500);
                          if (!captionsTouched) {
                            setEditPrefs((prev) => ({
                              ...prev,
                              captions: defaultEditPreferencesForKind(next).captions
                            }));
                          }
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="video">{dict.blueprints.kindVideo}</option>
                      <option value="short">{dict.blueprints.kindShort}</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.durationLabel}
                    </span>
                    <input
                      type="number"
                      min={5}
                      max={14400}
                      value={targetDurationSec}
                      onChange={(e) => setTargetDurationSec(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.splitModeLabel}
                    </span>
                    <select
                      value={splitMode}
                      onChange={(e) => setSplitMode(e.target.value as BlueprintSplitMode)}
                      className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="single">{dict.blueprints.splitModes.single}</option>
                      <option value="chapters">{dict.blueprints.splitModes.chapters}</option>
                      <option value="scenes">{dict.blueprints.splitModes.scenes}</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-2 self-end pb-2 text-[12px] font-medium text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={isDefault}
                      onChange={(e) => setIsDefault(e.target.checked)}
                      className="accent-check h-4 w-4 rounded"
                    />
                    {dict.blueprints.editor.defaultToggle}
                  </label>
                </div>

                {/* Structure Blocks */}
                <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {dict.blueprints.editor.structureTitle}
                    </span>
                    <button
                      type="button"
                      onClick={addBlock}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      <Plus className="h-3 w-3" />
                      {dict.blueprints.editor.addBlock}
                    </button>
                  </div>

                  <div className="space-y-2">
                    {structure.map((block, index) => (
                      <div
                        key={block.id || index}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 p-3 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={block.type}
                            onChange={(e) =>
                              updateBlock(index, { type: e.target.value as BlueprintBlockType })
                            }
                            aria-label={dict.blueprints.editor.blockType}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11.5px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          >
                            {BLOCK_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {dict.blueprints.blockTypes[t]}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            value={block.label ?? block.title ?? ""}
                            onChange={(e) => updateBlock(index, { label: e.target.value })}
                            placeholder={dict.blueprints.editor.blockTitle}
                            className="min-w-[140px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />

                          <input
                            type="number"
                            min={0}
                            value={block.durationSec ?? ""}
                            onChange={(e) =>
                              updateBlock(index, {
                                durationSec: e.target.value === "" ? null : Number(e.target.value)
                              })
                            }
                            placeholder={dict.blueprints.editor.blockDuration}
                            className="w-20 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => moveBlock(index, -1)}
                              title={dict.blueprints.editor.moveUp}
                              className="flex h-6.5 w-6.5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === structure.length - 1}
                              onClick={() => moveBlock(index, 1)}
                              title={dict.blueprints.editor.moveDown}
                              className="flex h-6.5 w-6.5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeBlock(index)}
                              title={dict.blueprints.editor.removeBlock}
                              className="flex h-6.5 w-6.5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={block.notes ?? block.instructions ?? ""}
                            onChange={(e) => updateBlock(index, { notes: e.target.value })}
                            placeholder={dict.blueprints.editor.blockInstructions}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <div className="flex min-w-0 items-center gap-1.5">
                            <input
                              type="text"
                              value={block.assetPath ?? ""}
                              onChange={(e) =>
                                updateBlock(index, { assetPath: e.target.value || null })
                              }
                              placeholder={dict.blueprints.editor.blockAssetPath}
                              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[11px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handlePickBlockAsset(index)}
                              title={dict.blueprints.editor.pickAsset}
                              className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <FolderOpen className="h-3 w-3" />
                              {dict.blueprints.editor.pickAsset}
                            </button>
                          </div>
                        </div>
                        {block.assetPath?.trim() && (
                          <div className="flex items-center">
                            <span
                              title={block.assetPath}
                              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 py-0.5 text-[10.5px] font-semibold text-emerald-600 dark:text-emerald-400"
                            >
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                              <span>{dict.blueprints.assetAttached}</span>
                              <span className="max-w-[260px] truncate font-mono text-[10px] opacity-85">
                                {getAssetBasename(block.assetPath)}
                              </span>
                            </span>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Optional AI Edit Preferences */}
                <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="space-y-0.5">
                    <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {prefCopy.title}
                    </span>
                    <p className="text-[11px] text-[var(--text-muted)]">{prefCopy.hint}</p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <ShieldCheck className="size-3.5 text-[var(--accent)]"/> {prefCopy.approvalLabel}
                      </span>
                      <div className="space-y-1">
                        <div className="flex flex-wrap gap-1">
                          {([null, "review", "auto"] as const).map((opt) => {
                            const active = (editPrefs.approval ?? null) === opt;
                            return (
                              <button
                                key={opt ?? "unset"}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setEditPrefs((prev) => ({ ...prev, approval: opt }))}
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                  active
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {opt ? prefCopy.approval[opt] : prefCopy.unset}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[10.5px] text-[var(--text-muted)]">{prefCopy.approvalHint}</p>
                      </div>
                    </div>

                    <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <Film className="size-3.5 text-[var(--accent)]"/> {prefCopy.styleLabel}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {([null, "balanced", "gaming", "dynamic", "natural"] as const).map((opt) => {
                          const active = editPrefs.style === opt;
                          return (
                            <button
                              key={opt ?? "unset"}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setEditPrefs((prev) => ({ ...prev, style: opt }))}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                active
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {opt ? prefCopy.styles[opt] : prefCopy.unset}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                          <Captions className="size-3.5 text-[var(--accent)]"/> {prefCopy.captionsLabel}
                        </span>

                      </div>
                      <div className="flex flex-wrap gap-1">
                        {([null, "off", "important", "all"] as const).map((opt) => {
                          const active = editPrefs.captions === opt;
                          return (
                            <button
                              key={opt ?? "unset"}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setCaptionsTouched(true);
                                setEditPrefs((prev) => ({ ...prev, captions: opt, animatedCaptions:opt==="off"||opt===null ? false : !!prev.animatedCaptions }));
                              }}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                active
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {opt ? prefCopy.captions[opt] : prefCopy.unset}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          aria-pressed={Boolean(editPrefs.animatedCaptions)}
                          title={prefCopy.animatedCaptionsHint}
                          onClick={() => {
                            setCaptionsTouched(true);
                            setEditPrefs((prev) => ({
                              ...prev,
                              captions: !prev.animatedCaptions && (!prev.captions || prev.captions==="off") ? "all" : prev.captions,
                            animatedCaptions: !prev.animatedCaptions
                            }));
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                            editPrefs.animatedCaptions
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Sparkles className="h-3 w-3" />
                          {prefCopy.animatedCaptions}
                        </button>
                      </div>
                    </div>

                    <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <AudioLines className="size-3.5 text-[var(--accent)]"/> {prefCopy.sfxLabel}
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {([null, "off", "subtle", "punchy"] as const).map((opt) => {
                          const active = editPrefs.sfx === opt;
                          return (
                            <button
                              key={opt ?? "unset"}
                              type="button"
                              aria-pressed={active}
                              onClick={() => setEditPrefs((prev) => ({ ...prev, sfx: opt }))}
                              className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                active
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {opt ? prefCopy.sfx[opt] : prefCopy.unset}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <ZoomIn className="size-3.5 text-[var(--accent)]"/> {prefCopy.effectsLabel}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          aria-pressed={editPrefs.autoZoom}
                          onClick={() =>
                            setEditPrefs((prev) => {
                              const nextAuto = !prev.autoZoom;
                              return {
                                ...prev,
                                autoZoom: nextAuto,
                                zoomStyle: nextAuto
                                  ? prev.zoomStyle === "off"
                                    ? "punch"
                                    : prev.zoomStyle
                                  : "off"
                              };
                            })
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            editPrefs.autoZoom
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <ZoomIn className="h-3 w-3" />
                          {prefCopy.autoZoom}
                        </button>
                        <button
                          type="button"
                          aria-pressed={editPrefs.autoReplay}
                          onClick={() =>
                            setEditPrefs((prev) => ({ ...prev, autoReplay: !prev.autoReplay }))
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            editPrefs.autoReplay
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Repeat2 className="h-3 w-3" />
                          {prefCopy.autoReplay}
                        </button>
                      </div>
                    </div>

                    <div className="grid items-start gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 pt-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <ZoomIn className="size-3.5 text-[var(--accent)]"/> {dict.shortsStudio.zoomStyleLabel}
                      </span>
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1">
                          {ZOOM_STYLES.map((style) => {
                            const active = editPrefs.zoomStyle === style;
                            return (
                              <button
                                key={style}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setEditPrefs((prev) => ({
                                    ...prev,
                                    zoomStyle: style,
                                    autoZoom: style !== "off"
                                  }))
                                }
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                  active
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {dict.shortsStudio.zoomStyles[style]}
                              </button>
                            );
                          })}
                        </div>
                        {editPrefs.zoomStyle !== "off" && (
                          <div className="flex items-center gap-3">
                            <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                              {dict.shortsStudio.zoomStrengthLabel}
                            </span>
                            <input
                              type="range"
                              min={MIN_ZOOM_STRENGTH}
                              max={MAX_ZOOM_STRENGTH}
                              step={0.05}
                              value={clampZoomStrength(editPrefs.zoomStrength)}
                              onChange={(e) =>
                                setEditPrefs((prev) => ({
                                  ...prev,
                                  zoomStrength: clampZoomStrength(Number(e.target.value))
                                }))
                              }
                              className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
                            />
                            <span className="w-12 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                              {clampZoomStrength(editPrefs.zoomStrength).toFixed(2)}x
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div
                      className={`grid items-start gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)] ${
                        kind === "short"
                          ? "rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/30 p-2.5"
                          : ""
                      }`}
                    >
                      <span className="flex items-center gap-1.5 pt-1 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <Crop className="size-3.5 text-[var(--accent)]"/> {dict.shortsStudio.framingLabel}
                      </span>
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1">
                          {FRAMING_MODES.map((mode) => {
                            const active = editPrefs.framingMode === mode;
                            return (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setEditPrefs((prev) => ({ ...prev, framingMode: mode }))
                                }
                                className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                                  active
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {dict.shortsStudio.framing[mode]}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[10.5px] text-[var(--text-muted)]">
                          {dict.shortsStudio.framingHints[editPrefs.framingMode]}
                        </p>
                      </div>
                    </div>

                    {kind === "short" && (
                      <div className="grid items-center gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                          <Hash className="size-3.5 text-[var(--accent)]"/> {prefCopy.shortsCountLabel}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {SHORTS_COUNT_PRESETS.map((cnt) => {
                            const active = clampShortsCount(editPrefs.shortsCount) === cnt;
                            return (
                              <button
                                key={cnt}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setEditPrefs((prev) => ({
                                    ...prev,
                                    shortsCount: clampShortsCount(cnt)
                                  }))
                                }
                                className={`min-w-[34px] rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                                  active
                                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                {cnt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <OverlayPicker language={isTr?"tr":"en"} value={editPrefs.overlayId ?? null} onChange={overlayId=>setEditPrefs(prev=>({...prev,overlayId}))}/>
                    <SfxLibrary
                      isTr={isTr}
                      selectedId={editPrefs.customSoundId}
                      gain={editPrefs.customSoundGain}
                      onSelect={(id) =>
                        setEditPrefs((prev) => ({ ...prev, customSoundId: id }))
                      }
                      onGainChange={(gain) =>
                        setEditPrefs((prev) => ({ ...prev, customSoundGain: gain }))
                      }
                      onNotify={onNotify}
                    />

                    <label className="grid items-start gap-1.5 sm:grid-cols-[115px_minmax(0,1fr)]">
                      <span className="flex items-center gap-1.5 pt-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
                        <BookText className="size-3.5 text-[var(--accent)]"/> {prefCopy.glossaryLabel}
                      </span>
                      <div className="space-y-1">
                        <input
                          type="text"
                          value={glossaryDraft}
                          onChange={(e) => setGlossaryDraft(e.target.value)}
                          placeholder={prefCopy.glossaryPlaceholder}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <p className="text-[10.5px] text-[var(--text-muted)]">{prefCopy.glossaryHint}</p>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Audio/SFX & Rules */}
                <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.audioNotesLabel}
                    </span>
                    <textarea
                      rows={3}
                      value={audioSfxNotes}
                      onChange={(e) => setAudioSfxNotes(e.target.value)}
                      placeholder={dict.blueprints.editor.audioNotesPlaceholder}
                      className="mt-1 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>

                  <label className="block">
                    <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.blueprints.editor.rulesLabel}
                    </span>
                    <textarea
                      rows={3}
                      value={rulesText}
                      onChange={(e) => setRulesText(e.target.value)}
                      placeholder={dict.blueprints.editor.rulesPlaceholder}
                      className="mt-1 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3">
                <div>
                  {editingId && (
                    <button
                      type="button"
                      onClick={handleCloneCurrentInEditor}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {prefCopy.cloneVersion}
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditorOpen(false)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    {dict.blueprints.editor.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave()}
                    className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-semibold"
                  >
                    {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {saving ? dict.blueprints.editor.saving : dict.blueprints.editor.save}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
