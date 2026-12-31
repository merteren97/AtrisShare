import { useState, type DragEvent } from "react";
import { LayoutGroup, motion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Clapperboard,
  Film,
  FolderKanban,
  Layers,
  Plus,
  Trash2,
  UploadCloud
} from "lucide-react";
import { BlueprintsView } from "../components/BlueprintsView.tsx";
import { ChannelAnalyticsView } from "../components/ChannelAnalyticsView.tsx";
import type { Dictionary } from "../i18n.ts";
import { getMediaThumbUrl } from "../lib/api.ts";
import { formatRelativeDate } from "../lib/format.ts";
import type {
  ChannelStrategyProfile,
  DraftFilter,
  Language,
  ProjectFormat,
  ProjectSummary,
  YouTubeChannel
} from "../lib/types.ts";

export type ChannelViewTab = "drafts" | "blueprints" | "analytics";

interface ChannelDraftsViewProps {
  dict: Dictionary;
  language: Language;
  filter: DraftFilter;
  projects: ProjectSummary[];
  activeChannel: YouTubeChannel | null;
  syncJobActive: boolean;
  busyAction: string | null;
  onQuickImportFiles: (files: File[]) => void;
  onQuickPickVideos: () => void;
  onCreateDraft: () => void;
  onOpenProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onSyncStarted: () => void;
  onStartShortWithStrategy: (strategy: ChannelStrategyProfile) => void;
  onNotify: (kind: "info" | "success" | "error", text: string) => void;
}

function formatBadge(dict: Dictionary, format: ProjectFormat): string {
  if (format === "shorts") return dict.format.shorts;
  if (format === "long") return dict.format.long;
  return dict.format.montage;
}

export function ChannelDraftsView({
  dict,
  language,
  filter,
  projects,
  activeChannel,
  syncJobActive,
  busyAction,
  onQuickImportFiles,
  onQuickPickVideos,
  onCreateDraft,
  onOpenProject,
  onDeleteProject,
  onSyncStarted,
  onStartShortWithStrategy,
  onNotify
}: ChannelDraftsViewProps) {
  const [dragging, setDragging] = useState(false);
  const [tab, setTab] = useState<ChannelViewTab>("drafts");

  const visibleProjects = projects.filter((p) => {
    if (filter === "ready") return p.exportCount > 0;
    if (filter === "drafts") return p.exportCount === 0;
    return true;
  });

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!dragging) setDragging(true);
  };

  const handleDrop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files).filter(
      (f) => f.type.startsWith("video/") || /\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(f.name)
    );
    if (files.length > 0) onQuickImportFiles(files);
  };

  return (
    <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
      {/* Header Segmented Switcher: Taslaklar | Blueprints | Kanal & Analitik */}
      <div className="shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/40 px-4 py-2.5 sm:px-6 md:px-8">
        <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-3">
          <LayoutGroup id="channel-workspace-tabs">
            <div className="flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
              {(
                [
                  ["drafts", dict.drafts.tabs.drafts, FolderKanban],
                  ["blueprints", dict.drafts.tabs.blueprints, Layers],
                  ["analytics", dict.drafts.tabs.analytics, BarChart3]
                ] as const
              ).map(([id, label, Icon]) => {
                const active = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTab(id)}
                    className={`relative flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                      active ? "text-white" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="channel-view-tab-pill"
                        style={{ borderRadius: 9999 }}
                        className="btn-crimson absolute inset-0"
                        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      />
                    )}
                    <Icon className="relative z-10 h-3.5 w-3.5" />
                    <span className="relative z-10">{label}</span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>

          {activeChannel && (
            <span className="hidden truncate text-[12px] font-medium text-[var(--text-muted)] sm:inline">
              {activeChannel.title}
              {activeChannel.handle ? ` · ${activeChannel.handle}` : ""}
            </span>
          )}
        </div>
      </div>

      {tab === "blueprints" ? (
        <BlueprintsView
          dict={dict}
          channel={activeChannel}
          onNotify={onNotify}
        />
      ) : tab === "analytics" ? (
        <ChannelAnalyticsView
          dict={dict}
          language={language}
          channel={activeChannel}
          syncJobActive={syncJobActive}
          onSyncStarted={onSyncStarted}
          onStartShortWithStrategy={onStartShortWithStrategy}
          onNotify={onNotify}
        />
      ) : (
      <div className="flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 py-5 sm:px-6 md:px-8">
        {/* Floating Dashed-Border Dropzone Island */}
        <section
          onDragOver={handleDragOver}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`studio-island flex flex-wrap items-center justify-between gap-4 border-dashed px-5 py-4 transition-all ${
            dragging
              ? "border-[var(--accent)] bg-[var(--accent-soft)]"
              : "hover:border-[var(--accent)]/55"
          }`}
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--accent)]/35 bg-[var(--accent-soft)] text-[var(--accent)] shadow-[0_0_20px_-6px_rgba(244,63,94,0.5)]">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                {dict.drafts.dropzoneTitle}
              </h2>
              <p className="truncate text-[12px] text-[var(--text-muted)]">
                {dict.drafts.dropzoneHint} · {dict.drafts.dropzoneSubtitle}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyAction === "create" || busyAction === "upload"}
              onClick={onQuickPickVideos}
              className="flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[12px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-60"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              {dict.drafts.pickVideos}
            </button>
            <button
              type="button"
              disabled={busyAction === "create"}
              onClick={onCreateDraft}
              className="btn-crimson flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12.5px] font-semibold"
            >
              <Plus className="h-4 w-4" />
              {dict.drafts.newDraft}
            </button>
          </div>
        </section>

        {/* 3-Column Poster Draft Cards Grid */}
        {visibleProjects.length === 0 ? (
          <div className="studio-island flex flex-col items-center justify-center px-6 py-16 text-center">
            <Film className="h-9 w-9 text-[var(--text-muted)]/70" />
            <h3 className="mt-3 text-[15.5px] font-semibold text-[var(--text-primary)]">
              {dict.drafts.emptyTitle}
            </h3>
            <p className="mt-1 max-w-md text-[12.5px] text-[var(--text-secondary)]">
              {dict.drafts.emptyDesc}
            </p>
          </div>
        ) : (
          <section className="drafts-grid">
            {visibleProjects.map((proj, idx) => {
              const isReady = proj.exportCount > 0;
              const thumbUrl =
                proj.coverHasThumbnail && proj.coverMediaId
                  ? getMediaThumbUrl(proj.id, proj.coverMediaId)
                  : "";

              return (
                <motion.article
                  key={proj.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.18) }}
                  onClick={() => onOpenProject(proj.id)}
                  className="studio-island group flex cursor-pointer flex-col overflow-hidden transition-all hover:border-[var(--border-strong)]"
                >
                  {/* 16:9 Poster Header */}
                  <div className="poster-fallback relative aspect-video w-full overflow-hidden border-b border-[var(--border-subtle)]">
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={proj.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center">
                        <Clapperboard className="h-9 w-9 text-white/25" />
                      </div>
                    )}

                    {/* Top-Left Format Badge */}
                    <span className="absolute left-2.5 top-2.5 rounded-md border border-white/15 bg-black/65 px-2 py-0.5 text-[10.5px] font-semibold text-white backdrop-blur-md">
                      {formatBadge(dict, proj.format)}
                    </span>

                    {/* Top-Right Delete Button on Hover */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteProject(proj.id);
                      }}
                      className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-black/65 text-white/75 opacity-0 backdrop-blur-md transition-all hover:bg-red-500/80 hover:text-white group-hover:opacity-100"
                      title={dict.drafts.deleteDraft}
                      aria-label={dict.drafts.deleteDraft}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>

                    {/* Bottom-Right Clip Count / Duration Pill */}
                    <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/75 px-2 py-0.5 font-mono text-[10.5px] font-medium tabular-nums text-white backdrop-blur-md">
                      {proj.mediaCount} {dict.drafts.clips}
                    </span>
                  </div>

                  {/* Card Body */}
                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <h3 className="truncate text-[14.5px] font-semibold text-[var(--text-primary)]">
                        {proj.title}
                      </h3>
                      <p className="mt-1 text-[11.5px] tabular-nums text-[var(--text-muted)]">
                        {proj.mediaCount} {dict.drafts.clips} · {proj.segmentCount}{" "}
                        {dict.drafts.segments}
                        {proj.exportCount > 0 ? ` · ${proj.exportCount} ${dict.drafts.exports}` : ""} ·{" "}
                        {formatRelativeDate(proj.updatedAt, language)}
                      </p>
                    </div>

                    <div className="mt-3.5 flex items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)]">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${
                          isReady
                            ? "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                            : "border-amber-500/30 bg-amber-500/12 text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {isReady && <CheckCircle2 className="h-2.5 w-2.5" />}
                        {isReady ? dict.status.ready : dict.status.draft}
                      </span>

                      <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent)]">
                        {dict.drafts.openStudio}
                        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </section>
        )}
      </div>
      </div>
      )}
    </div>
  );
}
