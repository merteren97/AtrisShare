import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import {
  bootstrapRuntime,
  getMediaStreamUrl,
  getSegmentStreamUrl,
  getSegmentThumbUrl
} from "../lib/api.ts";
import { clamp, formatDuration, formatTimecode } from "../lib/format.ts";
import type { Language, TimelineSegment } from "../lib/types.ts";

export interface CutPreviewProps {
  projectId: string;
  initialTimeSec?:number;
  segments: TimelineSegment[];
  language: Language;
  onClose: () => void;
}

type SourceMode = "media" | "segment";

interface PreviewClip {
  segment: TimelineSegment;
  index: number;
  startSec: number;
  endSec: number;
  duration: number;
  timelineStart: number;
  timelineEnd: number;
}

interface CopyBundle {
  title: string;
  subtitle: string;
  close: string;
  emptyTitle: string;
  emptyDesc: string;
  play: string;
  pause: string;
  prevClip: string;
  nextClip: string;
  back5: string;
  forward5: string;
  mute: string;
  unmute: string;
  volume: string;
  speed: string;
  loading: string;
  runtimeError: string;
  clipError: string;
  retry: string;
  skipNext: string;
  restart: string;
  clipsLabel: string;
  noLabel: string;
  scrubberLabel: string;
  shortcutsHint: string;
  endedBadge: string;
}

const COPY: Record<Language, CopyBundle> = {
  tr: {
    title: "Kaba Kurgu Önizleme",
    subtitle: "Render almadan kesintisiz zaman çizelgesi oynatımı",
    close: "Kapat",
    emptyTitle: "Oynatılacak klip yok",
    emptyDesc: "Önizleme için zaman çizelgesinde en az bir dahil edilmiş klip bulunmalıdır.",
    play: "Oynat",
    pause: "Duraklat",
    prevClip: "Önceki klip",
    nextClip: "Sonraki klip",
    back5: "5 sn geri",
    forward5: "5 sn ileri",
    mute: "Sesi kapat",
    unmute: "Sesi aç",
    volume: "Ses seviyesi",
    speed: "Oynatma hızı",
    loading: "Medya hazırlanıyor…",
    runtimeError: "Yerel medya bağlantısı başlatılamadı.",
    clipError: "Bu klip yüklenemedi. Akış erişilebilir olmayabilir.",
    retry: "Tekrar dene",
    skipNext: "Sonrakine geç",
    restart: "Başa sar",
    clipsLabel: "Klipler",
    noLabel: "Adsız klip",
    scrubberLabel: "Kaba kurgu zaman çubuğu",
    shortcutsHint: "Boşluk: Oynat/Duraklat · ←/→: ±5sn · Shift+←/→: Klip · M: Sessiz · Esc: Kapat",
    endedBadge: "Tamamlandı"
  },
  en: {
    title: "Rough Cut Preview",
    subtitle: "Continuous non-render timeline playback",
    close: "Close",
    emptyTitle: "No clips to preview",
    emptyDesc: "Include at least one valid clip on the timeline to start previewing.",
    play: "Play",
    pause: "Pause",
    prevClip: "Previous clip",
    nextClip: "Next clip",
    back5: "Back 5s",
    forward5: "Forward 5s",
    mute: "Mute",
    unmute: "Unmute",
    volume: "Volume",
    speed: "Playback speed",
    loading: "Loading media…",
    runtimeError: "Could not initialize local media connection.",
    clipError: "This clip failed to load. The stream may be unavailable.",
    retry: "Retry",
    skipNext: "Skip to next",
    restart: "Restart",
    clipsLabel: "Clips",
    noLabel: "Untitled clip",
    scrubberLabel: "Rough cut timeline scrubber",
    shortcutsHint: "Space: Play/Pause · ←/→: ±5s · Shift+←/→: Clip · M: Mute · Esc: Close",
    endedBadge: "Ended"
  }
};

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2] as const;
const CLIP_END_EPSILON = 0.04;

function buildPreviewClips(segments: TimelineSegment[]): {
  clips: PreviewClip[];
  totalDuration: number;
} {
  const ordered = segments
    .filter((seg) => seg.included)
    .map((seg, originalIndex) => ({ seg, originalIndex }))
    .sort((a, b) => {
      if (a.seg.orderIndex !== b.seg.orderIndex) {
        return a.seg.orderIndex - b.seg.orderIndex;
      }
      return a.originalIndex - b.originalIndex;
    });

  const clips: PreviewClip[] = [];
  let cursor = 0;

  for (const { seg } of ordered) {
    const startSec = Number.isFinite(seg.startSec) ? Math.max(0, seg.startSec) : 0;
    const endSec = Number.isFinite(seg.endSec) ? Math.max(startSec, seg.endSec) : startSec;
    const duration = endSec - startSec;
    if (duration <= 0.01) continue;

    clips.push({
      segment: seg,
      index: clips.length,
      startSec,
      endSec,
      duration,
      timelineStart: cursor,
      timelineEnd: cursor + duration
    });
    cursor += duration;
  }

  return { clips, totalDuration: cursor };
}

function findClipAtTime(clips: PreviewClip[], globalTime: number): {
  clipIndex: number;
  offsetSec: number;
} {
  if (clips.length === 0) return { clipIndex: 0, offsetSec: 0 };
  if (globalTime <= 0) return { clipIndex: 0, offsetSec: 0 };
  const last = clips[clips.length - 1]!;
  if (globalTime >= last.timelineEnd) {
    return { clipIndex: last.index, offsetSec: last.duration };
  }
  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i]!;
    if (globalTime < clip.timelineEnd || i === clips.length - 1) {
      return {
        clipIndex: i,
        offsetSec: clamp(globalTime - clip.timelineStart, 0, clip.duration)
      };
    }
  }
  return { clipIndex: 0, offsetSec: 0 };
}

function getSourceUrl(
  projectId: string,
  clip: PreviewClip,
  mode: SourceMode
): string {
  if (mode === "segment") {
    return getSegmentStreamUrl(projectId, clip.segment.id);
  }
  if (clip.segment.mediaId) {
    return getMediaStreamUrl(projectId, clip.segment.mediaId);
  }
  return getSegmentStreamUrl(projectId, clip.segment.id);
}

export function CutPreview({
  projectId,
  initialTimeSec=0,
  segments,
  language,
  onClose
}: CutPreviewProps) {
  const t = COPY[language];
  const { clips, totalDuration } = useMemo(() => buildPreviewClips(segments), [segments]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const activeSrcRef = useRef<string>("");
  const pendingSeekRef = useRef<{ time: number; autoPlay: boolean } | null>(null);
  const rafRef = useRef<number | null>(null);
  const isScrubbingRef = useRef(false);
  const activeClipChipRef = useRef<HTMLButtonElement | null>(null);

  const [runtimeReady, setRuntimeReady] = useState(false);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [globalTime, setGlobalTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [sourceModes, setSourceModes] = useState<Record<string, SourceMode>>({});
  const [clipErrors, setClipErrors] = useState<Record<string, boolean>>({});
  const [reloadNonce, setReloadNonce] = useState(0);

  const safeIndex = clips.length > 0 ? clamp(activeIndex, 0, clips.length - 1) : 0;
  const activeClip = clips[safeIndex] ?? null;
  const activeMode: SourceMode = activeClip
    ? sourceModes[activeClip.segment.id] ?? (activeClip.segment.assetPath ? "segment" : "media")
    : "media";
  const activeSrc =
    runtimeReady && activeClip ? getSourceUrl(projectId, activeClip, activeMode) : "";
  const activeClipHasError = activeClip ? Boolean(clipErrors[activeClip.segment.id]) : false;
  const activeThumbUrl =
    runtimeReady && activeClip && !activeClip.segment.id.startsWith("proposal:") ? getSegmentThumbUrl(projectId, activeClip.segment.id) : "";

  const isPlayingRef = useRef(isPlaying);
  const activeIndexRef = useRef(safeIndex);
  const activeModeRef = useRef(activeMode);
  const clipsRef = useRef(clips);
  const totalDurationRef = useRef(totalDuration);

  isPlayingRef.current = isPlaying;
  activeIndexRef.current = safeIndex;
  activeModeRef.current = activeMode;
  clipsRef.current = clips;
  totalDurationRef.current = totalDuration;

  /* ── Bootstrap local media runtime ── */
  useEffect(() => {
    let cancelled = false;
    setRuntimeError(null);
    void bootstrapRuntime()
      .then(() => {
        if (!cancelled) setRuntimeReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setRuntimeError(err instanceof Error && err.message ? err.message : t.runtimeError);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [t.runtimeError]);

  /* ── Reset playback cursor when segment list changes significantly ── */
  useEffect(() => {
    if (clips.length === 0) {
      setActiveIndex(0);
      setGlobalTime(0);
      setIsPlaying(false);
      setIsEnded(false);
      return;
    }
    if (activeIndex >= clips.length) {
      setActiveIndex(clips.length - 1);
      setGlobalTime(clips[clips.length - 1]!.timelineStart);
    }
  }, [clips, activeIndex]);

  /* ── Auto-scroll active clip chip into view ── */
  useEffect(() => {
    activeClipChipRef.current?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest"
    });
  }, [safeIndex]);

  /* ── Safe video playback helper ── */
  const safePlay = useCallback((video: HTMLVideoElement) => {
    const promise = video.play();
    if (promise && typeof promise.catch === "function") {
      promise.catch(() => {
        setIsPlaying(false);
      });
    }
  }, []);

  /* ── Sync mute, volume & playbackRate to video element ── */
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    video.volume = clamp(volume, 0, 1);
    video.playbackRate = playbackRate;
  }, [muted, volume, playbackRate]);

  /* ── Convert local media time to global timeline time ── */
  const localMediaStart = useCallback((clip: PreviewClip, _mode: SourceMode): number => {
    return clip.startSec;
  }, []);

  const localMediaEnd = useCallback((clip: PreviewClip, _mode: SourceMode): number => {
    return clip.endSec;
  }, []);

  /* ── Jump to a specific clip and local offset ── */
  const jumpToClip = useCallback(
    (targetIndex: number, offsetSec = 0, autoPlay = isPlayingRef.current) => {
      const list = clipsRef.current;
      if (list.length === 0) return;
      const idx = clamp(targetIndex, 0, list.length - 1);
      const clip = list[idx]!;
      const clampedOffset = clamp(offsetSec, 0, clip.duration);
      const targetMode: SourceMode =
        sourceModes[clip.segment.id] ?? (clip.segment.assetPath ? "segment" : "media");
      const targetMediaTime = localMediaStart(clip, targetMode) + clampedOffset;
      const targetSrc = runtimeReady ? getSourceUrl(projectId, clip, targetMode) : "";

      setIsEnded(false);
      setActiveIndex(idx);
      setGlobalTime(clip.timelineStart + clampedOffset);

      if (autoPlay) {
        setIsPlaying(true);
      }

      const video = videoRef.current;
      if (!video || !targetSrc) {
        pendingSeekRef.current = { time: targetMediaTime, autoPlay };
        return;
      }

      if (activeSrcRef.current === targetSrc && video.readyState >= 1) {
        pendingSeekRef.current = null;
        try {
          video.currentTime = targetMediaTime;
        } catch {
          pendingSeekRef.current = { time: targetMediaTime, autoPlay };
        }
        if (autoPlay) {
          safePlay(video);
        } else {
          video.pause();
        }
      } else {
        setIsBuffering(true);
        pendingSeekRef.current = { time: targetMediaTime, autoPlay };
      }
    },
    [localMediaStart, projectId, runtimeReady, safePlay, sourceModes]
  );

  /* ── Advance to next clip or finish rough cut ── */
  const advanceClip = useCallback(() => {
    const list = clipsRef.current;
    const nextIdx = activeIndexRef.current + 1;
    if (nextIdx < list.length) {
      jumpToClip(nextIdx, 0, true);
    } else {
      const video = videoRef.current;
      if (video) video.pause();
      setIsPlaying(false);
      setIsEnded(true);
      setGlobalTime(totalDurationRef.current);
    }
  }, [jumpToClip]);

  /* ── Apply source URL to <video> cleanly when active clip/mode changes ── */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    if (!activeSrc) return;

    if (activeSrcRef.current !== activeSrc) {
      activeSrcRef.current = activeSrc;
      const desiredTime =
        pendingSeekRef.current?.time ?? localMediaStart(activeClip, activeMode);
      const desiredPlay = pendingSeekRef.current?.autoPlay ?? isPlayingRef.current;
      pendingSeekRef.current = { time: desiredTime, autoPlay: desiredPlay };
      setIsBuffering(true);
      video.src = activeSrc;
      video.load();
    } else if (reloadNonce > 0 && activeClipHasError) {
      const desiredTime = localMediaStart(activeClip, activeMode);
      pendingSeekRef.current = { time: desiredTime, autoPlay: isPlayingRef.current };
      setIsBuffering(true);
      video.src = activeSrc;
      video.load();
    }
  }, [activeClip, activeClipHasError, activeMode, activeSrc, localMediaStart, reloadNonce]);

  /* ── Smooth rAF progress tracking while playing ── */
  useEffect(() => {
    if (!isPlaying || !activeClip || activeClipHasError) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    const tick = () => {
      const video = videoRef.current;
      const currentClip = clipsRef.current[activeIndexRef.current];
      const mode = activeModeRef.current;
      if (video && currentClip && !isScrubbingRef.current && !video.paused) {
        const start = localMediaStart(currentClip, mode);
        const end = localMediaEnd(currentClip, mode);
        const currentTime = video.currentTime;

        if (currentTime >= end - CLIP_END_EPSILON) {
          advanceClip();
          return;
        }
        const offset = clamp(currentTime - start, 0, currentClip.duration);
        setGlobalTime(currentClip.timelineStart + offset);
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [activeClip, activeClipHasError, advanceClip, isPlaying, localMediaEnd, localMediaStart]);

  /* ── Full media cleanup on unmount ── */
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      activeSrcRef.current = "";
    };
  }, []);

  /* ── Seek by global timeline timestamp ── */
  const seekGlobal = useCallback(
    (targetGlobalSec: number, autoPlay = isPlayingRef.current) => {
      const list = clipsRef.current;
      if (list.length === 0) return;
      const clampedGlobal = clamp(targetGlobalSec, 0, totalDurationRef.current);
      const { clipIndex, offsetSec } = findClipAtTime(list, clampedGlobal);
      jumpToClip(clipIndex, offsetSec, autoPlay);
    },
    [jumpToClip]
  );

  /* ── Play / Pause toggle ── */
  const togglePlay = useCallback(() => {
    if (!activeClip || activeClipHasError || !runtimeReady) return;
    const video = videoRef.current;
    if (!video) return;

    if (isEnded) {
      jumpToClip(0, 0, true);
      return;
    }

    if (isPlaying) {
      video.pause();
      setIsPlaying(false);
    } else {
      const start = localMediaStart(activeClip, activeMode);
      const end = localMediaEnd(activeClip, activeMode);
      if (video.readyState >= 1 && (video.currentTime < start || video.currentTime >= end - CLIP_END_EPSILON)) {
        try {
          video.currentTime = start;
        } catch {
          pendingSeekRef.current = { time: start, autoPlay: true };
        }
      }
      setIsPlaying(true);
      safePlay(video);
    }
  }, [
    activeClip,
    activeClipHasError,
    activeMode,
    isEnded,
    isPlaying,
    jumpToClip,
    localMediaEnd,
    localMediaStart,
    runtimeReady,
    safePlay
  ]);

  /* ── Video event handlers ── */
  const handleLoadedMetadata = useCallback(() => {
    const video = videoRef.current;
    if (!video || !activeClip) return;
    video.muted = muted;
    video.volume = clamp(volume, 0, 1);
    video.playbackRate = playbackRate;

    const pending = pendingSeekRef.current;
    const targetTime = pending?.time ?? localMediaStart(activeClip, activeMode);
    const shouldPlay = pending?.autoPlay ?? isPlayingRef.current;
    pendingSeekRef.current = null;

    if (Math.abs(video.currentTime - targetTime) > 0.05) {
      try {
        video.currentTime = targetTime;
      } catch {
        // ignore seek error on partial metadata
      }
    }
    setIsBuffering(false);
    setClipErrors((prev) =>
      prev[activeClip.segment.id] ? { ...prev, [activeClip.segment.id]: false } : prev
    );
    if (shouldPlay) {
      safePlay(video);
    }
  }, [activeClip, activeMode, localMediaStart, muted, playbackRate, safePlay, volume]);

  const handleVideoError = useCallback(() => {
    if (!activeClip) return;
    const segId = activeClip.segment.id;
    const fallbackUrl = getSegmentStreamUrl(projectId, segId);
    if (activeMode === "media" && fallbackUrl && fallbackUrl !== activeSrcRef.current) {
      setSourceModes((prev) => ({ ...prev, [segId]: "segment" }));
      pendingSeekRef.current = { time: activeClip.startSec, autoPlay: isPlayingRef.current };
      setIsBuffering(true);
      return;
    }
    setIsBuffering(false);
    setIsPlaying(false);
    setClipErrors((prev) => ({ ...prev, [segId]: true }));
  }, [activeClip, activeMode, projectId]);

  const handleRetryClip = useCallback(() => {
    if (!activeClip) return;
    const segId = activeClip.segment.id;
    setClipErrors((prev) => ({ ...prev, [segId]: false }));
    setIsBuffering(true);
    activeSrcRef.current = "";
    pendingSeekRef.current = {
      time: localMediaStart(activeClip, activeMode),
      autoPlay: true
    };
    setReloadNonce((n) => n + 1);
    setIsPlaying(true);
  }, [activeClip, activeMode, localMediaStart]);

  /* ── Scrubber pointer interactions ── */
  const resolveScrubTime = useCallback((clientX: number): number => {
    const el = scrubberRef.current;
    if (!el || totalDurationRef.current <= 0) return 0;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * totalDurationRef.current;
  }, []);

  const handleScrubStart = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (totalDuration <= 0) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      isScrubbingRef.current = true;
      const target = resolveScrubTime(e.clientX);
      setGlobalTime(target);
      seekGlobal(target, isPlayingRef.current);
    },
    [resolveScrubTime, seekGlobal, totalDuration]
  );

  const handleScrubMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isScrubbingRef.current) return;
      const target = resolveScrubTime(e.clientX);
      setGlobalTime(target);
    },
    [resolveScrubTime]
  );

  const handleScrubEnd = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isScrubbingRef.current) return;
      isScrubbingRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const target = resolveScrubTime(e.clientX);
      seekGlobal(target, isPlayingRef.current);
    },
    [resolveScrubTime, seekGlobal]
  );

  /* ── Cycle playback speed ── */
  const cycleSpeed = useCallback(() => {
    setPlaybackRate((prev) => {
      const idx = SPEED_OPTIONS.indexOf(prev as (typeof SPEED_OPTIONS)[number]);
      return SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
    });
  }, []);

  /* ── Keyboard shortcuts ── */
  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === " " || e.key === "k" || e.key === "K") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" && e.shiftKey) {
        e.preventDefault();
        jumpToClip(safeIndex - 1, 0);
      } else if (e.key === "ArrowRight" && e.shiftKey) {
        e.preventDefault();
        jumpToClip(safeIndex + 1, 0);
      } else if (e.key === "[") {
        e.preventDefault();
        jumpToClip(safeIndex - 1, 0);
      } else if (e.key === "]") {
        e.preventDefault();
        jumpToClip(safeIndex + 1, 0);
      } else if (e.key === "ArrowLeft" || e.key === "j" || e.key === "J") {
        e.preventDefault();
        seekGlobal(globalTime - 5);
      } else if (e.key === "ArrowRight" || e.key === "l" || e.key === "L") {
        e.preventDefault();
        seekGlobal(globalTime + 5);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setMuted((prev) => !prev);
      } else if (e.key === "Home") {
        e.preventDefault();
        jumpToClip(0, 0);
      } else if (e.key === "End") {
        e.preventDefault();
        seekGlobal(totalDuration);
      }
    },
    [globalTime, jumpToClip, safeIndex, seekGlobal, togglePlay, totalDuration]
  );

  const positioned = useRef(false);
  useEffect(()=>{
    if (!runtimeReady || positioned.current || !clips.length) return;
    positioned.current=true;
    if(initialTimeSec>0) seekGlobal(initialTimeSec,false);
  },[initialTimeSec,runtimeReady,clips,seekGlobal]);
  const zoomOffset=activeClip && activeClip.segment.zoomAtSec!=null
    ? Math.abs(globalTime-activeClip.timelineStart+activeClip.segment.startSec-activeClip.segment.zoomAtSec) : Infinity;
  const progressPct = totalDuration > 0 ? clamp((globalTime / totalDuration) * 100, 0, 100) : 0;

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm" />
        <Dialog.Content
          onKeyDown={handleKeyDown}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[94vh] w-[min(94vw,920px,calc(150vh-320px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-2xl focus:outline-none"
        >
          {/* ── Header ── */}
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]">
                <Film className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Dialog.Title className="truncate text-[14px] font-semibold text-[var(--text-primary)]">
                    {t.title}
                  </Dialog.Title>
                  {clips.length > 0 && (
                    <span className="shrink-0 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                      {safeIndex + 1} / {clips.length}
                    </span>
                  )}
                  {activeClip && (
                    <span className="shrink-0 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--text-muted)]">
                      {activeClip.segment.aspectRatio}
                    </span>
                  )}
                </div>
                <Dialog.Description className="truncate text-[11.5px] text-[var(--text-muted)]">
                  {activeClip ? activeClip.segment.label || t.noLabel : t.subtitle}
                </Dialog.Description>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {totalDuration > 0 && (
                <span className="hidden rounded-md bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium tabular-nums text-[var(--text-secondary)] sm:inline-flex">
                  {formatDuration(totalDuration)}
                </span>
              )}
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label={t.close}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </Dialog.Close>
            </div>
          </div>

          {/* ── Empty / Runtime Error States ── */}
          {clips.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--bg-elevated)] text-[var(--text-muted)]">
                <Film className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-[14px] font-medium text-[var(--text-primary)]">{t.emptyTitle}</p>
                <p className="max-w-sm text-[12.5px] text-[var(--text-secondary)]">{t.emptyDesc}</p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-1.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)]"
              >
                {t.close}
              </button>
            </div>
          ) : (
            <>
              {/* ── Video Stage ── */}
              <div className="relative flex aspect-video min-h-0 w-full items-center justify-center overflow-hidden bg-black">
                <video
                  ref={videoRef}
                  style={{transform:"scale("+(1+0.16*Math.max(0,1-zoomOffset/0.4))+")"}}
                  playsInline
                  preload="auto"
                  poster={activeThumbUrl || undefined}
                  onClick={togglePlay}
                  onLoadedMetadata={handleLoadedMetadata}
                  onWaiting={() => setIsBuffering(true)}
                  onPlaying={() => {
                    setIsBuffering(false);
                    setIsEnded(false);
                    setIsPlaying(true);
                  }}
                  onCanPlay={() => setIsBuffering(false)}
                  onPause={() => {
                    if (!isScrubbingRef.current) {
                      setIsPlaying(false);
                    }
                  }}
                  onEnded={advanceClip}
                  onError={handleVideoError}
                  className={activeClip?.segment.aspectRatio==="9:16"?"h-full aspect-[9/16] cursor-pointer object-cover":"h-full w-full cursor-pointer object-contain"}
                />

                {/* Top-left clip overlay badge */}
                {activeClip && (
                  <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-lg bg-black/65 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-md">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
                    <span className="max-w-[260px] truncate">
                      {activeClip.segment.label || t.noLabel}
                    </span>
                    <span className="tabular-nums text-white/65">
                      {formatTimecode(activeClip.startSec)}–{formatTimecode(activeClip.endSec)}
                    </span>
                  </div>
                )}

                {isEnded && !activeClipHasError && (
                  <div className="pointer-events-none absolute right-3 top-3 rounded-full bg-[var(--accent)]/90 px-2.5 py-0.5 text-[11px] font-medium text-white shadow">
                    {t.endedBadge}
                  </div>
                )}

                {/* Buffering overlay */}
                {isBuffering && !activeClipHasError && !runtimeError && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/35">
                    <div className="flex items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 text-[12px] text-white backdrop-blur-md">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                      <span>{t.loading}</span>
                    </div>
                  </div>
                )}

                {/* Runtime error overlay */}
                {runtimeError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/85 px-6 text-center text-white">
                    <AlertTriangle className="h-8 w-8 text-amber-400" />
                    <p className="text-[13px] font-medium">{t.runtimeError}</p>
                    <p className="max-w-md text-[11.5px] text-white/70">{runtimeError}</p>
                  </div>
                )}

                {/* Clip playback error overlay */}
                {!runtimeError && activeClipHasError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 px-6 text-center text-white backdrop-blur-xs">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/20 text-red-400">
                      <AlertTriangle className="h-5 w-5" />
                    </div>
                    <p className="max-w-sm text-[13px] font-medium">{t.clipError}</p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRetryClip}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-3 py-1.5 text-[12px] font-medium text-white transition-colors hover:bg-white/25"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {t.retry}
                      </button>
                      {safeIndex < clips.length - 1 && (
                        <button
                          type="button"
                          onClick={() => jumpToClip(safeIndex + 1, 0, true)}
                          className="btn-crimson inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-medium"
                        >
                          {t.skipNext}
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* ── Timeline Scrubber & Controls ── */}
              <div className="flex shrink-0 flex-col gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3">
                {/* Multi-clip proportional scrubber */}
                <div className="space-y-1.5">
                  <div
                    ref={scrubberRef}
                    role="slider"
                    tabIndex={0}
                    aria-label={t.scrubberLabel}
                    aria-valuemin={0}
                    aria-valuemax={Number(totalDuration.toFixed(2))}
                    aria-valuenow={Number(globalTime.toFixed(2))}
                    aria-valuetext={`${formatTimecode(globalTime)} / ${formatTimecode(totalDuration)}`}
                    onPointerDown={handleScrubStart}
                    onPointerMove={handleScrubMove}
                    onPointerUp={handleScrubEnd}
                    onPointerCancel={handleScrubEnd}
                    className="group relative flex h-6 cursor-pointer touch-none items-center select-none"
                  >
                    {/* Track segments */}
                    <div className="relative flex h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)] transition-all group-hover:h-2.5">
                      {clips.map((clip) => {
                        const widthPct =
                          totalDuration > 0 ? (clip.duration / totalDuration) * 100 : 0;
                        const isActive = clip.index === safeIndex;
                        const hasErr = Boolean(clipErrors[clip.segment.id]);
                        return (
                          <div
                            key={clip.segment.id}
                            style={{ width: `${widthPct}%` }}
                            className={`relative h-full border-r border-[var(--bg-surface)]/80 last:border-r-0 ${
                              hasErr
                                ? "bg-red-500/40"
                                : isActive
                                  ? "bg-[var(--accent)]/30"
                                  : "bg-[var(--border-strong)]/40"
                            }`}
                          />
                        );
                      })}
                      {/* Filled progress bar */}
                      <div
                        style={{ width: `${progressPct}%` }}
                        className="pointer-events-none absolute inset-y-0 left-0 bg-[var(--accent)]"
                      />
                    </div>
                    {/* Playhead knob */}
                    <div
                      style={{ left: `${progressPct}%` }}
                      className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--accent)] shadow-md transition-transform group-hover:scale-110"
                    />
                  </div>
                </div>

                {/* Transport controls row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Left: playback & clip buttons */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => jumpToClip(safeIndex - 1, 0)}
                      disabled={safeIndex <= 0}
                      title={t.prevClip}
                      aria-label={t.prevClip}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <SkipBack className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => seekGlobal(globalTime - 5)}
                      title={t.back5}
                      aria-label={t.back5}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={togglePlay}
                      disabled={!runtimeReady || Boolean(runtimeError)}
                      title={isEnded ? t.restart : isPlaying ? t.pause : t.play}
                      aria-label={isEnded ? t.restart : isPlaying ? t.pause : t.play}
                      className="btn-crimson flex h-9 w-9 items-center justify-center rounded-full"
                    >
                      {isEnded ? (
                        <RotateCcw className="h-4 w-4" />
                      ) : isPlaying ? (
                        <Pause className="h-4 w-4 fill-current" />
                      ) : (
                        <Play className="h-4 w-4 translate-x-[1px] fill-current" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => seekGlobal(globalTime + 5)}
                      title={t.forward5}
                      aria-label={t.forward5}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => jumpToClip(safeIndex + 1, 0)}
                      disabled={safeIndex >= clips.length - 1}
                      title={t.nextClip}
                      aria-label={t.nextClip}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] disabled:opacity-35"
                    >
                      <SkipForward className="h-4 w-4" />
                    </button>

                    <div className="ml-2 flex items-baseline gap-1 text-[12px] tabular-nums">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {formatTimecode(globalTime)}
                      </span>
                      <span className="text-[var(--text-muted)]">/</span>
                      <span className="text-[var(--text-muted)]">
                        {formatTimecode(totalDuration)}
                      </span>
                    </div>
                  </div>

                  {/* Right: volume & speed */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setMuted((prev) => !prev)}
                      title={muted ? t.unmute : t.mute}
                      aria-label={muted ? t.unmute : t.mute}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    >
                      {muted || volume <= 0 ? (
                        <VolumeX className="h-4 w-4" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={muted ? 0 : volume}
                      aria-label={t.volume}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setVolume(next);
                        if (next > 0 && muted) setMuted(false);
                      }}
                      className="hidden h-1.5 w-20 cursor-pointer accent-[var(--accent)] sm:block"
                    />
                    <button
                      type="button"
                      onClick={cycleSpeed}
                      title={t.speed}
                      aria-label={`${t.speed}: ${playbackRate}x`}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11.5px] font-semibold tabular-nums text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                    >
                      {playbackRate}x
                    </button>
                  </div>
                </div>

                {/* Compact clip strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {clips.map((clip) => {
                    const isActive = clip.index === safeIndex;
                    const hasErr = Boolean(clipErrors[clip.segment.id]);
                    return (
                      <button
                        key={clip.segment.id}
                        ref={isActive ? activeClipChipRef : null}
                        type="button"
                        onClick={() => jumpToClip(clip.index, 0, true)}
                        className={`flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-[11.5px] transition-colors ${
                          isActive
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]"
                            : hasErr
                              ? "border-red-500/40 bg-red-500/10 text-red-400"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <span
                          className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded px-1 text-[10px] font-semibold tabular-nums ${
                            isActive
                              ? "bg-[var(--accent)] text-white"
                              : "bg-[var(--bg-surface)] text-[var(--text-muted)]"
                          }`}
                        >
                          {clip.index + 1}
                        </span>
                        <span className="max-w-[130px] truncate font-medium">
                          {clip.segment.label || t.noLabel}
                        </span>
                        <span className="tabular-nums text-[var(--text-muted)]">
                          {formatDuration(clip.duration)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Keyboard hint */}
                <p className="hidden text-center text-[10.5px] text-[var(--text-muted)] sm:block">
                  {t.shortcutsHint}
                </p>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
