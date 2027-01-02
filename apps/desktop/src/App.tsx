import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, MotionConfig, motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Columns3,
  Info,
  LayoutGrid,
  Loader2,
  RefreshCw,
  SlidersHorizontal
} from "lucide-react";
import { Topbar } from "./components/Topbar.tsx";
import { CommandPalette } from "./components/CommandPalette.tsx";
import { DropOverlay } from "./components/DropOverlay.tsx";
import { ImportProgressCard } from "./components/ImportProgressCard.tsx";
import { QueueDrawer } from "./components/QueueDrawer.tsx";
import { SettingsDrawer } from "./components/SettingsDrawer.tsx";
import { OAuthSetupModal } from "./components/OAuthSetupModal.tsx";
import { LocalChannelModal } from "./components/LocalChannelModal.tsx";
import { ChannelHubView } from "./views/ChannelHubView.tsx";
import { ChannelDraftsView } from "./views/ChannelDraftsView.tsx";
import { StudioView } from "./views/StudioView.tsx";
import { dictionaries } from "./i18n.ts";
import {
  activateRevision,
  bootstrapRuntime,
  cancelQueueJob,
  checkYouTubeChannel,
  connectYouTubeChannel,
  createLocalYouTubeChannel,
  createProject,
  createRevision,
  deleteExport,
  deleteMedia,
  deleteProject,
  deleteRevision,
  disconnectYouTubeChannel,
  generateAiEdit,
  generatePackagePart,
  getAiProviders,
  getAppVersion,
  getProject,
  getProjectJobs,
  getQueue,
  getSettings,
  getYouTubeHub,
  importMediaPaths,
  installMediaTool,
  installNativeUpdate,
  isTauri,
  listProjects,
  listenUpdateProgress,
  openExternalUrl,
  pickVideoFilesBrowser,
  pickVideoFilesNative,
  pickWorkspaceFolder,
  prepareNativeUpdate,
  publishProjectExports,
  renderProjectExport,
  retryQueueJob,
  saveYouTubeClientJson,
  selectYouTubeChannel,
  updateChannelDefaults,
  updateProject,
  updateQueueLimits,
  updateSettings,
  uploadMediaFile
} from "./lib/api.ts";
import type {
  AiProviderId,
  AiProvidersResponse,
  AppSettings,
  AppStage,
  AspectRatio,
  ChannelStrategyProfile,
  ChannelUploadDefaults,
  DraftFilter,
  ImportProgressState,
  JobItem,
  Language,
  PaceMode,
  PackageAiTarget,
  ProjectDetail,
  ProjectFormat,
  ProjectSummary,
  QueueState,
  RevisionPreset,
  RevisionTargetType,
  StudioLayoutMode,
  StudioStep,
  ThemeMode,
  ToastMessage,
  UpdateProjectPatch,
  UpdateStatus,
  WhisperModelId,
  YouTubeHubState
} from "./lib/types.ts";

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "system") {
    return typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light";
  }
  return mode;
}

const VIDEO_EXT_RE = /\.(mp4|mov|mkv|webm|avi|m4v)$/i;

const EMPTY_QUEUE: QueueState = {
  limits: { maxHeavy: 1, maxLight: 4 },
  running: [],
  queued: [],
  recent: []
};

export function App() {
  const [bootState, setBootState] = useState<"loading" | "ready" | "error">("loading");
  const [bootError, setBootError] = useState<string | null>(null);

  const [stage, setStage] = useState<AppStage>("hub");
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [draftFilter, setDraftFilter] = useState<DraftFilter>("all");
  const [studioStep, setStudioStep] = useState<StudioStep>(2);
  const [layoutMode, setLayoutMode] = useState<StudioLayoutMode>("balanced");

  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [aiProviders, setAiProviders] = useState<AiProvidersResponse | null>(null);
  const [aiProvidersLoading, setAiProvidersLoading] = useState(false);
  const [themeMode, setThemeMode] = useState<ThemeMode>("dark");
  const [language, setLanguage] = useState<Language>("tr");

  const [hub, setHub] = useState<YouTubeHubState | null>(null);
  const [oauthModalOpen, setOauthModalOpen] = useState(false);
  const [localChannelModalOpen, setLocalChannelModalOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [settingsDrawerOpen, setSettingsDrawerOpen] = useState(false);
  const [settingsHighlightUpdates, setSettingsHighlightUpdates] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);

  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({
    state: "idle",
    currentVersion: "1.0.0",
    nextVersion: null,
    downloaded: 0,
    total: null,
    error: null
  });
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [updatePopoverOpen, setUpdatePopoverOpen] = useState(false);
  const [updatePopoverIsPreview, setUpdatePopoverIsPreview] = useState(false);

  const [allProjects, setAllProjects] = useState<ProjectSummary[]>([]);
  const [channelProjects, setChannelProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectDetail | null>(null);
  const [projectJobs, setProjectJobs] = useState<JobItem[]>([]);
  const [titleDraft, setTitleDraft] = useState("");

  const [queue, setQueue] = useState<QueueState>(EMPTY_QUEUE);
  const [updatingLimit, setUpdatingLimit] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [dragOverlayActive, setDragOverlayActive] = useState(false);
  const [importState, setImportState] = useState<ImportProgressState | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const toastSeq = useRef(0);
  const startupUpdateCheckedRef = useRef(false);
  const [pendingInstall, setPendingInstall] = useState<string | null>(null);
  const [checkingTools, setCheckingTools] = useState(false);
  const dragCounterRef = useRef(0);
  const importClearTimerRef = useRef<number | null>(null);
  const oauthCleanupRef = useRef<(() => void) | null>(null);
  const stageRef = useRef<AppStage>(stage);
  const activeProjectRef = useRef<ProjectDetail | null>(activeProject);
  const selectedChannelIdRef = useRef<string | null>(selectedChannelId);
  const settingsRef = useRef<AppSettings | null>(settings);

  const dict = dictionaries[language];
  const resolvedTheme = useMemo(() => resolveTheme(themeMode), [themeMode]);

  const notify = useCallback((kind: ToastMessage["kind"], text: string) => {
    const id = ++toastSeq.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", resolvedTheme === "dark");
    root.setAttribute("data-theme", resolvedTheme);
    root.setAttribute("lang", language);
  }, [resolvedTheme, language]);

  useEffect(() => {
    setTitleDraft(activeProject?.title ?? "");
  }, [activeProject?.id, activeProject?.title]);

  useEffect(() => {
    stageRef.current = stage;
    activeProjectRef.current = activeProject;
    selectedChannelIdRef.current = selectedChannelId;
    settingsRef.current = settings;
  }, [stage, activeProject, selectedChannelId, settings]);

  useEffect(() => {
    return () => {
      if (importClearTimerRef.current !== null) {
        window.clearTimeout(importClearTimerRef.current);
      }
      if (oauthCleanupRef.current) {
        oauthCleanupRef.current();
        oauthCleanupRef.current = null;
      }
    };
  }, []);

  const showImportProgress = useCallback(
    (next: ImportProgressState | null) => {
      if (importClearTimerRef.current !== null) {
        window.clearTimeout(importClearTimerRef.current);
        importClearTimerRef.current = null;
      }
      setImportState(next);
      if (next && next.stage === "done") {
        importClearTimerRef.current = window.setTimeout(() => {
          setImportState(null);
          importClearTimerRef.current = null;
        }, 1400);
      }
    },
    []
  );

  // Global Ctrl+K / Cmd+K Command Palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const refreshQueue = useCallback(async () => {
    try {
      const next = await getQueue();
      setQueue(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  const refreshProjects = useCallback(async (channelId?: string | null) => {
    const all = await listProjects();
    setAllProjects(all);
    const target = channelId !== undefined ? channelId : selectedChannelId;
    if (target) {
      try {
        const filtered = await listProjects(target);
        setChannelProjects(filtered);
      } catch {
        setChannelProjects(all.filter((p) => p.channelId === target));
      }
    } else {
      setChannelProjects(all.filter((p) => !p.channelId));
    }
  }, [selectedChannelId]);

  const refreshHub = useCallback(async () => {
    const data = await getYouTubeHub();
    setHub(data);
    return data;
  }, []);

  const refreshAiProviders = useCallback(async (refresh = false) => {
    setAiProvidersLoading(true);
    try {
      const data = await getAiProviders(refresh ? { refresh: true } : undefined);
      setAiProviders(data);
      return data;
    } catch {
      return null;
    } finally {
      setAiProvidersLoading(false);
    }
  }, []);

  const loadAll = useCallback(async () => {
    setBootState("loading");
    setBootError(null);
    try {
      await bootstrapRuntime();
      const [loadedSettings, loadedHub, loadedProjects] = await Promise.all([
        getSettings(),
        getYouTubeHub(),
        listProjects()
      ]);
      setSettings(loadedSettings);
      setThemeMode(loadedSettings.theme || "dark");
      setLanguage(loadedSettings.language === "en" ? "en" : "tr");
      setHub(loadedHub);
      setAllProjects(loadedProjects);
      setChannelProjects(loadedProjects);
      void refreshQueue();
      void refreshAiProviders();
      setBootState("ready");
    } catch (err) {
      setBootError(err instanceof Error ? err.message : dict.errors.bootstrapFailed);
      setBootState("error");
    }
  }, [dict.errors.bootstrapFailed, refreshAiProviders, refreshQueue]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCheckUpdates = useCallback(
    async (silent = false) => {
      setUpdateStatus((prev) => {
        if (prev.state === "downloading" || prev.state === "checking") return prev;
        if (prev.state === "ready" && silent) return prev;
        return {
          ...prev,
          state: silent ? prev.state : "checking",
          downloaded: 0,
          total: null,
          error: null
        };
      });
      const result = await prepareNativeUpdate();
      setUpdateStatus((prev) => {
        switch (result.status) {
          case "ready":
            return {
              ...prev,
              state: "ready",
              nextVersion: result.version,
              error: null
            };
          case "up_to_date":
            return {
              ...prev,
              state: "up_to_date",
              nextVersion: null,
              downloaded: 0,
              total: null,
              error: null
            };
          case "development":
            return {
              ...prev,
              state: "development",
              nextVersion: null,
              error: null
            };
          case "package_manager":
            return {
              ...prev,
              state: "package_manager",
              nextVersion: null,
              error: null
            };
          case "busy":
            return silent
              ? prev
              : {
                  ...prev,
                  state: prev.state === "checking" ? "idle" : prev.state,
                  error: "update_busy"
                };
          case "error":
            return {
              ...prev,
              state: "error",
              error: result.error
            };
        }
      });
      if (!silent) {
        if (result.status === "ready") {
          notify("success", `v${result.version} ${dict.settings.updateStatusReady}`);
        } else if (result.status === "up_to_date") {
          notify("info", dict.settings.updateStatusUpToDate);
        } else if (result.status === "busy") {
          notify("info", dict.settings.updateErrorBusy);
        } else if (result.status === "error") {
          notify(
            "error",
            result.error === "update_download_failed"
              ? dict.settings.updateErrorDownload
              : dict.settings.updateErrorGeneric
          );
        }
      }
    },
    [
      dict.settings.updateErrorBusy,
      dict.settings.updateErrorDownload,
      dict.settings.updateErrorGeneric,
      dict.settings.updateStatusReady,
      dict.settings.updateStatusUpToDate,
      notify
    ]
  );

  const handleInstallUpdate = useCallback(async () => {
    setInstallingUpdate(true);
    try {
      await installNativeUpdate();
    } catch (err) {
      const code =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "update_install_failed";
      setUpdateStatus((prev) => ({
        ...prev,
        state: "error",
        error: code
      }));
      notify(
        "error",
        code === "update_busy"
          ? dict.settings.updateErrorBusy
          : dict.settings.updateErrorInstall
      );
      setInstallingUpdate(false);
    }
  }, [dict.settings.updateErrorBusy, dict.settings.updateErrorInstall, notify]);

  // Load app version & subscribe to native update progress
  useEffect(() => {
    let active = true;
    const unlisten = listenUpdateProgress(({ downloaded, total }) => {
      if (!active) return;
      setUpdateStatus((prev) => ({
        ...prev,
        state: "downloading",
        downloaded,
        total,
        error: null
      }));
    });
    void getAppVersion().then((version) => {
      if (!active) return;
      setUpdateStatus((prev) => ({ ...prev, currentVersion: version }));
    });
    return () => {
      active = false;
      unlisten();
    };
  }, []);

  // Run startup update check in Tauri honoring user's updateMode setting
  useEffect(() => {
    if (bootState !== "ready" || !isTauri() || startupUpdateCheckedRef.current) return;
    startupUpdateCheckedRef.current = true;
    const mode = settings?.updateMode ?? "notify";
    if (mode === "manual") return;

    void (async () => {
      const result = await prepareNativeUpdate();
      setUpdateStatus((prev) => {
        switch (result.status) {
          case "ready":
            return {
              ...prev,
              state: "ready",
              nextVersion: result.version,
              error: null
            };
          case "up_to_date":
            return {
              ...prev,
              state: "up_to_date",
              nextVersion: null,
              downloaded: 0,
              total: null,
              error: null
            };
          case "development":
            return { ...prev, state: "development", nextVersion: null, error: null };
          case "package_manager":
            return { ...prev, state: "package_manager", nextVersion: null, error: null };
          case "busy":
            return prev;
          case "error":
            return { ...prev, state: "error", error: result.error };
        }
      });

      if (result.status === "ready") {
        if (mode === "auto") {
          notify("info", `v${result.version} ${dict.settings.updateInstalling}`);
          await handleInstallUpdate();
        } else {
          setUpdatePopoverIsPreview(false);
          setUpdatePopoverOpen(true);
        }
      }
    })();
  }, [bootState, settings?.updateMode, dict.settings.updateInstalling, handleInstallUpdate, notify]);

  // Poll global smart queue (faster while drawer is open or jobs active)
  const activeJobCount = queue.running.length + queue.queued.length;
  const toolInstallActive = useMemo(
    () =>
      queue.running.some((j) => j.type === "tool_install") ||
      queue.queued.some((j) => j.type === "tool_install"),
    [queue.running, queue.queued]
  );
  const channelSyncActive = useMemo(
    () =>
      queue.running.some((j) => j.type === "channel_sync") ||
      queue.queued.some((j) => j.type === "channel_sync"),
    [queue.running, queue.queued]
  );

  const refreshTools = useCallback(async () => {
    setCheckingTools(true);
    try {
      const { mediaTools } = await getSettings();
      setSettings(current => current && mediaTools ? { ...current, mediaTools } : current);
    } catch (error) {
      notify("error", error instanceof Error ? error.message : dict.errors.generic);
    } finally {
      setCheckingTools(false);
    }
  }, [dict.errors.generic, notify]);

  useEffect(() => {
    if (settingsDrawerOpen) void refreshTools();
  }, [settingsDrawerOpen, refreshTools]);

  // Cached installs can finish before the first running snapshot.
  useEffect(() => {
    const finished = queue.recent.find(job => job.id === pendingInstall);
    if (!finished) return;
    setPendingInstall(null);
    void refreshTools();
    if (finished.status === "completed") notify("success", dict.settings.toolInstallDone);
    else notify("error", finished.error || dict.status[finished.status]);
  }, [pendingInstall, queue.recent, refreshTools, notify, dict]);

  const handleInstallTool = useCallback(
    async (tool: "ffmpeg" | "whisper" | "all", whisperModel?: WhisperModelId) => {
      try {
        const { job } = await installMediaTool(tool, whisperModel);
        setPendingInstall(job.id);
        await refreshQueue();
        notify("info", dict.settings.toolInstallQueued);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : dict.errors.generic);
      }
    },
    [dict.errors.generic, dict.settings.toolInstallQueued, notify, refreshQueue]
  );

  useEffect(() => {
    if (bootState !== "ready") return;
    const intervalMs = queueDrawerOpen || activeJobCount > 0 ? 1200 : 4000;
    const timer = window.setInterval(async () => {
      const prevActive = activeJobCount;
      const next = await refreshQueue();
      if (activeProject) {
        try {
          const pj = await getProjectJobs(activeProject.id);
          setProjectJobs(pj);
        } catch {
          // ignore
        }
      }
      if (next && prevActive > 0 && next.running.length + next.queued.length < prevActive) {
        if (activeProject) {
          try {
            const updated = await getProject(activeProject.id);
            setActiveProject(updated);
          } catch {
            // ignore
          }
        }
        void refreshProjects();
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [bootState, queueDrawerOpen, activeJobCount, activeProject, refreshQueue, refreshProjects]);

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    if (patch.theme) setThemeMode(patch.theme);
    if (patch.language) setLanguage(patch.language);
    try {
      const updated = await updateSettings(patch);
      setSettings(updated);
      if (patch.aiProvider !== undefined || patch.aiModel !== undefined) {
        setAiProviders((prev) =>
          prev
            ? {
                ...prev,
                activeProvider: (updated.aiProvider as AiProviderId) || prev.activeProvider,
                activeModel: updated.aiModel ?? null
              }
            : prev
        );
        notify("success", dict.aiSelector.saved);
      } else {
        notify("success", dict.settings.saved);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleSelectAiProvider = (provider: AiProviderId, model: string | null) => {
    void handleUpdateSettings({ aiProvider: provider, aiModel: model });
  };

  const handleChangeWorkspace = async () => {
    try {
      const picked = await pickWorkspaceFolder(settings?.workspaceRoot);
      if (!picked) return;
      await handleUpdateSettings({ workspaceRoot: picked });
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleEnterChannel = async (channelId: string | null) => {
    setSelectedChannelId(channelId);
    setDraftFilter("all");
    if (channelId) {
      try {
        const updatedHub = await selectYouTubeChannel(channelId);
        setHub(updatedHub);
      } catch {
        // continue into drafts
      }
    }
    await refreshProjects(channelId);
    setStage("drafts");
  };

  const handleCreateLocalChannel = async (payload: { title: string; handle?: string }) => {
    const updatedHub = await createLocalYouTubeChannel(payload);
    setHub(updatedHub);
    notify("success", dict.hub.channelCreated);
  };

  const handleOpenProject = async (projectId: string) => {
    try {
      const [detail, pj] = await Promise.all([
        getProject(projectId),
        getProjectJobs(projectId)
      ]);
      setActiveProject(detail);
      setProjectJobs(pj);
      setStudioStep(detail.media.length > 0 ? 2 : 1);
      setStage("studio");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleCreateProject = async (title?: string) => {
    setBusyAction("create");
    try {
      const name =
        title ??
        `${language === "tr" ? "Video Taslağı" : "Video Draft"} ${allProjects.length + 1}`;
      const created = await createProject({
        title: name,
        format: "shorts",
        channelId: selectedChannelId
      });
      await refreshProjects(selectedChannelId);
      setActiveProject(created);
      setProjectJobs([]);
      setStudioStep(1);
      setStage("studio");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    if (!window.confirm(dict.drafts.confirmDeleteDraft)) return;
    try {
      await deleteProject(projectId);
      if (activeProject?.id === projectId) {
        setActiveProject(null);
        setProjectJobs([]);
        setStage("drafts");
      }
      await refreshProjects(selectedChannelId);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const importFilesIntoProject = useCallback(async (projectId: string, files: File[]) => {
    if (files.length === 0) return;
    setBusyAction("upload");
    showImportProgress({
      active: true,
      total: files.length,
      currentName: files[0]?.name ?? "",
      stage: "copying"
    });
    try {
      for (const file of files) {
        showImportProgress({
          active: true,
          total: files.length,
          currentName: file.name,
          stage: "copying"
        });
        await uploadMediaFile(projectId, file);
      }
      showImportProgress({
        active: true,
        total: files.length,
        currentName: files[files.length - 1]?.name ?? "",
        stage: "analyzing"
      });
      const [updated, pj] = await Promise.all([
        getProject(projectId),
        getProjectJobs(projectId)
      ]);
      setActiveProject(updated);
      setProjectJobs(pj);
      await refreshProjects(selectedChannelIdRef.current);
      showImportProgress({
        active: true,
        total: files.length,
        currentName: files[files.length - 1]?.name ?? "",
        stage: "done"
      });
    } catch (err) {
      showImportProgress(null);
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  }, [dict.errors.generic, notify, refreshProjects, showImportProgress]);

  const importNativePathsFlow = useCallback(async (nativePaths: string[], targetProjectId?: string | null) => {
    if (nativePaths.length === 0) return;
    const firstName = nativePaths[0]?.split(/[\\/]/).pop() || "Video";
    const baseName = firstName.replace(/\.[^.]+$/, "") || "Video";
    setBusyAction(targetProjectId ? "upload" : "create");
    showImportProgress({
      active: true,
      total: nativePaths.length,
      currentName: firstName,
      stage: "copying"
    });
    try {
      let projectId = targetProjectId ?? null;
      if (!projectId) {
        const created = await createProject({
          title: baseName,
          format: "shorts",
          channelId: selectedChannelIdRef.current
        });
        projectId = created.id;
      }
      await importMediaPaths(projectId, nativePaths, settingsRef.current?.importMode ?? "copy");
      showImportProgress({
        active: true,
        total: nativePaths.length,
        currentName: firstName,
        stage: "analyzing"
      });
      const [updated, pj] = await Promise.all([
        getProject(projectId),
        getProjectJobs(projectId)
      ]);
      setActiveProject(updated);
      setProjectJobs(pj);
      await refreshProjects(selectedChannelIdRef.current);
      if (!targetProjectId) {
        setStudioStep(2);
        setStage("studio");
      }
      showImportProgress({
        active: true,
        total: nativePaths.length,
        currentName: firstName,
        stage: "done"
      });
    } catch (err) {
      showImportProgress(null);
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  }, [dict.errors.generic, notify, refreshProjects, showImportProgress]);

  const handleQuickImportFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const baseName = files[0]?.name.replace(/\.[^.]+$/, "") || "Video";
    setBusyAction("create");
    showImportProgress({
      active: true,
      total: files.length,
      currentName: files[0]?.name ?? baseName,
      stage: "copying"
    });
    try {
      const created = await createProject({
        title: baseName,
        format: "shorts",
        channelId: selectedChannelIdRef.current
      });
      await importFilesIntoProject(created.id, files);
      setStudioStep(2);
      setStage("studio");
    } catch (err) {
      showImportProgress(null);
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  }, [dict.errors.generic, importFilesIntoProject, notify, showImportProgress]);

  const handleQuickPickVideos = async () => {
    const nativePaths = await pickVideoFilesNative();
    if (nativePaths !== null) {
      if (nativePaths.length === 0) return;
      await importNativePathsFlow(nativePaths, null);
      return;
    }
    const files = await pickVideoFilesBrowser();
    if (files.length > 0) await handleQuickImportFiles(files);
  };

  const handleStudioPickVideos = async () => {
    if (!activeProject) return;
    const nativePaths = await pickVideoFilesNative();
    if (nativePaths !== null) {
      if (nativePaths.length === 0) return;
      await importNativePathsFlow(nativePaths, activeProject.id);
      return;
    }
    const files = await pickVideoFilesBrowser();
    if (files.length > 0) await importFilesIntoProject(activeProject.id, files);
  };

  const handleStartShortWithStrategy = async (strategy: ChannelStrategyProfile) => {
    setBusyAction("create");
    try {
      const name = `${language === "tr" ? "AI Short" : "AI Short"} · ${strategy.optimalShortDurationSec}${dict.analytics.secUnit}`;
      const created = await createProject({
        title: name,
        format: "shorts",
        channelId: selectedChannelId
      });
      const updated = await updateProject(created.id, {
        pace: strategy.recommendedPacing
      });
      await refreshProjects(selectedChannelId);
      setActiveProject(updated);
      setProjectJobs([]);
      setStudioStep(1);
      setStage("studio");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const startOAuthWatcher = useCallback(
    (baselineHub: YouTubeHubState | null) => {
      if (oauthCleanupRef.current) {
        oauthCleanupRef.current();
        oauthCleanupRef.current = null;
      }
      const baselineConnected = new Set(
        (baselineHub?.channels ?? [])
          .filter((ch) => ch.status === "connected")
          .map((ch) => ch.id)
      );
      let stopped = false;
      const startedAt = Date.now();
      const maxDurationMs = 180_000;

      const checkHub = async () => {
        if (stopped) return;
        if (Date.now() - startedAt > maxDurationMs) {
          cleanup();
          return;
        }
        try {
          const next = await getYouTubeHub();
          if (stopped) return;
          setHub(next);
          const newlyConnected = next.channels.find(
            (ch) => ch.status === "connected" && !baselineConnected.has(ch.id)
          );
          if (newlyConnected) {
            cleanup();
            notify("success", `${dict.oauth.connectedToast}: ${newlyConnected.title}!`);
          }
        } catch {
          // ignore transient poll errors
        }
      };

      const intervalId = window.setInterval(() => {
        void checkHub();
      }, 2000);

      const onFocus = () => {
        void checkHub();
      };
      const onVisibilityChange = () => {
        if (document.visibilityState === "visible") {
          void checkHub();
        }
      };

      const cleanup = () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(intervalId);
        window.removeEventListener("focus", onFocus);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (oauthCleanupRef.current === cleanup) {
          oauthCleanupRef.current = null;
        }
      };

      window.addEventListener("focus", onFocus);
      document.addEventListener("visibilitychange", onVisibilityChange);
      oauthCleanupRef.current = cleanup;
    },
    [dict.oauth.connectedToast, notify]
  );

  // Global Native Tauri 2 Drag-and-Drop + HTML5 fallback for browser dev mode
  useEffect(() => {
    if (bootState !== "ready") return;
    let active = true;
    let unlistenNative: (() => void) | null = null;

    if (isTauri()) {
      void import("@tauri-apps/api/webview")
        .then(({ getCurrentWebview }) =>
          getCurrentWebview().onDragDropEvent((event) => {
            if (!active) return;
            const payload = event.payload;
            if (payload.type === "enter" || payload.type === "over") {
              setDragOverlayActive(true);
            } else if (payload.type === "leave") {
              setDragOverlayActive(false);
            } else if (payload.type === "drop") {
              setDragOverlayActive(false);
              const paths = (payload.paths ?? []).filter((p) => VIDEO_EXT_RE.test(p));
              if (paths.length === 0) return;
              const targetProjectId =
                stageRef.current === "studio" ? (activeProjectRef.current?.id ?? null) : null;
              void importNativePathsFlow(paths, targetProjectId);
            }
          })
        )
        .then((fn) => {
          if (!active) {
            fn();
          } else {
            unlistenNative = fn;
          }
        })
        .catch(() => {
          // ignore if native webview drag listener is unavailable
        });
    }

    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");

    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragCounterRef.current += 1;
      setDragOverlayActive(true);
    };
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
    };
    const onDragLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) {
        setDragOverlayActive(false);
      }
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragCounterRef.current = 0;
      setDragOverlayActive(false);
      const files = Array.from(event.dataTransfer?.files ?? []).filter(
        (f) => f.type.startsWith("video/") || VIDEO_EXT_RE.test(f.name)
      );
      if (files.length === 0) return;
      if (stageRef.current === "studio" && activeProjectRef.current) {
        void importFilesIntoProject(activeProjectRef.current.id, files);
      } else {
        void handleQuickImportFiles(files);
      }
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);

    return () => {
      active = false;
      if (unlistenNative) unlistenNative();
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [bootState, handleQuickImportFiles, importFilesIntoProject, importNativePathsFlow]);

  const handleUpdateProject = async (patch: UpdateProjectPatch) => {
    if (!activeProject) return;
    try {
      const updated = await updateProject(activeProject.id, patch);
      setActiveProject(updated);
      await refreshProjects(selectedChannelId);
      notify("success", dict.studio.saved);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleDeleteExport = async (exportId: string) => {
    if (!activeProject) return;
    try {
      await deleteExport(activeProject.id, exportId);
      const updated = await getProject(activeProject.id);
      setActiveProject(updated);
      await refreshProjects(selectedChannelId);
      notify("success", dict.studio.step4.exportDeleted);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleCheckChannel = async (channelId: string) => {
    setBusyAction("check");
    try {
      const updated = await checkYouTubeChannel(channelId);
      setHub(updated);
      void refreshQueue();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveChannelDefaults = async (
    channelId: string,
    defaults: ChannelUploadDefaults,
    options?: { silent?: boolean }
  ) => {
    try {
      const updatedChannel = await updateChannelDefaults(channelId, defaults);
      setHub((prev) =>
        prev
          ? {
              ...prev,
              channels: prev.channels.map((c) => (c.id === channelId ? updatedChannel : c))
            }
          : prev
      );
      if (!options?.silent) {
        notify("success", dict.studio.step3.channelDefaultsSaved);
      }
    } catch (err) {
      if (!options?.silent) {
        notify("error", err instanceof Error ? err.message : dict.errors.generic);
      }
    }
  };

  const handleConnectYouTube = async () => {
    if (!hub?.clientConfigured) {
      setOauthModalOpen(true);
      return;
    }
    setBusyAction("connect");
    const baselineHub = hub;
    try {
      const res = await connectYouTubeChannel();
      if (res.authUrl) {
        void openExternalUrl(res.authUrl);
        notify("info", dict.oauth.connectWindowOpened);
        startOAuthWatcher(baselineHub);
      } else if (res.message) {
        notify("info", res.message);
      }
      await refreshHub();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleTitleCommit = async () => {
    if (!activeProject) return;
    const trimmed = titleDraft.trim();
    if (!trimmed) {
      setTitleDraft(activeProject.title);
      return;
    }
    if (trimmed !== activeProject.title) {
      await handleUpdateProject({ title: trimmed });
    }
  };

  const handleGenerateAi = async (payload: {
    format: ProjectFormat;
    targetClips: number;
    pace: PaceMode;
    blueprintId?: string | null;
    sourceMediaId?: string | null;
    note?: string | null;
    autoRender?: boolean;
    temporaryBlueprint?: import("./lib/types.ts").V2Blueprint;
    memoryChannelId?:string;
    alternative?: boolean;
    visualReview?: boolean;
    reviewFirst?: boolean;
    approvedChannelId?: string;
    shortTargetSec?: number;
  }) => {
    if (!activeProject) return;
    setBusyAction("ai");
    try {
      await generateAiEdit(activeProject.id, { ...payload, language });
      const [pj] = await Promise.all([getProjectJobs(activeProject.id), refreshQueue()]);
      setProjectJobs(pj);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleGeneratePackagePart = async (payload: {
    target: PackageAiTarget;
    brief?: string;
  }) => {
    if (!activeProject) return;
    setBusyAction(`package-${payload.target}`);
    try {
      await generatePackagePart(activeProject.id, payload);
      const [pj] = await Promise.all([getProjectJobs(activeProject.id), refreshQueue()]);
      setProjectJobs(pj);
      notify("info", dict.studio.step3.aiQueued);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRender = async (payload: {
    segmentIds: string[];
    aspectRatio: AspectRatio;
    label: string;
  }) => {
    if (!activeProject) return;
    setBusyAction("render");
    try {
      await renderProjectExport(activeProject.id, payload);
      const [updated, pj] = await Promise.all([
        getProject(activeProject.id),
        getProjectJobs(activeProject.id),
        refreshQueue()
      ]);
      setActiveProject(updated);
      setProjectJobs(pj);
      await refreshProjects(selectedChannelId);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handlePublish = async (payload: {
    exportIds: string[];
    channelId: string;
    approved: boolean;
  }) => {
    if (!activeProject) return;
    setBusyAction("publish");
    try {
      const res = await publishProjectExports(activeProject.id, payload);
      const [pj] = await Promise.all([getProjectJobs(activeProject.id), refreshQueue()]);
      setProjectJobs(pj);
      if (res.job?.status === "failed") {
        notify("error", res.job.message || res.job.error || dict.errors.generic);
      } else if (res.job) {
        notify("info", dict.studio.step4.uploadStarted);
      } else if (res.message) {
        notify("info", res.message);
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateRevision = async (payload: {
    targetType: RevisionTargetType;
    targetId: string;
    instruction?: string;
    preset?: RevisionPreset | null;
    timestampSec?: number | null;
  }) => {
    if (!activeProject) return;
    setBusyAction("revise");
    try {
      await createRevision(activeProject.id, payload);
      const [pj] = await Promise.all([getProjectJobs(activeProject.id), refreshQueue()]);
      setProjectJobs(pj);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateRevision = async (revisionId: string) => {
    if (!activeProject) return;
    setBusyAction("revise-switch");
    try {
      const updated = await activateRevision(activeProject.id, revisionId);
      setActiveProject(updated);
      notify("success", dict.studio.revision.switchSuccess);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteRevision = async (revisionId: string) => {
    if (!activeProject) return;
    setBusyAction("revise-delete");
    try {
      await deleteRevision(activeProject.id, revisionId);
      const updated = await getProject(activeProject.id);
      setActiveProject(updated);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setBusyAction(null);
    }
  };

  const handleChangeHeavyLimit = async (maxHeavy: number) => {
    setUpdatingLimit(true);
    try {
      await updateQueueLimits({ maxHeavy });
      await refreshQueue();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    } finally {
      setUpdatingLimit(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await cancelQueueJob(jobId);
      await refreshQueue();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      await retryQueueJob(jobId);
      await refreshQueue();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : dict.errors.generic);
    }
  };

  const activeChannel =
    hub?.channels.find((c) => c.id === (selectedChannelId ?? hub.activeChannelId)) ??
    hub?.channels[0] ??
    null;

  /* ── Topbar Slots per Stage ── */
  const activeChannelChip = activeChannel ? (
    <div className="hidden min-w-0 items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/80 pl-1 pr-2.5 py-0.5 lg:flex">
      <span className="relative flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[9.5px] font-bold text-[var(--accent)]">
        {activeChannel.avatarUrl ? (
          <img
            src={activeChannel.avatarUrl}
            alt=""
            className="h-5 w-5 rounded-full object-cover"
          />
        ) : (
          activeChannel.title
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w[0]?.toUpperCase() ?? "")
            .join("") || "YT"
        )}
        <span
          className={`absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border border-[var(--bg-elevated)] ${
            activeChannel.status === "connected" ? "bg-emerald-500" : "bg-amber-500"
          }`}
        />
      </span>
      <span className="max-w-[128px] truncate text-[12px] font-semibold text-[var(--text-primary)]">
        {activeChannel.title}
      </span>
    </div>
  ) : null;

  const topbarLeft =
    stage === "drafts" ? (
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setStage("hub")}
          className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3 w-3" />
          <span className="hidden sm:inline">{dict.drafts.backToChannels}</span>
        </button>
        {hub && hub.channels.length > 0 ? (
          <select
            value={selectedChannelId ?? ""}
            onChange={(e) => void handleEnterChannel(e.target.value || null)}
            className="min-w-0 max-w-[180px] truncate rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1 text-[12px] font-semibold text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
          >
            {hub.channels.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.title}
              </option>
            ))}
            <option value="">{dict.drafts.unassigned}</option>
          </select>
        ) : (
          <span className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
            {dict.drafts.unassigned}
          </span>
        )}
      </div>
    ) : stage === "studio" && activeProject ? (
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => setStage("drafts")}
          className="flex shrink-0 items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3 w-3" />
          <span className="hidden lg:inline">{dict.studio.backDrafts}</span>
        </button>
        {activeChannelChip}
        <input
          type="text"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={() => void handleTitleCommit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          className="min-w-0 w-full max-w-[110px] truncate rounded-lg border border-transparent bg-transparent px-1.5 py-0.5 text-[12.5px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-subtle)] focus:border-[var(--accent)] focus:bg-[var(--bg-elevated)] focus:outline-none lg:max-w-[200px]"
        />
      </div>
    ) : undefined;

  const topbarCenter =
    stage === "drafts" ? (
      <LayoutGroup id="topbar-draft-filters">
        <div className="flex items-center gap-0.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5">
          {(["all", "drafts", "ready"] as DraftFilter[]).map((f) => {
            const active = draftFilter === f;
            const count =
              f === "all"
                ? channelProjects.length
                : f === "ready"
                  ? channelProjects.filter((p) => p.exportCount > 0).length
                  : channelProjects.filter((p) => p.exportCount === 0).length;
            return (
              <button
                key={f}
                type="button"
                onClick={() => setDraftFilter(f)}
                className={`relative rounded-full px-3 py-1 text-[11.5px] font-semibold tabular-nums transition-colors active:scale-[0.98] ${
                  active ? "text-[var(--text-primary)]" : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="draft-filter-pill"
                    style={{ borderRadius: 9999 }}
                    className="absolute inset-0 border border-[var(--accent)]/40 bg-[var(--accent-soft)] shadow-sm"
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  />
                )}
                <span className="relative z-10">
                  {dict.drafts.filters[f]} · {count}
                </span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>
    ) : stage === "studio" ? (
      <LayoutGroup id="topbar-studio-steps">
        <nav className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 [scrollbar-width:none]">
          {([1, 2, 3, 4] as StudioStep[]).map((s) => {
            const active = studioStep === s;
            return (
              <button
                key={s}
                type="button"
                onClick={() => setStudioStep(s)}
                className={`relative whitespace-nowrap rounded-full px-2 py-1 text-[11px] font-semibold transition-colors active:scale-[0.98] lg:px-3 lg:text-[11.5px] ${
                  active ? "text-white" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="studio-step-pill"
                    style={{ borderRadius: 9999 }}
                    className="absolute inset-0 btn-crimson"
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  />
                )}
                <span className="relative z-10">{dict.studio.steps[s]}</span>
              </button>
            );
          })}
        </nav>
      </LayoutGroup>
    ) : undefined;

  const topbarRightExtra =
    stage === "studio" && studioStep === 2 ? (
      <div className="hidden items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-0.5 xl:flex">
        {(
          [
            ["balanced", dict.studio.layouts.balanced, Columns3],
            ["gallery", dict.studio.layouts.gallery, LayoutGrid],
            ["timeline", dict.studio.layouts.timeline, SlidersHorizontal]
          ] as const
        ).map(([mode, label, Icon]) => {
          const active = layoutMode === mode;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => setLayoutMode(mode)}
              className={`flex h-6.5 w-6.5 items-center justify-center rounded-md transition-colors ${
                active
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm ring-1 ring-[var(--border-strong)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
              title={label}
              aria-label={label}
            >
              <Icon className="h-3.5 w-3.5" />
            </button>
          );
        })}
      </div>
    ) : undefined;

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-canvas flex h-dvh w-full flex-col overflow-hidden text-[var(--text-primary)]">
        <Topbar
          dict={dict}
          resolvedTheme={resolvedTheme}
          language={language}
          activeJobCount={activeJobCount}
          aiProviders={aiProviders}
          activeAiProvider={settings?.aiProvider ?? "auto"}
          activeAiModel={settings?.aiModel ?? null}
          aiProvidersLoading={aiProvidersLoading}
          updateStatus={updateStatus}
          updatePopoverOpen={updatePopoverOpen}
          updatePopoverIsPreview={updatePopoverIsPreview}
          installingUpdate={installingUpdate}
          left={topbarLeft}
          center={topbarCenter}
          rightExtra={topbarRightExtra}
          onRefreshAiProviders={((refresh?: boolean) => {
            void refreshAiProviders(Boolean(refresh));
          }) as () => void}
          onSelectAiProvider={handleSelectAiProvider}
          onOpenQueue={() => setQueueDrawerOpen(true)}
          onOpenSettings={() => {
            setSettingsHighlightUpdates(false);
            setUpdatePopoverOpen(false);
            setSettingsDrawerOpen(true);
          }}
          onOpenUpdate={() => {
            setUpdatePopoverIsPreview(false);
            setUpdatePopoverOpen(true);
          }}
          onInstallUpdate={() => void handleInstallUpdate()}
          onDismissUpdatePopover={() => {
            setUpdatePopoverOpen(false);
            setUpdatePopoverIsPreview(false);
          }}
          onOpenCommandPalette={() => setCommandPaletteOpen(true)}
          onToggleTheme={() =>
            void handleUpdateSettings({ theme: resolvedTheme === "dark" ? "light" : "dark" })
          }
          onToggleLanguage={() =>
            void handleUpdateSettings({ language: language === "tr" ? "en" : "tr" })
          }
        />

        {bootState === "loading" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-[var(--text-secondary)]">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
            <span className="text-[13px]">{dict.status.loading}</span>
          </div>
        ) : bootState === "error" ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <AlertCircle className="h-8 w-8 text-[var(--accent)]" />
            <p className="text-[14px] font-medium text-[var(--text-primary)]">
              {dict.errors.bootstrapFailed}
            </p>
            {bootError && (
              <p className="max-w-md font-mono text-[12px] text-[var(--text-muted)]">{bootError}</p>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              className="mt-2 flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-[13px] font-medium text-white hover:bg-[var(--accent-hover)]"
            >
              <RefreshCw className="h-4 w-4" />
              {dict.errors.retry}
            </button>
          </div>
        ) : (
          <main className="flex flex-1 min-h-0 flex-col overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              {stage === "hub" && (
                <motion.div
                  key="stage-hub"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="flex flex-1 min-h-0 flex-col overflow-hidden"
                >
                  <ChannelHubView
                    dict={dict}
                    language={language}
                    settings={settings}
                    hub={hub}
                    projects={allProjects}
                    busyAction={busyAction}
                    onEnterChannel={(id) => void handleEnterChannel(id)}
                    onCheckChannel={(id) => void handleCheckChannel(id)}
                    onDeleteChannel={(id) => {
                      void disconnectYouTubeChannel(id)
                        .then((updated) => setHub(updated))
                        .catch((err) =>
                          notify("error", err instanceof Error ? err.message : dict.errors.generic)
                        );
                    }}
                    onOpenLocalChannelModal={() => setLocalChannelModalOpen(true)}
                    onConnectYouTube={() => void handleConnectYouTube()}
                    onOpenOAuthModal={() => setOauthModalOpen(true)}
                    onChangeWorkspace={() => void handleChangeWorkspace()}
                  />
                </motion.div>
              )}

              {stage === "drafts" && (
                <motion.div
                  key="stage-drafts"
                  initial={{ opacity: 0, x: 14 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -14 }}
                  transition={{ duration: 0.16 }}
                  className="flex flex-1 min-h-0 flex-col overflow-hidden"
                >
                  <ChannelDraftsView
                    dict={dict}
                    language={language}
                    filter={draftFilter}
                    projects={channelProjects}
                    activeChannel={activeChannel}
                    syncJobActive={channelSyncActive}
                    busyAction={busyAction}
                    onQuickImportFiles={(files) => void handleQuickImportFiles(files)}
                    onQuickPickVideos={() => void handleQuickPickVideos()}
                    onCreateDraft={() => void handleCreateProject()}
                    onOpenProject={(id) => void handleOpenProject(id)}
                    onDeleteProject={(id) => void handleDeleteProject(id)}
                    onSyncStarted={() => void refreshQueue()}
                    onStartShortWithStrategy={(strategy) => void handleStartShortWithStrategy(strategy)}
                    onNotify={notify}
                  />
                </motion.div>
              )}

              {stage === "studio" && activeProject && (
                <motion.div
                  key="stage-studio"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.14 }}
                  className="flex flex-1 min-h-0 flex-col overflow-hidden"
                >
                  <StudioView
                    dict={dict}
                    language={language}
                    settings={settings}
                    project={activeProject}
                    siblingProjects={channelProjects.filter((p) => p.id !== activeProject.id)}
                    jobs={projectJobs}
                    activeChannel={activeChannel}
                    step={studioStep}
                    layoutMode={layoutMode}
                    busyAction={busyAction}
                    onStepChange={setStudioStep}
                    onUpdateProject={handleUpdateProject}
                    onProjectUpdated={(updated) => {
                      setActiveProject(updated);
                      void refreshProjects(selectedChannelId);
                    }}
                    onUploadFiles={async (files) => {
                      await importFilesIntoProject(activeProject.id, files);
                    }}
                    onPickVideos={handleStudioPickVideos}
                    onDeleteMedia={async (mediaId) => {
                      try {
                        await deleteMedia(activeProject.id, mediaId);
                        const updated = await getProject(activeProject.id);
                        setActiveProject(updated);
                        await refreshProjects(selectedChannelId);
                      } catch (err) {
                        notify("error", err instanceof Error ? err.message : dict.errors.generic);
                      }
                    }}
                    onDeleteExport={handleDeleteExport}
                    onCheckChannel={handleCheckChannel}
                    onConnectYouTube={handleConnectYouTube}
                    onSaveChannelDefaults={handleSaveChannelDefaults}
                    channelActionBusy={busyAction === "check" || busyAction === "connect"}
                    onGenerateAi={handleGenerateAi}
                    onGeneratePackagePart={handleGeneratePackagePart}
                    onRender={handleRender}
                    onPublish={handlePublish}
                    onCreateRevision={handleCreateRevision}
                    onActivateRevision={handleActivateRevision}
                    onDeleteRevision={handleDeleteRevision}
                    onNotify={notify}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </main>
        )}

        {/* Command Palette (Ctrl+K / Cmd+K) */}
        <CommandPalette
          dict={dict}
          open={commandPaletteOpen}
          resolvedTheme={resolvedTheme}
          hasActiveProject={Boolean(activeProject)}
          onClose={() => setCommandPaletteOpen(false)}
          onGoHub={() => setStage("hub")}
          onGoDrafts={() => setStage("drafts")}
          onGoStep={(step) => {
            if (activeProject) {
              setStudioStep(step);
              setStage("studio");
            }
          }}
          onOpenQueue={() => setQueueDrawerOpen(true)}
          onOpenSettings={() => setSettingsDrawerOpen(true)}
          onToggleTheme={() =>
            void handleUpdateSettings({ theme: resolvedTheme === "dark" ? "light" : "dark" })
          }
          onToggleLanguage={() =>
            void handleUpdateSettings({ language: language === "tr" ? "en" : "tr" })
          }
        />

        {/* Slide-over Smart Queue Drawer */}
        <QueueDrawer
          dict={dict}
          language={language}
          open={queueDrawerOpen}
          queue={queue}
          updatingLimit={updatingLimit}
          onClose={() => setQueueDrawerOpen(false)}
          onChangeHeavyLimit={(val) => void handleChangeHeavyLimit(val)}
          onCancelJob={(id) => void handleCancelJob(id)}
          onRetryJob={(id) => void handleRetryJob(id)}
        />

        {/* Slide-over Settings Drawer */}
        <SettingsDrawer
          dict={dict}
          open={settingsDrawerOpen}
          settings={settings}
          hub={hub}
          updateStatus={updateStatus}
          installingUpdate={installingUpdate}
          installingTool={toolInstallActive || !!pendingInstall}
          checkingTools={checkingTools}
          onRefreshTools={refreshTools}
          highlightUpdates={settingsHighlightUpdates}
          onClose={() => {
            setSettingsDrawerOpen(false);
            setSettingsHighlightUpdates(false);
          }}
          onChangeWorkspace={() => void handleChangeWorkspace()}
          onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
          onOpenOAuthModal={() => setOauthModalOpen(true)}
          onInstallTool={(tool, whisperModel) => void handleInstallTool(tool, whisperModel)}
          onCheckUpdates={() => void handleCheckUpdates(false)}
          onInstallUpdate={() => void handleInstallUpdate()}
          onPreviewUpdatePopover={() => {
            setSettingsDrawerOpen(false);
            setSettingsHighlightUpdates(false);
            setUpdatePopoverIsPreview(true);
            setUpdatePopoverOpen(true);
          }}
        />

        {/* Modals */}
        <OAuthSetupModal
          dict={dict}
          open={oauthModalOpen}
          onOpenChange={setOauthModalOpen}
          onSave={async (clientJson) => {
            await saveYouTubeClientJson(clientJson);
            await refreshHub();
            notify("success", dict.oauth.saved);
          }}
          onSaveAndConnect={async (clientJson) => {
            await saveYouTubeClientJson(clientJson);
            await refreshHub();
            notify("success", dict.oauth.saved);
            setBusyAction("connect");
            const baselineHub = hub;
            try {
              const res = await connectYouTubeChannel();
              if (res.authUrl) {
                void openExternalUrl(res.authUrl);
                notify("info", dict.oauth.connectWindowOpened);
                startOAuthWatcher(baselineHub);
              } else if (res.message) {
                notify("info", res.message);
              }
              await refreshHub();
            } catch (err) {
              notify("error", err instanceof Error ? err.message : dict.errors.generic);
            } finally {
              setBusyAction(null);
            }
          }}
        />

        <LocalChannelModal
          dict={dict}
          open={localChannelModalOpen}
          onOpenChange={setLocalChannelModalOpen}
          onCreate={handleCreateLocalChannel}
        />

        {/* Full-window Drop Overlay */}
        <DropOverlay active={dragOverlayActive} dict={dict} />

        {/* Floating Import Progress Card */}
        <ImportProgressCard state={importState} dict={dict} />

        {/* Toast notifications */}
        {toasts.length > 0 && (
          <div
            className={`pointer-events-none fixed right-4 z-[60] flex flex-col gap-2 transition-all ${
              importState?.active ? "bottom-24" : "bottom-4"
            }`}
          >
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className={`flex items-center gap-2 rounded-lg border px-3.5 py-2.5 text-[12px] font-medium shadow-lg backdrop-blur-sm ${
                  toast.kind === "error"
                    ? "border-red-500/40 bg-red-950/90 text-red-100"
                    : toast.kind === "success"
                      ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                      : "border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--text-primary)]"
                }`}
              >
                {toast.kind === "error" ? (
                  <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                ) : toast.kind === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <Info className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                )}
                <span>{toast.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
