import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpCircle,
  AudioLines,
  BellRing,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Download,
  FolderOpen,
  KeyRound,
  Loader2,
  Palette,
  RefreshCw,
  Settings,
  X,
  XCircle
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import type {
  AppSettings,
  AudioProfile,
  ImportMode,
  Language,
  ThemeMode,
  UpdateMode,
  UpdateStatus,
  WhisperModelId,
  YouTubeHubState
} from "../lib/types.ts";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

interface SettingsDrawerProps {
  dict: Dictionary;
  open: boolean;
  settings: AppSettings | null;
  hub: YouTubeHubState | null;
  updateStatus: UpdateStatus;
  installingUpdate?: boolean;
  installingTool?: boolean;
  highlightUpdates?: boolean;
  onClose: () => void;
  onChangeWorkspace: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onOpenOAuthModal: () => void;
  checkingTools: boolean;
  onRefreshTools: () => void;
  onInstallTool: (tool: "ffmpeg" | "whisper" | "all", whisperModel?: WhisperModelId) => void;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onPreviewUpdatePopover?: () => void;
}

export function SettingsDrawer({
  dict,
  open,
  settings,
  hub,
  updateStatus,
  installingUpdate = false,
  installingTool = false,
  highlightUpdates = false,
  onClose,
  onChangeWorkspace,
  onUpdateSettings,
  onOpenOAuthModal,
  checkingTools,
  onRefreshTools,
  onInstallTool,
  onCheckUpdates,
  onInstallUpdate,
  onPreviewUpdatePopover
}: SettingsDrawerProps) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const updatesSectionRef = useRef<HTMLElement | null>(null);
  const tools = settings?.mediaTools;

  useEffect(() => {
    if (open && highlightUpdates) {
      const timer = window.setTimeout(() => {
        updatesSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 120);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open, highlightUpdates]);

  const updateBusy =
    updateStatus.state === "checking" ||
    updateStatus.state === "downloading" ||
    installingUpdate;

  const progressPct =
    updateStatus.total && updateStatus.total > 0
      ? Math.min(100, Math.round((updateStatus.downloaded / updateStatus.total) * 100))
      : null;

  const statusBadge = (() => {
    switch (updateStatus.state) {
      case "ready":
        return {
          label: updateStatus.nextVersion
            ? `v${updateStatus.nextVersion} ${dict.settings.updateStatusReady}`
            : dict.settings.updateStatusReady,
          cls: "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
        };
      case "up_to_date":
        return {
          label: dict.settings.updateStatusUpToDate,
          cls: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
        };
      case "downloading":
        return {
          label: dict.settings.updateDownloading,
          cls: "border-sky-500/35 bg-sky-500/10 text-sky-600 dark:text-sky-400"
        };
      case "checking":
        return {
          label: dict.settings.updateChecking,
          cls: "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
        };
      case "development":
        return {
          label: dict.settings.updateStatusDevelopment,
          cls: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
        };
      case "package_manager":
        return {
          label: dict.settings.updateStatusPackageManager,
          cls: "border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)]"
        };
      case "error":
        return {
          label: dict.settings.updateStatusError,
          cls: "border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400"
        };
      default:
        return {
          label: dict.settings.updateStatusIdle,
          cls: "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
        };
    }
  })();

  const updateErrorText = (() => {
    if (updateStatus.state !== "error" || !updateStatus.error) return null;
    if (updateStatus.error === "update_download_failed") return dict.settings.updateErrorDownload;
    if (updateStatus.error === "update_install_failed") return dict.settings.updateErrorInstall;
    if (updateStatus.error === "update_busy") return dict.settings.updateErrorBusy;
    return dict.settings.updateErrorGeneric;
  })();

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="settings-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]"
          />
          <motion.aside
            key="settings-panel"
            initial={{ x: "106%", opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "106%", opacity: 0.6 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="studio-island fixed bottom-3 right-3 top-3 z-50 flex w-[min(94vw,430px)] flex-col overflow-hidden backdrop-blur-xl"
          >
            {/* Header */}
            <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Settings className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    {dict.settings.title}
                  </h2>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {dict.settings.subtitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Workspace Folder */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
                <div className="flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.settings.workspaceSection}
                  </h3>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <span className="truncate font-mono text-[11.5px] text-[var(--text-primary)]">
                    {settings?.workspaceRoot ?? "—"}
                  </span>
                  <button
                    type="button"
                    onClick={onChangeWorkspace}
                    className="shrink-0 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    {dict.settings.workspaceChange}
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {(["copy", "move"] as ImportMode[]).map((mode) => {
                    const active = (settings?.importMode ?? "copy") === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ importMode: mode })}
                        className={`rounded-lg border p-2.5 text-left transition-colors ${
                          active
                            ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                        }`}
                      >
                        <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                          {dict.importMode[mode]}
                        </div>
                        <div className="mt-0.5 text-[10.5px] text-[var(--text-muted)]">
                          {mode === "copy" ? dict.importMode.copyHint : dict.importMode.moveHint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Appearance & Language */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Palette className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.settings.appearanceSection}
                  </h3>
                </div>
                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {dict.settings.themeLabel}
                  </span>
                  <div className="mt-1.5 flex gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
                    {(
                      [
                        ["dark", dict.settings.themeDark],
                        ["light", dict.settings.themeLight],
                        ["system", dict.settings.themeSystem]
                      ] as Array<[ThemeMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => onUpdateSettings({ theme: mode })}
                        className={`flex-1 rounded-md py-1.5 text-[11.5px] font-medium transition-colors ${
                          (settings?.theme ?? "dark") === mode
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {dict.settings.languageLabel}
                  </span>
                  <div className="mt-1.5 flex gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
                    {(
                      [
                        ["tr", "Türkçe"],
                        ["en", "English"]
                      ] as Array<[Language, string]>
                    ).map(([lang, label]) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => onUpdateSettings({ language: lang })}
                        className={`flex-1 rounded-md py-1.5 text-[11.5px] font-medium transition-colors ${
                          (settings?.language ?? "tr") === lang
                            ? "bg-[var(--accent)] text-white"
                            : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              {/* OAuth */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <KeyRound className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    <h3 className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {dict.settings.oauthSection}
                    </h3>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                      hub?.clientConfigured
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {hub?.clientConfigured ? dict.hub.clientConfigured : dict.hub.clientMissing}
                  </span>
                </div>
                <p className="mt-1.5 text-[11.5px] text-[var(--text-secondary)]">
                  {dict.settings.oauthDesc}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOAuthModal();
                  }}
                  className="mt-3 w-full rounded-lg bg-[var(--accent)] px-3 py-2 text-[12px] font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  {dict.hub.oauthSetup}
                </button>
              </section>

              {/* OBS / Multi-Track Audio Profile */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <AudioLines className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {dict.settings.audioSection}
                  </h3>
                </div>
                <div>
                  <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {dict.settings.audioProfileLabel}
                  </label>
                  <select
                    value={settings?.audioProfile ?? "auto"}
                    onChange={(e) =>
                      onUpdateSettings({ audioProfile: e.target.value as AudioProfile })
                    }
                    className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="auto">{dict.settings.audioProfiles.auto}</option>
                    <option value="single">{dict.settings.audioProfiles.single}</option>
                    <option value="obs_game_discord_mic">
                      {dict.settings.audioProfiles.obs_game_discord_mic}
                    </option>
                    <option value="obs_discord_game_mic">
                      {dict.settings.audioProfiles.obs_discord_game_mic}
                    </option>
                  </select>
                </div>
                <p className="text-[11px] leading-snug text-[var(--text-muted)]">
                  {dict.settings.audioProfileHint}
                </p>
              </section>

              {/* Media Engine Status */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 p-4">
                {(() => {
                  if (!tools) return (
                    <button type="button" onClick={onRefreshTools} disabled={checkingTools}
                      className="flex items-center gap-2 text-xs">
                      <RefreshCw className={checkingTools ? "size-4 animate-spin" : "size-4"} />
                      {dict.settings.mediaEngineSection} · {dict.aiSelector.refresh}
                    </button>
                  );
                  const hasMissingTool =
                    !tools?.ffmpegAvailable ||
                    !tools?.ffprobeAvailable ||
                    !tools?.whisperAvailable;
                  const rows: Array<{
                    name: string;
                    ok: boolean | undefined;
                    source: "managed" | "system" | null | undefined;
                    installTarget: "ffmpeg" | "whisper";
                  }> = [
                    {
                      name: "FFmpeg",
                      ok: tools?.ffmpegAvailable,
                      source: tools?.ffmpegSource,
                      installTarget: "ffmpeg"
                    },
                    {
                      name: "FFprobe",
                      ok: tools?.ffprobeAvailable,
                      source: tools?.ffprobeSource,
                      installTarget: "ffmpeg"
                    },
                    {
                      name: "Whisper",
                      ok: tools?.whisperAvailable,
                      source: tools?.whisperSource,
                      installTarget: "whisper"
                    }
                  ];

                  return (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Cpu className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                          <h3 className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                            {dict.settings.mediaEngineSection}
                          </h3>
                          <button type="button" title={dict.aiSelector.refresh} aria-label={dict.aiSelector.refresh}
                            disabled={checkingTools || installingTool} onClick={onRefreshTools}
                            className="grid size-7 shrink-0 place-items-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)]">
                            <RefreshCw className={checkingTools ? "size-3.5 animate-spin" : "size-3.5"} />
                          </button>
                        </div>
                        {installingTool ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            {dict.settings.installingTool}
                          </span>
                        ) : (
                          hasMissingTool && (
                            <button
                              type="button"
                              onClick={() => onInstallTool("all", settings?.whisperModel)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)]"
                            >
                              <Download className="h-3 w-3" />
                              {dict.settings.installMissingTools}
                            </button>
                          )
                        )}
                      </div>
                      <div className="mt-2.5 space-y-1.5">
                        {rows.map((row) => {
                          const statusLabel = row.ok
                            ? row.source === "managed"
                              ? dict.settings.installedManaged
                              : row.source === "system"
                                ? dict.settings.installedSystem
                                : dict.settings.available
                            : dict.settings.notFound;
                          return (
                            <div
                              key={row.name}
                              className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2"
                            >
                              <span className="text-[12px] font-medium text-[var(--text-primary)]">
                                {row.name}
                              </span>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-medium ${
                                    row.ok
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-[var(--text-muted)]"
                                  }`}
                                >
                                  {row.ok ? (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  ) : (
                                    <XCircle className="h-3.5 w-3.5" />
                                  )}
                                  {statusLabel}
                                </span>
                                {!row.ok && (
                                  <button
                                    type="button"
                                    disabled={installingTool}
                                    onClick={() => onInstallTool(row.installTarget, row.installTarget === "whisper" ? settings?.whisperModel : undefined)}
                                    className="inline-flex items-center gap-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {installingTool ? (
                                      <>
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                        {dict.settings.installingTool}
                                      </>
                                    ) : (
                                      dict.settings.installTool
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Whisper Speech Model Selector */}
                      {(() => {
                        const modelIds: WhisperModelId[] = [
                          "large-v3-turbo-q5_0",
                          "small",
                          "base"
                        ];
                        const activeModel: WhisperModelId =
                          settings?.whisperModel ?? "large-v3-turbo-q5_0";
                        const installedModels = tools?.installedWhisperModels ?? [];
                        const activeInstalled = installedModels.includes(activeModel);
                        return (
                          <div className="mt-3 space-y-2 border-t border-[var(--border-subtle)] pt-3">
                            <span className="block text-[11.5px] font-semibold text-[var(--text-secondary)]">
                              {dict.settings.whisperModelLabel}
                            </span>
                            <div className="space-y-1.5">
                              {modelIds.map((modelId) => {
                                const selected = activeModel === modelId;
                                const isInstalled = installedModels.includes(modelId);
                                const meta = dict.settings.whisperModels[modelId];
                                return (
                                  <button
                                    key={modelId}
                                    type="button"
                                    onClick={() =>
                                      onUpdateSettings({ whisperModel: modelId })
                                    }
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                                      selected
                                        ? "border-[var(--accent)] bg-[var(--accent-soft)]"
                                        : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                                        {meta.name}
                                      </div>
                                      <div className="truncate text-[10.5px] text-[var(--text-muted)]">
                                        {meta.hint}
                                      </div>
                                    </div>
                                    {isInstalled && (
                                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                        {dict.settings.whisperModelInstalled}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                            {!activeInstalled && (
                              <button
                                type="button"
                                disabled={installingTool}
                                onClick={() => onInstallTool("whisper", activeModel)}
                                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-2 text-[11.5px] font-semibold text-white transition-colors hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-55"
                              >
                                {installingTool ? (
                                  <>
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    {dict.settings.installingTool}
                                  </>
                                ) : (
                                  <>
                                    <Download className="h-3.5 w-3.5" />
                                    {dict.settings.whisperModelDownload}
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </>
                  );
                })()}
              </section>

              {/* App & Auto Updates */}
              <section
                ref={updatesSectionRef}
                className={`rounded-xl border bg-[var(--bg-elevated)]/40 p-4 space-y-3 transition-colors ${
                  highlightUpdates && updateStatus.state === "ready"
                    ? "border-emerald-500/50 ring-1 ring-emerald-500/25"
                    : "border-[var(--border-subtle)]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ArrowUpCircle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                    <h3 className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                      {dict.settings.updatesSection}
                    </h3>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold tabular-nums ${statusBadge.cls}`}
                  >
                    {statusBadge.label}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {dict.settings.currentVersion}
                  </span>
                  <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
                    v{updateStatus.currentVersion}
                  </span>
                </div>

                <p className="text-[11.5px] leading-snug text-[var(--text-secondary)]">
                  {dict.settings.updatesDesc}
                </p>

                <div>
                  <span className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {dict.settings.updateModeLabel}
                  </span>
                  <div className="mt-1.5 flex flex-col gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
                    {(
                      [
                        ["notify", dict.settings.updateModeNotify],
                        ["auto", dict.settings.updateModeAuto],
                        ["manual", dict.settings.updateModeManual]
                      ] as Array<[UpdateMode, string]>
                    ).map(([mode, label]) => {
                      const active = (settings?.updateMode ?? "notify") === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => onUpdateSettings({ updateMode: mode })}
                          className={`flex items-center justify-between rounded-md px-2.5 py-1.5 text-[11.5px] font-medium transition-colors ${
                            active
                              ? "bg-[var(--accent)] text-white"
                              : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          <span>{label}</span>
                          {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {updateStatus.state === "downloading" && (
                  <div className="space-y-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5">
                    <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                      <span>{dict.settings.updateDownloading}</span>
                      <span>
                        {updateStatus.total && updateStatus.total > 0
                          ? `${formatBytes(updateStatus.downloaded)} / ${formatBytes(updateStatus.total)}${
                              progressPct !== null ? ` (${progressPct}%)` : ""
                            }`
                          : formatBytes(updateStatus.downloaded)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className={`h-full rounded-full bg-emerald-500 transition-all duration-200 ${
                          progressPct === null ? "w-1/3 animate-pulse" : ""
                        }`}
                        style={progressPct !== null ? { width: `${progressPct}%` } : undefined}
                      />
                    </div>
                  </div>
                )}

                {updateErrorText && (
                  <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11.5px] text-red-600 dark:text-red-400">
                    {updateErrorText}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={updateBusy}
                    onClick={onCheckUpdates}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {updateStatus.state === "checking" ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {updateStatus.state === "checking"
                        ? dict.settings.updateChecking
                        : dict.settings.updateCheck}
                    </span>
                  </button>

                  {updateStatus.state === "ready" && (
                    <button
                      type="button"
                      disabled={installingUpdate}
                      onClick={onInstallUpdate}
                      className="btn-crimson flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {installingUpdate ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ArrowUpCircle className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {installingUpdate
                          ? dict.settings.updateInstalling
                          : dict.settings.updateInstall}
                      </span>
                    </button>
                  )}
                </div>

                {onPreviewUpdatePopover && (
                  <button
                    type="button"
                    onClick={onPreviewUpdatePopover}
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] bg-transparent px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <BellRing className="h-3.5 w-3.5" />
                    <span>{dict.settings.updatePreviewButton}</span>
                  </button>
                )}
              </section>

              {/* Collapsed Advanced AI Provider */}
              <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40">
                <button
                  type="button"
                  onClick={() => setAdvancedOpen((prev) => !prev)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left"
                >
                  <div>
                    <div className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                      {dict.settings.advancedSection}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {dict.settings.advancedHint}
                    </div>
                  </div>
                  {advancedOpen ? (
                    <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                  )}
                </button>
                {advancedOpen && (
                  <div className="border-t border-[var(--border-subtle)] px-4 py-3">
                    <label className="block text-[11.5px] font-medium text-[var(--text-secondary)]">
                      {dict.settings.aiProviderLabel}
                    </label>
                    <select
                      value={settings?.aiProvider ?? "auto"}
                      onChange={(e) => onUpdateSettings({ aiProvider: e.target.value })}
                      className="mt-1.5 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    >
                      <option value="auto">{dict.settings.aiProviderAuto}</option>
                      <option value="local">Local Deterministic Engine</option>
                      <option value="opencode">OpenCode CLI</option>
                      <option value="codex">Codex CLI</option>
                      <option value="agy">Antigravity CLI</option>
                    </select>
                  </div>
                )}
              </section>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
