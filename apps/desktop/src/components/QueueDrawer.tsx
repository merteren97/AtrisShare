import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  Ban,
  CheckCircle2,
  Clock,
  Layers,
  Loader2,
  Lock,
  RotateCcw,
  X,
  XCircle
} from "lucide-react";
import type { Dictionary } from "../i18n.ts";
import { formatRelativeDate } from "../lib/format.ts";
import type { JobItem, Language, QueueState } from "../lib/types.ts";

interface QueueDrawerProps {
  dict: Dictionary;
  language: Language;
  open: boolean;
  queue: QueueState;
  updatingLimit: boolean;
  onClose: () => void;
  onChangeHeavyLimit: (maxHeavy: number) => void;
  onCancelJob: (jobId: string) => void;
  onRetryJob: (jobId: string) => void;
}

function jobTypeLabel(dict: Dictionary, type: string): string {
  if (type === "ai_generate" || type === "ai-generate") return dict.queue.types.ai_generate;
  if (type === "render") return dict.queue.types.render;
  if (type === "publish") return dict.queue.types.publish;
  if (type === "channel_check" || type === "channel-check") return dict.queue.types.channel_check;
  if (type === "channel_sync" || type === "channel-sync") return dict.queue.types.channel_sync;
  if (type === "revise") return dict.queue.types.revise;
  if (type === "package_ai") return dict.queue.types.package_ai;
  if (type === "tool_install") return dict.queue.types.tool_install;
  if (type === "analyze") return dict.studio.step2.analyzeVideoBtn;
  return type;
}

export function QueueDrawer({
  dict,
  language,
  open,
  queue,
  updatingLimit,
  onClose,
  onChangeHeavyLimit,
  onCancelJob,
  onRetryJob
}: QueueDrawerProps) {
  const renderJobCard = (job: JobItem, section: "running" | "queued" | "recent") => {
    const progress = Math.max(0, Math.min(100, Math.round(job.progress || 0)));
    const isHeavy = job.resourceClass !== "light";

    return (
      <div
        key={job.id}
        className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              {section === "running" ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
              ) : section === "queued" ? (
                <Clock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : job.status === "completed" ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-red-500" />
              )}
              <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {jobTypeLabel(dict, job.type)}
              </span>
              <span
                className={`rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${
                  isHeavy
                    ? "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                }`}
              >
                {isHeavy ? dict.queue.heavyBadge : dict.queue.lightBadge}
              </span>
            </div>
            {job.projectTitle && (
              <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-secondary)]">
                {job.projectTitle}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(section === "running" || section === "queued") && (
              <button
                type="button"
                onClick={() => onCancelJob(job.id)}
                className="flex h-6 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-secondary)] transition-colors hover:border-red-500/40 hover:text-red-500"
                title={dict.queue.cancel}
              >
                <Ban className="h-3 w-3" />
                {dict.queue.cancel}
              </button>
            )}
            {section === "recent" && (job.status === "failed" || job.status === "cancelled") && (
              <button
                type="button"
                onClick={() => onRetryJob(job.id)}
                className="flex h-6 items-center gap-1 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                title={dict.queue.retry}
              >
                <RotateCcw className="h-3 w-3" />
                {dict.queue.retry}
              </button>
            )}
          </div>
        </div>

        {/* Queue reason pill */}
        {section === "queued" && job.queueReason && (
          <div className="mt-2">
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-medium text-amber-600 dark:text-amber-400">
              {job.queueReason === "project_conflict" ? (
                <Lock className="h-2.5 w-2.5" />
              ) : (
                <Layers className="h-2.5 w-2.5" />
              )}
              {job.queueReason === "project_conflict"
                ? dict.queue.reasonConflict
                : dict.queue.reasonResource}
            </span>
          </div>
        )}

        {/* Progress bar for running */}
        {section === "running" && (
          <div className="mt-2.5">
            <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span className="truncate">{job.stage || job.message || dict.status.running}</span>
              <span className="ml-2 shrink-0 font-mono tabular-nums text-[var(--text-primary)]">
                {progress}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                style={{ width: `${Math.max(4, progress)}%` }}
              />
            </div>
          </div>
        )}

        {/* Recent metadata */}
        {section === "recent" && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="truncate">
              {job.error || job.message || dict.status[job.status] || job.status}
            </span>
            <span className="shrink-0 tabular-nums">
              {formatRelativeDate(job.updatedAt, language)}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="queue-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[1px]"
          />
          <motion.aside
            key="queue-panel"
            initial={{ x: "106%", opacity: 0.6 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: "106%", opacity: 0.6 }}
            transition={{ type: "spring", stiffness: 360, damping: 34 }}
            className="studio-island fixed bottom-3 right-3 top-3 z-50 flex w-[min(94vw,412px)] flex-col overflow-hidden backdrop-blur-xl"
          >
            {/* Header */}
            <div className="flex h-[56px] shrink-0 items-center justify-between border-b border-[var(--border-subtle)] px-4">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                  <Activity className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    {dict.queue.title}
                  </h2>
                  <p className="truncate text-[11px] text-[var(--text-muted)]">
                    {dict.queue.subtitle}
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

            {/* Parallel Heavy Limit Selector */}
            <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[var(--text-primary)]">
                    {dict.queue.heavyLimitLabel}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {dict.queue.heavyLimitHint}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-0.5">
                  {[1, 2, 3, 4].map((val) => {
                    const active = queue.limits.maxHeavy === val;
                    return (
                      <button
                        key={val}
                        type="button"
                        disabled={updatingLimit}
                        onClick={() => onChangeHeavyLimit(val)}
                        className={`h-7 w-7 rounded-md text-[12px] font-semibold tabular-nums transition-all ${
                          active
                            ? "btn-crimson text-white"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {val}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Running */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {dict.queue.runningTitle}
                  </h3>
                  <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--accent)]">
                    {queue.running.length}
                  </span>
                </div>
                {queue.running.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-3 text-[12px] text-[var(--text-muted)]">
                    {dict.queue.emptyRunning}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {queue.running.map((job) => renderJobCard(job, "running"))}
                  </div>
                )}
              </section>

              {/* Queued */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {dict.queue.queuedTitle}
                  </h3>
                  <span className="rounded-full bg-[var(--bg-elevated)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--text-secondary)]">
                    {queue.queued.length}
                  </span>
                </div>
                {queue.queued.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-3 text-[12px] text-[var(--text-muted)]">
                    {dict.queue.emptyQueued}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {queue.queued.map((job) => renderJobCard(job, "queued"))}
                  </div>
                )}
              </section>

              {/* Recent */}
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-[11.5px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {dict.queue.recentTitle}
                  </h3>
                  <span className="text-[11px] tabular-nums text-[var(--text-muted)]">
                    {queue.recent.length}
                  </span>
                </div>
                {queue.recent.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border-subtle)] px-3 py-3 text-[12px] text-[var(--text-muted)]">
                    {dict.queue.emptyRecent}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {queue.recent.map((job) => renderJobCard(job, "recent"))}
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
