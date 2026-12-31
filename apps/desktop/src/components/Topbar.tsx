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
import { UpdatePopover } from "./UpdatePopover.tsx";
import {
  isTauri,
  windowClose,
  windowMinimize,
  windowStartDragging,
  windowToggleMaximize
} from "../lib/api.ts";
import type { AiProviderId, AiProvidersResponse, Language, UpdateStatus } from "../lib/types.ts";

const INTERACTIVE_DRAG_IGNORE =
  "button, a, input, select, textarea, [role='button'], [role='menuitem'], .app-no-drag";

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
  updatePopoverOpen?: boolean;
  updatePopoverIsPreview?: boolean;
  installingUpdate?: boolean;
  left?: ReactNode;
  center?: ReactNode;
  rightExtra?: ReactNode;
  onRefreshAiProviders: () => void;
  onSelectAiProvider: (provider: AiProviderId, model: string | null) => void;
  onOpenQueue: () => void;
  onOpenSettings: () => void;
  onOpenUpdate?: () => void;
  onInstallUpdate?: () => void;
  onDismissUpdatePopover?: () => void;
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
  updatePopoverOpen = false,
  updatePopoverIsPreview = false,
  installingUpdate = false,
  left,
  center,
  rightExtra,
  onRefreshAiProviders,
  onSelectAiProvider,
  onOpenQueue,
  onOpenSettings,
  onOpenUpdate,
  onInstallUpdate,
  onDismissUpdatePopover,
  onOpenCommandPalette,
  onToggleTheme,
  onToggleLanguage
}: TopbarProps) {
  const showWindowControls = isTauri();
  const isUpdateReady = updateStatus?.state === "ready" && Boolean(updateStatus.nextVersion);
  const showSettingsDot = isUpdateReady || updatePopoverIsPreview;
  const popoverVersion =
    isUpdateReady && updateStatus?.nextVersion
      ? updateStatus.nextVersion
      : updateStatus?.currentVersion || "1.0.1";

  return (
    <header
      data-tauri-drag-region
      className="topbar-shell studio-island app-drag-region mx-3 mt-3 select-none"
      onMouseDown={(event) => {
        if (
          event.button === 0 &&
          (event.target as HTMLElement).closest(INTERACTIVE_DRAG_IGNORE) === null
        ) {
          void windowStartDragging();
        }
      }}
      onDoubleClick={(event) => {
        if ((event.target as HTMLElement).closest(INTERACTIVE_DRAG_IGNORE) === null) {
          void windowToggleMaximize();
        }
      }}
    >
      {/* Left slot */}
      <div data-tauri-drag-region className="flex min-w-0 items-center gap-2.5">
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
      <div data-tauri-drag-region className="flex min-w-0 items-center justify-center gap-2 overflow-hidden px-1">
        {center}
      </div>

      {/* Right slot */}
      <div data-tauri-drag-region className="flex min-w-0 shrink-0 items-center justify-end gap-1.5">
        {rightExtra}

        {/* Subtle Ctrl+K Command Palette hint (icon-only below 2xl) */}
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="app-no-drag hidden h-7.5 items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] lg:flex"
            title={`${dict.commandPalette.title} (Ctrl+K)`}
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            <kbd className="hidden font-mono text-[10px] font-semibold 2xl:inline">Ctrl+K</kbd>
          </button>
        )}

        {/* Global AI Provider & Model Selector Pill */}
        <div className="app-no-drag">
          <AiSelectorPopover
            dict={dict}
            providersData={aiProviders}
            activeProvider={activeAiProvider}
            activeModel={activeAiModel}
            loading={Boolean(aiProvidersLoading)}
            onRefresh={onRefreshAiProviders}
            onSelect={onSelectAiProvider}
          />
        </div>

        {/* Live Queue Glass Pill (icon + badge below 2xl) */}
        <button
          type="button"
          onClick={onOpenQueue}
          className={`app-no-drag flex h-7.5 items-center gap-1.5 rounded-lg border px-2 text-[11.5px] font-semibold tabular-nums transition-all 2xl:rounded-full 2xl:px-3 ${
            activeJobCount > 0
              ? "btn-crimson border-transparent text-white"
              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          }`}
          title={`${dict.queue.title} (${activeJobCount})`}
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
          <span className="hidden 2xl:inline">{dict.nav.queue}</span>
          <span className="hidden opacity-70 2xl:inline">·</span>
          <span>{activeJobCount}</span>
        </button>

        {/* Subtle update-ready pill (only visible when an update is downloaded & ready) */}
        {isUpdateReady && updateStatus?.nextVersion && (
          <button
            type="button"
            onClick={onOpenUpdate ?? onOpenSettings}
            className="app-no-drag flex h-7.5 items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/12 px-2.5 text-[11px] font-semibold tabular-nums text-emerald-600 transition-colors hover:border-emerald-500/60 hover:bg-emerald-500/20 dark:text-emerald-400"
            title={dict.settings.updatePillTitle}
          >
            <ArrowUpCircle className="h-3.5 w-3.5 shrink-0" />
            <span>v{updateStatus.nextVersion}</span>
          </button>
        )}

        {/* Settings drawer button + anchored Update Notification Popover */}
        <div className="app-no-drag relative">
          <button
            type="button"
            onClick={onOpenSettings}
            className="relative flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            title={dict.nav.settings}
            aria-label={dict.nav.settings}
          >
            <Settings className="h-3.5 w-3.5" />
            {showSettingsDot && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5"
              >
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-[var(--bg-island)] bg-[var(--accent)]" />
              </span>
            )}
          </button>

          <UpdatePopover
            dict={dict}
            open={updatePopoverOpen}
            version={popoverVersion}
            isPreview={updatePopoverIsPreview}
            installing={installingUpdate}
            onInstall={() => {
              if (updatePopoverIsPreview) {
                onDismissUpdatePopover?.();
              } else {
                onInstallUpdate?.();
              }
            }}
            onDismiss={() => onDismissUpdatePopover?.()}
          />
        </div>

        {/* TR / EN */}
        <button
          type="button"
          onClick={onToggleLanguage}
          className="app-no-drag flex h-7.5 items-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[11px] font-semibold tracking-wide text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title="TR / EN"
        >
          {language.toUpperCase()}
        </button>

        {/* Dark / Light */}
        <button
          type="button"
          onClick={onToggleTheme}
          className="app-no-drag flex h-7.5 w-7.5 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
          title={resolvedTheme === "dark" ? dict.titlebar.themeLight : dict.titlebar.themeDark}
          aria-label={resolvedTheme === "dark" ? dict.titlebar.themeLight : dict.titlebar.themeDark}
        >
          {resolvedTheme === "dark" ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>

        {/* Tauri native window controls */}
        {showWindowControls && (
          <div className="app-no-drag ml-1 flex items-center gap-0.5 border-l border-[var(--border-subtle)] pl-1.5">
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
