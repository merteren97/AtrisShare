import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Calendar,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  ThumbsUp,
  Type,
  Upload,
  Video,
  X
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import {
  getLiveYouTubeVideo,
  openExternalUrl,
  suggestLiveYouTubeVideoAi,
  updateLiveYouTubeVideo
} from "../lib/api.ts";
import { formatCount } from "../lib/format.ts";
import {
  composeThumbnailWithText,
  type ThumbnailOverlayStyle
} from "../lib/thumbnailCanvas.ts";
import type {
  ChannelVideo,
  Language,
  LiveYouTubeVideoDetail,
  PrivacyStatus,
  YouTubeChannel
} from "../lib/types.ts";

interface ChannelVideoEditorModalProps {
  open: boolean;
  channel: YouTubeChannel;
  video: ChannelVideo | null;
  dict: Dictionary;
  language: Language;
  onClose: () => void;
  onSaved: (updated: LiveYouTubeVideoDetail) => void;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
}

const YOUTUBE_CATEGORIES = [
  { id: "20", tr: "Oyun", en: "Gaming" },
  { id: "24", tr: "Eğlence", en: "Entertainment" },
  { id: "22", tr: "Kişiler ve Bloglar", en: "People & Blogs" },
  { id: "23", tr: "Komedi", en: "Comedy" },
  { id: "28", tr: "Bilim ve Teknoloji", en: "Science & Technology" },
  { id: "27", tr: "Eğitim", en: "Education" },
  { id: "10", tr: "Müzik", en: "Music" },
  { id: "1", tr: "Film ve Animasyon", en: "Film & Animation" }
] as const;

const YOUTUBE_LANGUAGES = [
  { code: "tr", tr: "Türkçe", en: "Turkish" },
  { code: "en", tr: "İngilizce", en: "English" },
  { code: "de", tr: "Almanca", en: "German" },
  { code: "es", tr: "İspanyolca", en: "Spanish" },
  { code: "fr", tr: "Fransızca", en: "French" }
] as const;

const MAX_TAG_BYTES = 500;
const encoder = new TextEncoder();

function computeTagsBytes(tags: string[]): number {
  return tags.reduce((sum, tag, i) => sum + encoder.encode(tag).length + (i > 0 ? 1 : 0), 0);
}

function toLocalDateTimeInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function fromLocalDateTimeInput(localStr: string): string | null {
  if (!localStr.trim()) return null;
  const date = new Date(localStr);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function formatQuickSchedule(hoursFromNow?: number, tomorrow19?: boolean): string {
  const target = new Date();
  if (tomorrow19) {
    target.setDate(target.getDate() + 1);
    target.setHours(19, 0, 0, 0);
  } else {
    target.setMinutes(target.getMinutes() + (hoursFromNow ?? 2) * 60);
    target.setSeconds(0, 0);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
}

export function ChannelVideoEditorModal({
  open,
  channel,
  video,
  dict,
  language,
  onClose,
  onSaved,
  onNotify
}: ChannelVideoEditorModalProps) {
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [liveDetail, setLiveDetail] = useState<LiveYouTubeVideoDetail | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState("");
  const [categoryId, setCategoryId] = useState("20");
  const [defaultLanguage, setDefaultLanguage] = useState("tr");
  const [privacyStatus, setPrivacyStatus] = useState<PrivacyStatus>("private");
  const [publishAtLocal, setPublishAtLocal] = useState("");
  const [madeForKids, setMadeForKids] = useState(false);
  const [containsSyntheticMedia, setContainsSyntheticMedia] = useState(false);

  const [thumbBrief, setThumbBrief] = useState("");
  const [draftThumbDataUrl, setDraftThumbDataUrl] = useState<string | null>(null);
  const [overlayText, setOverlayText] = useState("");
  const [overlayStyle, setOverlayStyle] = useState<ThumbnailOverlayStyle>("crimson");
  const [composingOverlay, setComposingOverlay] = useState(false);

  const [titleOptions, setTitleOptions] = useState<string[]>([]);
  const [aiBusyTarget, setAiBusyTarget] = useState<
    "all" | "titles" | "description" | "thumbnail" | null
  >(null);

  const [approved, setApproved] = useState(false);
  const [saving, setSaving] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchDetail = useCallback(async () => {
    if (!open || !video?.youtubeVideoId) return;
    setLoading(true);
    setLoadError(null);
    setApproved(false);
    setTitleOptions([]);
    setDraftThumbDataUrl(null);
    setOverlayText("");
    setThumbBrief("");
    setTagDraft("");
    try {
      const detail = await getLiveYouTubeVideo(channel.id, video.youtubeVideoId);
      setLiveDetail(detail);
      setTitle(detail.title);
      setDescription(detail.description);
      setTags(detail.tags ?? []);
      setCategoryId(detail.categoryId || "20");
      setDefaultLanguage(detail.defaultLanguage || "tr");
      setPrivacyStatus(detail.privacyStatus || "private");
      setPublishAtLocal(toLocalDateTimeInput(detail.publishAt));
      setMadeForKids(Boolean(detail.madeForKids));
      setContainsSyntheticMedia(Boolean(detail.containsSyntheticMedia));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setLoading(false);
    }
  }, [open, channel.id, video?.youtubeVideoId, dict.errors.generic]);

  useEffect(() => {
    if (open && video) {
      void fetchDetail();
    } else if (!open) {
      setLiveDetail(null);
      setLoadError(null);
      setLoading(false);
      setAiBusyTarget(null);
      setSaving(false);
      setApproved(false);
    }
  }, [open, video, fetchDetail]);

  const tagsBytes = useMemo(() => computeTagsBytes(tags), [tags]);

  const scheduleError = useMemo(() => {
    if (privacyStatus !== "scheduled") return null;
    if (!publishAtLocal.trim()) {
      return language === "tr" ? "Yayın tarihini seçin." : "Select a publish date.";
    }
    const iso = fromLocalDateTimeInput(publishAtLocal);
    if (!iso || new Date(iso).getTime() <= Date.now() + 30_000) {
      return language === "tr"
        ? "Zamanlanmış tarih gelecekte olmalıdır."
        : "Scheduled time must be in the future.";
    }
    return null;
  }, [privacyStatus, publishAtLocal, language]);

  const handleAddTag = () => {
    const cleaned = tagDraft.trim().replace(/,+$/g, "");
    if (!cleaned) return;
    const parts = cleaned
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const next = [...tags];
    for (const part of parts) {
      if (next.some((t) => t.toLowerCase() === part.toLowerCase())) continue;
      if (computeTagsBytes([...next, part]) <= MAX_TAG_BYTES) {
        next.push(part);
      }
    }
    setTags(next);
    setTagDraft("");
  };

  const handleRemoveTag = (index: number) => {
    setTags((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleAiSuggest = async (target: "all" | "titles" | "description" | "thumbnail") => {
    if (!liveDetail || aiBusyTarget) return;
    setAiBusyTarget(target);
    try {
      const res = await suggestLiveYouTubeVideoAi(channel.id, liveDetail.youtubeVideoId, {
        target,
        currentTitle: title,
        currentDescription: description,
        currentTags: tags,
        ...(thumbBrief.trim() ? { brief: thumbBrief.trim() } : {}),
        referenceThumbnailUrl: liveDetail.thumbnailUrl,
        isShort: liveDetail.isShort
      });
      if (Array.isArray(res.titleOptions) && res.titleOptions.length > 0) {
        setTitleOptions(res.titleOptions);
        if (target === "all" && res.titleOptions[0]) {
          setTitle(res.titleOptions[0]);
        }
      }
      if (typeof res.description === "string" && (target === "description" || target === "all")) {
        setDescription(res.description);
      }
      if (Array.isArray(res.tags) && res.tags.length > 0 && (target === "description" || target === "all")) {
        const merged: string[] = [];
        for (const t of res.tags) {
          const clean = t.trim();
          if (!clean) continue;
          if (merged.some((m) => m.toLowerCase() === clean.toLowerCase())) continue;
          if (computeTagsBytes([...merged, clean]) <= MAX_TAG_BYTES) merged.push(clean);
        }
        if (merged.length > 0) setTags(merged);
      }
      if (typeof res.thumbnailBrief === "string" && res.thumbnailBrief.trim()) {
        setThumbBrief(res.thumbnailBrief.trim());
      }
      if (res.thumbnailDataUrl) {
        setDraftThumbDataUrl(res.thumbnailDataUrl);
      }
      if (res.warnings?.length) {
        onNotify("info", res.warnings.join(" · "));
      }
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setAiBusyTarget(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      onNotify(
        "error",
        language === "tr" ? "Görsel en fazla 8 MB olabilir." : "Image must be 8 MB or smaller."
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setDraftThumbDataUrl(reader.result);
      }
    };
    reader.onerror = () => {
      onNotify("error", dict.errors.generic);
    };
    reader.readAsDataURL(file);
  };

  const handleComposeOverlay = async () => {
    const source = draftThumbDataUrl ?? liveDetail?.thumbnailUrl;
    if (!source) {
      onNotify(
        "error",
        language === "tr" ? "Önce bir kapak görseli seçin." : "Select a thumbnail image first."
      );
      return;
    }
    if (!overlayText.trim()) {
      onNotify(
        "error",
        language === "tr" ? "Kapağa eklenecek yazıyı girin." : "Enter headline text to add."
      );
      return;
    }
    setComposingOverlay(true);
    try {
      const composed = await composeThumbnailWithText({
        sourceDataUrl: source,
        headline: overlayText.trim(),
        aspectRatio: liveDetail?.isShort ? "9:16" : "16:9",
        style: overlayStyle,
        position: "bottom"
      });
      setDraftThumbDataUrl(composed);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setComposingOverlay(false);
    }
  };

  const handleSave = async () => {
    if (!liveDetail || !approved || saving || !title.trim() || scheduleError) return;
    setSaving(true);
    try {
      const publishAt =
        privacyStatus === "scheduled" ? fromLocalDateTimeInput(publishAtLocal) : null;
      const res = await updateLiveYouTubeVideo(channel.id, liveDetail.youtubeVideoId, {
        approved: true,
        title: title.trim(),
        description,
        tags,
        categoryId,
        defaultLanguage,
        privacyStatus,
        publishAt,
        madeForKids,
        containsSyntheticMedia,
        ...(draftThumbDataUrl ? { thumbnailDataUrl: draftThumbDataUrl } : {})
      });
      onNotify("success", dict.analytics.liveEditorSaved);
      if (res.warnings?.length) {
        onNotify("info", res.warnings.join(" · "));
      }
      onSaved(res.video);
      onClose();
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setSaving(false);
    }
  };

  const previewImage = draftThumbDataUrl ?? liveDetail?.thumbnailUrl ?? null;
  const isShort = Boolean(liveDetail?.isShort ?? video?.isShort);
  const canSubmit = Boolean(liveDetail && approved && title.trim() && !scheduleError && !saving);

  const privacyOptions: Array<{
    id: PrivacyStatus;
    label: string;
    icon: typeof Globe;
  }> = [
    { id: "private", label: dict.analytics.privacyPrivate, icon: Lock },
    { id: "unlisted", label: dict.analytics.privacyUnlisted, icon: EyeOff },
    { id: "public", label: dict.analytics.privacyPublic, icon: Globe },
    { id: "scheduled", label: dict.analytics.privacyScheduled, icon: Calendar }
  ];

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !saving) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex max-h-[92vh] w-[min(96vw,1180px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl">
          {/* Header */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 px-5 py-3.5">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-[15.5px] font-semibold text-[var(--text-primary)]">
                <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <span className="truncate">{dict.analytics.liveEditorTitle}</span>
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                {dict.analytics.liveEditorSubtitle}
              </Dialog.Description>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {liveDetail && (
                <button
                  type="button"
                  disabled={Boolean(aiBusyTarget) || saving}
                  onClick={() => void handleAiSuggest("all")}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[12px] font-semibold disabled:opacity-60"
                >
                  {aiBusyTarget === "all" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {dict.analytics.liveEditorAiAll}
                </button>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  disabled={saving}
                  aria-label={dict.analytics.liveEditorClose}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-50"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* Body */}
          {loading ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
              <p className="text-[13px] font-medium text-[var(--text-secondary)]">
                {dict.analytics.liveEditorLoading}
              </p>
            </div>
          ) : loadError || !liveDetail ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-20 text-center">
              <p className="max-w-md text-[13px] font-medium text-rose-500">
                {loadError ?? dict.errors.generic}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchDetail()}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  {language === "tr" ? "Tekrar Dene" : "Retry"}
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-[12.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                >
                  {dict.analytics.liveEditorClose}
                </button>
              </div>
            </div>
          ) : (
            <div className="grid flex-1 grid-cols-1 gap-0 overflow-y-auto lg:grid-cols-[1.25fr_0.95fr] lg:overflow-hidden">
              {/* Left Column: Editable Metadata & Thumbnail Studio */}
              <div className="space-y-5 p-5 lg:overflow-y-auto">
                {/* Title */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {language === "tr" ? "Başlık" : "Title"}
                    </label>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          title.length >= 95 ? "text-amber-500" : "text-[var(--text-muted)]"
                        }`}
                      >
                        {title.length}/100
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(aiBusyTarget)}
                        onClick={() => void handleAiSuggest("titles")}
                        className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {aiBusyTarget === "titles" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {dict.analytics.liveEditorAiTitles}
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  {titleOptions.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {titleOptions.map((opt, idx) => (
                        <button
                          key={`${idx}-${opt}`}
                          type="button"
                          onClick={() => setTitle(opt.slice(0, 100))}
                          className={`rounded-lg border px-2.5 py-1 text-left text-[11.5px] font-medium transition-colors ${
                            title === opt
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Description */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {language === "tr" ? "Açıklama" : "Description"}
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {description.length}/5000
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(aiBusyTarget)}
                        onClick={() => void handleAiSuggest("description")}
                        className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {aiBusyTarget === "description" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {dict.analytics.liveEditorAiDesc}
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={5}
                    maxLength={5000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full resize-y rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                {/* Tags */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {language === "tr" ? "Etiketler" : "Tags"}
                    </label>
                    <span
                      className={`font-mono text-[11px] tabular-nums ${
                        tagsBytes >= 460 ? "text-amber-500" : "text-[var(--text-muted)]"
                      }`}
                    >
                      {tagsBytes}/{MAX_TAG_BYTES} bytes
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddTag();
                        }
                      }}
                      placeholder={
                        language === "tr"
                          ? "Etiket ekle (virgül veya Enter)"
                          : "Add tag (comma or Enter)"
                      }
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddTag}
                      className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {language === "tr" ? "Ekle" : "Add"}
                    </button>
                  </div>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((tag, idx) => (
                        <span
                          key={`${tag}-${idx}`}
                          className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--text-primary)]"
                        >
                          {tag}
                          <button
                            type="button"
                            onClick={() => handleRemoveTag(idx)}
                            className="rounded-full p-0.5 text-[var(--text-muted)] hover:text-rose-500"
                            aria-label={`Remove ${tag}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Category, Language & Compliance */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {language === "tr" ? "Kategori" : "Category"}
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      {YOUTUBE_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {language === "tr" ? cat.tr : cat.en}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[12px] font-semibold text-[var(--text-primary)]">
                      {language === "tr" ? "Dil" : "Language"}
                    </label>
                    <select
                      value={defaultLanguage}
                      onChange={(e) => setDefaultLanguage(e.target.value)}
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      {YOUTUBE_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {language === "tr" ? lang.tr : lang.en}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-4">
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={madeForKids}
                      onChange={(e) => setMadeForKids(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                    />
                    {language === "tr" ? "Çocuklara özel içerik" : "Made for kids"}
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={containsSyntheticMedia}
                      onChange={(e) => setContainsSyntheticMedia(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                    />
                    {language === "tr"
                      ? "Değiştirilmiş / sentetik medya içeriyor"
                      : "Contains altered / synthetic media"}
                  </label>
                </div>

                {/* Thumbnail Studio */}
                <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12.5px] font-semibold text-[var(--text-primary)]">
                      <ImageIcon className="h-4 w-4 text-[var(--accent)]" />
                      {language === "tr" ? "Kapak Stüdyosu" : "Thumbnail Studio"}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(aiBusyTarget)}
                        onClick={() => void handleAiSuggest("thumbnail")}
                        className="flex items-center gap-1 rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90 disabled:opacity-50"
                      >
                        {aiBusyTarget === "thumbnail" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <Sparkles className="h-3 w-3" />
                        )}
                        {dict.analytics.liveEditorAiThumb}
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                      >
                        <Upload className="h-3 w-3" />
                        {dict.analytics.liveEditorUploadThumb}
                      </button>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </div>
                  </div>

                  <input
                    type="text"
                    maxLength={2000}
                    value={thumbBrief}
                    onChange={(e) => setThumbBrief(e.target.value)}
                    placeholder={
                      language === "tr"
                        ? "Kapak yönlendirmesi / brief (isteğe bağlı)..."
                        : "Thumbnail direction / brief (optional)..."
                    }
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />

                  <p className="text-[11px] text-[var(--text-muted)]">
                    {dict.studio.step3.thumbnailLimitHint}
                  </p>

                  {/* Compact Cover Text Overlay */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                    <input
                      type="text"
                      value={overlayText}
                      onChange={(e) => setOverlayText(e.target.value)}
                      placeholder={
                        language === "tr" ? "Kapak başlığı (ör. ŞOK FİNAL!)" : "Cover text (e.g. EPIC FINALE!)"
                      }
                      className="min-w-[160px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <div className="flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                      {(["crimson", "gold", "clean"] as const).map((styleId) => (
                        <button
                          key={styleId}
                          type="button"
                          onClick={() => setOverlayStyle(styleId)}
                          className={`rounded-md px-2 py-1 text-[10.5px] font-semibold capitalize transition-colors ${
                            overlayStyle === styleId
                              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {styleId}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={composingOverlay || !previewImage}
                      onClick={() => void handleComposeOverlay()}
                      className="flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-50"
                    >
                      {composingOverlay ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Type className="h-3 w-3" />
                      )}
                      {dict.analytics.liveEditorThumbText}
                    </button>
                  </div>
                </div>
              </div>

              {/* Right Column: Sticky Live Preview + Visibility + Approval */}
              <div className="flex flex-col gap-4 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/30 p-5 lg:overflow-y-auto lg:border-l lg:border-t-0">
                {/* Live YouTube Preview */}
                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                  <div
                    className={`poster-fallback relative mx-auto overflow-hidden rounded-xl border border-[var(--border-subtle)] ${
                      isShort ? "aspect-[9/16] max-h-[240px]" : "aspect-video w-full"
                    }`}
                  >
                    {previewImage ? (
                      <img
                        src={previewImage}
                        alt={title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Video className="h-8 w-8 text-white/30" />
                      </div>
                    )}
                    {draftThumbDataUrl && (
                      <span className="absolute left-2 top-2 rounded-md bg-[var(--accent)] px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
                        {language === "tr" ? "Yeni Kapak" : "New Cover"}
                      </span>
                    )}
                  </div>

                  <div>
                    <h4 className="line-clamp-2 text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {title || "—"}
                    </h4>
                    <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-[var(--text-muted)]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        {channel.title}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Eye className="h-3 w-3" />
                        {formatCount(liveDetail.views, language)}
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <ThumbsUp className="h-3 w-3" />
                        {formatCount(liveDetail.likes, language)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(liveDetail.watchUrl)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {language === "tr" ? "YouTube'da Aç" : "Open on YouTube"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(liveDetail.studioUrl)}
                      className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--text-primary)] hover:border-[var(--border-strong)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      YouTube Studio
                    </button>
                  </div>
                </div>

                {/* Visibility & Schedule Picker (2x2 grid) */}
                <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5">
                  <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                    {language === "tr" ? "Görünürlük ve Yayın Planı" : "Visibility & Schedule"}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {privacyOptions.map((opt) => {
                      const Icon = opt.icon;
                      const active = privacyStatus === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setPrivacyStatus(opt.id);
                            if (opt.id === "scheduled" && !publishAtLocal) {
                              setPublishAtLocal(formatQuickSchedule(2));
                            }
                          }}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-[12px] font-semibold transition-colors ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {privacyStatus === "scheduled" && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="datetime-local"
                        value={publishAtLocal}
                        onChange={(e) => setPublishAtLocal(e.target.value)}
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPublishAtLocal(formatQuickSchedule(2))}
                          className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          {language === "tr" ? "+2 Saat" : "+2 Hours"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPublishAtLocal(formatQuickSchedule(undefined, true))}
                          className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                        >
                          {language === "tr" ? "Yarın 19:00" : "Tomorrow 19:00"}
                        </button>
                      </div>
                      {scheduleError && (
                        <p className="text-[11px] font-medium text-rose-500">{scheduleError}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Approval & Save CTA */}
                <div className="mt-auto space-y-3 rounded-xl border border-[var(--accent)]/30 bg-[var(--accent-soft)]/40 p-3.5">
                  <label className="flex cursor-pointer items-start gap-2.5 text-[12px] leading-snug text-[var(--text-primary)]">
                    <input
                      type="checkbox"
                      checked={approved}
                      onChange={(e) => setApproved(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent)]"
                    />
                    <span>{dict.analytics.liveEditorApproval}</span>
                  </label>

                  <button
                    type="button"
                    disabled={!canSubmit}
                    onClick={() => void handleSave()}
                    className="btn-crimson flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[13px] font-semibold disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {saving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Check className="h-4 w-4" />
                    )}
                    {saving ? dict.analytics.liveEditorSaving : dict.analytics.liveEditorSaveButton}
                  </button>
                </div>
              </div>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
