import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Clapperboard,
  Film,
  FolderKanban,
  Languages,
  LayoutGrid,
  Moon,
  Search,
  Settings,
  Sparkles,
  Sun,
  Youtube
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import type { StudioStep } from "../lib/types.ts";

interface CommandItem {
  id: string;
  label: string;
  group: string;
  keywords: string;
  icon: typeof Search;
  action: () => void;
}

interface CommandPaletteProps {
  dict: Dictionary;
  open: boolean;
  resolvedTheme: "dark" | "light";
  hasActiveProject: boolean;
  onClose: () => void;
  onGoHub: () => void;
  onGoDrafts: () => void;
  onGoStep: (step: StudioStep) => void;
  onOpenQueue: () => void;
  onOpenSettings: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
}

export function CommandPalette({
  dict,
  open,
  resolvedTheme,
  hasActiveProject,
  onClose,
  onGoHub,
  onGoDrafts,
  onGoStep,
  onOpenQueue,
  onOpenSettings,
  onToggleTheme,
  onToggleLanguage
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const commands = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [
      {
        id: "go-hub",
        label: dict.commandPalette.goHub,
        group: dict.commandPalette.groupNavigation,
        keywords: "hub channel kanal home ana",
        icon: LayoutGrid,
        action: onGoHub
      },
      {
        id: "go-drafts",
        label: dict.commandPalette.goDrafts,
        group: dict.commandPalette.groupNavigation,
        keywords: "drafts taslak proje projects",
        icon: FolderKanban,
        action: onGoDrafts
      }
    ];

    if (hasActiveProject) {
      list.push(
        {
          id: "step-1",
          label: dict.studio.steps[1],
          group: dict.commandPalette.groupStudio,
          keywords: "media medya video import yukle",
          icon: Film,
          action: () => onGoStep(1)
        },
        {
          id: "step-2",
          label: dict.studio.steps[2],
          group: dict.commandPalette.groupStudio,
          keywords: "studio timeline kurgu kesit shorts",
          icon: Clapperboard,
          action: () => onGoStep(2)
        },
        {
          id: "step-3",
          label: dict.studio.steps[3],
          group: dict.commandPalette.groupStudio,
          keywords: "title cover baslik kapak thumbnail seo",
          icon: Sparkles,
          action: () => onGoStep(3)
        },
        {
          id: "step-4",
          label: dict.studio.steps[4],
          group: dict.commandPalette.groupStudio,
          keywords: "publish yayinla upload youtube",
          icon: Youtube,
          action: () => onGoStep(4)
        }
      );
    }

    list.push(
      {
        id: "open-queue",
        label: dict.commandPalette.openQueue,
        group: dict.commandPalette.groupActions,
        keywords: "queue kuyruk job render is",
        icon: Activity,
        action: onOpenQueue
      },
      {
        id: "open-settings",
        label: dict.commandPalette.openSettings,
        group: dict.commandPalette.groupActions,
        keywords: "settings ayarlar obs audio oauth",
        icon: Settings,
        action: onOpenSettings
      },
      {
        id: "toggle-theme",
        label: dict.commandPalette.toggleTheme,
        group: dict.commandPalette.groupActions,
        keywords: "theme tema dark light koyu acik",
        icon: resolvedTheme === "dark" ? Sun : Moon,
        action: onToggleTheme
      },
      {
        id: "toggle-lang",
        label: dict.commandPalette.toggleLanguage,
        group: dict.commandPalette.groupActions,
        keywords: "language dil tr en turkce english",
        icon: Languages,
        action: onToggleLanguage
      }
    );

    return list;
  }, [
    dict,
    hasActiveProject,
    resolvedTheme,
    onGoHub,
    onGoDrafts,
    onGoStep,
    onOpenQueue,
    onOpenSettings,
    onToggleTheme,
    onToggleLanguage
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.group.toLowerCase().includes(q) ||
        cmd.keywords.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter") {
        const selected = filtered[activeIndex];
        if (selected) {
          e.preventDefault();
          selected.action();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, filtered, activeIndex, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70] flex items-start justify-center px-4 pt-[12vh]">
          <motion.div
            key="cmd-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
          />
          <motion.div
            key="cmd-panel"
            initial={{ opacity: 0, scale: 0.96, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -8 }}
            transition={{ type: "spring", stiffness: 420, damping: 34 }}
            className="studio-island relative z-10 flex w-full max-w-[540px] flex-col overflow-hidden shadow-2xl backdrop-blur-xl"
            role="dialog"
            aria-modal="true"
            aria-label={dict.commandPalette.title}
          >
            {/* Search input */}
            <div className="flex items-center gap-2.5 border-b border-[var(--border-subtle)] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={dict.commandPalette.placeholder}
                className="w-full bg-transparent text-[13.5px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <kbd className="shrink-0 rounded border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-muted)]">
                ESC
              </kbd>
            </div>

            {/* Results */}
            <div className="max-h-[340px] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-8 text-center text-[12.5px] text-[var(--text-muted)]">
                  {dict.commandPalette.empty}
                </div>
              ) : (
                <div className="space-y-0.5">
                  {filtered.map((cmd, idx) => {
                    const Icon = cmd.icon;
                    const active = idx === activeIndex;
                    const showGroupHeader =
                      idx === 0 || filtered[idx - 1]?.group !== cmd.group;
                    return (
                      <div key={cmd.id}>
                        {showGroupHeader && (
                          <div className="px-2.5 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                            {cmd.group}
                          </div>
                        )}
                        <button
                          type="button"
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => {
                            cmd.action();
                            onClose();
                          }}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium transition-colors ${
                            active
                              ? "bg-[var(--accent-soft)] text-[var(--accent)]"
                              : "text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon className={`h-4 w-4 shrink-0 ${active ? "text-[var(--accent)]" : "text-[var(--text-muted)]"}`} />
                            <span className="truncate">{cmd.label}</span>
                          </span>
                          {active && (
                            <span className="shrink-0 font-mono text-[10px] opacity-75">↵</span>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer hint */}
            <div className="flex items-center justify-between border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-2 text-[10.5px] text-[var(--text-muted)]">
              <span>{dict.commandPalette.shortcutHint}</span>
              <span className="font-mono font-semibold">Ctrl+K</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
