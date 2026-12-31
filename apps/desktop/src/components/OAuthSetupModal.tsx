import { useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { ShieldCheck, Upload, X } from "lucide-react";
import type { Dictionary } from "../i18n.ts";

interface OAuthSetupModalProps {
  dict: Dictionary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (clientJson: unknown) => Promise<void>;
}

export function OAuthSetupModal({ dict, open, onOpenChange, onSave }: OAuthSetupModalProps) {
  const [rawJson, setRawJson] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const text = await file.text();
      setRawJson(text);
    } catch {
      setError(dict.oauth.invalidJson);
    }
  };

  const handleSubmit = async () => {
    setError(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawJson.trim());
    } catch {
      setError(dict.oauth.invalidJson);
      return;
    }
    if (!parsed || typeof parsed !== "object") {
      setError(dict.oauth.invalidJson);
      return;
    }
    setSaving(true);
    try {
      await onSave(parsed);
      setRawJson("");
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
        <Dialog.Content className="modal-animate fixed left-1/2 top-1/2 z-50 w-[min(92vw,540px)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <Dialog.Title className="text-[16px] font-semibold text-[var(--text-primary)]">
                  {dict.oauth.title}
                </Dialog.Title>
                <Dialog.Description className="text-[12px] text-[var(--text-secondary)]">
                  {dict.oauth.description}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                aria-label={dict.oauth.cancel}
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="mt-4 space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-[12px] text-[var(--text-secondary)]">
            <p>{dict.oauth.step1}</p>
            <p>{dict.oauth.step2}</p>
            <p>{dict.oauth.step3}</p>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <label className="text-[12px] font-medium text-[var(--text-primary)]">
              {dict.oauth.pasteLabel}
            </label>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => void handleFileChange(e.target.files?.[0])}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <Upload className="h-3.5 w-3.5" />
              {dict.oauth.uploadJson}
            </button>
          </div>

          <textarea
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder={dict.oauth.pastePlaceholder}
            rows={7}
            spellCheck={false}
            className="mt-2 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 font-mono text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />

          {error && (
            <p className="mt-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-[12px] text-red-400">
              {error}
            </p>
          )}

          <div className="mt-4 flex items-center justify-end gap-2">
            <Dialog.Close asChild>
              <button
                type="button"
                className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                {dict.oauth.cancel}
              </button>
            </Dialog.Close>
            <button
              type="button"
              disabled={saving || !rawJson.trim()}
              onClick={() => void handleSubmit()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {saving ? dict.oauth.saving : dict.oauth.saveButton}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
