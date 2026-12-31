import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowUpCircle, Loader2, Sparkles, X } from "lucide-react";
import type { Dictionary } from "../i18n.ts";

interface UpdatePopoverProps {
  dict: Dictionary;
  open: boolean;
  version: string;
  isPreview?: boolean;
  installing?: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}

export function UpdatePopover({
  dict,
  open,
  version,
  isPreview = false,
  installing = false,
  onInstall,
  onDismiss
}: UpdatePopoverProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onDismiss]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-live="polite"
          aria-label={dict.settings.updatePopoverTitle}
          initial={{ opacity: 0, y: -6, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.96 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          className="app-no-drag studio-island absolute right-0 top-[calc(100%+12px)] z-50 w-[min(92vw,320px)] p-4 backdrop-blur-2xl"
        >
          {/* Upward-pointing arrow aligned beneath the Settings gear icon */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-[7px] right-[9px] h-3.5 w-3.5 rotate-45 border-l border-t border-[var(--border-subtle)] bg-[var(--bg-island)]"
          />

          <div className="relative flex items-start justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                {isPreview ? (
                  <Sparkles className="h-4 w-4" />
                ) : (
                  <ArrowUpCircle className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.settings.updatePopoverTitle}
                  </span>
                  <span className="rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--accent)]">
                    v{version}
                  </span>
                </div>
                {isPreview && (
                  <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                    {dict.settings.updatePopoverPreviewBadge}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onDismiss}
              aria-label={dict.settings.updatePopoverLater}
              className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <p className="relative mt-2.5 text-[12px] leading-relaxed text-[var(--text-secondary)]">
            {isPreview
              ? dict.settings.updatePopoverPreviewDesc
              : dict.settings.updatePopoverDesc}
          </p>

          <div className="relative mt-3.5 flex items-center gap-2">
            <button
              type="button"
              disabled={installing}
              onClick={onInstall}
              className="btn-crimson flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {installing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ArrowUpCircle className="h-3.5 w-3.5" />
              )}
              <span>
                {installing
                  ? dict.settings.updateInstalling
                  : dict.settings.updatePopoverInstallNow}
              </span>
            </button>

            <button
              type="button"
              onClick={onDismiss}
              className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              {dict.settings.updatePopoverLater}
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
