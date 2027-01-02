import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  KeyRound,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  XCircle,
  Youtube
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import { formatCount, formatRelativeDate } from "../lib/format.ts";
import type {
  AppSettings,
  Language,
  ProjectSummary,
  YouTubeChannel,
  YouTubeHubState
} from "../lib/types.ts";

interface ChannelHubViewProps {
  dict: Dictionary;
  language: Language;
  settings: AppSettings | null;
  hub: YouTubeHubState | null;
  projects: ProjectSummary[];
  busyAction: string | null;
  onEnterChannel: (channelId: string | null) => void;
  onCheckChannel: (channelId: string) => void;
  onDeleteChannel: (channelId: string) => void;
  onOpenLocalChannelModal: () => void;
  onConnectYouTube: () => void;
  onOpenOAuthModal: () => void;
  onChangeWorkspace: () => void;
}

export function ChannelHubView({
  dict,
  language,
  settings,
  hub,
  projects,
  busyAction,
  onEnterChannel,
  onCheckChannel,
  onDeleteChannel,
  onOpenLocalChannelModal,
  onConnectYouTube,
  onOpenOAuthModal,
  onChangeWorkspace
}: ChannelHubViewProps) {
  const channels = hub?.channels ?? [];
  const unassignedCount = projects.filter((p) => !p.channelId).length;

  const statusMeta = (status: YouTubeChannel["status"], isLocal?: boolean) => {
    if (isLocal && status === "disconnected") {
      return {
        label: dict.status.localWorkspace,
        dot: "bg-amber-500",
        cls: "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400"
      };
    }
    switch (status) {
      case "connected":
        return {
          label: dict.status.connected,
          dot: "bg-emerald-500",
          cls: "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
        };
      case "expired":
        return {
          label: dict.status.expired,
          dot: "bg-amber-500",
          cls: "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400"
        };
      case "missing_permissions":
        return {
          label: dict.status.missing_permissions,
          dot: "bg-amber-500",
          cls: "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400"
        };
      default:
        return {
          label: dict.status.disconnected,
          dot: "bg-[var(--text-muted)]",
          cls: "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-muted)]"
        };
    }
  };

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 py-7 sm:px-6 md:px-8">
        {/* Hero Header */}
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-[28px] font-semibold tracking-tight text-[var(--text-primary)]">
                {dict.hub.title}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                  hub?.clientConfigured
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    hub?.clientConfigured ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {hub?.clientConfigured ? dict.hub.clientConfigured : dict.hub.clientMissing}
              </span>
            </div>
            <p className="mt-1 text-[13.5px] text-[var(--text-secondary)]">
              {dict.hub.subtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenOAuthModal}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {dict.hub.oauthSetup}
            </button>
            <button
              type="button"
              disabled={busyAction === "connect"}
              onClick={onConnectYouTube}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-[12.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-60"
            >
              <Link2 className="h-3.5 w-3.5" />
              {dict.hub.connectYouTube}
            </button>
            <button
              type="button"
              onClick={onOpenLocalChannelModal}
              className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
            >
              <Plus className="h-4 w-4" />
              {dict.hub.createLocalChannel}
            </button>
          </div>
        </section>

        {/* First-Run 3-Step Onboarding Hero */}
        {channels.length === 0 && unassignedCount === 0 ? (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.24 }}
            className="studio-island relative overflow-hidden p-6 sm:p-8"
          >
            <div className="pointer-events-none absolute -right-16 -top-16 h-60 w-60 rounded-full bg-[var(--accent)]/8 blur-3xl" />

            <div className="relative max-w-2xl">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--accent)]/35 bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                <Sparkles className="h-3 w-3" />
                {dict.hub.onboardingBadge}
              </span>
              <h2 className="mt-3 text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
                {dict.hub.onboardingTitle}
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                {dict.hub.onboardingDesc}
              </p>
            </div>

            <div className="relative mt-6 grid gap-3 md:grid-cols-3">
              {[
                {
                  icon: FolderOpen,
                  title: dict.hub.onboardingStep1Title,
                  desc: dict.hub.onboardingStep1Desc
                },
                {
                  icon: Link2,
                  title: dict.hub.onboardingStep2Title,
                  desc: dict.hub.onboardingStep2Desc
                },
                {
                  icon: Sparkles,
                  title: dict.hub.onboardingStep3Title,
                  desc: dict.hub.onboardingStep3Desc
                }
              ].map((stepItem, i) => {
                const StepIcon = stepItem.icon;
                return (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-4"
                  >
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                      <StepIcon className="h-4.5 w-4.5" />
                    </div>
                    <h3 className="mt-3 text-[13.5px] font-semibold text-[var(--text-primary)]">
                      {stepItem.title}
                    </h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-[var(--text-secondary)]">
                      {stepItem.desc}
                    </p>
                  </div>
                );
              })}
            </div>

            <div className="relative mt-6 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenOAuthModal}
                className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-[13px] font-semibold"
              >
                <KeyRound className="h-4 w-4" />
                {dict.hub.onboardingOAuthBtn}
              </button>
              <button
                type="button"
                onClick={onOpenLocalChannelModal}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] px-4 py-2.5 text-[13px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <Plus className="h-4 w-4" />
                {dict.hub.onboardingLocalBtn}
              </button>
              <button
                type="button"
                onClick={onChangeWorkspace}
                className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2.5 text-[13px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <FolderOpen className="h-4 w-4" />
                {dict.hub.onboardingFolderBtn}
              </button>
            </div>
          </motion.section>
        ) : (
        /* 3-Column Tactile Island Channel Cards */
        <section className="channels-grid">
          {channels.map((ch, idx) => {
            const isLocal = Boolean(ch.isLocal || ch.id.startsWith("local:"));
            const meta = statusMeta(ch.status, isLocal);
            const draftCount = projects.filter((p) => p.channelId === ch.id).length;
            const initials = ch.title
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() ?? "")
              .join("");

            return (
              <motion.article
                key={ch.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.2) }}
                className="studio-island group relative flex flex-col justify-between p-5 transition-all hover:border-[var(--border-strong)]"
              >
                <div>
                  {/* Top-Right Status Pill + Subtle Unlink */}
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.cls}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                      {meta.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDeleteChannel(ch.id)}
                      className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] opacity-0 transition-all hover:bg-red-500/10 hover:text-red-500 group-hover:opacity-100"
                      title={dict.hub.deleteChannel}
                      aria-label={dict.hub.deleteChannel}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Avatar + Title + Handle */}
                  <div className="flex items-center gap-3.5">
                    {ch.avatarUrl ? (
                      <img
                        src={ch.avatarUrl}
                        alt={ch.title}
                        className="h-12 w-12 shrink-0 rounded-full border border-[var(--border-strong)] object-cover shadow-md"
                      />
                    ) : (
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[15px] font-bold text-[var(--accent)]">
                        {initials || "YT"}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                        {ch.title}
                      </h2>
                      {ch.handle && (
                        <p className="truncate text-[12.5px] text-[var(--text-muted)]">{ch.handle}</p>
                      )}
                    </div>
                  </div>

                  {/* Compact Inline Metrics */}
                  <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] font-medium tabular-nums text-[var(--text-secondary)]">
                    {!isLocal ? (
                      <>
                        <span>
                          <strong className="font-semibold text-[var(--text-primary)]">
                            {formatCount(ch.subscriberCount, language)}
                          </strong>{" "}
                          {dict.hub.subscribers}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                        <span>
                          <strong className="font-semibold text-[var(--text-primary)]">
                            {formatCount(ch.videoCount, language)}
                          </strong>{" "}
                          {dict.hub.videos}
                        </span>
                        <span className="text-[var(--text-muted)]">·</span>
                      </>
                    ) : null}
                    <span>
                      <strong className="font-semibold text-[var(--text-primary)]">
                        {draftCount}
                      </strong>{" "}
                      {dict.hub.draftsCount}
                    </span>
                  </div>

                  {/* 4 Crisp Permission Chips */}
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {(
                      [
                        ["read", ch.permissions.read],
                        ["analytics", ch.permissions.analytics],
                        ["upload", ch.permissions.upload],
                        ["thumbnails", ch.permissions.thumbnails]
                      ] as const
                    ).map(([key, granted]) => (
                      <span
                        key={key}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                          granted
                            ? "border-emerald-500/25 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 text-[var(--text-muted)]"
                        }`}
                      >
                        {granted ? (
                          <CheckCircle2 className="h-2.5 w-2.5" />
                        ) : (
                          <XCircle className="h-2.5 w-2.5 opacity-60" />
                        )}
                        {dict.permissions[key]}
                      </span>
                    ))}
                  </div>

                  {ch.lastCheckedAt && (
                    <div className="mt-2.5 flex items-center gap-1.5 text-[10.5px] text-[var(--text-muted)]">
                      {ch.status === "expired" && (
                        <AlertTriangle className="h-3 w-3 text-amber-500" />
                      )}
                      <span>
                        {dict.hub.lastChecked}: {formatRelativeDate(ch.lastCheckedAt, language)}
                      </span>
                    </div>
                  )}

                  {!isLocal &&
                    (ch.status === "expired" || ch.status === "missing_permissions") && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11.5px] leading-snug text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>
                          {ch.status === "expired"
                            ? dict.hub.expiredHint
                            : dict.hub.missingPermissionsHint}
                        </span>
                      </div>
                    )}
                </div>

                {/* Bottom Actions */}
                <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3.5">
                  <button
                    type="button"
                    disabled={busyAction === "check"}
                    onClick={() => onCheckChannel(ch.id)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${busyAction === "check" ? "animate-spin" : ""}`} />
                    {dict.hub.checkConnection}
                  </button>

                  {!isLocal &&
                    (ch.status === "expired" ||
                      ch.status === "missing_permissions" ||
                      ch.status === "disconnected") && (
                      <button
                        type="button"
                        disabled={busyAction === "connect" || busyAction === "check"}
                        onClick={onConnectYouTube}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-[12px] font-semibold text-amber-700 transition-colors hover:bg-amber-500/20 disabled:opacity-60 dark:text-amber-300"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        {dict.hub.reconnectButton}
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() => onEnterChannel(ch.id)}
                    className="btn-crimson flex min-w-[120px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                  >
                    {dict.hub.enterStudio}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </motion.article>
            );
          })}

          {/* General / Unassigned Drafts Quick Entry Island */}
          {(channels.length === 0 || unassignedCount > 0) && (
            <motion.article
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, delay: 0.08 }}
              className="studio-island flex flex-col justify-between border-dashed p-5"
            >
              <div>
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[var(--accent)]/25 bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Youtube className="h-5.5 w-5.5" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="truncate text-[16px] font-semibold text-[var(--text-primary)]">
                      {channels.length === 0 ? dict.hub.emptyTitle : dict.hub.generalDrafts}
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-secondary)]">
                      {channels.length === 0 ? dict.hub.emptyDesc : dict.hub.generalDraftsDesc}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3.5">
                <span className="text-[12.5px] font-medium tabular-nums text-[var(--text-muted)]">
                  {unassignedCount} {dict.hub.draftsCount}
                </span>
                <button
                  type="button"
                  onClick={() => onEnterChannel(null)}
                  className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
                >
                  {dict.hub.enterStudio}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </motion.article>
          )}
        </section>
        )}

        {/* Bottom Floating Workspace Folder Glass Bar */}
        <section className="studio-island flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-elevated)] text-[var(--accent)]">
              <FolderOpen className="h-4 w-4" />
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {dict.hub.workspaceLabel}
              </span>
              <span className="text-[var(--text-muted)]">·</span>
              <span className="truncate font-mono text-[12px] text-[var(--text-secondary)]">
                {settings?.workspaceRoot ?? "—"}
              </span>
              <span className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)]">
                {settings?.importMode === "move" ? dict.importMode.move : dict.importMode.copy}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onChangeWorkspace}
            className="shrink-0 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-1.5 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            {dict.hub.changeFolder}
          </button>
        </section>
      </div>
    </div>
  );
}
