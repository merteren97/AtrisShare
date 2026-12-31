import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, Film, Loader2 } from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import type { ImportProgressState } from "../lib/types.ts";

interface ImportProgressCardProps {
  state: ImportProgressState | null;
  dict: Dictionary;
}

export function ImportProgressCard({ state, dict }: ImportProgressCardProps) {
  const stageLabel =
    state?.stage === "done"
      ? dict.importProgress.done
      : state?.stage === "analyzing"
        ? dict.importProgress.analyzing
        : dict.importProgress.copying;

  const progressWidth =
    state?.stage === "done" ? "100%" : state?.stage === "analyzing" ? "78%" : "42%";

  return (
    <AnimatePresence>
      {state && state.active && (
        <motion.div
          key="import-progress-card"
          initial={{ opacity: 0, y: 18, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 14, scale: 0.96 }}
          transition={{ type: "spring", stiffness: 420, damping: 32 }}
          className="studio-island pointer-events-auto fixed bottom-4 right-4 z-50 w-[min(92vw,344px)] overflow-hidden p-3.5 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.55)] backdrop-blur-xl"
        >
          <div className="flex items-start gap-3">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                state.stage === "done"
                  ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-500"
                  : "border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)]"
              }`}
            >
              {state.stage === "done" ? (
                <CheckCircle2 className="h-4.5 w-4.5" />
              ) : (
                <Loader2 className="h-4.5 w-4.5 animate-spin" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[12.5px] font-semibold text-[var(--text-primary)]">
                  {stageLabel}
                </span>
                {state.total > 0 && (
                  <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[var(--text-secondary)]">
                    {state.total} {dict.importProgress.filesLabel}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[var(--text-muted)]">
                <Film className="h-3 w-3 shrink-0" />
                <span className="truncate">{state.currentName || "—"}</span>
              </div>
            </div>
          </div>

          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
            <motion.div
              className={`relative h-full overflow-hidden rounded-full ${
                state.stage === "done" ? "bg-emerald-500" : "bg-[var(--accent)]"
              }`}
              initial={{ width: "16%" }}
              animate={{ width: progressWidth }}
              transition={{ duration: 0.45, ease: "easeOut" }}
            >
              {state.stage !== "done" && (
                <motion.span
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent"
                  animate={{ x: ["-100%", "100%"] }}
                  transition={{ duration: 1.25, repeat: Infinity, ease: "linear" }}
                />
              )}
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
