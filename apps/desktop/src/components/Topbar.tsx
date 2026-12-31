import type { ReactNode } from "react";
import {
  Activity,
  ArrowUpCircle,
  Minus,
  Moon,
  Search,
  Settings,
  Square,
  Sun,
  X
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import { AiSelectorPopover } from "./AiSelectorPopover.tsx";
import {
  isTauri,
  windowClose,
  windowMinimize,
  windowStartDragging,
  windowToggleMaximize
} from "../lib/api.ts";
import type { AiProviderId, AiProvidersResponse, Language, UpdateStatus } from "../lib/types.ts";

interface TopbarProps {
  dict: Dictionary;
  resolvedTheme: "dark" | "light";
  language: Language;
  activeJobCount: number;
  aiProviders: AiProvidersResponse | null;
  activeAiProvider: string;
  activeAiModel: string | null;
  aiProvidersLoading?: boolean;
  updateStatus?: UpdateStatus;
  left?: ReactNode;
  center?: ReactNode;
  rightExtra?: ReactNode;
  onRefreshAiProviders: () => void;
  onSelectAiProvider: (provider: AiProviderId, model: string | null) => void;
  onOpenQueue: () => void;
  onOpenSettings: () => void;
  onOpenUpdate?: () => void;
  onOpenCommandPalette?: () => void;
  onToggleTheme: () => void;
  onToggleLanguage: () => void;
}

export function Topbar({
  dict,
  resolvedTheme,
  language,
  activeJobCount,
  aiProviders,
  activeAiProvider,
  activeAiModel,
  aiProvidersLoading,
  updateStatus,
  left,
  center,
  rightExtra,
  onRefreshAiProviders,
  onSelectAiProvider,
  onOpenQueue,
  onOpenSettings,
  onOpenUpdate,
  onOpenCommandPalette,
  onToggleTheme,
  onToggleLanguage
}: TopbarProps) {
  const showWindowControls = isTauri();

  return (
    <header
      className="topbar-shell studio-island app-drag-region mx-3 mt-3 select-none"
      onMouseDown={(event) => {
        if (event.button === 0 && (event.target as HTMLElement).closest(".app-no-drag") === null) {
          void windowStartDragging();
        }
      }}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest(".app-no-drag") === null) {
          void windowToggleMaximize();
        }
      }}
    >
      {/* Left slot */}
      <div className="app-no-drag flex min-w-0 items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-2">
          <img
            src={resolvedTheme === "dark" ? "/logo-dark.svg" : "/logo-light.svg"}
            alt="AtrisShare"
            className="h-6.5 w-6.5 shrink-0 rounded-lg shadow-[0_0_12px_-3px_rgba(244,63,94,0.45)]"
            draggable={false}
          />
          {!left && (
            <span className="truncate text-[14.5px] font-semibold tracking-tight text-[var(--text-primary)]">
              {dict.appName}
            </span>
          )}
        </div>
        {left}
      </div>

      {/* Center slot */}
      <div className="app-no-drag flex min-w-0 items-center justify-center overflow-hidden">
        {center}
      </div>

      {/* Right slot */}
      <div className="app-no-drag flex items-center justify-end gap-1.5">
        {rightExtra}

        {/* Subtle Ctrl+K Command Palette hint (hidden below xl to keep topbar overlap-free) */}
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] xl:flex"
            title={dict.commandPalette.title}
          >
            <Search className="h-3 w-3 shrink-0" />
            <kbd className="font-mono text-[10px] font-semibold">Ctrl+K</kbd>
          </button>
        )}

        {/* Global AI Provider & Model Selector Pill */}
        <AiSelectorPopover
          dict={dict}
          providersData={aiProviders}
          activeProvider={activeAiProvider}
          activeModel={activeAiModel}
          loading={Boolean(aiProvidersLoading)}
          onRefresh={onRefreshAiProviders}
          onSelect={onSelectAiProvider}
        />

        {/* Live Queue Glass Pill */}
        <button
          type="button"
          onClick={onOpenQueue}
          className={`flex h-7.5 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-semibold tabular-nums transition-all ${
            activeJobCount > 0
              ? "btn-crimson border-transparent text-white"
              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          }`}
          title={dict.queue.title}
        >
          <span className="relative flex h-2 w-2 items-center justify-center">
            {activeJobCount > 0 && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-70" />
            )}
            <span
              className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                activeJobCount > 0 ? "bg-white animate-pulse-dot" : "bg-[var(--text-muted)]/60"
              }`}
            />
          </span>
          <Activity className="h-3 w-3 shrink-0" />
          <span className="hidden lg:inline">{dict.nav.queue}</span>
          <span className="hidden opacity-70 lg:inline">·</span>
          <span>{activeJobCount}</span>
        </button>

        {/* Subtle update-ready pill (only visible when an update is downloaded & ready) */}
        {updateStatus?.state === "ready" && updateStatus.nextVersion && (
          <button
            type="button"
            onClick={onOpenUpdate ?? onOpenSettings}
            className="flex h-7.5 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 text-[11px] font-semibold tabular-nums text-emerald-600 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/20 dark:text-emerald-400"
            title={dict.settings.updatePillTitle}
          >
            <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
            <span>v{updateStatus.nextVersion}</span>
          </button>
        )}

        {/* Settings drawer button */}
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title={dict.nav.settings}
          aria-label={dict.nav.settings}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        {/* TR / EN */}
        <button
          type="button"
          onClick={onToggleLanguage}
          className="flex h-7.5 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title="TR / EN"
        >
          {language.toUpperCase()}
        </button>

        {/* Dark / Light */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title={resolvedTheme === "dark" ? dict.titlebar.themeLight : dict.titlebar.themeDark}
          aria-label={resolvedTheme === "dark" ? dict.titlebar.themeLight : dict.titlebar.themeDark}
        >
          {resolvedTheme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Tauri native window controls */}
        {showWindowControls && (
          <div className="ml-1 flex items-center gap-0.5 border-l border-[var(--border-subtle)] pl-1.5">
            <button
              type="button"
              onClick={() => void windowMinimize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              aria-label={dict.titlebar.minimize}
              title={dict.titlebar.minimize}
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void windowToggleMaximize()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              aria-label={dict.titlebar.maximize}
              title={dict.titlebar.maximize}
            >
              <Square className="h-3 w-3" />
            </button>
            <button
              type="button"
              onClick={() => void windowClose()}
              className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)] transition-colors hover:bg-[var(--accent)] hover:text-white"
              aria-label={dict.titlebar.close}
              title={dict.titlebar.close}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
