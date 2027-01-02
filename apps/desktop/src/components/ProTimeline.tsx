import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from "react";
import {
  AudioLines,
  Film,
  GripVertical,
  History,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Undo2,
  X,
  ZoomIn
} from "lucide-react";
import { apiRequest, getSegmentThumbUrl } from "../lib/api.ts";
import { clamp, formatDuration, formatTimecode } from "../lib/format.ts";
import type { Language, ProjectDetail, TimelineSegment } from "../lib/types.ts";

export interface ProTimelineProps {
  project: ProjectDetail;
  language: Language;
  segments: TimelineSegment[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onChange: (segments: TimelineSegment[]) => void;
  onSeek: (timeSec: number) => void;
}

interface LayoutClip {
  segment: TimelineSegment;
  index: number;
  startSec: number;
  endSec: number;
  duration: number;
  /** Visual start/end across all segments (for track positioning). */
  visualStart: number;
  visualEnd: number;
  /** Edit-timeline start/end across included segments only (for onSeek). */
  editStart: number;
  editEnd: number;
  mediaDuration: number;
}

interface DraftPayload {
  version: 1;
  savedAt: string;
  segments: TimelineSegment[];
}

interface TrimDragState {
  segmentId: string;
  edge: "start" | "end";
  startClientX: number;
  initialStartSec: number;
  initialEndSec: number;
  mediaDuration: number;
  baseSegments: TimelineSegment[];
}

interface WaveformState {
  peaks: number[];
  loading: boolean;
  error: boolean;
}

const MIN_SEGMENT_SEC = 0.5;
const MAX_HISTORY = 40;
const DRAFT_PREFIX = "atris-share:pro-timeline-draft:";
const ZOOM_SCALES = [1, 1.5, 2, 3, 5, 8, 12] as const;

const COPY = {
  tr: {
    title: "Pro Zaman Çizelgesi",
    cutsRow: "Kesitler",
    audioRow: "Ses",
    zoomRow: "Zoom",
    split: "Böl",
    splitHint: "Seçili kesiti oynatma başlığında veya ortada böl",
    zoomToggle: "Zoom",
    zoomHint: "Seçili kesitte zoom işaretini aç/kapat",
    undo: "Geri al",
    redo: "Yinele",
    fit: "Sığdır",
    zoomOut: "Uzaklaştır",
    zoomIn: "Yakınlaştır",
    empty: "Zaman çizelgesinde henüz kesit yok.",
    draftFound: "Yerel taslak bulundu",
    restoreDraft: "Geri yükle",
    discardDraft: "Sil",
    excluded: "Hariç",
    replayHint: "Oynatım konumuna gitmek için tıkla",
    waveformLoading: "Dalga formu yükleniyor…",
    waveformUnavailable: "Dalga formu yok",
    trimStart: "Başlangıcı kırp",
    trimEnd: "Bitişi kırp",
    dragReorder: "Sıralamak için sürükle",
    clips: "kesit"
  },
  en: {
    title: "Pro Timeline",
    cutsRow: "Cuts",
    audioRow: "Audio",
    zoomRow: "Zoom",
    split: "Split",
    splitHint: "Split selected cut at playhead or midpoint",
    zoomToggle: "Zoom",
    zoomHint: "Toggle zoom marker on selected cut",
    undo: "Undo",
    redo: "Redo",
    fit: "Fit",
    zoomOut: "Zoom out",
    zoomIn: "Zoom in",
    empty: "No segments on the timeline yet.",
    draftFound: "Local draft found",
    restoreDraft: "Restore",
    discardDraft: "Discard",
    excluded: "Excluded",
    replayHint: "Click to seek playback position",
    waveformLoading: "Loading waveform…",
    waveformUnavailable: "No waveform",
    trimStart: "Trim start",
    trimEnd: "Trim end",
    dragReorder: "Drag to reorder",
    clips: "cuts"
  }
} as const;

const waveformCache = new Map<string, number[]>();

function roundTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

function getRevisionKey(project: ProjectDetail): string {
  const activeRevision = project.revisions?.find((rev) => rev.isActive);
  return `${activeRevision?.id ?? "base"}_${project.updatedAt ?? ""}`;
}

function getDraftStorageKey(project: ProjectDetail): string {
  return `${DRAFT_PREFIX}${project.id}:${getRevisionKey(project)}`;
}

function cloneSegments(segments: TimelineSegment[]): TimelineSegment[] {
  return segments.map((seg) => ({ ...seg }));
}

function normalizeOrder(segments: TimelineSegment[]): TimelineSegment[] {
  return segments.map((seg, index) => ({
    ...seg,
    orderIndex: index
  }));
}

function serializeSegments(segments: TimelineSegment[]): string {
  return JSON.stringify(
    segments.map((s) => ({
      id: s.id,
      mediaId: s.mediaId,
      label: s.label,
      startSec: roundTenth(s.startSec),
      endSec: roundTenth(s.endSec),
      aspectRatio: s.aspectRatio,
      hookScore: s.hookScore,
      included: s.included,
      orderIndex: s.orderIndex,
      zoomAtSec: s.zoomAtSec ?? null
    }))
  );
}

function isValidDraftSegments(value: unknown): value is TimelineSegment[] {
  if (!Array.isArray(value)) return false;
  return value.every(
    (item) =>
      item &&
      typeof item === "object" &&
      typeof (item as TimelineSegment).id === "string" &&
      typeof (item as TimelineSegment).mediaId === "string" &&
      Number.isFinite((item as TimelineSegment).startSec) &&
      Number.isFinite((item as TimelineSegment).endSec)
  );
}

function readDraft(storageKey: string): DraftPayload | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraftPayload>;
    if (parsed?.version !== 1 || !isValidDraftSegments(parsed.segments)) {
      return null;
    }
    return {
      version: 1,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : "",
      segments: parsed.segments
    };
  } catch {
    return null;
  }
}

function writeDraft(storageKey: string, segments: TimelineSegment[]): void {
  try {
    const payload: DraftPayload = {
      version: 1,
      savedAt: new Date().toISOString(),
      segments: cloneSegments(segments)
    };
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function clearDraft(storageKey: string): void {
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // ignore
  }
}

function buildLayout(
  segments: TimelineSegment[],
  mediaDurationById: Map<string, number>
): {
  clips: LayoutClip[];
  totalVisualDuration: number;
  totalEditDuration: number;
} {
  const ordered = segments
    .map((segment, originalIndex) => ({ segment, originalIndex }))
    .sort((a, b) => {
      if (a.segment.orderIndex !== b.segment.orderIndex) {
        return a.segment.orderIndex - b.segment.orderIndex;
      }
      return a.originalIndex - b.originalIndex;
    });

  const clips: LayoutClip[] = [];
  let visualCursor = 0;
  let editCursor = 0;

  for (const { segment } of ordered) {
    const startSec = Number.isFinite(segment.startSec) ? Math.max(0, segment.startSec) : 0;
    const endSec = Number.isFinite(segment.endSec)
      ? Math.max(startSec + MIN_SEGMENT_SEC, segment.endSec)
      : startSec + MIN_SEGMENT_SEC;
    const duration = endSec - startSec;
    const knownMediaDur = mediaDurationById.get(segment.mediaId) ?? 0;
    const mediaDuration = Math.max(knownMediaDur, endSec);

    const visualStart = visualCursor;
    const visualEnd = visualCursor + duration;
    visualCursor = visualEnd;

    const editStart = editCursor;
    const editEnd = segment.included ? editCursor + duration : editCursor;
    editCursor = editEnd;

    clips.push({
      segment,
      index: clips.length,
      startSec,
      endSec,
      duration,
      visualStart,
      visualEnd,
      editStart,
      editEnd,
      mediaDuration
    });
  }

  return {
    clips,
    totalVisualDuration: visualCursor,
    totalEditDuration: editCursor
  };
}

function buildRulerTicks(totalDuration: number): number[] {
  if (totalDuration <= 0) return [0];
  const step =
    totalDuration <= 15
      ? 2
      : totalDuration <= 45
        ? 5
        : totalDuration <= 120
          ? 10
          : totalDuration <= 300
            ? 30
            : 60;
  const ticks: number[] = [];
  for (let t = 0; t < totalDuration; t += step) {
    ticks.push(t);
  }
  if (ticks[ticks.length - 1] !== totalDuration) {
    ticks.push(totalDuration);
  }
  return ticks;
}

function useMediaWaveforms(projectId: string, mediaIds: string[]): Record<string, WaveformState> {
  const [waveforms, setWaveforms] = useState<Record<string, WaveformState>>({});
  const mediaKey = mediaIds.slice().sort().join("|");

  useEffect(() => {
    if (!projectId || !mediaKey) return;
    const ids = mediaKey.split("|").filter(Boolean);
    let cancelled = false;

    const initial: Record<string, WaveformState> = {};
    const toFetch: string[] = [];

    for (const mediaId of ids) {
      const cacheKey = `${projectId}:${mediaId}`;
      const cached = waveformCache.get(cacheKey);
      if (cached) {
        initial[mediaId] = { peaks: cached, loading: false, error: false };
      } else {
        initial[mediaId] = { peaks: [], loading: true, error: false };
        toFetch.push(mediaId);
      }
    }

    setWaveforms((prev) => ({ ...prev, ...initial }));

    for (const mediaId of toFetch) {
      const cacheKey = `${projectId}:${mediaId}`;
      void apiRequest<{ peaks: number[] }>(
        `/api/v2/projects/${encodeURIComponent(projectId)}/media/${encodeURIComponent(mediaId)}/waveform`
      )
        .then((res) => {
          const peaks = Array.isArray(res?.peaks)
            ? res.peaks.map((n) => (Number.isFinite(n) ? clamp(n, 0, 1) : 0))
            : [];
          waveformCache.set(cacheKey, peaks);
          if (!cancelled) {
            setWaveforms((prev) => ({
              ...prev,
              [mediaId]: { peaks, loading: false, error: false }
            }));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setWaveforms((prev) => ({
              ...prev,
              [mediaId]: { peaks: [], loading: false, error: true }
            }));
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [projectId, mediaKey]);

  return waveforms;
}

interface SegmentWaveformProps {
  peaks: number[];
  startSec: number;
  endSec: number;
  mediaDuration: number;
  active: boolean;
  included: boolean;
  loading: boolean;
}

function SegmentWaveform({
  peaks,
  startSec,
  endSec,
  mediaDuration,
  active,
  included,
  loading
}: SegmentWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const midY = height / 2;
      const styles = getComputedStyle(canvas);
      const accentColor = styles.getPropertyValue("--accent").trim() || "#F43F5E";
      const mutedColor = styles.getPropertyValue("--text-muted").trim() || "#71717A";

      if (peaks.length === 0 || mediaDuration <= 0) {
        ctx.strokeStyle = mutedColor;
        ctx.globalAlpha = loading ? 0.25 : 0.38;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(width, midY);
        ctx.stroke();
        ctx.globalAlpha = 1;
        return;
      }

      const startIdx = clamp(Math.floor((startSec / mediaDuration) * peaks.length), 0, peaks.length - 1);
      const endIdx = clamp(Math.ceil((endSec / mediaDuration) * peaks.length), startIdx + 1, peaks.length);
      const sliceLen = endIdx - startIdx;
      const barStep = 3;
      const barWidth = 1.6;
      const maxHalf = Math.max(2, height * 0.44);

      ctx.fillStyle = active ? accentColor : mutedColor;
      ctx.globalAlpha = !included ? 0.28 : active ? 0.92 : 0.65;

      for (let x = 0; x < width; x += barStep) {
        const bStart = startIdx + Math.floor((x / width) * sliceLen);
        const bEnd = Math.min(endIdx, Math.max(bStart + 1, startIdx + Math.ceil(((x + barStep) / width) * sliceLen)));
        let peak = 0;
        for (let i = bStart; i < bEnd; i += 1) {
          const val = peaks[i] ?? 0;
          if (val > peak) peak = val;
        }
        const halfH = Math.max(1, peak * maxHalf);
        ctx.fillRect(x, midY - halfH, barWidth, halfH * 2);
      }

      ctx.globalAlpha = 1;
    };

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [active, endSec, included, loading, mediaDuration, peaks, startSec]);

  return <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />;
}

export function ProTimeline({
  project,
  language,
  segments,
  selectedId,
  onSelect,
  onChange,
  onSeek
}: ProTimelineProps) {
  const t = COPY[language];
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const draftTimerRef = useRef<number | null>(null);
  const trimStateRef = useRef<TrimDragState | null>(null);
  const lastSavedKeyRef = useRef<string>("");

  const [zoomScale, setZoomScale] = useState<number>(segments.length>35?3:1);
  const [playheadEditSec, setPlayheadEditSec] = useState<number>(0);
  const [past, setPast] = useState<TimelineSegment[][]>([]);
  const [future, setFuture] = useState<TimelineSegment[][]>([]);
  const [draft, setDraft] = useState<DraftPayload | null>(null);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const [trimmingId, setTrimmingId] = useState<string | null>(null);

  const storageKey = useMemo(() => getDraftStorageKey(project), [project]);

  const mediaDurationById = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of project.media ?? []) {
      if (item.id && Number.isFinite(item.durationSec) && item.durationSec > 0) {
        map.set(item.id, item.durationSec);
      }
    }
    return map;
  }, [project.media]);

  const { clips, totalVisualDuration, totalEditDuration } = useMemo(
    () => buildLayout(segments, mediaDurationById),
    [mediaDurationById, segments]
  );

  const uniqueMediaIds = useMemo(
    () => Array.from(new Set(segments.map((s) => s.mediaId).filter(Boolean))),
    [segments]
  );

  const waveforms = useMediaWaveforms(project.id, uniqueMediaIds);

  const selectedClip = useMemo(
    () => clips.find((c) => c.segment.id === selectedId) ?? clips[0] ?? null,
    [clips, selectedId]
  );

  const rulerTicks = useMemo(
    () => buildRulerTicks(totalVisualDuration),
    [totalVisualDuration]
  );

  /* ── Scope history and check local draft on project/revision switch ── */
  useEffect(() => {
    setPast([]);
    setFuture([]);
    setPlayheadEditSec(0);
    lastSavedKeyRef.current = storageKey;

    const saved = readDraft(storageKey);
    if (saved && serializeSegments(saved.segments) !== serializeSegments(segments)) {
      setDraft(saved);
    } else {
      setDraft(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  useEffect(() => {
    return () => {
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
        draftTimerRef.current = null;
      }
    };
  }, []);

  /* ── Persist draft helper ── */
  const scheduleDraftSave = useCallback(
    (nextSegments: TimelineSegment[]) => {
      if (draftTimerRef.current !== null) {
        window.clearTimeout(draftTimerRef.current);
      }
      draftTimerRef.current = window.setTimeout(() => {
        draftTimerRef.current = null;
        if (lastSavedKeyRef.current === storageKey) {
          writeDraft(storageKey, nextSegments);
        }
      }, 250);
    },
    [storageKey]
  );

  /* ── Commit mutation with undo stack & draft save ── */
  const commitChange = useCallback(
    (nextRaw: TimelineSegment[], prevSnapshot: TimelineSegment[] = segments) => {
      const next = normalizeOrder(cloneSegments(nextRaw));
      setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), cloneSegments(prevSnapshot)]);
      setFuture([]);
      setDraft(null);
      scheduleDraftSave(next);
      onChange(next);
    },
    [onChange, scheduleDraftSave, segments]
  );

  /* ── Undo / Redo ── */
  const handleUndo = useCallback(() => {
    setPast((prev) => {
      if (prev.length === 0) return prev;
      const previous = prev[prev.length - 1]!;
      const rest = prev.slice(0, -1);
      setFuture((f) => [cloneSegments(segments), ...f.slice(0, MAX_HISTORY - 1)]);
      scheduleDraftSave(previous);
      onChange(cloneSegments(previous));
      return rest;
    });
  }, [onChange, scheduleDraftSave, segments]);

  const handleRedo = useCallback(() => {
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[0]!;
      const rest = prev.slice(1);
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), cloneSegments(segments)]);
      scheduleDraftSave(next);
      onChange(cloneSegments(next));
      return rest;
    });
  }, [onChange, scheduleDraftSave, segments]);

  /* ── Draft recovery actions ── */
  const handleRestoreDraft = useCallback(() => {
    if (!draft) return;
    commitChange(draft.segments);
    setDraft(null);
  }, [commitChange, draft]);

  const handleDiscardDraft = useCallback(() => {
    clearDraft(storageKey);
    setDraft(null);
  }, [storageKey]);

  /* ── Convert edit second <-> visual track percentage ── */
  const playheadVisualSec = useMemo(() => {
    if (clips.length === 0 || totalVisualDuration <= 0) return 0;
    const targetEdit = clamp(playheadEditSec, 0, totalEditDuration);
    for (const clip of clips) {
      if (!clip.segment.included) continue;
      if (targetEdit <= clip.editEnd || clip === clips[clips.length - 1]) {
        const offset = clamp(targetEdit - clip.editStart, 0, clip.duration);
        return clip.visualStart + offset;
      }
    }
    return 0;
  }, [clips, playheadEditSec, totalEditDuration, totalVisualDuration]);

  const seekAtVisualSec = useCallback(
    (visualSec: number) => {
      if (clips.length === 0 || totalVisualDuration <= 0) return;
      const clampedVisual = clamp(visualSec, 0, totalVisualDuration);
      const clip =
        clips.find((c) => clampedVisual >= c.visualStart && clampedVisual <= c.visualEnd) ??
        clips[clips.length - 1]!;
      const offset = clamp(clampedVisual - clip.visualStart, 0, clip.duration);
      const editSec = clip.segment.included
        ? clamp(clip.editStart + offset, 0, totalEditDuration)
        : clamp(clip.editStart, 0, totalEditDuration);
      setPlayheadEditSec(roundTenth(editSec));
      onSeek(roundTenth(editSec));
    },
    [clips, onSeek, totalEditDuration, totalVisualDuration]
  );

  const handleTrackSeekPointer = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target.closest("[data-trim-handle='true']")) return;
      const el = trackAreaRef.current;
      if (!el || totalVisualDuration <= 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      seekAtVisualSec(ratio * totalVisualDuration);
    },
    [seekAtVisualSec, totalVisualDuration]
  );

  /* ── Split selected segment ── */
  const handleSplit = useCallback(() => {
    if (!selectedClip) return;
    const { segment, startSec, endSec, duration, editStart, editEnd } = selectedClip;
    if (clips.length >= 100 || segment.assetPath || duration < MIN_SEGMENT_SEC * 2) return;

    let splitOffset = duration / 2;
    if (
      segment.included &&
      playheadEditSec > editStart + MIN_SEGMENT_SEC &&
      playheadEditSec < editEnd - MIN_SEGMENT_SEC
    ) {
      splitOffset = playheadEditSec - editStart;
    }
    const splitPoint = roundTenth(clamp(startSec + splitOffset, startSec + MIN_SEGMENT_SEC, endSec - MIN_SEGMENT_SEC));
    if (splitPoint - startSec < MIN_SEGMENT_SEC || endSec - splitPoint < MIN_SEGMENT_SEC) return;

    const zoomAt = segment.zoomAtSec ?? null;
    const firstZoom = zoomAt !== null && zoomAt < splitPoint ? zoomAt : null;
    const secondZoom = zoomAt !== null && zoomAt >= splitPoint ? zoomAt : null;

    const firstHalf: TimelineSegment = {
      ...segment,
      endSec: splitPoint,
      transition:segment.transition==="ramp"?null:segment.transition ?? null,
      zoomAtSec: firstZoom
    };
    const secondHalf: TimelineSegment = {
      ...segment,
      id: crypto.randomUUID(),
      label: `${(segment.label || "Clip").slice(0,196)} (2)`,
      startSec: splitPoint,
      endSec,
      transition:null,
      zoomAtSec: secondZoom
    };

    const ordered = clips.map((c) => c.segment);
    const idx = ordered.findIndex((s) => s.id === segment.id);
    if (idx === -1) return;

    const next = [...ordered.slice(0, idx), firstHalf, secondHalf, ...ordered.slice(idx + 1)];
    commitChange(next);
    onSelect(secondHalf.id);
  }, [clips, commitChange, onSelect, playheadEditSec, selectedClip]);

  /* ── Toggle zoom marker on segment ── */
  const handleToggleZoom = useCallback(
    (targetClip: LayoutClip | null = selectedClip, overrideSourceSec?: number) => {
      if (!targetClip) return;
      const { segment, startSec, endSec, editStart, editEnd } = targetClip;
      const currentZoom = segment.zoomAtSec ?? null;

      let nextZoom: number | null;
      if (overrideSourceSec !== undefined) {
        nextZoom = roundTenth(clamp(overrideSourceSec, startSec, endSec));
      } else if (currentZoom !== null) {
        nextZoom = null;
      } else if (segment.included && playheadEditSec >= editStart && playheadEditSec <= editEnd) {
        nextZoom = roundTenth(clamp(startSec + (playheadEditSec - editStart), startSec, endSec));
      } else {
        nextZoom = roundTenth((startSec + endSec) / 2);
      }

      const ordered = clips.map((c) =>
        c.segment.id === segment.id ? { ...c.segment, zoomAtSec: nextZoom } : { ...c.segment }
      );
      commitChange(ordered);
      onSelect(segment.id);
    },
    [clips, commitChange, onSelect, playheadEditSec, selectedClip]
  );

  /* ── Trim handle pointer drag ── */
  const handleTrimStart = useCallback(
    (
      e: ReactPointerEvent<HTMLButtonElement>,
      clip: LayoutClip,
      edge: "start" | "end"
    ) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setTrimmingId(clip.segment.id);
      onSelect(clip.segment.id);
      trimStateRef.current = {
        segmentId: clip.segment.id,
        edge,
        startClientX: e.clientX,
        initialStartSec: clip.startSec,
        initialEndSec: clip.endSec,
        mediaDuration: clip.mediaDuration,
        baseSegments: cloneSegments(clips.map((c) => c.segment))
      };
    },
    [clips, onSelect]
  );

  const handleTrimMove = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = trimStateRef.current;
      const el = trackAreaRef.current;
      if (!drag || !el || totalVisualDuration <= 0) return;
      e.stopPropagation();

      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const deltaSec = ((e.clientX - drag.startClientX) / rect.width) * totalVisualDuration;

      const updated = drag.baseSegments.map((seg) => {
        if (seg.id !== drag.segmentId) return seg;
        if (drag.edge === "start") {
          const nextStart = roundTenth(
            clamp(drag.initialStartSec + deltaSec, 0, drag.initialEndSec - MIN_SEGMENT_SEC)
          );
          const nextZoom =
            seg.zoomAtSec != null ? clamp(seg.zoomAtSec, nextStart, seg.endSec) : null;
          return { ...seg, startSec: nextStart, zoomAtSec: nextZoom };
        }
        const maxEnd = drag.mediaDuration > 0 ? drag.mediaDuration : drag.initialEndSec;
        const nextEnd = roundTenth(
          clamp(drag.initialEndSec + deltaSec, drag.initialStartSec + MIN_SEGMENT_SEC, maxEnd)
        );
        const nextZoom =
          seg.zoomAtSec != null ? clamp(seg.zoomAtSec, seg.startSec, nextEnd) : null;
        return { ...seg, endSec: nextEnd, zoomAtSec: nextZoom };
      });

      onChange(normalizeOrder(updated));
    },
    [onChange, totalVisualDuration]
  );

  const handleTrimEnd = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = trimStateRef.current;
      if (!drag) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      trimStateRef.current = null;
      setTrimmingId(null);

      const changed = serializeSegments(segments) !== serializeSegments(drag.baseSegments);
      if (changed) {
        setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), drag.baseSegments]);
        setFuture([]);
        scheduleDraftSave(segments);
      }
    },
    [scheduleDraftSave, segments]
  );

  /* ── Drag-to-reorder segments ── */
  const handleDragStart = useCallback(
    (e: ReactDragEvent<HTMLDivElement>, segmentId: string) => {
      if (trimmingId) {
        e.preventDefault();
        return;
      }
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", segmentId);
      setDraggedId(segmentId);
      onSelect(segmentId);
    },
    [onSelect, trimmingId]
  );

  const handleDragOver = useCallback((e: ReactDragEvent<HTMLDivElement>, targetIndex: number) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    setDropTargetIndex(targetIndex);
  }, []);

  const handleDrop = useCallback(
    (e: ReactDragEvent<HTMLDivElement>, targetIndex: number) => {
      e.preventDefault();
      const sourceId = draggedId || e.dataTransfer.getData("text/plain");
      setDraggedId(null);
      setDropTargetIndex(null);
      if (!sourceId) return;

      const ordered = clips.map((c) => c.segment);
      const fromIndex = ordered.findIndex((s) => s.id === sourceId);
      if (fromIndex === -1 || fromIndex === targetIndex) return;

      const next = [...ordered];
      const [moved] = next.splice(fromIndex, 1);
      if (!moved) return;
      next.splice(targetIndex, 0, moved);
      commitChange(next);
    },
    [clips, commitChange, draggedId]
  );

  const handleDragEnd = useCallback(() => {
    setDraggedId(null);
    setDropTargetIndex(null);
  }, []);

  /* ── Keyboard shortcuts scoped to the timeline ── */
  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLElement>) => {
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

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (mod && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
      } else if (e.altKey && selectedClip && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        const targetIndex = clamp(selectedClip.index + dir, 0, clips.length - 1);
        if (targetIndex === selectedClip.index) return;
        const ordered = clips.map((c) => c.segment);
        const next = [...ordered];
        const [moved] = next.splice(selectedClip.index, 1);
        if (!moved) return;
        next.splice(targetIndex, 0, moved);
        commitChange(next);
      }
    },
    [clips, commitChange, handleRedo, handleUndo, selectedClip]
  );

  /* ── Scale controls ── */
  const stepZoom = useCallback((dir: -1 | 1) => {
    setZoomScale((prev) => {
      const idx = ZOOM_SCALES.indexOf(prev as (typeof ZOOM_SCALES)[number]);
      const nextIdx = clamp((idx === -1 ? 0 : idx) + dir, 0, ZOOM_SCALES.length - 1);
      return ZOOM_SCALES[nextIdx] ?? 1;
    });
  }, []);

  const canSplit = Boolean(clips.length<100 && selectedClip && !selectedClip.segment.assetPath && selectedClip.duration >= MIN_SEGMENT_SEC * 2);
  const priorClip = selectedClip ? clips.slice(0,selectedClip.index).reverse().find(c=>c.segment.included) : undefined;
  const following = selectedClip ? clips.slice(selectedClip.index+1).find(c=>c.segment.included) : undefined;
  const canBridge = !!(priorClip && !priorClip.segment.assetPath && !priorClip.segment.transition &&
    priorClip.duration>=1 && selectedClip && selectedClip.duration>=1 && selectedClip.segment.included);
  const selectedHasZoom = selectedClip?.segment.zoomAtSec != null;
  const playheadPct =
    totalVisualDuration > 0 ? clamp((playheadVisualSec / totalVisualDuration) * 100, 0, 100) : 0;
  const innerWidthPct = `${zoomScale * 100}%`;

  return (
    <section
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label={t.title}
      className="studio-island flex max-h-[244px] w-full flex-col overflow-hidden p-2 text-[11px] text-[var(--text-secondary)] focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]/60"
    >
      {/* ── Compact Toolbar (~32px) ── */}
      <div className="mb-1.5 flex shrink-0 flex-wrap items-center justify-between gap-1.5 px-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold text-[var(--text-primary)]">{t.title}</span>
          <span className="shrink-0 rounded-md bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--text-secondary)]">
            {clips.length} {t.clips} · {formatDuration(totalEditDuration)}
          </span>
          <span className="hidden shrink-0 text-[10px] tabular-nums text-[var(--text-muted)] sm:inline">
            {formatTimecode(playheadEditSec)}
          </span>
        </div>

        {/* Inline draft recovery badge */}
        {draft && (
          <div className="flex items-center gap-1 rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)]">
            <History className="size-3 shrink-0 text-[var(--accent)]" />
            <span className="hidden sm:inline">{t.draftFound}</span>
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="rounded px-1 font-semibold text-[var(--accent)] hover:underline"
            >
              {t.restoreDraft}
            </button>
            <button
              type="button"
              onClick={handleDiscardDraft}
              aria-label={t.discardDraft}
              className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="size-3" />
            </button>
          </div>
        )}

        <select aria-label={language==="tr"?"Render efekti":"Render effect"} title={language==="tr"?"Dışa aktarımda uygulanır":"Applied at export"}
          className="max-w-[145px] rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 py-1 text-[10px]"
          value={selectedClip?.segment.transition ?? ""} disabled={!selectedClip || !!selectedClip.segment.assetPath}
          onChange={e=>{
            const transition=(e.currentTarget.value||null) as TimelineSegment["transition"];
            commitChange(segments.map(s=>s.id===selectedClip?.segment.id ? {...s,transition:transition??null}:s));
          }}>
          <option value="">{language==="tr"?"Render efekti":"Render effect"}</option>
          <option value="ramp" disabled={!selectedClip || selectedClip.duration<2 || following?.segment.transition==="l" || following?.segment.transition==="j"}>{language==="tr"?"Hız rampası":"Speed ramp"}</option>
          <option value="j" disabled={!canBridge || (selectedClip?.startSec ?? 0)<0.25 || !!following?.segment.transition}>{language==="tr"?"J · Ses önce":"J · Audio first"}</option>
          <option value="l" disabled={!canBridge || (priorClip?.mediaDuration ?? 0)-(priorClip?.endSec ?? 0)<0.25 || !!following?.segment.transition}>{language==="tr"?"L · Ses sonra":"L · Audio trails"}</option>
        </select>
        {/* Editing & Zoom controls */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!canSplit}
            onClick={handleSplit}
            title={t.splitHint}
            className="inline-flex h-6 items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 text-[10.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] disabled:opacity-40"
          >
            <Scissors className="size-3" />
            <span className="hidden sm:inline">{t.split}</span>
          </button>

          <button
            type="button"
            disabled={!selectedClip}
            aria-pressed={selectedHasZoom}
            onClick={() => handleToggleZoom(selectedClip)}
            title={t.zoomHint}
            className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium transition-colors disabled:opacity-40 ${
              selectedHasZoom
                ? "border-[var(--accent)]/60 bg-[var(--accent-soft)] text-[var(--accent)]"
                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)]"
            }`}
          >
            <ZoomIn className="size-3" />
            <span className="hidden sm:inline">{t.zoomToggle}</span>
          </button>

          <div className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={past.length === 0}
            onClick={handleUndo}
            title={`${t.undo} (Ctrl+Z)`}
            aria-label={t.undo}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35"
          >
            <Undo2 className="size-3" />
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={handleRedo}
            title={`${t.redo} (Ctrl+Y)`}
            aria-label={t.redo}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35"
          >
            <Redo2 className="size-3" />
          </button>

          <div className="mx-0.5 h-3.5 w-px bg-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={zoomScale <= ZOOM_SCALES[0]}
            onClick={() => stepZoom(-1)}
            aria-label={t.zoomOut}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35"
          >
            <Minus className="size-3" />
          </button>
          <button
            type="button"
            onClick={() => setZoomScale(1)}
            className="inline-flex h-6 min-w-[34px] items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-1 text-[10px] font-medium tabular-nums text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {zoomScale === 1 ? t.fit : `${zoomScale}×`}
          </button>
          <button
            type="button"
            disabled={zoomScale >= ZOOM_SCALES[ZOOM_SCALES.length - 1]!}
            onClick={() => stepZoom(1)}
            aria-label={t.zoomIn}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:border-[var(--border-strong)] disabled:opacity-35"
          >
            <Plus className="size-3" />
          </button>
        </div>
      </div>

      {/* ── Empty State ── */}
      {clips.length === 0 ? (
        <div className="flex h-[120px] items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-4 text-center text-[11.5px] text-[var(--text-muted)]">
          {t.empty}
        </div>
      ) : (
        /* ── Multi-Row Track Grid (~164px total height) ── */
        <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70">
          {/* Sticky Left Track Headers */}
          <div className="flex w-[58px] shrink-0 flex-col border-r border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 sm:w-[70px]">
            <div className="h-[20px] shrink-0 border-b border-[var(--border-subtle)]" />
            <div className="flex h-[54px] shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] px-1.5 text-[10px] font-medium text-[var(--text-secondary)]">
              <Film className="size-3 shrink-0 text-[var(--accent)]" />
              <span className="truncate">{t.cutsRow}</span>
            </div>
            <div className="flex h-[52px] shrink-0 items-center gap-1 border-b border-[var(--border-subtle)] px-1.5 text-[10px] font-medium text-[var(--text-secondary)]">
              <AudioLines className="size-3 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate">{t.audioRow}</span>
            </div>
            <div className="flex h-[34px] shrink-0 items-center gap-1 px-1.5 text-[10px] font-medium text-[var(--text-secondary)]">
              <RotateCcw className="size-3 shrink-0 text-[var(--text-muted)]" />
              <span className="truncate">{t.zoomRow}</span>
            </div>
          </div>

          {/* Horizontally Scrollable Tracks */}
          <div ref={scrollAreaRef} className="min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
            <div
              ref={trackAreaRef}
              onPointerDown={handleTrackSeekPointer}
              style={{ width: innerWidthPct, minWidth: "100%" }}
              className="relative flex flex-col select-none"
            >
              {/* Playhead vertical cursor */}
              <div
                style={{ left: `${playheadPct}%` }}
                className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-[var(--accent)]"
              >
                <div className="absolute -left-[4px] top-0 h-2.5 w-[9px] rounded-b-sm bg-[var(--accent)]" />
              </div>

              {/* Row 0: Time Ruler (20px) */}
              <div className="relative h-[20px] shrink-0 cursor-pointer border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40">
                {rulerTicks.map((tick) => {
                  const pct = totalVisualDuration > 0 ? (tick / totalVisualDuration) * 100 : 0;
                  const isEnd = tick === totalVisualDuration;
                  return (
                    <div
                      key={tick}
                      style={{ left: `${pct}%` }}
                      className={`absolute top-0 flex h-full flex-col justify-between ${
                        isEnd ? "-translate-x-full items-end" : "items-start"
                      }`}
                    >
                      <span className="h-1.5 w-px bg-[var(--border-strong)]" />
                      <span className="px-1 text-[9.5px] leading-none tabular-nums text-[var(--text-muted)]">
                        {formatDuration(tick)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Row 1: Video Cuts (54px) */}
              <div className="relative flex h-[54px] shrink-0 items-center border-b border-[var(--border-subtle)] px-0 py-1">
                {clips.map((clip) => {
                  const widthPct =
                    totalVisualDuration > 0 ? (clip.duration / totalVisualDuration) * 100 : 0;
                  const isSelected = selectedClip?.segment.id === clip.segment.id;
                  const isDragging = draggedId === clip.segment.id;
                  const isDropTarget = dropTargetIndex === clip.index && draggedId !== clip.segment.id;
                  const thumbUrl = !project.segments.some(saved=>saved.id===clip.segment.id) || clip.segment.id.startsWith("proposal:")
                    ? ""
                    : getSegmentThumbUrl(project.id, clip.segment.id);

                  return (
                    <div
                      key={clip.segment.id}
                      draggable={!trimmingId}
                      onDragStart={(e) => handleDragStart(e, clip.segment.id)}
                      onDragOver={(e) => handleDragOver(e, clip.index)}
                      onDrop={(e) => handleDrop(e, clip.index)}
                      onDragEnd={handleDragEnd}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelect(clip.segment.id);
                        seekAtVisualSec(clip.visualStart);
                      }}
                      style={{ width: `${widthPct}%` }}
                      title={`${clip.segment.label || t.cutsRow} · ${formatDuration(clip.startSec)}–${formatDuration(clip.endSec)}`}
                      className={`group relative flex h-full min-w-0 shrink-0 cursor-pointer flex-col justify-between overflow-hidden rounded-lg border px-0 py-1 transition-all ${
                        isSelected
                          ? "z-10 border-[var(--accent)] bg-[var(--accent-soft)] shadow-sm"
                          : "border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]"
                      } ${!clip.segment.included ? "border-dashed opacity-50" : ""} ${
                        isDragging ? "opacity-40" : ""
                      } ${isDropTarget ? "ring-2 ring-[var(--accent)]/70" : ""}`}
                    >
                      {/* Subtle thumbnail background */}
                      {thumbUrl && (
                        <img
                          src={thumbUrl}
                          alt=""
                          aria-hidden="true"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
                        />
                      )}

                      {/* Left trim handle */}
                      <button
                        type="button"
                        data-trim-handle="true"
                        aria-label={t.trimStart}
                        onPointerDown={(e) => handleTrimStart(e, clip, "start")}
                        onPointerMove={handleTrimMove}
                        onPointerUp={handleTrimEnd}
                        onPointerCancel={handleTrimEnd}
                        className="absolute bottom-0 left-0 top-0 z-20 flex w-2 cursor-ew-resize items-center justify-center bg-transparent transition-colors hover:bg-[var(--accent)]/35"
                      >
                        <span className="h-4 w-0.5 rounded-full bg-[var(--text-muted)] opacity-0 group-hover:opacity-100" />
                      </button>

                      {/* Right trim handle */}
                      <button
                        type="button"
                        data-trim-handle="true"
                        aria-label={t.trimEnd}
                        onPointerDown={(e) => handleTrimStart(e, clip, "end")}
                        onPointerMove={handleTrimMove}
                        onPointerUp={handleTrimEnd}
                        onPointerCancel={handleTrimEnd}
                        className="absolute bottom-0 right-0 top-0 z-20 flex w-2 cursor-ew-resize items-center justify-center bg-transparent transition-colors hover:bg-[var(--accent)]/35"
                      >
                        <span className="h-4 w-0.5 rounded-full bg-[var(--text-muted)] opacity-0 group-hover:opacity-100" />
                      </button>

                      <div className="relative z-10 flex min-w-0 items-center gap-1 pl-0.5">
                        <GripVertical
                          className="size-3 shrink-0 text-[var(--text-muted)] opacity-60 group-hover:opacity-100"
                          aria-hidden="true"
                        />
                        <span className="truncate text-[10.5px] font-medium text-[var(--text-primary)]">
                          {clip.segment.label || `#${clip.index + 1}`}
                        </span>
                      </div>

                      <div className="relative z-10 flex items-center justify-between gap-1 pl-1 pr-0.5 text-[9.5px] tabular-nums text-[var(--text-muted)]">
                        <span className="truncate">
                          {formatDuration(clip.duration)}
                          {!clip.segment.included ? ` · ${t.excluded}` : ""}
                        </span>
                        {clip.segment.zoomAtSec != null && (
                          <span className="shrink-0 rounded bg-[var(--accent)]/15 px-1 text-[8.5px] font-semibold text-[var(--accent)]">
                            ⊕
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Row 2: Real Audio Waveform (52px) */}
              <div className="relative flex h-[52px] shrink-0 cursor-pointer items-stretch border-b border-[var(--border-subtle)]">
                {clips.map((clip) => {
                  const widthPct =
                    totalVisualDuration > 0 ? (clip.duration / totalVisualDuration) * 100 : 0;
                  const wf = waveforms[clip.segment.mediaId];
                  const isSelected = selectedClip?.segment.id === clip.segment.id;

                  return (
                    <div
                      key={`wf-${clip.segment.id}`}
                      style={{ width: `${widthPct}%` }}
                      title={
                        wf?.loading
                          ? t.waveformLoading
                          : wf?.error || (wf && wf.peaks.length === 0)
                            ? t.waveformUnavailable
                            : `${formatDuration(clip.startSec)}–${formatDuration(clip.endSec)}`
                      }
                      className={`relative min-w-0 shrink-0 overflow-hidden border-r border-[var(--border-subtle)]/70 px-0.5 py-1 ${
                        isSelected ? "bg-[var(--accent-soft)]/50" : "bg-[var(--bg-surface)]/40"
                      }`}
                    >
                      <SegmentWaveform
                        peaks={wf?.peaks ?? []}
                        startSec={clip.startSec}
                        endSec={clip.endSec}
                        mediaDuration={clip.mediaDuration}
                        active={isSelected}
                        included={clip.segment.included}
                        loading={Boolean(wf?.loading)}
                      />
                    </div>
                  );
                })}
              </div>

              {/* Row 3: Zoom / Replay Lane (34px) */}
              <div
                title={t.replayHint}
                className="relative flex h-[34px] shrink-0 cursor-pointer items-center"
              >
                {clips.map((clip) => {
                  const widthPct =
                    totalVisualDuration > 0 ? (clip.duration / totalVisualDuration) * 100 : 0;
                  const isSelected = selectedClip?.segment.id === clip.segment.id;
                  const zoomAt = clip.segment.zoomAtSec ?? null;
                  const zoomRelPct =
                    zoomAt !== null && clip.duration > 0
                      ? clamp(((zoomAt - clip.startSec) / clip.duration) * 100, 4, 96)
                      : null;

                  return (
                    <div
                      key={`zm-${clip.segment.id}`}
                      style={{ width: `${widthPct}%` }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        const rect = e.currentTarget.getBoundingClientRect();
                        const rel = rect.width > 0 ? clamp((e.clientX - rect.left) / rect.width, 0, 1) : 0.5;
                        handleToggleZoom(clip, clip.startSec + rel * clip.duration);
                      }}
                      className={`relative flex h-full min-w-0 shrink-0 items-center border-r border-[var(--border-subtle)]/60 ${
                        isSelected ? "bg-[var(--accent-soft)]/30" : ""
                      }`}
                    >
                      {zoomRelPct !== null && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelect(clip.segment.id);
                            const offset = clamp((zoomAt ?? clip.startSec) - clip.startSec, 0, clip.duration);
                            seekAtVisualSec(clip.visualStart + offset);
                          }}
                          style={{ left: `${zoomRelPct}%` }}
                          title={`Zoom · ${formatTimecode(zoomAt ?? clip.startSec)}`}
                          className="absolute z-10 inline-flex h-5 -translate-x-1/2 items-center gap-0.5 rounded-full border border-[var(--accent)]/60 bg-[var(--accent-soft)] px-0.5 text-[9px] font-semibold tabular-nums text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                        >
                          <ZoomIn className="size-2.5" />
                          {widthPct*zoomScale>9 && <span>{formatDuration(clip.editStart+(zoomAt ?? clip.startSec)-clip.startSec)}</span>}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
