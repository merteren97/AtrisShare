import { AnimatePresence, motion } from "framer-motion";
import { UploadCloud } from "lucide-react";
import type { Dictionary } from "../i18n.ts";

interface DropOverlayProps {
  active: boolean;
  dict: Dictionary;
}

export function DropOverlay({ active, dict }: DropOverlayProps) {
  return (
    <AnimatePresence>
      {active && (
        <motion.div
          key="global-drop-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)]/70 p-6 backdrop-blur-md"
        >
          <motion.div
            initial={{ scale: 0.94, opacity: 0, y: 10 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.96, opacity: 0, y: 6 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
            className="relative flex h-full max-h-[520px] w-full max-w-[780px] flex-col items-center justify-center rounded-3xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-surface)]/80 px-8 text-center shadow-[0_0_60px_-14px_rgba(244,63,94,0.45)]"
          >
            <div className="pointer-events-none absolute inset-3 rounded-2xl border border-[var(--accent)]/20" />
            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: "easeInOut" }}
              className="mb-5 flex h-20 w-20 items-center justify-center rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_0_32px_-8px_rgba(244,63,94,0.6)]"
            >
              <UploadCloud className="h-10 w-10" />
            </motion.div>
            <h2 className="text-[22px] font-bold tracking-tight text-[var(--text-primary)] sm:text-[26px]">
              {dict.dropOverlay.title}
            </h2>
            <p className="mt-2 max-w-md text-[13.5px] text-[var(--text-secondary)]">
              {dict.dropOverlay.subtitle}
            </p>
            <span className="mt-5 rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-3.5 py-1 font-mono text-[11px] font-semibold tracking-wider text-[var(--accent)]">
              {dict.dropOverlay.hint}
            </span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
