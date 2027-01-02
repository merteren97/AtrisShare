import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { apiRequest, overlayUrl } from "../lib/api.ts";
import type { Language } from "../lib/types.ts";

export interface OverlayEntry {
  id: string;
  name: string;
}

export interface OverlayPickerProps {
  language: Language;
  value: string | null;
  onChange: (id: string | null) => void;
}

const MAX_OVERLAY_BYTES = 8 * 1024 * 1024;
const BUILTIN_PRESETS = ["wow", "oops"] as const;

export function OverlayPicker({ language, value, onChange }: OverlayPickerProps) {
  const isTr = language === "tr";
  const [overlays, setOverlays] = useState<OverlayEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const copy = isTr
    ? {
        label: "Görsel / Meme Overlay",
        none: "Yok",
        addButton: "Görsel ekle",
        loading: "Yükleniyor...",
        empty: "Kayıtlı özel görsel yok.",
        delete: "Sil",
        presetLabel: "Hazır",
        sizeError: "Dosya boyutu en fazla 8 MB olabilir.",
        loadError: "Overlay listesi yüklenemedi.",
        uploadError: "Overlay yüklenemedi.",
        deleteError: "Overlay silinemedi.",
        hint: "PNG, JPEG, GIF veya WebP (en fazla 8 MB, 2 sn, 480px)."
      }
    : {
        label: "Visual / Meme Overlay",
        none: "None",
        addButton: "Add image",
        loading: "Loading...",
        empty: "No custom overlays saved.",
        delete: "Delete",
        presetLabel: "Preset",
        sizeError: "File size must be 8 MB or smaller.",
        loadError: "Could not load overlays.",
        uploadError: "Could not upload overlay.",
        deleteError: "Could not delete overlay.",
        hint: "PNG, JPEG, GIF, or WebP (max 8 MB, 2s, 480px)."
      };

  const presetMeta: Record<(typeof BUILTIN_PRESETS)[number], { label: string; badgeClass: string }> = {
    wow: {
      label: "WOW",
      badgeClass: "bg-amber-500/20 text-amber-500 border-amber-500/30"
    },
    oops: {
      label: "OOPS",
      badgeClass: "bg-rose-500/20 text-rose-500 border-rose-500/30"
    }
  };

  const loadOverlays = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await apiRequest<OverlayEntry[]>("/api/v2/overlays");
      setOverlays(Array.isArray(items) ? items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [copy.loadError]);

  useEffect(() => {
    void loadOverlays();
  }, [loadOverlays]);

  const handleFileSelected = async (file: File | null) => {
    if (!file || uploading) return;
    setError(null);
    if (file.size > MAX_OVERLAY_BYTES) {
      setError(copy.sizeError);
      return;
    }

    setUploading(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result ?? "");
          resolve(result.includes(",") ? result.split(",")[1] ?? "" : result);
        };
        reader.onerror = () => reject(reader.error ?? new Error(copy.uploadError));
        reader.readAsDataURL(file);
      });

      const created = await apiRequest<OverlayEntry>("/api/v2/overlays", {
        method: "POST",
        body: JSON.stringify({ name: file.name, data })
      });

      setOverlays((prev) => [...prev.filter((item) => item.id !== created.id), created]);
      onChange(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.uploadError);
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    setError(null);
    setDeletingId(id);
    try {
      await apiRequest<void>("/api/v2/overlays/" + encodeURIComponent(id), {
        method: "DELETE"
      });
      setOverlays((prev) => prev.filter((item) => item.id !== id));
      if (value === id) {
        onChange(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.deleteError);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          <Sparkles className="size-3.5 text-[var(--accent)]" />
          {copy.label}
        </span>

        <input
          ref={fileInputRef}
          type="file"
          accept=".png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
        >
          {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          {copy.addButton}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          aria-pressed={value === null}
          onClick={() => onChange(null)}
          className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
            value === null
              ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          }`}
        >
          {copy.none}
        </button>

        {BUILTIN_PRESETS.map((presetId) => {
          const active = value === presetId;
          const meta = presetMeta[presetId];
          return (
            <button
              key={presetId}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(presetId)}
              title={`${copy.presetLabel}: ${meta.label}`}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                active
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              <span
                className={`rounded border px-1 py-0.25 text-[9.5px] font-bold tracking-wide ${meta.badgeClass}`}
              >
                {meta.label}
              </span>
              <span className="text-[10.5px] font-normal text-[var(--text-muted)]">
                {copy.presetLabel}
              </span>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <Loader2 className="h-3 w-3 animate-spin" />
          {copy.loading}
        </div>
      ) : overlays.length === 0 ? (
        <p className="text-[11px] text-[var(--text-muted)]">{copy.empty}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {overlays.map((item) => {
            const active = value === item.id;
            const previewSrc = overlayUrl(item.id);
            return (
              <div
                key={item.id}
                className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] transition-colors ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange(item.id)}
                  className="inline-flex items-center gap-1.5 px-0.5 py-0.5 font-medium hover:text-[var(--text-primary)]"
                  title={item.name}
                >
                  {previewSrc ? (
                    <img
                      src={previewSrc}
                      alt={item.name}
                      className="h-5 w-5 rounded object-cover"
                    />
                  ) : null}
                  <span className="max-w-[140px] truncate">{item.name}</span>
                </button>
                <button
                  type="button"
                  disabled={deletingId === item.id}
                  onClick={() => void handleDelete(item.id)}
                  title={copy.delete}
                  aria-label={`${copy.delete}: ${item.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 disabled:opacity-40"
                >
                  {deletingId === item.id ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-2.5 w-2.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] text-red-500">
          {error}
        </p>
      )}

      <p className="text-[10.5px] text-[var(--text-muted)]">{copy.hint}</p>
    </div>
  );
}
