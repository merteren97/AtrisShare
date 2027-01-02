import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Play, Plus, Square, Trash2, Volume2 } from "lucide-react";
import { deleteSound, listSounds, pickSoundFile, soundUrl } from "../lib/api.ts";
import {
  clampCustomSoundGain,
  MAX_CUSTOM_SFX_GAIN,
  MIN_CUSTOM_SFX_GAIN
} from "../lib/editPreferences.ts";

export interface SoundEntry {
  id: string;
  name: string;
}

interface SfxLibraryProps {
  isTr: boolean;
  selectedId: string | null;
  gain: number;
  onSelect: (id: string | null) => void;
  onGainChange: (gain: number) => void;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
}

export function SfxLibrary({
  isTr,
  selectedId,
  gain,
  onSelect,
  onGainChange,
  onNotify
}: SfxLibraryProps) {
  const [sounds, setSounds] = useState<SoundEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const copy = isTr
    ? {
        label: "Özel Ses",
        defaultOption: "Varsayılan (sentez)",
        addButton: "Ses ekle",
        loading: "Yükleniyor...",
        empty: "Kayıtlı özel ses yok.",
        play: "Dinle",
        stop: "Durdur",
        delete: "Sil",
        gainLabel: "Ses seviyesi",
        hint: "Seçilen ses yerel olarak karıştırılır; dosya yolu yapay zekaya gönderilmez.",
        addedToast: "Ses efekti kütüphaneye eklendi.",
        deletedToast: "Ses efekti silindi.",
        playError: "Ses önizlemesi oynatılamadı."
      }
    : {
        label: "Custom SFX",
        defaultOption: "Default (synthesized)",
        addButton: "Add sound",
        loading: "Loading...",
        empty: "No custom sounds saved.",
        play: "Preview",
        stop: "Stop",
        delete: "Delete",
        gainLabel: "Gain",
        hint: "Selected audio is mixed locally; file paths are never sent to AI.",
        addedToast: "Sound effect added to library.",
        deletedToast: "Sound effect deleted.",
        playError: "Could not preview audio file."
      };

  const stopPreview = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, [stopPreview]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = Math.min(1, Math.max(0, clampCustomSoundGain(gain)));
    }
  }, [gain]);

  const loadLibrary = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listSounds();
      setSounds(Array.isArray(items) ? items : []);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : copy.playError);
    } finally {
      setLoading(false);
    }
  }, [copy.playError, onNotify]);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const handleAdd = async () => {
    if (adding) return;
    setAdding(true);
    try {
      const id = await pickSoundFile();
      if (!id) return;
      const items = await listSounds();
      const list = Array.isArray(items) ? items : [];
      setSounds(list);
      onSelect(id);
      onNotify("success", copy.addedToast);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : copy.playError);
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;
    if (playingId === id) stopPreview();
    setDeletingId(id);
    try {
      await deleteSound(id);
      setSounds((prev) => prev.filter((item) => item.id !== id));
      if (selectedId === id) {
        onSelect(null);
      }
      onNotify("success", copy.deletedToast);
    } catch (err) {
      onNotify("error", err instanceof Error ? err.message : copy.playError);
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePlay = (id: string) => {
    if (playingId === id) {
      stopPreview();
      return;
    }
    stopPreview();
    try {
      const audio = new Audio(soundUrl(id));
      audio.volume = Math.min(1, Math.max(0, clampCustomSoundGain(gain)));
      audio.addEventListener("ended", () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingId(null);
        }
      });
      audio.addEventListener("error", () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingId(null);
        }
        onNotify("error", copy.playError);
      });
      audioRef.current = audio;
      setPlayingId(id);
      void audio.play().catch(() => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingId(null);
        }
        onNotify("error", copy.playError);
      });
    } catch {
      onNotify("error", copy.playError);
    }
  };

  const safeGain = clampCustomSoundGain(gain);

  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-secondary)]">
          <Volume2 className="size-3.5 text-[var(--accent)]" />
          {copy.label}
        </span>
        <button
          type="button"
          disabled={adding}
          onClick={() => void handleAdd()}
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-50"
        >
          {adding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
          {copy.addButton}
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <Loader2 className="h-3 w-3 animate-spin" />
          {copy.loading}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            aria-pressed={selectedId === null}
            onClick={() => onSelect(null)}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
              selectedId === null
                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {copy.defaultOption}
          </button>

          {sounds.map((sound) => {
            const active = selectedId === sound.id;
            const isPlaying = playingId === sound.id;
            return (
              <div
                key={sound.id}
                className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[11px] transition-colors ${
                  active
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelect(sound.id)}
                  className="max-w-[160px] truncate px-1 py-0.5 font-medium hover:text-[var(--text-primary)]"
                  title={sound.name}
                >
                  {sound.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleTogglePlay(sound.id)}
                  title={isPlaying ? copy.stop : copy.play}
                  aria-label={`${isPlaying ? copy.stop : copy.play}: ${sound.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  {isPlaying ? <Square className="h-2.5 w-2.5 fill-current" /> : <Play className="h-2.5 w-2.5 fill-current" />}
                </button>
                <button
                  type="button"
                  disabled={deletingId === sound.id}
                  onClick={() => void handleDelete(sound.id)}
                  title={copy.delete}
                  aria-label={`${copy.delete}: ${sound.name}`}
                  className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500 disabled:opacity-40"
                >
                  {deletingId === sound.id ? (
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

      {!loading && sounds.length === 0 && (
        <p className="text-[11px] text-[var(--text-muted)]">{copy.empty}</p>
      )}

      {selectedId && (
        <label className="flex items-center gap-2.5 pt-0.5 text-[11px] text-[var(--text-secondary)]">
          <span className="shrink-0 font-medium">{copy.gainLabel}</span>
          <input
            type="range"
            min={MIN_CUSTOM_SFX_GAIN}
            max={MAX_CUSTOM_SFX_GAIN}
            step={0.05}
            value={safeGain}
            onChange={(e) => onGainChange(clampCustomSoundGain(Number(e.target.value)))}
            className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
          />
          <span className="w-10 shrink-0 text-right font-mono tabular-nums text-[var(--text-primary)]">
            {Math.round(safeGain * 100)}%
          </span>
        </label>
      )}

      <p className="text-[10.5px] text-[var(--text-muted)]">{copy.hint}</p>
    </div>
  );
}
