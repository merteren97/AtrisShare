import { useState, type FormEvent } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Plus, X, Youtube } from "lucide-react";
import type { Dictionary } from "../i18n.ts";

interface LocalChannelModalProps {
  dict: Dictionary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (payload: { title: string; handle?: string }) => Promise<void>;
}

export function LocalChannelModal({
  dict,
  open,
  onOpenChange,
  onCreate
}: LocalChannelModalProps) {
  const [title, setTitle] = useState("");
  const [handle, setHandle] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    setError(null);
    setSaving(true);
    try {
      const cleanHandle = handle.trim();
      await onCreate({
        title: cleanTitle,
        ...(cleanHandle ? { handle: cleanHandle.startsWith("@") ? cleanHandle : `@${cleanHandle}` } : {})
      });
      setTitle("");
      setHandle("");
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[min(92vw,440px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <Youtube className="h-5 w-5" />
              </div>
              <div>
                <Dialog.Title className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {dict.hub.localModalTitle}
                </Dialog.Title>
                <Dialog.Description className="text-[12px] text-[var(--text-secondary)]">
                  {dict.hub.localModalDesc}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                aria-label={dict.hub.cancel}
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
            <div>
              <label className="block text-[12px] font-medium text-[var(--text-primary)]">
                {dict.hub.channelNameLabel}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={dict.hub.channelNamePlaceholder}
                autoFocus
                className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-[12px] font-medium text-[var(--text-primary)]">
                {dict.hub.channelHandleLabel}
              </label>
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder={dict.hub.channelHandlePlaceholder}
                className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            {error && (
              <p className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[12px] text-red-400">
                {error}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-lg border border-[var(--border-subtle)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  {dict.hub.cancel}
                </button>
              </Dialog.Close>
              <button
                type="submit"
                disabled={saving || !title.trim()}
                className="flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5" />
                {dict.hub.createButton}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
