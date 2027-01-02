import {
  formatTurnsForPrompt,
  mergeAndOrderTurns,
  type SpeakerTurn,
  type SpeakerWindowInfo
} from "./speaker-separation.js";

export type SceneMomentKind = "comedy" | "action" | "reaction" | "story";
export type SceneMomentStage = "setup" | "retry" | "outcome" | "reaction" | "event";

export interface SceneScores {
  comedy: number;
  action: number;
  reaction: number;
  story: number;
}

export interface SceneMomentLike {
  id: string;
  startSec: number;
  endSec: number;
  peakSec: number;
  kind: SceneMomentKind;
  score: number;
  scores: SceneScores;
  lowMotion: boolean;
  transcript: string;
  turns?: SpeakerTurn[];
  promptTranscript?: string;
  speakerInfo?: SpeakerWindowInfo;
  reasons: string[];
}

export interface LaughterCues {
  hasLaughter: boolean;
  inlineLaughHits: number;
  reactionBurst: boolean;
}

export interface SceneDialogueSignals {
  normalizedText: string;
  wordCount: number;
  laughter: LaughterCues;
  funnyStrongHits: number;
  funnySoftHits: number;
  ironyHits: number;
  hasIronyContext: boolean;
  actionHits: number;
  storyHits: number;
  setupHits: number;
  payoffHits: number;
  reactionHits: number;
  banterHits: number;
  turnCount: number;
  speakerCount: number;
  hasBackAndForth: boolean;
  hasQuestionAnswer: boolean;
  hasStoryArc: boolean;
  hasComedyContext: boolean;
  hasStoryContext: boolean;
  isSubstantiveSpeech: boolean;
}

export interface RefineMomentsOptions {
  durationSec: number;
  maxFinalMoments: number;
  minPeakGapSec?: number;
  maxMergeGapSec?: number;
  maxMergeOverlapSec?: number;
  maxMergedSpanSec?: number;
  combinedRmsNorm?: number[];
  dialogueTurnAtSec?: number[];
  language?: "tr" | "en";
}

export interface RefineMomentsResult<T extends SceneMomentLike> {
  moments: T[];
  mergedCount: number;
  suppressedDuplicates: number;
  trimmedCount: number;
}

const MAX_MERGED_TRANSCRIPT_CHARS = 640;

const WHISPER_LAUGHTER_TAG_PATTERN =
  /\((?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?|chuckles?|giggles?)\)|\[(?:gülüşme\w*|gülme\w*|kahkaha\w*|laughter|laughs?)\]/iu;

// Unicode-aware Turkish/English patterns (JS \b fails on non-ASCII Turkish letters like ş, ö, ü, ç, ğ, ı).
const INLINE_LAUGHTER_PATTERN =
  /(?<![\p{L}\p{N}_])(?:haha\p{L}*|ahah\p{L}*|hehe\p{L}*|höhö\p{L}*|sjsj\p{L}*|ehehe\p{L}*|kahkaha\p{L}*|gülüşme\p{L}*|gülme\p{L}*|gülüyorum|güldüm|gülmekten|kıkır\p{L}*|koptum|patladım|yarıldım|lol|lmao|rofl|roflmao)(?![\p{L}\p{N}_])/gu;

const FUNNY_STRONG_PATTERN =
  /(?<![\p{L}\p{N}_])(?:gülüşme\p{L}*|gülme\p{L}*|gül\p{L}{0,6}|kahkaha\p{L}*|komik\p{L}*|saçma\p{L}*|rezalet\p{L}*|şaka\p{L}*|espri\p{L}*|patladım|koptum|yarıldım|öldüm|yapma|yok artık|nasıl ya|ne alaka|ne yaptın|ne oluyor|tersten|absürt\p{L}*|fiyasko\p{L}*|kafayı ye\p{L}*|troll\p{L}*|funny|hilarious|laugh\p{L}*|lol|lmao|wtf|no way|bruh)(?![\p{L}\p{N}_])/gu;

const FUNNY_SOFT_PATTERN =
  /(?<![\p{L}\p{N}_])(?:bana göre|sana göre|oğlum|lan|abi|kanka|valla|hani|resmen|bildiğin|harbi)(?![\p{L}\p{N}_])/gu;

// Explicit sarcasm / ironic framing in Turkish & English gaming banter.
const IRONY_STRONG_PATTERN =
  /(?<![\p{L}\p{N}_])(?:tabii canım|tabii tabii|aynen aynen|kesin kesin|çok zekice|şaka gibi|tam da istediğim|hiç şaşırmadım|bayağı iyi|ne güzel oldu|harika plan|mükemmel plan|süper fikir|müthiş fikir|yok ya|yok artık|ye?rsen|güya|sözde|sarcasm|sure buddy|great plan|nice job|totally fine|what could go wrong)(?![\p{L}\p{N}_])/gu;

// Positive phrases that become ironic when paired with failure, chaos, or laughter.
const IRONY_POSITIVE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:çok güzel|harika|mükemmel|süper|aferin|helal olsun|bravo|eline sağlık|sağlam duruyor|güveniyorum|sorun yok|merak etme|çok kolay|kesin kazan\p{L}*|kesin geç\p{L}*|hallederim|bende o iş|ben halleder\p{L}*)(?![\p{L}\p{N}_])/gu;

const IRONY_CONTRAST_FAILURE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:patla\p{L}*|çöktü|çök\p{L}*|düştü\p{L}*|yandı\p{L}*|öldü\p{L}*|öldük|uçtu|kaybett\p{L}*|yenild\p{L}*|başaramad\p{L}*|başarısız|mahvol\p{L}*|batırd\p{L}*|fiyasko|rezalet|gitti|olamaz|yakaland\p{L}*|ama|fakat|meğer|değilmiş|fail|died|lost|exploded|collapsed|ruined|rip)(?![\p{L}\p{N}_])/gu;

const ACTION_PATTERN =
  /(?<![\p{L}\p{N}_])(?:koş\p{L}*|kaç\p{L}*|vur\p{L}*|ateş\p{L}*|patla\p{L}*|yandı|yanıyor\p{L}*|ölüyor\p{L}*|öldü\p{L}*|öldük|kurtar\p{L}*|geliyor\p{L}*|saldır\p{L}*|hızlı|acil|panik\p{L}*|kork\p{L}*|dikkat|yetiş\p{L}*|düşüyor\p{L}*|yardım\p{L}*|ödüm|hayır|tehlike\p{L}*|run\p{L}*|shoot\p{L}*|fire|bomb\p{L}*|panic|watch out|help|hurry|attack\p{L}*|kill\p{L}*|clutch|save|boss|dead|burn\p{L}*)(?![\p{L}\p{N}_])/gu;

const STORY_PATTERN =
  /(?<![\p{L}\p{N}_])(?:plan\p{L}*|önce|sonra|çünkü|nedeni|aslında|meğer|sonuç|sonunda|kazand\p{L}*|kaybett\p{L}*|yenild\p{L}*|görev\p{L}*|hedef\p{L}*|seviye|tur|strateji\p{L}*|denedik|başard\p{L}*|başaramad\p{L}*|yapalım|buldu\p{L}*|bitti|tamamland\p{L}*|anlat\p{L}*|hatırl\p{L}*|bölüm|hikaye\p{L}*|because|actually|turns out|finally|strategy|mission|level|round|won|lost|remember|story)(?![\p{L}\p{N}_])/gu;

const SETUP_PATTERN =
  /(?<![\p{L}\p{N}_])(?:hedef\p{L}*|plan\p{L}*|başla\p{L}*|hazır|görev\p{L}*|yapalım|deneyelim|önce|şimdi bak|dinle\p{L}*|bir dakika|bekle\p{L}*|emin misin|söz veriyorum|merak etme|açıyorum|basıyorum|giriyorum|strategy|goal|watch this|listen|let's try|ready)(?![\p{L}\p{N}_])/gu;

const SETUP_STAGE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:hedef\p{L}*|plan\p{L}*|başla\p{L}*|hazır|görev\p{L}*|yapalım|önce|strategy|goal)(?![\p{L}\p{N}_])/gu;

const PAYOFF_PATTERN =
  /(?<![\p{L}\p{N}_])(?:başard\p{L}*|başaramad\p{L}*|kazand\p{L}*|kaybett\p{L}*|yenild\p{L}*|bitti|öldük|sonunda|tamamland\p{L}*|başarısız|dedik|dediğim an|demiştim|söylemiştim|gördün mü|işte bu|meğer|aslında|patladı|çöktü|uçtu|düştük|gitti|victory|defeat|mission failed|mission complete|you died|told you|turns out)(?![\p{L}\p{N}_])/gu;

const OUTCOME_STAGE_PATTERN =
  /(?<![\p{L}\p{N}_])(?:başard\p{L}*|başaramad\p{L}*|kazand\p{L}*|kaybett\p{L}*|yenild\p{L}*|bitti|öldük|sonunda|tamamland\p{L}*|başarısız|victory|defeat|mission failed|mission complete|you died)(?![\p{L}\p{N}_])/gu;

const RETRY_PATTERN =
  /(?<![\p{L}\p{N}_])(?:bir daha|tekrar|yeniden|baştan|yine mi|again|retry)(?![\p{L}\p{N}_])/gu;

const REACTION_PATTERN =
  /(?<![\p{L}\p{N}_])(?:oha|vay|eyvah|aman|allah\p{L}*|yemin|inanamıyorum|ciddi misin|ne oldu|ne oluyor|hadi ya|yapma ya|lan|oğlum|kanka|whoa|omg|oh my god|what the|insane|crazy|unbelievable|wait what|seriously)(?![\p{L}\p{N}_])/gu;

const BANTER_PATTERN =
  /(?<![\p{L}\p{N}_])(?:ne diyorsun|dalga mı|cidden mi|sen ciddi misin|saçmalama|abartma|ben sana demiştim|görmedin mi|niye öyle|neden öyle|bırak ya|yapma ya|yok daha neler|are you serious|kidding me|told you)(?![\p{L}\p{N}_])/gu;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function normalizeTurkishText(value: string): string {
  return value.replace(/İ/g, "i").replace(/I/g, "ı").toLowerCase();
}

export function normalizeTranscriptRepeatKey(text: string): string {
  return normalizeTurkishText(text)
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96);
}

function countPatternHits(normalizedText: string, pattern: RegExp, cap: number): number {
  if (!normalizedText) return 0;
  pattern.lastIndex = 0;
  let count = 0;
  while (pattern.exec(normalizedText) !== null) {
    count += 1;
    if (count >= cap) break;
  }
  return count;
}

function normalizeWordToken(word: string): string {
  return normalizeTurkishText(word).replace(/[^\p{L}\p{N}]+/gu, "");
}

function tokenizeSignificantWords(text: string): Set<string> {
  const tokens = normalizeTurkishText(text)
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/g)
    .map((tok) => tok.trim())
    .filter((tok) => tok.length >= 3);
  return new Set(tokens);
}

export function areNearDuplicateTranscripts(a: string, b: string): boolean {
  const keyA = normalizeTranscriptRepeatKey(a);
  const keyB = normalizeTranscriptRepeatKey(b);
  if (keyA.length > 15 && keyB.length > 15) {
    if (keyA === keyB) return true;
    if (keyA.length >= 24 && keyB.length >= 24 && (keyA.includes(keyB) || keyB.includes(keyA))) {
      return true;
    }
  }
  const setA = tokenizeSignificantWords(a);
  const setB = tokenizeSignificantWords(b);
  if (setA.size < 5 || setB.size < 5) return false;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  if (union === 0) return false;
  return intersection / union >= 0.78;
}

export function mergeTranscriptTexts(firstText: string, secondText: string): string {
  const a = firstText.trim();
  const b = secondText.trim();
  if (!a) return b.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
  if (!b) return a.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);

  const keyA = normalizeTranscriptRepeatKey(a);
  const keyB = normalizeTranscriptRepeatKey(b);
  if (keyA && keyB) {
    if (keyA === keyB || keyA.includes(keyB)) return a.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
    if (keyB.includes(keyA)) return b.slice(0, MAX_MERGED_TRANSCRIPT_CHARS);
  }

  const wordsA = a.split(/\s+/g);
  const wordsB = b.split(/\s+/g);
  const normA = wordsA.map(normalizeWordToken);
  const normB = wordsB.map(normalizeWordToken);
  const maxOverlap = Math.min(12, normA.length, normB.length);
  let overlapWords = 0;
  for (let k = maxOverlap; k >= 1; k -= 1) {
    let matched = true;
    for (let i = 0; i < k; i += 1) {
      const tokA = normA[normA.length - k + i];
      const tokB = normB[i];
      if (!tokA || !tokB || tokA !== tokB) {
        matched = false;
        break;
      }
    }
    if (matched) {
      overlapWords = k;
      break;
    }
  }

  const tail = wordsB.slice(overlapWords).join(" ").trim();
  const combined = tail ? `${a} ${tail}` : a;
  return combined.slice(0, MAX_MERGED_TRANSCRIPT_CHARS).trim();
}

export function detectLaughterCues(
  text: string,
  hasWhisperLaughter = false
): LaughterCues {
  const tagHit = hasWhisperLaughter || WHISPER_LAUGHTER_TAG_PATTERN.test(text);
  const norm = normalizeTurkishText(text);
  const inlineLaughHits = countPatternHits(norm, INLINE_LAUGHTER_PATTERN, 4);
  const reactionBurst = /!{2,}|\?!|!\?/.test(text) && inlineLaughHits > 0;
  return {
    hasLaughter: tagHit || inlineLaughHits > 0,
    inlineLaughHits,
    reactionBurst
  };
}

export function analyzeSceneDialogue(
  transcript: string,
  turns: SpeakerTurn[] = [],
  reasons: string[] = [],
  hasWhisperLaughter = false
): SceneDialogueSignals {
  const norm = normalizeTurkishText(transcript);
  const wordCount = norm
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .split(/\s+/g)
    .filter((w) => w.length > 0).length;

  const turnHasLaughter = turns.some((t) => Boolean(t.hasLaughter));
  const laughter = detectLaughterCues(transcript, hasWhisperLaughter || turnHasLaughter);

  const funnyStrongHits = countPatternHits(norm, FUNNY_STRONG_PATTERN, 3);
  const funnySoftHits = countPatternHits(norm, FUNNY_SOFT_PATTERN, 3);
  const ironyStrongHits = countPatternHits(norm, IRONY_STRONG_PATTERN, 2);
  const ironyPositiveHits = countPatternHits(norm, IRONY_POSITIVE_PATTERN, 2);
  const ironyFailureHits = countPatternHits(norm, IRONY_CONTRAST_FAILURE_PATTERN, 2);
  const actionHits = countPatternHits(norm, ACTION_PATTERN, 3);
  const storyHits = countPatternHits(norm, STORY_PATTERN, 3);
  const setupHits = countPatternHits(norm, SETUP_PATTERN, 2);
  const payoffHits = countPatternHits(norm, PAYOFF_PATTERN, 2);
  const reactionHits = countPatternHits(norm, REACTION_PATTERN, 3);
  const banterHits = countPatternHits(norm, BANTER_PATTERN, 2);

  const speakerIds = new Set(
    turns
      .map((t) => t.speakerId)
      .filter((id) => id && id !== "unknown")
  );
  const turnCount = turns.length;
  const speakerCount = speakerIds.size;

  let hasBackAndForth = false;
  if (turns.length >= 2) {
    for (let i = 1; i < turns.length; i += 1) {
      const prev = turns[i - 1]!;
      const cur = turns[i]!;
      if (
        prev.speakerId !== "unknown" &&
        cur.speakerId !== "unknown" &&
        prev.speakerId !== cur.speakerId
      ) {
        hasBackAndForth = true;
        break;
      }
    }
  }
  if (
    !hasBackAndForth &&
    reasons.includes("dialogue_turn") &&
    reasons.includes("speech_overlap")
  ) {
    hasBackAndForth = true;
  }

  const hasQuestionAnswer =
    /\?/.test(transcript) &&
    (hasBackAndForth || (turnCount >= 2 && turns[0]!.text.includes("?")) || banterHits > 0);

  const hasIronyContext =
    ironyStrongHits > 0 ||
    (ironyPositiveHits > 0 &&
      (ironyFailureHits > 0 || laughter.hasLaughter || funnyStrongHits > 0 || banterHits > 0));
  const ironyHits = ironyStrongHits + (hasIronyContext && ironyPositiveHits > 0 ? ironyPositiveHits : 0);

  const hasStoryArc = setupHits > 0 && payoffHits > 0;
  const isSubstantiveSpeech = wordCount >= 7 || transcript.trim().length >= 45;

  const hasComedyContext =
    laughter.hasLaughter ||
    funnyStrongHits > 0 ||
    hasIronyContext ||
    banterHits > 0 ||
    reasons.includes("whisper_laughter") ||
    reasons.includes("speech_funny") ||
    reasons.includes("speech_irony") ||
    reasons.includes("laugh_reaction") ||
    (reasons.includes("dialogue_turn") && (reasons.includes("speech_overlap") || hasBackAndForth));

  const hasStoryContext =
    hasStoryArc ||
    storyHits >= 2 ||
    (storyHits >= 1 && isSubstantiveSpeech) ||
    (setupHits > 0 && isSubstantiveSpeech) ||
    (payoffHits > 0 && isSubstantiveSpeech) ||
    reasons.includes("story_arc");

  return {
    normalizedText: norm,
    wordCount,
    laughter,
    funnyStrongHits,
    funnySoftHits,
    ironyHits,
    hasIronyContext,
    actionHits,
    storyHits,
    setupHits,
    payoffHits,
    reactionHits,
    banterHits,
    turnCount,
    speakerCount,
    hasBackAndForth,
    hasQuestionAnswer,
    hasStoryArc,
    hasComedyContext,
    hasStoryContext,
    isSubstantiveSpeech
  };
}

export function classifySceneStage(
  moment: Pick<SceneMomentLike, "kind" | "transcript" | "reasons">
): SceneMomentStage {
  const norm = normalizeTurkishText(moment.transcript ?? "");
  if (countPatternHits(norm, OUTCOME_STAGE_PATTERN, 1) > 0) return "outcome";
  if (countPatternHits(norm, RETRY_PATTERN, 1) > 0) return "retry";
  if (countPatternHits(norm, SETUP_STAGE_PATTERN, 1) > 0) return "setup";
  if (
    moment.kind === "comedy" ||
    moment.reasons.includes("whisper_laughter") ||
    moment.reasons.includes("laugh_reaction") ||
    moment.reasons.includes("speech_irony")
  ) {
    return "reaction";
  }
  return "event";
}

/**
 * Context-aware primary kind selector that prevents raw motion-heavy gameplay `action`
 * (or generic loud `reaction`) from drowning out genuine Turkish comedy, irony, and story arcs.
 */
export function pickContextualPrimaryKind(
  scores: SceneScores,
  reasons: string[] = [],
  signals?: SceneDialogueSignals
): SceneMomentKind {
  const reasonSet = new Set(reasons);
  const hasStrongComedyCue =
    reasonSet.has("whisper_laughter") ||
    reasonSet.has("laugh_reaction") ||
    reasonSet.has("speech_funny") ||
    reasonSet.has("speech_irony") ||
    Boolean(signals && (signals.laughter.hasLaughter || signals.funnyStrongHits > 0 || signals.hasIronyContext));

  const hasBanterCue =
    reasonSet.has("dialogue_banter") ||
    Boolean(signals && (signals.banterHits > 0 || signals.hasQuestionAnswer));

  const hasStoryCue =
    reasonSet.has("story_arc") ||
    reasonSet.has("speech_story") ||
    (reasonSet.has("speech_setup") && reasonSet.has("speech_payoff")) ||
    Boolean(signals && (signals.hasStoryArc || (signals.storyHits > 0 && signals.isSubstantiveSpeech)));

  const hasExplicitActionSpeech =
    reasonSet.has("speech_action") || Boolean(signals && signals.actionHits >= 2);
  const hasSingleActionSpeech = Boolean(signals && signals.actionHits === 1);

  const comedyAdvantage =
    (hasStrongComedyCue ? 18 : 0) +
    (hasBanterCue ? 7 : 0) +
    (!hasExplicitActionSpeech && hasStrongComedyCue ? 10 : 0);

  const storyAdvantage =
    (hasStoryCue ? 16 : 0) +
    (reasonSet.has("story_arc") || signals?.hasStoryArc ? 10 : 0) +
    (!hasExplicitActionSpeech && !hasSingleActionSpeech && hasStoryCue ? 12 : 0);

  const effectiveComedy = scores.comedy + comedyAdvantage;
  const effectiveStory = scores.story + storyAdvantage;
  const effectiveAction = scores.action;
  const effectiveReaction = scores.reaction;

  // Tie-break priority: comedy > story (when story cue present) > action > story > reaction
  if (
    hasStrongComedyCue &&
    scores.comedy >= 50 &&
    effectiveComedy >= effectiveAction - 4 &&
    effectiveComedy >= effectiveReaction - 4 &&
    effectiveComedy >= effectiveStory
  ) {
    return "comedy";
  }

  if (
    hasStoryCue &&
    scores.story >= 52 &&
    !hasExplicitActionSpeech &&
    effectiveStory >= effectiveAction - 4 &&
    effectiveStory >= effectiveReaction - 4 &&
    effectiveStory > effectiveComedy
  ) {
    return "story";
  }

  const entries: Array<[SceneMomentKind, number]> = [
    ["comedy", scores.comedy],
    ["action", scores.action],
    ["story", scores.story],
    ["reaction", scores.reaction]
  ];
  entries.sort((a, b) => b[1] - a[1]);
  return entries[0]?.[0] ?? "reaction";
}

function addUniqueReason(reasons: string[], reason: string): void {
  if (!reasons.includes(reason)) reasons.push(reason);
}

/**
 * Applies Turkish humor, irony, dialogue setup/payoff, laughter/reaction, and banter scoring.
 */
export function applySceneStoryScoring(
  scores: SceneScores,
  reasons: string[],
  transcript: string,
  hasLaughter: boolean,
  turns: SpeakerTurn[] = [],
  computeBaseScoreFn: (s: SceneScores, lowMotion: boolean, r: string[]) => { score: number; penalized: boolean }
): {
  scores: SceneScores;
  reasons: string[];
  kind: SceneMomentKind;
  score: number;
  penalizedLowMotion: boolean;
  signals: SceneDialogueSignals;
} {
  const nextScores: SceneScores = { ...scores };
  const nextReasons = [...reasons];
  const lowMotion = nextReasons.includes("low_motion");
  const signals = analyzeSceneDialogue(transcript, turns, nextReasons, hasLaughter);

  if (hasLaughter || signals.laughter.hasLaughter) {
    const laughBoost = signals.laughter.reactionBurst
      ? 34
      : hasLaughter
        ? 30
        : Math.min(26, 16 + signals.laughter.inlineLaughHits * 5);
    nextScores.comedy = Math.round(clamp(nextScores.comedy + laughBoost, 0, 100));
    nextScores.reaction = Math.round(clamp(nextScores.reaction + 8, 0, 100));
    if (hasLaughter) addUniqueReason(nextReasons, "whisper_laughter");
    if (signals.laughter.inlineLaughHits > 0 || turns.some((t) => t.hasLaughter)) {
      addUniqueReason(nextReasons, "laugh_reaction");
    }
  }

  if (signals.funnyStrongHits > 0) {
    nextScores.comedy = Math.round(
      clamp(nextScores.comedy + Math.min(34, 16 + signals.funnyStrongHits * 8), 0, 100)
    );
    addUniqueReason(nextReasons, "speech_funny");
  }

  if (signals.hasIronyContext) {
    nextScores.comedy = Math.round(
      clamp(nextScores.comedy + Math.min(26, 14 + signals.ironyHits * 6), 0, 100)
    );
    nextScores.story = Math.round(clamp(nextScores.story + 6, 0, 100));
    addUniqueReason(nextReasons, "speech_irony");
  }

  if (signals.funnySoftHits > 0 && signals.hasComedyContext) {
    nextScores.comedy = Math.round(
      clamp(nextScores.comedy + Math.min(10, signals.funnySoftHits * 5), 0, 100)
    );
  }

  if (signals.banterHits > 0 || (signals.hasBackAndForth && signals.hasQuestionAnswer)) {
    const banterBoost = signals.hasBackAndForth ? 12 : 8;
    nextScores.comedy = Math.round(clamp(nextScores.comedy + banterBoost, 0, 100));
    nextScores.story = Math.round(clamp(nextScores.story + 6, 0, 100));
    addUniqueReason(nextReasons, "dialogue_banter");
  }

  if (signals.actionHits > 0) {
    nextScores.action = Math.round(
      clamp(nextScores.action + Math.min(30, 12 + signals.actionHits * 7), 0, 100)
    );
    addUniqueReason(nextReasons, "speech_action");
  }

  if (signals.storyHits > 0) {
    nextScores.story = Math.round(
      clamp(nextScores.story + Math.min(30, 12 + signals.storyHits * 7), 0, 100)
    );
    addUniqueReason(nextReasons, "speech_story");
  }

  if (signals.setupHits > 0) {
    nextScores.story = Math.round(clamp(nextScores.story + 8, 0, 100));
    addUniqueReason(nextReasons, "speech_setup");
  }

  if (signals.payoffHits > 0) {
    nextScores.story = Math.round(clamp(nextScores.story + 10, 0, 100));
    nextScores.reaction = Math.round(clamp(nextScores.reaction + 6, 0, 100));
    addUniqueReason(nextReasons, "speech_payoff");
  }

  if (signals.hasStoryArc) {
    nextScores.story = Math.round(clamp(nextScores.story + 12, 0, 100));
    addUniqueReason(nextReasons, "story_arc");
  }

  if (transcript.length >= 45) {
    nextScores.story = Math.round(clamp(nextScores.story + 12, 0, 100));
  }

  if (signals.reactionHits > 0) {
    nextScores.reaction = Math.round(
      clamp(nextScores.reaction + Math.min(20, 10 + signals.reactionHits * 5), 0, 100)
    );
    addUniqueReason(nextReasons, "speech_reaction");
  }

  // Context balance: when clear comedy or story arc is present without strong action speech,
  // avoid letting generic high_motion action scores eclipse the actual narrative/humor beat.
  if (
    signals.actionHits === 0 &&
    (signals.laughter.hasLaughter || signals.funnyStrongHits > 0 || signals.hasIronyContext)
  ) {
    addUniqueReason(nextReasons, "comedy_context");
  }
  if (
    signals.actionHits === 0 &&
    (signals.hasStoryArc || (signals.storyHits >= 2 && signals.isSubstantiveSpeech))
  ) {
    addUniqueReason(nextReasons, "story_context");
  }

  const kind = pickContextualPrimaryKind(nextScores, nextReasons, signals);
  const rescored = computeBaseScoreFn(nextScores, lowMotion, nextReasons);
  return {
    scores: nextScores,
    reasons: nextReasons,
    kind,
    score: rescored.score,
    penalizedLowMotion: rescored.penalized,
    signals
  };
}

/**
 * Trims excessive silent/dead prep before speech or trailing dead air after payoff/laughter.
 */
function trimLongPrepAndTail<T extends SceneMomentLike>(
  moment: T,
  durationSec: number,
  combinedRmsNorm?: number[],
  dialogueTurnAtSec?: number[]
): { moment: T; trimmed: boolean } {
  let startSec = moment.startSec;
  let endSec = moment.endSec;
  let trimmed = false;

  const MIN_SPAN_SEC = 6;
  const MAX_LEAD_BEFORE_SPEECH_SEC = 4.0;
  const LEAD_PAD_SEC = 2.0;
  const MAX_TAIL_AFTER_SPEECH_SEC = 5.0;
  const TAIL_PAD_SEC = 2.5;

  if (moment.turns && moment.turns.length > 0) {
    const ordered = moment.turns.slice().sort((a, b) => a.startSec - b.startSec);
    const firstTurn = ordered[0]!;
    const lastTurn = ordered[ordered.length - 1]!;

    const leadGap = firstTurn.startSec - startSec;
    if (leadGap > MAX_LEAD_BEFORE_SPEECH_SEC) {
      const candidateStart = round2(
        Math.min(firstTurn.startSec - LEAD_PAD_SEC, moment.peakSec - 2.0)
      );
      if (candidateStart - startSec >= 2.5 && endSec - candidateStart >= MIN_SPAN_SEC) {
        startSec = Math.max(0, candidateStart);
        trimmed = true;
      }
    }

    const tailGap = endSec - lastTurn.endSec;
    if (tailGap > MAX_TAIL_AFTER_SPEECH_SEC) {
      const candidateEnd = round2(
        Math.max(lastTurn.endSec + TAIL_PAD_SEC, moment.peakSec + 1.5)
      );
      if (endSec - candidateEnd >= 2.5 && candidateEnd - startSec >= MIN_SPAN_SEC) {
        endSec = Math.min(durationSec, candidateEnd);
        trimmed = true;
      }
    }
  } else if (combinedRmsNorm && combinedRmsNorm.length > 0) {
    const lo = Math.max(0, Math.floor(startSec));
    const hi = Math.min(combinedRmsNorm.length - 1, Math.floor(moment.peakSec - 2));
    let firstActiveSec = -1;
    for (let s = lo; s <= hi; s += 1) {
      const rms = combinedRmsNorm[s] ?? 0;
      const turn = dialogueTurnAtSec?.[s] ?? 0;
      if (rms >= 0.22 || turn > 0) {
        firstActiveSec = s;
        break;
      }
    }
    if (firstActiveSec !== -1 && firstActiveSec - startSec > 4.5) {
      const candidateStart = round2(firstActiveSec - 1.5);
      if (candidateStart - startSec >= 2.5 && endSec - candidateStart >= MIN_SPAN_SEC) {
        startSec = Math.max(0, candidateStart);
        trimmed = true;
      }
    }
  }

  if (!trimmed) return { moment, trimmed: false };
  const reasons = moment.reasons.includes("long_prep_trimmed")
    ? moment.reasons
    : [...moment.reasons, "long_prep_trimmed"];
  return {
    moment: {
      ...moment,
      startSec: round2(startSec),
      endSec: round2(endSec),
      reasons
    },
    trimmed: true
  };
}

function mergeSpeakerInfos(
  firstInfo: SpeakerWindowInfo | undefined,
  secondInfo: SpeakerWindowInfo | undefined,
  mergedTurns: SpeakerTurn[]
): SpeakerWindowInfo {
  const infos = [firstInfo, secondInfo].filter((x): x is SpeakerWindowInfo => Boolean(x));
  const hasSeparate = infos.some((x) => x.method === "separate_tracks");
  const hasMixed = infos.some((x) => x.method === "mixed_audio_features");
  const speakerIds = new Set(
    mergedTurns.map((t) => t.speakerId).filter((id) => id !== "unknown")
  );
  return {
    method: hasSeparate
      ? "separate_tracks"
      : hasMixed
        ? "mixed_audio_features"
        : "none",
    speakerCount: speakerIds.size,
    uncertain: hasSeparate ? false : infos.some((x) => x.uncertain)
  };
}

function isContinuityPair(first: SceneMomentLike, second: SceneMomentLike): boolean {
  const firstStage = classifySceneStage(first);
  const secondStage = classifySceneStage(second);
  if (firstStage === "setup" || firstStage === "retry") {
    return (
      secondStage === "outcome" ||
      secondStage === "reaction" ||
      secondStage === "event"
    );
  }
  if (secondStage === "outcome" || secondStage === "reaction") {
    return (
      first.transcript.trim().length > 0 &&
      second.transcript.trim().length > 0
    );
  }
  return (
    first.transcript.trim().length > 0 &&
    second.transcript.trim().length > 0 &&
    (first.reasons.includes("speech_story") || second.reasons.includes("speech_irony") || second.reasons.includes("whisper_laughter") || second.reasons.includes("laugh_reaction"))
  );
}

/**
 * Refines analyzed moments for BOTH local selection and CLI prompts:
 * - trims excessive silent/dead prep & trailing air
 * - merges tightly linked setup/payoff or reaction pairs into continuous moments
 * - suppresses exact and near-duplicate transcripts & overlapping windows
 * - preserves MediaMomentCandidate contract
 */
export function refineFinalMoments<T extends SceneMomentLike>(
  pool: T[],
  options: RefineMomentsOptions
): RefineMomentsResult<T> {
  if (pool.length === 0) {
    return { moments: [], mergedCount: 0, suppressedDuplicates: 0, trimmedCount: 0 };
  }

  const minPeakGapSec = options.minPeakGapSec ?? 18;
  const maxMergeGapSec = options.maxMergeGapSec ?? 8;
  const maxMergeOverlapSec = options.maxMergeOverlapSec ?? 8;
  const maxMergedSpanSec = options.maxMergedSpanSec ?? 56;
  const language = options.language ?? "tr";

  // Step 1: Trim long dead prep on individual candidates (non-mutating copy)
  let trimmedCount = 0;
  const working: T[] = pool.map((cand) => {
    const res = trimLongPrepAndTail(
      cand,
      options.durationSec,
      options.combinedRmsNorm,
      options.dialogueTurnAtSec
    );
    if (res.trimmed) trimmedCount += 1;
    return res.moment;
  });

  // Step 2: Merge tightly related chronological pairs (setup->payoff/reaction)
  const ordered = working.slice().sort((a, b) => a.startSec - b.startSec);
  const consumed = new Set<string>();
  const mergedOut: T[] = [];
  let mergedCount = 0;

  for (let i = 0; i < ordered.length; i += 1) {
    const cur = ordered[i]!;
    if (consumed.has(cur.id)) continue;

    let current = cur;
    const next = ordered[i + 1];
    if (next && !consumed.has(next.id)) {
      const gap = next.startSec - current.endSec;
      const mergedStart = round2(Math.min(current.startSec, next.startSec));
      const mergedEnd = round2(Math.max(current.endSec, next.endSec));
      const mergedSpan = mergedEnd - mergedStart;

      const canMerge =
        gap >= -maxMergeOverlapSec &&
        gap <= maxMergeGapSec &&
        mergedSpan > 0 &&
        mergedSpan <= maxMergedSpanSec &&
        next.endSec > current.endSec &&
        !areNearDuplicateTranscripts(current.transcript, next.transcript) &&
        isContinuityPair(current, next);

      if (canMerge) {
        const mergedTranscript = mergeTranscriptTexts(current.transcript, next.transcript);
        const mergedReasons = Array.from(
          new Set([...current.reasons, ...next.reasons, "context_merged"])
        );
        const mergedTurns =
          current.turns?.length || next.turns?.length
            ? mergeAndOrderTurns([...(current.turns ?? []), ...(next.turns ?? [])])
            : undefined;
        const mergedPromptTranscript = mergedTurns
          ? formatTurnsForPrompt(mergedTurns, 900, language)
          : undefined;
        const mergedSpeakerInfo = mergedTurns
          ? mergeSpeakerInfos(current.speakerInfo, next.speakerInfo, mergedTurns)
          : undefined;
        const mergedScores: SceneScores = {
          comedy: Math.max(current.scores.comedy, next.scores.comedy),
          action: Math.max(current.scores.action, next.scores.action),
          reaction: Math.max(current.scores.reaction, next.scores.reaction),
          story: Math.max(current.scores.story, next.scores.story)
        };
        const signals = analyzeSceneDialogue(mergedTranscript, mergedTurns ?? [], mergedReasons);
        if (signals.hasStoryArc) {
          addUniqueReason(mergedReasons, "story_arc");
          mergedScores.story = Math.round(clamp(mergedScores.story + 6, 0, 100));
        }
        const primary = current.score >= next.score ? current : next;
        const mergedKind = pickContextualPrimaryKind(mergedScores, mergedReasons, signals);

        current = {
          ...primary,
          id: primary.id,
          startSec: mergedStart,
          endSec: mergedEnd,
          peakSec: primary.peakSec,
          kind: mergedKind,
          score: Math.max(current.score, next.score),
          scores: mergedScores,
          lowMotion: current.lowMotion && next.lowMotion,
          transcript: mergedTranscript,
          ...(mergedTurns ? { turns: mergedTurns } : {}),
          ...(mergedPromptTranscript ? { promptTranscript: mergedPromptTranscript } : {}),
          ...(mergedSpeakerInfo ? { speakerInfo: mergedSpeakerInfo } : {}),
          reasons: mergedReasons
        };
        consumed.add(next.id);
        mergedCount += 1;
      }
    }

    consumed.add(cur.id);
    mergedOut.push(current);
  }

  // Step 3: Rank, suppress near-duplicate transcripts & overlapping windows
  mergedOut.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.startSec - b.startSec;
  });

  const finalMoments: T[] = [];
  let suppressedDuplicates = 0;

  for (const cand of mergedOut) {
    const peakTooClose = finalMoments.some(
      (existing) => Math.abs(existing.peakSec - cand.peakSec) < minPeakGapSec
    );
    if (peakTooClose) {
      suppressedDuplicates += 1;
      continue;
    }

    const heavyOverlap = finalMoments.some((existing) => {
      const overlap = Math.min(existing.endSec, cand.endSec) - Math.max(existing.startSec, cand.startSec);
      if (overlap <= 0) return false;
      const shorter = Math.min(existing.endSec - existing.startSec, cand.endSec - cand.startSec);
      return shorter > 0 && overlap / shorter > 0.45;
    });
    if (heavyOverlap) {
      suppressedDuplicates += 1;
      continue;
    }

    const textDup =
      cand.transcript.trim().length > 0 &&
      finalMoments.some(
        (existing) =>
          existing.transcript.trim().length > 0 &&
          areNearDuplicateTranscripts(existing.transcript, cand.transcript)
      );
    if (textDup) {
      suppressedDuplicates += 1;
      continue;
    }

    finalMoments.push(cand);
    if (finalMoments.length >= options.maxFinalMoments) break;
  }

  return { moments: finalMoments, mergedCount, suppressedDuplicates, trimmedCount };
}
