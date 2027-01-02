export type EditStyle = "balanced" | "gaming" | "dynamic" | "natural";
export type EditCaptions = "off" | "important" | "all";
export type EditSfx = "off" | "subtle";
export type EditApproval = "review" | "auto";

export const DEFAULT_CUSTOM_SFX_GAIN = 0.35;
export const MIN_CUSTOM_SFX_GAIN = 0.05;
export const MAX_CUSTOM_SFX_GAIN = 1.0;

export interface EditPreferences {
  overlayId?:string|null;
  style: EditStyle | null;
  captions: EditCaptions | null;
  animatedCaptions?: boolean;
  sfx: EditSfx | null;
  customSoundId: string | null;
  customSoundGain: number;
  autoZoom: boolean;
  autoReplay: boolean;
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
  subtle: `${SFX_LINE_PREFIX} Subtle — use light, non-intrusive SFX sparingly for transitions or emphasis.`
};

const STYLE_RE = /^\s*\[Edit Style\]\s*(.+)$/i;
const CAPTIONS_RE = /^\s*\[Captions\]\s*(.+)$/i;
const ANIMATED_CAPTIONS_RE = /^\s*\[Animated Captions\]\s*(.+)$/i;
const SFX_RE = /^\s*\[SFX\]\s*(.+)$/i;
const CUSTOM_SFX_RE = /^\s*\[Custom SFX\]\s*(.*)$/i;
const AUTO_ZOOM_RE = /^\s*\[Auto Zoom\]\s*(.+)$/i;
const AUTO_REPLAY_RE = /^\s*\[Auto Replay\]\s*(.+)$/i;
const GLOSSARY_RE = /^\s*\[Glossary\]\s*(.+)$/i;
const APPROVAL_RE = /^\s*\[Approval\]\s*(.+)$/i;

export function isValidCustomSoundId(value: string): boolean {
  return CUSTOM_SOUND_ID_RE.test(value.trim());
}

export function clampCustomSoundGain(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_CUSTOM_SFX_GAIN;
  return Math.round(Math.min(MAX_CUSTOM_SFX_GAIN, Math.max(MIN_CUSTOM_SFX_GAIN, value)) * 100) / 100;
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
  return {
    style: null,
    captions: kind === "short" ? "important" : null,
    animatedCaptions: false,
    sfx: null,
    customSoundId: null,
    customSoundGain: DEFAULT_CUSTOM_SFX_GAIN,
    autoZoom: false,
    autoReplay: false,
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
    glossary: [],
    approval: null
  };
  if (!rulesText) return result;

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
    else if (parsed.key === "glossary") result.glossary = parsed.value;
    else if(parsed.key==="overlay") result.overlayId=parsed.value;
    else if (parsed.key === "approval") result.approval = parsed.value;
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
