import type { VerticalFramingMode, ZoomStyle } from "./types.ts";

export type EditStyle = "balanced" | "gaming" | "dynamic" | "natural";
export type EditCaptions = "off" | "important" | "all";
export type EditSfx = "off" | "subtle" | "punchy";
export type EditApproval = "review" | "auto";

export const DEFAULT_CUSTOM_SFX_GAIN = 0.35;
export const MIN_CUSTOM_SFX_GAIN = 0.05;
export const MAX_CUSTOM_SFX_GAIN = 1.0;

export const DEFAULT_ZOOM_STRENGTH = 1.3;
export const MIN_ZOOM_STRENGTH = 1.1;
export const MAX_ZOOM_STRENGTH = 1.65;

export const DEFAULT_SHORTS_COUNT = 5;
export const MIN_SHORTS_COUNT = 1;
export const MAX_SHORTS_COUNT = 15;

export interface EditPreferences {
  overlayId?: string | null;
  style: EditStyle | null;
  captions: EditCaptions | null;
  animatedCaptions?: boolean;
  sfx: EditSfx | null;
  customSoundId: string | null;
  customSoundGain: number;
  autoZoom: boolean;
  autoReplay: boolean;
  framingMode: VerticalFramingMode;
  zoomStyle: ZoomStyle;
  zoomStrength: number;
  shortsCount: number;
  glossary: string[];
  approval?: EditApproval | null;
}

export const EMPTY_EDIT_PREFERENCES: EditPreferences = {
  style: null,
  captions: null,
  animatedCaptions: false,
  sfx: null,
  customSoundId: null,
  customSoundGain: DEFAULT_CUSTOM_SFX_GAIN,
  autoZoom: false,
  autoReplay: false,
  framingMode: "roomy_crop",
  zoomStyle: "off",
  zoomStrength: DEFAULT_ZOOM_STRENGTH,
  shortsCount: DEFAULT_SHORTS_COUNT,
  glossary: [],
  approval: null
};

const STYLE_LINE_PREFIX = "[Edit Style]";
const CAPTIONS_LINE_PREFIX = "[Captions]";
const ANIMATED_CAPTIONS_LINE_PREFIX = "[Animated Captions]";
const SFX_LINE_PREFIX = "[SFX]";
const CUSTOM_SFX_LINE_PREFIX = "[Custom SFX]";
const AUTO_ZOOM_LINE_PREFIX = "[Auto Zoom]";
const AUTO_REPLAY_LINE_PREFIX = "[Auto Replay]";
const FRAMING_LINE_PREFIX = "[Framing]";
const ZOOM_STYLE_LINE_PREFIX = "[Zoom Style]";
const ZOOM_STRENGTH_LINE_PREFIX = "[Zoom Strength]";
const SHORTS_COUNT_LINE_PREFIX = "[Shorts Count]";
const GLOSSARY_LINE_PREFIX = "[Glossary]";
const APPROVAL_LINE_PREFIX = "[Approval]";

const CUSTOM_SOUND_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

const STYLE_INSTRUCTIONS: Record<EditStyle, string> = {
  balanced: `${STYLE_LINE_PREFIX} Balanced pacing and clean cuts for broad retention.`,
  gaming: `${STYLE_LINE_PREFIX} Gaming-focused pacing with reactive highlights, tight dead-air cuts, and energetic transitions.`,
  dynamic: `${STYLE_LINE_PREFIX} Dynamic, fast-paced editing with punchy cuts, pattern interrupts, and rhythmic flow.`,
  natural: `${STYLE_LINE_PREFIX} Natural, minimally edited flow preserving authentic timing and conversation.`
};

const CAPTIONS_INSTRUCTIONS: Record<EditCaptions, string> = {
  off: `${CAPTIONS_LINE_PREFIX} Off — do not plan or request on-screen captions/subtitles.`,
  important: `${CAPTIONS_LINE_PREFIX} Important moments only — highlight key punchlines, hooks, and critical lines as caption cues.`,
  all: `${CAPTIONS_LINE_PREFIX} Full captions — request continuous readable subtitles throughout the edit.`
};

const SFX_INSTRUCTIONS: Record<EditSfx, string> = {
  off: `${SFX_LINE_PREFIX} Off — do not add extra sound effects or transitional stingers.`,
  subtle: `${SFX_LINE_PREFIX} Subtle — use light, non-intrusive SFX sparingly for transitions or emphasis.`,
  punchy: `${SFX_LINE_PREFIX} Punchy — add energetic, bold SFX stingers on key hits, zooms, and punchlines.`
};

const STYLE_RE = /^\s*\[Edit Style\]\s*(.+)$/i;
const CAPTIONS_RE = /^\s*\[Captions\]\s*(.+)$/i;
const ANIMATED_CAPTIONS_RE = /^\s*\[Animated Captions\]\s*(.+)$/i;
const SFX_RE = /^\s*\[SFX\]\s*(.+)$/i;
const CUSTOM_SFX_RE = /^\s*\[Custom SFX\]\s*(.*)$/i;
const AUTO_ZOOM_RE = /^\s*\[Auto Zoom\]\s*(.+)$/i;
const AUTO_REPLAY_RE = /^\s*\[Auto Replay\]\s*(.+)$/i;
const FRAMING_RE = /^\s*\[Framing\]\s*(.+)$/i;
const ZOOM_STYLE_RE = /^\s*\[Zoom Style\]\s*(.+)$/i;
const ZOOM_STRENGTH_RE = /^\s*\[Zoom Strength\]\s*(.+)$/i;
const SHORTS_COUNT_RE = /^\s*\[Shorts Count\]\s*(.+)$/i;
const GLOSSARY_RE = /^\s*\[Glossary\]\s*(.+)$/i;
const APPROVAL_RE = /^\s*\[Approval\]\s*(.+)$/i;

export function isValidCustomSoundId(value: string): boolean {
  return CUSTOM_SOUND_ID_RE.test(value.trim());
}

export function clampCustomSoundGain(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CUSTOM_SFX_GAIN;
  return Math.round(Math.min(MAX_CUSTOM_SFX_GAIN, Math.max(MIN_CUSTOM_SFX_GAIN, value)) * 100) / 100;
}

export function clampZoomStrength(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_ZOOM_STRENGTH;
  return Math.round(Math.min(MAX_ZOOM_STRENGTH, Math.max(MIN_ZOOM_STRENGTH, value)) * 100) / 100;
}

export function clampShortsCount(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SHORTS_COUNT;
  return Math.round(Math.min(MAX_SHORTS_COUNT, Math.max(MIN_SHORTS_COUNT, value)));
}

export function parseGlossaryInput(raw: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    terms.push(cleaned);
  }
  return terms;
}

export function formatGlossaryInput(terms: string[]): string {
  return terms.join(", ");
}

function matchStyle(body: string): EditStyle | null {
  if (/^\s*balanced\b/i.test(body)) return "balanced";
  if (/^\s*gaming\b/i.test(body)) return "gaming";
  if (/^\s*dynamic\b/i.test(body)) return "dynamic";
  if (/^\s*natural\b/i.test(body)) return "natural";
  return null;
}

function matchCaptions(body: string): EditCaptions | null {
  if (/^\s*off\b/i.test(body)) return "off";
  if (/^\s*important\b/i.test(body)) return "important";
  if (/^\s*(all|full)\b/i.test(body)) return "all";
  return null;
}

function matchSfx(body: string): EditSfx | null {
  if (/^\s*off\b/i.test(body)) return "off";
  if (/^\s*subtle\b/i.test(body)) return "subtle";
  if (/^\s*(punchy|strong|g[üu][çc]l[üu])\b/i.test(body)) return "punchy";
  return null;
}

function matchFramingMode(body: string): VerticalFramingMode | null {
  const token = body.trim().split(/\s+/)[0]?.toLowerCase();
  if (
    token === "blur_bg" ||
    token === "roomy_crop" ||
    token === "action_crop" ||
    token === "smart_follow" ||
    token === "center_crop" ||
    token === "full_fit" ||
    token === "split_zoom"
  ) {
    return token;
  }
  return null;
}

function matchZoomStyle(body: string): ZoomStyle | null {
  const token = body.trim().split(/\s+/)[0]?.toLowerCase();
  if (
    token === "off" ||
    token === "punch" ||
    token === "dramatic" ||
    token === "smooth_hold" ||
    token === "crash"
  ) {
    return token;
  }
  return null;
}

function matchApproval(body: string): EditApproval | null {
  if (/^\s*review\b/i.test(body)) return "review";
  if (/^\s*auto\b/i.test(body)) return "auto";
  return null;
}

function matchToggle(body: string): boolean | null {
  if (/^\s*(on|true|yes|1)\b/i.test(body)) return true;
  if (/^\s*(off|false|no|0)\b/i.test(body)) return false;
  return null;
}

function parseCustomSfxBody(body: string): { id: string | null; gain: number } {
  if (!/^(?:id=)?[\w-]+(?:\s+gain=\d+(?:\.\d+)?)?$/i.test(body.trim())) return {id:null,gain:DEFAULT_CUSTOM_SFX_GAIN};
  const idMatch = /\bid=([^\s;]+)/i.exec(body);
  const gainMatch = /\bgain=([0-9]+(?:\.[0-9]+)?)/i.exec(body);
  const rawId = idMatch ? idMatch[1] ?? "" : body.trim();
  const id = isValidCustomSoundId(rawId) ? rawId.trim() : null;
  const gain = gainMatch ? clampCustomSoundGain(Number(gainMatch[1])) : DEFAULT_CUSTOM_SFX_GAIN;
  return { id, gain };
}

type ParsedLine =
  | { key: "style"; value: EditStyle }
  | { key: "captions"; value: EditCaptions }
  | { key: "animatedCaptions"; value: boolean }
  | { key: "sfx"; value: EditSfx }
  | { key: "customSfx"; id: string | null; gain: number }
  | { key: "autoZoom"; value: boolean }
  | { key: "autoReplay"; value: boolean }
  | { key: "framingMode"; value: VerticalFramingMode }
  | { key: "zoomStyle"; value: ZoomStyle }
  | { key: "zoomStrength"; value: number }
  | { key: "shortsCount"; value: number }
  | { key: "glossary"; value: string[] }
  | { key:"overlay"; value:string }
  | { key: "approval"; value: EditApproval };

function parseLine(line: string): ParsedLine | null {
  const styleMatch = STYLE_RE.exec(line);
  if (styleMatch) {
    const value = matchStyle(styleMatch[1] ?? "");
    if (value) return { key: "style", value };
  }
  const captionsMatch = CAPTIONS_RE.exec(line);
  if (captionsMatch) {
    const value = matchCaptions(captionsMatch[1] ?? "");
    if (value) return { key: "captions", value };
  }
  const animatedCaptionsMatch = ANIMATED_CAPTIONS_RE.exec(line);
  if (animatedCaptionsMatch) {
    const value = matchToggle(animatedCaptionsMatch[1] ?? "");
    if (value !== null) return { key: "animatedCaptions", value };
  }
  const sfxMatch = SFX_RE.exec(line);
  if (sfxMatch) {
    const value = matchSfx(sfxMatch[1] ?? "");
    if (value) return { key: "sfx", value };
  }
  const customSfxMatch = CUSTOM_SFX_RE.exec(line);
  if (customSfxMatch) {
    const parsed = parseCustomSfxBody(customSfxMatch[1] ?? "");
    return { key: "customSfx", id: parsed.id, gain: parsed.gain };
  }
  const autoZoomMatch = AUTO_ZOOM_RE.exec(line);
  if (autoZoomMatch) {
    const value = matchToggle(autoZoomMatch[1] ?? "");
    if (value !== null) return { key: "autoZoom", value };
  }
  const autoReplayMatch = AUTO_REPLAY_RE.exec(line);
  if (autoReplayMatch) {
    const value = matchToggle(autoReplayMatch[1] ?? "");
    if (value !== null) return { key: "autoReplay", value };
  }
  const framingMatch = FRAMING_RE.exec(line);
  if (framingMatch) {
    const value = matchFramingMode(framingMatch[1] ?? "");
    if (value) return { key: "framingMode", value };
  }
  const zoomStyleMatch = ZOOM_STYLE_RE.exec(line);
  if (zoomStyleMatch) {
    const value = matchZoomStyle(zoomStyleMatch[1] ?? "");
    if (value) return { key: "zoomStyle", value };
  }
  const zoomStrengthMatch = ZOOM_STRENGTH_RE.exec(line);
  if (zoomStrengthMatch) {
    const num = Number((zoomStrengthMatch[1] ?? "").trim().split(/\s+/)[0]);
    if (Number.isFinite(num)) return { key: "zoomStrength", value: clampZoomStrength(num) };
  }
  const shortsCountMatch = SHORTS_COUNT_RE.exec(line);
  if (shortsCountMatch) {
    const num = Number((shortsCountMatch[1] ?? "").trim().split(/\s+/)[0]);
    if (Number.isFinite(num)) return { key: "shortsCount", value: clampShortsCount(num) };
  }
  const glossaryMatch = GLOSSARY_RE.exec(line);
  if (glossaryMatch) {
    return { key: "glossary", value: parseGlossaryInput(glossaryMatch[1] ?? "") };
  }
  const overlay=/^\[Overlay\]\s+(wow|oops|[a-f0-9-]{36})$/i.exec(line.trim());
  if (overlay?.[1]) return {key:"overlay",value:overlay[1]};
  const approvalMatch = APPROVAL_RE.exec(line);
  if (approvalMatch) {
    const value = matchApproval(approvalMatch[1] ?? "");
    if (value) return { key: "approval", value };
  }
  return null;
}

export function defaultEditPreferencesForKind(kind: "video" | "short"): EditPreferences {
  if (kind === "short") {
    return {
      style: null,
      captions: "important",
      animatedCaptions: true,
      sfx: "punchy",
      customSoundId: null,
      customSoundGain: DEFAULT_CUSTOM_SFX_GAIN,
      autoZoom: true,
      autoReplay: false,
      framingMode: "roomy_crop",
      zoomStyle: "punch",
      zoomStrength: 1.32,
      shortsCount: 5,
      glossary: [],
      approval: null
    };
  }
  return {
    style: null,
    captions: null,
    animatedCaptions: false,
    sfx: null,
    customSoundId: null,
    customSoundGain: DEFAULT_CUSTOM_SFX_GAIN,
    autoZoom: false,
    autoReplay: false,
    framingMode: "roomy_crop",
    zoomStyle: "off",
    zoomStrength: DEFAULT_ZOOM_STRENGTH,
    shortsCount: DEFAULT_SHORTS_COUNT,
    glossary: [],
    approval: null
  };
}

export function hasEditPreferences(prefs: EditPreferences): boolean {
  return (
    prefs.style !== null ||
    prefs.captions !== null ||
    Boolean(prefs.animatedCaptions) ||
    prefs.sfx !== null ||
    prefs.customSoundId !== null ||
    prefs.autoZoom ||
    !!prefs.overlayId ||
    prefs.autoReplay ||
    prefs.framingMode !== "roomy_crop" ||
    prefs.zoomStyle !== "off" ||
    Math.abs(prefs.zoomStrength - DEFAULT_ZOOM_STRENGTH) > 0.001 ||
    prefs.shortsCount !== DEFAULT_SHORTS_COUNT ||
    prefs.glossary.length > 0 ||
    (prefs.approval !== null && prefs.approval !== undefined)
  );
}

export function parseApprovalPolicy(rulesText: string): EditApproval | null {
  return parseEditPreferences(rulesText).approval ?? null;
}

export function parseEditPreferences(rulesText: string): EditPreferences {
  const result: EditPreferences = {
    style: null,
    captions: null,
    animatedCaptions: false,
    sfx: null,
    customSoundId: null,
    customSoundGain: DEFAULT_CUSTOM_SFX_GAIN,
    autoZoom: false,
    autoReplay: false,
    framingMode: "roomy_crop",
    zoomStyle: "off",
    zoomStrength: DEFAULT_ZOOM_STRENGTH,
    shortsCount: DEFAULT_SHORTS_COUNT,
    glossary: [],
    approval: null
  };
  if (!rulesText) return result;

  let sawZoomStyle = false;
  for (const line of rulesText.split(/\r?\n/)) {
    const parsed = parseLine(line);
    if (!parsed) continue;
    if (parsed.key === "style") result.style = parsed.value;
    else if (parsed.key === "captions") result.captions = parsed.value;
    else if (parsed.key === "animatedCaptions") result.animatedCaptions = parsed.value;
    else if (parsed.key === "sfx") result.sfx = parsed.value;
    else if (parsed.key === "customSfx") {
      result.customSoundId = parsed.id;
      result.customSoundGain = parsed.gain;
    } else if (parsed.key === "autoZoom") result.autoZoom = parsed.value;
    else if (parsed.key === "autoReplay") result.autoReplay = parsed.value;
    else if (parsed.key === "framingMode") result.framingMode = parsed.value;
    else if (parsed.key === "zoomStyle") {
      result.zoomStyle = parsed.value;
      sawZoomStyle = true;
    } else if (parsed.key === "zoomStrength") result.zoomStrength = parsed.value;
    else if (parsed.key === "shortsCount") result.shortsCount = parsed.value;
    else if (parsed.key === "glossary") result.glossary = parsed.value;
    else if(parsed.key==="overlay") result.overlayId=parsed.value;
    else if (parsed.key === "approval") result.approval = parsed.value;
  }
  if (!sawZoomStyle && result.autoZoom) {
    result.zoomStyle = "punch";
  }
  return result;
}

export function stripEditPreferences(rulesText: string): string {
  if (!rulesText) return "";
  const lines = rulesText.split(/\r?\n/);
  const kept: string[] = [];
  let removedAny = false;

  for (const line of lines) {
    if (parseLine(line)) {
      removedAny = true;
      continue;
    }
    kept.push(line);
  }

  if (!removedAny) return rulesText;

  while (kept.length > 0 && kept[kept.length - 1]?.trim() === "") {
    kept.pop();
  }
  while (kept.length > 0 && kept[0]?.trim() === "") {
    kept.shift();
  }
  return kept.join("\n");
}

export function formatEditPreferenceLines(prefs: EditPreferences): string[] {
  const lines: string[] = [];
  if (prefs.style) lines.push(STYLE_INSTRUCTIONS[prefs.style]);
  if (prefs.captions) lines.push(CAPTIONS_INSTRUCTIONS[prefs.captions]);
  if (prefs.animatedCaptions) lines.push(`${ANIMATED_CAPTIONS_LINE_PREFIX} On`);
  if (prefs.sfx) lines.push(SFX_INSTRUCTIONS[prefs.sfx]);
  if (prefs.customSoundId && isValidCustomSoundId(prefs.customSoundId)) {
    const gain = clampCustomSoundGain(prefs.customSoundGain);
    lines.push(`${CUSTOM_SFX_LINE_PREFIX} id=${prefs.customSoundId.trim()} gain=${gain.toFixed(2)}`);
  }
  if (prefs.overlayId) lines.push("[Overlay] "+prefs.overlayId);
  if (prefs.autoZoom) lines.push(`${AUTO_ZOOM_LINE_PREFIX} On`);
  if (prefs.autoReplay) lines.push(`${AUTO_REPLAY_LINE_PREFIX} On`);
  if (prefs.framingMode) {
    lines.push(`${FRAMING_LINE_PREFIX} ${prefs.framingMode}`);
  }
  const effectiveZoomStyle: ZoomStyle =
    prefs.zoomStyle === "off" && prefs.autoZoom ? "punch" : prefs.zoomStyle;
  if (effectiveZoomStyle && effectiveZoomStyle !== "off") {
    lines.push(`${ZOOM_STYLE_LINE_PREFIX} ${effectiveZoomStyle}`);
  }
  const zoomStrength = clampZoomStrength(prefs.zoomStrength);
  if (effectiveZoomStyle !== "off" || Math.abs(zoomStrength - DEFAULT_ZOOM_STRENGTH) > 0.001) {
    lines.push(`${ZOOM_STRENGTH_LINE_PREFIX} ${zoomStrength.toFixed(2)}`);
  }
  const shortsCount = clampShortsCount(prefs.shortsCount);
  if (shortsCount !== DEFAULT_SHORTS_COUNT) {
    lines.push(`${SHORTS_COUNT_LINE_PREFIX} ${shortsCount}`);
  }
  const glossary = parseGlossaryInput(formatGlossaryInput(prefs.glossary));
  if (glossary.length > 0) {
    lines.push(`${GLOSSARY_LINE_PREFIX} ${glossary.join(", ")}`);
  }
  if (prefs.approval === "review") {
    lines.push(`${APPROVAL_LINE_PREFIX} Review`);
  } else if (prefs.approval === "auto") {
    lines.push(`${APPROVAL_LINE_PREFIX} Auto`);
  }
  return lines;
}

export function applyEditPreferences(rulesText: string, prefs: EditPreferences): string {
  const base = stripEditPreferences(rulesText).trimEnd();
  const prefLines = formatEditPreferenceLines(prefs);
  if (prefLines.length === 0) return base;
  if (!base.trim()) return prefLines.join("\n");
  return `${base}\n${prefLines.join("\n")}`;
}
