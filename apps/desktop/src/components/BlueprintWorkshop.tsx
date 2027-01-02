import { OverlayPicker } from "./OverlayPicker.tsx";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  AudioLines,
  BookText,
  Captions,
  CheckCircle2,
  Clock,
  Copy,
  Crop,
  Film,
  FolderOpen,
  GripVertical,
  Hash,
  Layers,
  Loader2,
  Play,
  Plus,
  Repeat2,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  X,
  ZoomIn
} from "lucide-react";
import { apiRequest, createBlueprint, pickVideoFilesNative, tuneBlueprintWithAi } from "../lib/api.ts";
import {
  applyEditPreferences,
  clampShortsCount,
  clampZoomStrength,
  defaultEditPreferencesForKind,
  formatGlossaryInput,
  MAX_ZOOM_STRENGTH,
  MIN_ZOOM_STRENGTH,
  parseEditPreferences,
  parseGlossaryInput,
  stripEditPreferences,
  type EditApproval,
  type EditCaptions,
  type EditPreferences,
  type EditSfx,
  type EditStyle
} from "../lib/editPreferences.ts";
import { SfxLibrary } from "./SfxLibrary.tsx";
import type {
  BlueprintBlock,
  BlueprintBlockType,
  BlueprintKind,
  BlueprintSplitMode,
  Language,
  ProjectDetail,
  V2Blueprint,
  VerticalFramingMode,
  ZoomStyle
} from "../lib/types.ts";

export interface BlueprintWorkshopProps {
  language: Language;
  channelId: string;
  kind: BlueprintKind;
  project: ProjectDetail;
  onUse: (draft: V2Blueprint) => void;
  onSaved: (bp: V2Blueprint) => void;
}

type SourceTab = "preset" | "ai" | "learn";

interface PresetDefinition {
  id: string;
  kind: BlueprintKind;
  titleTr: string;
  titleEn: string;
  descTr: string;
  descEn: string;
  targetDurationSec: number;
  splitMode: BlueprintSplitMode;
  audioSfxNotesTr: string;
  audioSfxNotesEn: string;
  rulesTr: string;
  rulesEn: string;
  prefs: Partial<EditPreferences>;
  blocks: Array<{
    type: BlueprintBlockType;
    labelTr: string;
    labelEn: string;
    durationSec: number;
    notesTr: string;
    notesEn: string;
  }>;
}

const BLOCK_TYPES: BlueprintBlockType[] = [
  "cold_open",
  "intro",
  "chapter",
  "effects_audio",
  "outro",
  "custom"
];

const FRAMING_MODES: VerticalFramingMode[] = [
  "smart_follow",
  "blur_bg",
  "center_crop",
  "full_fit",
  "split_zoom"
];

const ZOOM_STYLES: ZoomStyle[] = [
  "off",
  "punch",
  "dramatic",
  "smooth_hold",
  "crash"
];

const SHORTS_COUNT_PRESETS = [1, 3, 5, 8, 10];

const PRESETS: PresetDefinition[] = [
  {
    id: "video-standard",
    kind: "video",
    titleTr: "Standart YouTube",
    titleEn: "Standard YouTube",
    descTr: "Temiz giriş, bölüm yapısı ve kapanışla dengeli uzun video akışı.",
    descEn: "Balanced long-form structure with hook, chapters, and outro.",
    targetDurationSec: 1200,
    splitMode: "chapters",
    audioSfxNotesTr: "Hafif geçiş sesi ve net konuşma seviyesi.",
    audioSfxNotesEn: "Light transition cues and crisp dialogue level.",
    rulesTr: "Gereksiz boşlukları kırp, her bölümde net bir konu geçişi oluştur.",
    rulesEn: "Trim dead air and establish a clear transition at every chapter.",
    prefs: { style: "balanced", captions: "off", sfx: "off", approval: "review" },
    blocks: [
      {
        type: "cold_open",
        labelTr: "Kanca",
        labelEn: "Hook",
        durationSec: 20,
        notesTr: "En güçlü an veya vaat ile başla.",
        notesEn: "Open with the strongest moment or promise."
      },
      {
        type: "intro",
        labelTr: "Giriş",
        labelEn: "Intro",
        durationSec: 8,
        notesTr: "Kısa başlık ve konu özeti.",
        notesEn: "Brief title beat and topic setup."
      },
      {
        type: "chapter",
        labelTr: "Ana Bölümler",
        labelEn: "Main Chapters",
        durationSec: 1147,
        notesTr: "Akıcı konu sırası ve bölüm başlıkları.",
        notesEn: "Paced chapter sequence with clear beats."
      },
      {
        type: "outro",
        labelTr: "Kapanış",
        labelEn: "Outro",
        durationSec: 25,
        notesTr: "Kısa özet ve sonraki video yönlendirmesi.",
        notesEn: "Quick wrap-up and next video CTA."
      }
    ]
  },
  {
    id: "video-gaming",
    kind: "video",
    titleTr: "Oyun Highlights",
    titleEn: "Gaming Highlights",
    descTr: "Yüksek tempolu aksiyon, tepki anları ve hafif efektlerle oyun videosu.",
    descEn: "High-energy gaming flow with reaction beats and subtle punch.",
    targetDurationSec: 720,
    splitMode: "scenes",
    audioSfxNotesTr: "Vurucu tepkilerde hafif SFX, oyun sesini konuşmanın altında tut.",
    audioSfxNotesEn: "Subtle SFX on peak reactions; keep game audio under voice.",
    rulesTr: "Durgun bölümleri sıkı kes, önemli hamleleri ve tepkileri öne çıkar.",
    rulesEn: "Cut downtime tightly and spotlight clutch plays and reactions.",
    prefs: {
      style: "gaming",
      captions: "important",
      sfx: "subtle",
      autoZoom: true,
      autoReplay: false,
      approval: "auto"
    },
    blocks: [
      {
        type: "cold_open",
        labelTr: "En İyi An",
        labelEn: "Best Moment",
        durationSec: 15,
        notesTr: "Tepki veya aksiyonun zirve kesiti.",
        notesEn: "Peak reaction or action teaser."
      },
      {
        type: "chapter",
        labelTr: "Aksiyon Akışı",
        labelEn: "Action Run",
        durationSec: 360,
        notesTr: "Hızlı kesitler ve tempo koruma.",
        notesEn: "Tight cuts keeping momentum high."
      },
      {
        type: "effects_audio",
        labelTr: "Tepki & Tekrar",
        labelEn: "Reactions & Replay",
        durationSec: 325,
        notesTr: "Komik veya kritik anlarda zoom/vurgu.",
        notesEn: "Subtle zoom and emphasis on key moments."
      },
      {
        type: "outro",
        labelTr: "Kapanış",
        labelEn: "Outro",
        durationSec: 20,
        notesTr: "Hızlı kapanış ve abone çağrısı.",
        notesEn: "Snappy sign-off and subscribe prompt."
      }
    ]
  },
  {
    id: "video-story",
    kind: "video",
    titleTr: "Anlatı / Belgesel",
    titleEn: "Storytelling",
    descTr: "Doğal konuşma ritmini koruyan hikaye odaklı bölüm akışı.",
    descEn: "Narrative-first pacing preserving natural speech and emotional beats.",
    targetDurationSec: 960,
    splitMode: "chapters",
    audioSfxNotesTr: "Müzik altlığı yumuşak ve konuşmayı bastırmayacak seviyede.",
    audioSfxNotesEn: "Soft background bed that never masks dialogue.",
    rulesTr: "Cümle sonlarını erken kesme, duygu geçişlerine nefes payı bırak.",
    rulesEn: "Avoid cutting sentence tails; leave breathing room for story turns.",
    prefs: { style: "natural", captions: "important", sfx: "off", approval: "review" },
    blocks: [
      {
        type: "cold_open",
        labelTr: "Merak Kancası",
        labelEn: "Curiosity Hook",
        durationSec: 25,
        notesTr: "Ana soruyu veya gerilimi kur.",
        notesEn: "Establish the central question or tension."
      },
      {
        type: "chapter",
        labelTr: "Kurulum",
        labelEn: "Setup",
        durationSec: 210,
        notesTr: "Bağlamı ve karakterleri tanıt.",
        notesEn: "Introduce context and characters."
      },
      {
        type: "chapter",
        labelTr: "Gelişme & Kırılma",
        labelEn: "Core & Turn",
        durationSec: 540,
        notesTr: "Ana olay örgüsü ve dönüm noktası.",
        notesEn: "Main narrative arc and turning point."
      },
      {
        type: "outro",
        labelTr: "Sonuç",
        labelEn: "Resolution",
        durationSec: 185,
        notesTr: "Kapanış düşüncesi ve değerlendirme.",
        notesEn: "Closing takeaway and reflection."
      }
    ]
  },
  {
    id: "short-hook",
    kind: "short",
    titleTr: "Hızlı Hook Short",
    titleEn: "Fast Hook Short",
    descTr: "İlk 3 saniyede yakalayan dinamik dikey klip şablonu.",
    descEn: "Punchy vertical template engineered to hook in the first 3 seconds.",
    targetDurationSec: 30,
    splitMode: "single",
    audioSfxNotesTr: "Açılışta hafif vurgu sesi, yüksek okunabilir konuşma.",
    audioSfxNotesEn: "Light sting on the hook and clear foreground voice.",
    rulesTr: "İlk 3 saniyede doğrudan konuya gir, döngüsel kapanış kullan.",
    rulesEn: "Hit the premise within 3 seconds and end on a seamless loop beat.",
    prefs: {
      style: "dynamic",
      captions: "important",
      sfx: "subtle",
      autoZoom: true,
      approval: "auto"
    },
    blocks: [
      {
        type: "cold_open",
        labelTr: "3sn Kanca",
        labelEn: "3s Hook",
        durationSec: 3,
        notesTr: "Dikkat çeken açılış cümlesi veya aksiyon.",
        notesEn: "Attention-grabbing opening line or action."
      },
      {
        type: "chapter",
        labelTr: "Ana An",
        labelEn: "Payoff",
        durationSec: 22,
        notesTr: "Boşluksuz hızlı akış.",
        notesEn: "Tight edit with zero dead air."
      },
      {
        type: "outro",
        labelTr: "Döngü Kapanış",
        labelEn: "Loop Outro",
        durationSec: 5,
        notesTr: "Başlangıca bağlanan kısa bitiş.",
        notesEn: "Short ending that loops back into the hook."
      }
    ]
  },
  {
    id: "short-gaming",
    kind: "short",
    titleTr: "Oyun Klibi Short",
    titleEn: "Gaming Clip Short",
    descTr: "Otomatik zoom ve tekrar destekli dikey oyun anı.",
    descEn: "Vertical gaming clip preset with punch zoom and optional replay.",
    targetDurationSec: 28,
    splitMode: "scenes",
    audioSfxNotesTr: "Tepki anında net ses dengesi.",
    audioSfxNotesEn: "Clean audio balance at the reaction peak.",
    rulesTr: "9:16 kadrajda aksiyon merkezini koru, tepkiyi yaklaştır.",
    rulesEn: "Keep action centered in 9:16 and punch in on the peak reaction.",
    prefs: {
      style: "gaming",
      captions: "important",
      sfx: "subtle",
      autoZoom: true,
      autoReplay: true,
      approval: "auto"
    },
    blocks: [
      {
        type: "cold_open",
        labelTr: "Teaser",
        labelEn: "Teaser",
        durationSec: 3,
        notesTr: "Şok/aksiyon anından ilk kare.",
        notesEn: "Instant flash of the shock or action beat."
      },
      {
        type: "chapter",
        labelTr: "Tırmanış",
        labelEn: "Build-up",
        durationSec: 10,
        notesTr: "Gerilimi hızlıca yükselt.",
        notesEn: "Quick build into the clutch moment."
      },
      {
        type: "effects_audio",
        labelTr: "Zirve & Tekrar",
        labelEn: "Peak & Replay",
        durationSec: 15,
        notesTr: "Zoom ve kısa tekrar vurgusu.",
        notesEn: "Punch zoom and brief replay emphasis."
      }
    ]
  },
  {
    id: "short-tip",
    kind: "short",
    titleTr: "Hızlı Bilgi / İpucu",
    titleEn: "Quick Tip",
    descTr: "Adım adım okunabilir altyazılı eğitim veya ipucu Short'u.",
    descEn: "Readable step-by-step tutorial or tip Short with full captions.",
    targetDurationSec: 32,
    splitMode: "scenes",
    audioSfxNotesTr: "Konuşma net, arka plan sade.",
    audioSfxNotesEn: "Crisp speech with minimal background noise.",
    rulesTr: "Her adımı kısa ve net göster, inceleme sonrası onayla.",
    rulesEn: "Keep each step concise and verify captions before publish.",
    prefs: { style: "balanced", captions: "all", sfx: "off", approval: "review" },
    blocks: [
      {
        type: "cold_open",
        labelTr: "Soru / Vaat",
        labelEn: "Question / Promise",
        durationSec: 4,
        notesTr: "Çözülen sorunu hemen söyle.",
        notesEn: "State the problem or result immediately."
      },
      {
        type: "chapter",
        labelTr: "Adım 1",
        labelEn: "Step 1",
        durationSec: 11,
        notesTr: "İlk pratik adım.",
        notesEn: "First practical step."
      },
      {
        type: "chapter",
        labelTr: "Adım 2",
        labelEn: "Step 2",
        durationSec: 12,
        notesTr: "Sonucu gösteren ikinci adım.",
        notesEn: "Second step showing the outcome."
      },
      {
        type: "outro",
        labelTr: "Özet / CTA",
        labelEn: "Summary / CTA",
        durationSec: 5,
        notesTr: "Kısa hatırlatma.",
        notesEn: "Brief takeaway reminder."
      }
    ]
  }
];

function makeBlockId(): string {
  return `blk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function bumpVersionName(rawName: string): string {
  const trimmed = rawName.trim() || "Blueprint";
  const match = /\s+v(\d+)$/i.exec(trimmed);
  if (match) {
    return trimmed.replace(/\s+v(\d+)$/i, ` v${Number(match[1]) + 1}`);
  }
  return `${trimmed} v2`;
}

function getAssetBasename(assetPath: string): string {
  const trimmed = assetPath.trim();
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || trimmed;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s >= 120) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem > 0 ? `${m}m ${rem}s` : `${m}m`;
  }
  return `${s}s`;
}

function normalizeDraftBlock(raw: Partial<BlueprintBlock> & Record<string, unknown>, idx: number): BlueprintBlock {
  const validType: BlueprintBlockType =
    raw.type === "cold_open" ||
    raw.type === "intro" ||
    raw.type === "chapter" ||
    raw.type === "effects_audio" ||
    raw.type === "outro" ||
    raw.type === "custom"
      ? raw.type
      : "chapter";
  const label =
    (typeof raw.label === "string" && raw.label.trim()) ||
    (typeof raw.title === "string" && raw.title.trim()) ||
    `Block ${idx + 1}`;
  const notes =
    (typeof raw.notes === "string" && raw.notes.trim()) ||
    (typeof raw.instructions === "string" && raw.instructions.trim()) ||
    "";
  const rawDuration = raw.durationSec;
  const durationSec =
    rawDuration === null || rawDuration === undefined || !Number.isFinite(Number(rawDuration))
      ? null
      : Math.max(0, Number(rawDuration));
  const assetPath = typeof raw.assetPath === "string" && raw.assetPath.trim() ? raw.assetPath.trim() : null;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : makeBlockId(),
    type: validType,
    label,
    durationSec,
    notes,
    assetPath
  };
}

function extractBlueprintResponse(res: unknown): Partial<V2Blueprint> & Record<string, unknown> {
  if (res && typeof res === "object" && "blueprint" in res) {
    const inner = (res as { blueprint?: unknown }).blueprint;
    if (inner && typeof inner === "object") {
      return inner as Partial<V2Blueprint> & Record<string, unknown>;
    }
  }
  return (res ?? {}) as Partial<V2Blueprint> & Record<string, unknown>;
}

function buildInitialBlocks(kind: BlueprintKind, isTr: boolean): BlueprintBlock[] {
  if (kind === "short") {
    return [
      {
        id: makeBlockId(),
        type: "cold_open",
        label: isTr ? "Kanca" : "Cold Open",
        durationSec: 3,
        notes: "",
        assetPath: null
      },
      {
        id: makeBlockId(),
        type: "chapter",
        label: isTr ? "Ana Bölüm" : "Main Beat",
        durationSec: 27,
        notes: "",
        assetPath: null
      }
    ];
  }
  return [
    {
      id: makeBlockId(),
      type: "cold_open",
      label: isTr ? "Kanca" : "Cold Open",
      durationSec: 20,
      notes: "",
      assetPath: null
    },
    {
      id: makeBlockId(),
      type: "intro",
      label: isTr ? "Giriş" : "Intro",
      durationSec: 8,
      notes: "",
      assetPath: null
    },
    {
      id: makeBlockId(),
      type: "chapter",
      label: isTr ? "Ana Bölüm" : "Main Chapter",
      durationSec: 852,
      notes: "",
      assetPath: null
    },
    {
      id: makeBlockId(),
      type: "outro",
      label: isTr ? "Kapanış" : "Outro",
      durationSec: 20,
      notes: "",
      assetPath: null
    }
  ];
}

export function BlueprintWorkshop({
  language,
  channelId,
  kind,
  project,
  onUse,
  onSaved
}: BlueprintWorkshopProps) {
  const isTr = language === "tr";
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [sourceTab, setSourceTab] = useState<SourceTab>("preset");

  // Local draft state (never persisted until explicit Save)
  const [savedId, setSavedId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [draftKind, setDraftKind] = useState<BlueprintKind>(kind);
  const [targetDurationSec, setTargetDurationSec] = useState(kind === "short" ? 30 : 900);
  const [splitMode, setSplitMode] = useState<BlueprintSplitMode>(kind === "short" ? "single" : "chapters");
  const [structure, setStructure] = useState<BlueprintBlock[]>(() => buildInitialBlocks(kind, isTr));
  const [audioSfxNotes, setAudioSfxNotes] = useState("");
  const [rulesText, setRulesText] = useState("");
  const [editPrefs, setEditPrefs] = useState<EditPreferences>(() => ({
    ...defaultEditPreferencesForKind(kind),
    approval: "review"
  }));
  const [glossaryDraft, setGlossaryDraft] = useState("");
  const [isDefault, setIsDefault] = useState(false);

  // AI draft state
  const [aiGoal, setAiGoal] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);

  // AI tune state (for saved blueprints)
  const [tuneInstruction, setTuneInstruction] = useState("");
  const [tuning, setTuning] = useState(false);

  // Drag & drop reorder state
  const dragIndexRef = useRef<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  // Save / status feedback
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);

  const copy = useMemo(
    () =>
      isTr
        ? {
            trigger: "Yeni Blueprint",
            title: "Blueprint Atölyesi",
            subtitle: "Bu videoda kullan veya kanalına kaydet.",
            close: "Kapat",
            tabs: {
              preset: "Hazır Şablonlar",
              ai: "AI Taslak",
              learn: "Zaman Çizelgesinden Öğren"
            },
            kindVideo: "Video",
            kindShort: "Short",
            nameLabel: "Blueprint Adı",
            namePlaceholder: "Örn. Haftalık Oyun Özeti v1",
            nameRequired: "Lütfen bir Blueprint adı girin.",
            kindLabel: "Tür",
            durationLabel: "Hedef Süre (sn)",
            splitModeLabel: "Bölme Modu",
            splitModes: {
              single: "Tek Parça",
              chapters: "Bölümler",
              scenes: "Sahneler"
            } as Record<BlueprintSplitMode, string>,
            defaultToggle: "Kanal varsayılanı yap",
            applyPreset: "Taslağa Yükle",
            aiLabel: "Hedefini yaz; AI yalnızca yerel bir taslak döndürür.",
            aiPlaceholder: "Örn. 10 dakikalık hızlı oyun özeti, ilk 15sn kanca ve önemli anlarda altyazı",
            aiButton: "Taslak Üret",
            aiGenerating: "AI taslak hazırlanıyor...",
            aiReady: "AI taslağı yüklendi. Düzenleyip tek sefer kullanabilir veya kaydedebilirsiniz.",
            aiNoChannel: "AI taslak için bağlı bir kanal gerekli.",
            learnDesc: "Bu projenin mevcut zaman çizelgesinden blok, süre ve tercihleri yerel olarak çıkar.",
            learnButton: "Zaman Çizelgesinden Öğren",
            learnEmpty: "Bu projede henüz zaman çizelgesi segmenti yok.",
            learnStats: (count: number, sec: number) => `${count} segment • Toplam ${formatSec(sec)}`,
            learnReady: "Zaman çizelgesinden yerel taslak oluşturuldu.",
            structureTitle: "Blok Yapısı",
            structureHint: "Sürükleyerek veya oklarla sıralayın.",
            totalPlanned: "Planlanan toplam",
            addBlock: "Blok Ekle",
            blockTypes: {
              cold_open: "Soğuk Açılış",
              intro: "Giriş",
              chapter: "Bölüm",
              effects_audio: "Efekt / Ses",
              outro: "Kapanış",
              custom: "Özel"
            } as Record<BlueprintBlockType, string>,
            blockLabelPlaceholder: "Blok adı",
            blockDurationPlaceholder: "sn",
            blockNotesPlaceholder: "Kurgu notu / talimat",
            blockAssetPlaceholder: "İsteğe bağlı dosya yolu (intro/outro)",
            pickAsset: "Dosya",
            moveUp: "Yukarı taşı",
            moveDown: "Aşağı taşı",
            removeBlock: "Bloğu kaldır",
            dragHandle: "Sürükle ve sırala",
            prefsTitle: "Kurgu & Onay Tercihleri",
            unset: "Varsayılan",
            approvalLabel: "Onay Politikası",
            approvalDesc: {
              review: "Kurgu uygulanmadan önce onay gerekir.",
              auto: "Stüdyoda otomatik kurgu ve render seçilebilir. Yayın için ayrıca onay gerekir."
            } as Record<EditApproval, string>,
            approvalOptions: {
              review: "İnceleme (Review)",
              auto: "Otomatik (Auto)"
            } as Record<EditApproval, string>,
            styleLabel: "Stil",
            styles: {
              balanced: "Dengeli",
              gaming: "Oyun",
              dynamic: "Dinamik",
              natural: "Doğal"
            } as Record<EditStyle, string>,
            captionsLabel: "Altyazı",
            captions: {
              off: "Kapalı",
              important: "Önemli",
              all: "Tümü"
            } as Record<EditCaptions, string>,
            animatedCaptions: "Animasyonlu (karaoke)",
            animatedCaptionsHint: "Kelime vurgulu ASS altyazı (açık altyazı gerekir).",
            sfxLabel: "SFX",
            sfx: {
              off: "Kapalı",
              subtle: "Hafif",
              punchy: "Güçlü"
            } as Record<EditSfx, string>,
            effectsLabel: "Efektler",
            autoZoom: "Otomatik Zoom",
            autoReplay: "Otomatik Tekrar",
            zoomStyleLabel: "Zoom Stili",
            zoomStyles: {
              off: "Kapalı",
              punch: "Sert Punch",
              dramatic: "Dramatik",
              smooth_hold: "Yumuşak Tut",
              crash: "Komedi Crash"
            } as Record<ZoomStyle, string>,
            zoomStrengthLabel: "Zoom Gücü",
            framingLabel: "9:16 Kadraj Modu",
            framing: {
              smart_follow: "Akıllı Takip",
              blur_bg: "Tam Oyun + Bulanık",
              center_crop: "9:16 Tam Kırp",
              full_fit: "Tam Sığdır",
              split_zoom: "Bölünmüş Ekran"
            } as Record<VerticalFramingMode, string>,
            framingHints: {
              smart_follow: "Hareketin ve aksiyonun olduğu bölgeyi dikey kadrajda otomatik takip eder.",
              blur_bg: "Oyunun tamamını net gösterir, üst ve alt boşluğu bulanık arka planla doldurur.",
              center_crop: "Ekranın merkezini tam 9:16 dolduracak şekilde keskin biçimde kırpar.",
              full_fit: "Tüm 16:9 görüntüyü kırpmadan siyah zemin içinde orijinal haliyle sığdırır.",
              split_zoom: "Üstte yakın aksiyon/tepki, altta tam oyun görünümüyle bölünmüş düzen oluşturur."
            } as Record<VerticalFramingMode, string>,
            shortsCountLabel: "Varsayılan Shorts Adedi",
            aiTuneTitle: "AI ile Blueprint'i Düzenle",
            aiTunePlaceholder: "Ör: 5 Shorts üret, tam oyun bulanık kadraj, komedi crash zoom ve güçlü SFX kullan...",
            aiTuneButton: "AI ile Uygula",
            aiTuning: "Uygulanıyor...",
            aiTuned: "Blueprint AI ile güncellendi.",
            glossaryLabel: "Sözlük",
            glossaryPlaceholder: "AtrisShare, Whisper, terim...",
            audioNotesLabel: "Ses / SFX Notları",
            audioNotesPlaceholder: "Müzik, geçiş sesi veya denge notları...",
            rulesLabel: "Ek Kurallar",
            rulesPlaceholder: "AI kurgu motoruna özel ek kurallar...",
            cloneVersion: "Yeni sürüm klonla",
            clonedNotice: "Yeni sürüm taslağı oluşturuldu — henüz kaydedilmedi.",
            useOnce: "Tek Sefer Kullan",
            save: "Kaydet",
            saving: "Kaydediliyor...",
            savedNotice: "Blueprint kaydedildi.",
            saveNoChannel: "Kaydetmek için bağlı bir kanal gerekli.",
            unsavedBadge: "Kaydedilmemiş taslak",
            savedBadge: "Kaydedildi"
          }
        : {
            trigger: "New Blueprint",
            title: "Blueprint Workshop",
            subtitle: "Preview and editing stay local; nothing is persisted until you save.",
            close: "Close",
            tabs: {
              preset: "Manual Presets",
              ai: "AI Draft",
              learn: "Learn from Timeline"
            },
            kindVideo: "Video",
            kindShort: "Short",
            nameLabel: "Blueprint Name",
            namePlaceholder: "e.g. Weekly Gaming Recap v1",
            nameRequired: "Please enter a Blueprint name.",
            kindLabel: "Kind",
            durationLabel: "Target Duration (sec)",
            splitModeLabel: "Split Mode",
            splitModes: {
              single: "Single",
              chapters: "Chapters",
              scenes: "Scenes"
            } as Record<BlueprintSplitMode, string>,
            defaultToggle: "Set as channel default",
            applyPreset: "Load Draft",
            aiLabel: "Describe your goal; AI returns a local preview draft only.",
            aiPlaceholder: "e.g. 10-min fast gaming recap with 15s hook and key moment captions",
            aiButton: "Generate Draft",
            aiGenerating: "Generating AI draft...",
            aiReady: "AI draft loaded. Edit and use once or save explicitly.",
            aiNoChannel: "A connected channel is required for AI draft generation.",
            learnDesc: "Extract blocks, durations, and edit signals locally from this project's timeline.",
            learnButton: "Learn from Timeline",
            learnEmpty: "This project has no timeline segments yet.",
            learnStats: (count: number, sec: number) => `${count} segments • Total ${formatSec(sec)}`,
            learnReady: "Local draft learned from the current timeline.",
            structureTitle: "Block Structure",
            structureHint: "Drag handles or use arrows to reorder.",
            totalPlanned: "Planned total",
            addBlock: "Add Block",
            blockTypes: {
              cold_open: "Cold Open",
              intro: "Intro",
              chapter: "Chapter",
              effects_audio: "Effects / Audio",
              outro: "Outro",
              custom: "Custom"
            } as Record<BlueprintBlockType, string>,
            blockLabelPlaceholder: "Block label",
            blockDurationPlaceholder: "sec",
            blockNotesPlaceholder: "Edit note / instruction",
            blockAssetPlaceholder: "Optional asset path (intro/outro)",
            pickAsset: "File",
            moveUp: "Move up",
            moveDown: "Move down",
            removeBlock: "Remove block",
            dragHandle: "Drag to reorder",
            prefsTitle: "Edit & Review Policy",
            unset: "Default",
            approvalLabel: "Review Policy",
            approvalDesc: {
              review: "Review is required before applying edits.",
              auto: "Allows automatic editing and rendering. Publishing requires separate approval."
            } as Record<EditApproval, string>,
            approvalOptions: {
              review: "Review",
              auto: "Auto"
            } as Record<EditApproval, string>,
            styleLabel: "Style",
            styles: {
              balanced: "Balanced",
              gaming: "Gaming",
              dynamic: "Dynamic",
              natural: "Natural"
            } as Record<EditStyle, string>,
            captionsLabel: "Captions",
            captions: {
              off: "Off",
              important: "Important",
              all: "All"
            } as Record<EditCaptions, string>,
            animatedCaptions: "Animated (karaoke)",
            animatedCaptionsHint: "Word-emphasis ASS subtitles (requires captions enabled).",
            sfxLabel: "SFX",
            sfx: {
              off: "Off",
              subtle: "Subtle",
              punchy: "Punchy"
            } as Record<EditSfx, string>,
            effectsLabel: "Effects",
            autoZoom: "Auto Punch Zoom",
            autoReplay: "Auto Replay",
            zoomStyleLabel: "Zoom Style",
            zoomStyles: {
              off: "Off",
              punch: "Punch",
              dramatic: "Dramatic",
              smooth_hold: "Smooth Hold",
              crash: "Comedy Crash"
            } as Record<ZoomStyle, string>,
            zoomStrengthLabel: "Zoom Strength",
            framingLabel: "9:16 Framing Mode",
            framing: {
              smart_follow: "Smart Follow",
              blur_bg: "Full Game + Blur",
              center_crop: "Center Crop",
              full_fit: "Full Fit",
              split_zoom: "Split Screen"
            } as Record<VerticalFramingMode, string>,
            framingHints: {
              smart_follow: "Automatically tracks the main action area inside the vertical frame.",
              blur_bg: "Shows the full game frame clearly over a blurred matching background.",
              center_crop: "Crops the center of the screen tightly to fill the full 9:16 canvas.",
              full_fit: "Fits the entire 16:9 image with no cropping over a clean dark canvas.",
              split_zoom: "Stacks a zoomed action/reaction view above the full gameplay frame."
            } as Record<VerticalFramingMode, string>,
            shortsCountLabel: "Default Shorts Count",
            aiTuneTitle: "Tune Blueprint with AI",
            aiTunePlaceholder: "e.g. Generate 5 Shorts, full-game blur framing, comedy crash zoom, punchy SFX...",
            aiTuneButton: "Apply with AI",
            aiTuning: "Applying...",
            aiTuned: "Blueprint updated with AI.",
            glossaryLabel: "Glossary",
            glossaryPlaceholder: "AtrisShare, Whisper, term...",
            audioNotesLabel: "Audio / SFX Notes",
            audioNotesPlaceholder: "Music bed, transition SFX, or loudness notes...",
            rulesLabel: "Additional Rules",
            rulesPlaceholder: "Extra instructions for the AI editor...",
            cloneVersion: "Clone as new version",
            clonedNotice: "Cloned into a new version draft — not saved yet.",
            useOnce: "Use Once",
            save: "Save",
            saving: "Saving...",
            savedNotice: "Blueprint saved.",
            saveNoChannel: "A connected channel is required to save.",
            unsavedBadge: "Unsaved draft",
            savedBadge: "Saved"
          },
    [isTr]
  );

  const resetForOpen = useCallback(() => {
    setSavedId(null);
    setSourceTab("preset");
    setDraftKind(kind);
    setName(isTr ? `${project.title || "Proje"} Blueprint v1` : `${project.title || "Project"} Blueprint v1`);
    setTargetDurationSec(kind === "short" ? 30 : 900);
    setSplitMode(kind === "short" ? "single" : "chapters");
    setStructure(buildInitialBlocks(kind, isTr));
    setAudioSfxNotes("");
    setRulesText("");
    setEditPrefs({ ...defaultEditPreferencesForKind(kind), approval: "review" });
    setGlossaryDraft("");
    setIsDefault(false);
    setAiGoal("");
    setTuneInstruction("");
    setNotice(null);
  }, [isTr, kind, project.title]);

  const openWorkshop = () => {
    resetForOpen();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const timelineSegments = useMemo(() => {
    const sorted = [...(project.segments ?? [])].sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    const included = sorted.filter((s) => s.included !== false);
    return included.length > 0 ? included : sorted;
  }, [project.segments]);

  const timelineDurationSec = useMemo(
    () =>
      Math.round(
        timelineSegments.reduce((sum, seg) => sum + Math.max(0, Number(seg.endSec) - Number(seg.startSec)), 0)
      ),
    [timelineSegments]
  );

  const totalBlockDurationSec = useMemo(
    () =>
      Math.round(
        structure.reduce((sum, b) => sum + (b.durationSec && Number.isFinite(Number(b.durationSec)) ? Math.max(0, Number(b.durationSec)) : 0), 0)
      ),
    [structure]
  );

  const applyPreset = (preset: PresetDefinition) => {
    setSavedId(null);
    setDraftKind(preset.kind);
    setName(isTr ? `${preset.titleTr} v1` : `${preset.titleEn} v1`);
    setTargetDurationSec(preset.targetDurationSec);
    setSplitMode(preset.splitMode);
    setStructure(
      preset.blocks.map((b) => ({
        id: makeBlockId(),
        type: b.type,
        label: isTr ? b.labelTr : b.labelEn,
        durationSec: b.durationSec,
        notes: isTr ? b.notesTr : b.notesEn,
        assetPath: null
      }))
    );
    setAudioSfxNotes(isTr ? preset.audioSfxNotesTr : preset.audioSfxNotesEn);
    setRulesText(isTr ? preset.rulesTr : preset.rulesEn);
    const mergedPrefs: EditPreferences = {
      ...defaultEditPreferencesForKind(preset.kind),
      ...preset.prefs,
      approval: preset.prefs.approval ?? "review",
      glossary: preset.prefs.glossary ?? []
    };
    setEditPrefs(mergedPrefs);
    setGlossaryDraft(formatGlossaryInput(mergedPrefs.glossary));
    setIsDefault(false);
    setNotice({
      kind: "info",
      text: isTr ? `"${preset.titleTr}" şablonu yerel taslağa yüklendi.` : `Loaded "${preset.titleEn}" into local draft.`
    });
  };

  const handleGenerateAiDraft = async () => {
    const goal = aiGoal.trim();
    if (!goal || aiGenerating) return;
    if (!channelId) {
      setNotice({ kind: "error", text: copy.aiNoChannel });
      return;
    }
    setAiGenerating(true);
    setNotice(null);
    try {
      const res = await apiRequest<unknown>(
        `/api/v2/youtube/channels/${encodeURIComponent(channelId)}/blueprints/generate`,
        {
          method: "POST",
          body: JSON.stringify({ kind: draftKind, goal, previewOnly: true })
        }
      );
      const raw = extractBlueprintResponse(res);
      const nextKind: BlueprintKind = raw.kind === "short" ? "short" : raw.kind === "video" ? "video" : draftKind;
      const nextSplit: BlueprintSplitMode =
        raw.splitMode === "single" || raw.splitMode === "scenes" || raw.splitMode === "chapters"
          ? raw.splitMode
          : nextKind === "short"
            ? "single"
            : "chapters";
      const rawBlocks = Array.isArray(raw.structure) ? raw.structure : [];
      const nextBlocks =
        rawBlocks.length > 0
          ? rawBlocks.map((b, i) => normalizeDraftBlock((b ?? {}) as Partial<BlueprintBlock> & Record<string, unknown>, i))
          : buildInitialBlocks(nextKind, isTr);
      const rawRules = typeof raw.rulesText === "string" ? raw.rulesText : "";
      const parsedPrefs = parseEditPreferences(rawRules);
      setSavedId(null);
      setDraftKind(nextKind);
      setName(typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : isTr ? "AI Taslak v1" : "AI Draft v1");
      setTargetDurationSec(
        typeof raw.targetDurationSec === "number" && Number.isFinite(raw.targetDurationSec)
          ? Math.max(5, Math.round(raw.targetDurationSec))
          : nextKind === "short"
            ? 30
            : 900
      );
      setSplitMode(nextSplit);
      setStructure(nextBlocks);
      setAudioSfxNotes(typeof raw.audioSfxNotes === "string" ? raw.audioSfxNotes : "");
      setEditPrefs({
        ...parsedPrefs,
        approval: parsedPrefs.approval ?? "review"
      });
      setGlossaryDraft(formatGlossaryInput(parsedPrefs.glossary));
      setRulesText(stripEditPreferences(rawRules));
      setIsDefault(false);
      setNotice({ kind: "success", text: copy.aiReady });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : isTr ? "AI taslak üretilemedi." : "Failed to generate AI draft."
      });
    } finally {
      setAiGenerating(false);
    }
  };

  const handleLearnFromTimeline = () => {
    if (timelineSegments.length === 0) {
      setNotice({ kind: "error", text: copy.learnEmpty });
      return;
    }
    const inferredKind: BlueprintKind =
      draftKind === "short" || timelineSegments.some((s) => s.aspectRatio === "9:16") ? "short" : "video";
    const inferredSplit: BlueprintSplitMode =
      timelineSegments.length === 1 ? "single" : inferredKind === "short" || timelineSegments.length > 4 ? "scenes" : "chapters";
    const hasZoom = timelineSegments.some((s) => s.zoomAtSec !== null && s.zoomAtSec !== undefined);
    const learnedBlocks: BlueprintBlock[] = timelineSegments.map((seg, idx) => {
      const dur = Math.max(0, Math.round(Number(seg.endSec) - Number(seg.startSec)));
      let type: BlueprintBlockType = "chapter";
      if (idx === 0) {
        type = inferredKind === "short" || dur <= 30 ? "cold_open" : "intro";
      } else if (idx === timelineSegments.length - 1 && timelineSegments.length >= 3) {
        type = "outro";
      }
      const noteParts: string[] = [];
      if (seg.aspectRatio) noteParts.push(seg.aspectRatio);
      if (typeof seg.hookScore === "number" && seg.hookScore > 0) {
        noteParts.push(`hook ${Math.round(seg.hookScore)}`);
      }
      if (seg.zoomAtSec !== null && seg.zoomAtSec !== undefined) {
        noteParts.push(`zoom @${Math.round(seg.zoomAtSec)}s`);
      }
      return {
        id: makeBlockId(),
        type,
        label: seg.label?.trim() || `${copy.blockTypes[type]} ${idx + 1}`,
        durationSec: dur,
        notes: noteParts.join(" • "),
        assetPath: seg.assetPath ?? null
      };
    });
    const baseName = project.title?.trim() || (isTr ? "Öğrenilen Şablon" : "Learned Blueprint");
    setSavedId(null);
    setDraftKind(inferredKind);
    setName(isTr ? `${baseName} (Öğrenilen) v1` : `${baseName} (Learned) v1`);
    setTargetDurationSec(Math.max(5, timelineDurationSec || 30));
    setSplitMode(inferredSplit);
    setStructure(learnedBlocks);
    setEditPrefs((prev) => ({
      ...prev,
      autoZoom: prev.autoZoom || hasZoom,
      approval: prev.approval ?? "review"
    }));
    setIsDefault(false);
    setNotice({ kind: "success", text: copy.learnReady });
  };

  const buildDraftBlueprint = (): V2Blueprint => {
    const now = new Date().toISOString();
    const normalizedStructure: BlueprintBlock[] = structure.map((b, i) => {
      const label = (b.label || b.title || "").trim() || copy.blockTypes[b.type] || `Block ${i + 1}`;
      const notes = (b.notes || b.instructions || "").trim();
      return {
        id: b.id || makeBlockId(),
        type: b.type,
        label,
        durationSec:
          b.durationSec !== null && b.durationSec !== undefined && Number.isFinite(Number(b.durationSec))
            ? Math.max(0, Number(b.durationSec))
            : 0,
        notes: notes || label,
        assetPath: b.assetPath?.trim() ? b.assetPath.trim() : null
      };
    });
    const finalPrefs: EditPreferences = {
      ...editPrefs,
      approval: editPrefs.approval ?? "review",
      glossary: parseGlossaryInput(glossaryDraft)
    };
    return {
      id: savedId || `draft-${Date.now().toString(36)}`,
      channelId,
      name: name.trim() || (isTr ? "Yeni Taslak Blueprint" : "New Draft Blueprint"),
      kind: draftKind,
      targetDurationSec: Math.max(5, Number(targetDurationSec) || 30),
      splitMode,
      structure: normalizedStructure,
      audioSfxNotes: audioSfxNotes.trim(),
      rulesText: applyEditPreferences(rulesText, finalPrefs),
      isDefault,
      createdAt: now,
      updatedAt: now
    };
  };

  const handleUseOnce = () => {
    const draft = buildDraftBlueprint();
    onUse(draft);
    setOpen(false);
  };

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setNotice({ kind: "error", text: copy.nameRequired });
      return;
    }
    if (!channelId) {
      setNotice({ kind: "error", text: copy.saveNoChannel });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const draft = buildDraftBlueprint();
      const created = await createBlueprint(channelId, {
        name: trimmed,
        kind: draft.kind,
        targetDurationSec: draft.targetDurationSec,
        splitMode: draft.splitMode,
        structure: draft.structure,
        rulesText: draft.rulesText,
        audioSfxNotes: draft.audioSfxNotes,
        isDefault: draft.isDefault
      });
      setSavedId(created.id);
      setName(created.name);
      onSaved(created);
      setNotice({ kind: "success", text: copy.savedNotice });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : isTr ? "Blueprint kaydedilemedi." : "Failed to save blueprint."
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCloneAsNewVersion = () => {
    setSavedId(null);
    setName((prev) => bumpVersionName(prev));
    setIsDefault(false);
    setNotice({ kind: "info", text: copy.clonedNotice });
  };

  const handleTuneWithAi = async () => {
    if (!savedId || !tuneInstruction.trim() || tuning) return;
    setTuning(true);
    setNotice(null);
    try {
      const tuned = await tuneBlueprintWithAi(savedId, tuneInstruction.trim());
      setSavedId(tuned.id);
      setName(tuned.name);
      setDraftKind(tuned.kind);
      setTargetDurationSec(tuned.targetDurationSec);
      setSplitMode(tuned.splitMode);
      setStructure(
        (tuned.structure ?? []).map((b, i) =>
          normalizeDraftBlock(b as Partial<BlueprintBlock> & Record<string, unknown>, i)
        )
      );
      setAudioSfxNotes(tuned.audioSfxNotes ?? "");
      const parsedPrefs = parseEditPreferences(tuned.rulesText ?? "");
      setEditPrefs({
        ...parsedPrefs,
        approval: parsedPrefs.approval ?? "review"
      });
      setGlossaryDraft(formatGlossaryInput(parsedPrefs.glossary));
      setRulesText(stripEditPreferences(tuned.rulesText ?? ""));
      setIsDefault(tuned.isDefault);
      setTuneInstruction("");
      onSaved(tuned);
      setNotice({ kind: "success", text: copy.aiTuned });
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : isTr ? "AI düzenleme başarısız." : "AI tune failed."
      });
    } finally {
      setTuning(false);
    }
  };

  const updateBlock = (index: number, patch: Partial<BlueprintBlock>) => {
    setSavedId(null);
    setStructure((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
  };

  const moveBlock = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx || toIdx < 0 || toIdx >= structure.length) return;
    setSavedId(null);
    setStructure((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      if (!moved) return prev;
      next.splice(toIdx, 0, moved);
      return next;
    });
  };

  const removeBlock = (index: number) => {
    setSavedId(null);
    setStructure((prev) => prev.filter((_, i) => i !== index));
  };

  const addBlock = () => {
    setSavedId(null);
    setStructure((prev) => [
      ...prev,
      {
        id: makeBlockId(),
        type: "custom",
        label: copy.blockTypes.custom,
        durationSec: 15,
        notes: "",
        assetPath: null
      }
    ]);
  };

  const handlePickBlockAsset = async (index: number) => {
    try {
      const paths = await pickVideoFilesNative();
      if (paths && paths.length > 0 && paths[0]) {
        updateBlock(index, { assetPath: paths[0] });
      }
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : isTr ? "Dosya seçilemedi." : "Could not pick file."
      });
    }
  };

  const filteredPresets = useMemo(
    () => [...PRESETS].sort((a, b) => (a.kind === draftKind ? -1 : 1) - (b.kind === draftKind ? -1 : 1)),
    [draftKind]
  );

  const modal = (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-3 backdrop-blur-sm sm:p-5"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            initial={{ opacity: 0, scale: 0.97, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16 }}
            className="studio-island flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-2xl"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3.5 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Layers className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                  <h2 id={titleId} className="truncate text-[15px] font-semibold text-[var(--text-primary)]">
                    {copy.title}
                  </h2>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                      savedId
                        ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "border-amber-500/35 bg-amber-500/12 text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {savedId ? copy.savedBadge : copy.unsavedBadge}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11.5px] text-[var(--text-muted)]">{copy.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label={copy.close}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Body */}
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
              {/* Inline status notice */}
              <AnimatePresence initial={false}>
                {notice && (
                  <motion.div
                    initial={{ opacity: 0, y: -4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[12px] font-medium ${
                      notice.kind === "error"
                        ? "border-red-500/35 bg-red-500/10 text-red-600 dark:text-red-400"
                        : notice.kind === "success"
                          ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent)]"
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      {notice.kind === "success" && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                      {notice.text}
                    </span>
                    <button
                      type="button"
                      onClick={() => setNotice(null)}
                      className="rounded p-0.5 opacity-70 hover:opacity-100"
                      aria-label={copy.close}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* AI Tune Bar (only when editing a saved Blueprint) */}
              {savedId && (
                <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent-soft)]/50 p-3 sm:flex-row sm:items-center">
                  <div className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-semibold text-[var(--accent)]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{copy.aiTuneTitle}</span>
                  </div>
                  <input
                    type="text"
                    value={tuneInstruction}
                    onChange={(e) => setTuneInstruction(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleTuneWithAi();
                      }
                    }}
                    placeholder={copy.aiTunePlaceholder}
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!tuneInstruction.trim() || tuning}
                    onClick={() => void handleTuneWithAi()}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {tuning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    {tuning ? copy.aiTuning : copy.aiTuneButton}
                  </button>
                </div>
              )}

              {/* Source Mode Tabs */}
              <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3">
                <div className="flex flex-wrap gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5">
                  {(
                    [
                      { id: "preset", label: copy.tabs.preset, icon: Layers },
                      { id: "ai", label: copy.tabs.ai, icon: Sparkles },
                      { id: "learn", label: copy.tabs.learn, icon: Wand2 }
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setSourceTab(id)}
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors ${
                        sourceTab === id
                          ? "bg-[var(--accent)] text-white shadow-sm"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  ))}
                </div>

                {sourceTab === "preset" && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className="group flex flex-col justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-left transition-colors hover:border-[var(--accent)]/60"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                                preset.kind === "short"
                                  ? "border-rose-500/35 bg-rose-500/12 text-rose-600 dark:text-rose-400"
                                  : "border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              }`}
                            >
                              {preset.kind === "short" ? copy.kindShort : copy.kindVideo}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              {formatSec(preset.targetDurationSec)}
                            </span>
                          </div>
                          <div className="mt-1.5 text-[12px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)]">
                            {isTr ? preset.titleTr : preset.titleEn}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[10.5px] text-[var(--text-muted)]">
                            {isTr ? preset.descTr : preset.descEn}
                          </p>
                        </div>
                        <div className="mt-2 flex items-center justify-between text-[10.5px] font-semibold text-[var(--accent)]">
                          <span>{copy.applyPreset}</span>
                          <ArrowRight className="h-3 w-3 transition-transform group-hover:translate-x-0.5" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {sourceTab === "ai" && (
                  <div className="space-y-2">
                    <p className="text-[11.5px] text-[var(--text-secondary)]">{copy.aiLabel}</p>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={aiGoal}
                        onChange={(e) => setAiGoal(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            void handleGenerateAiDraft();
                          }
                        }}
                        placeholder={copy.aiPlaceholder}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-[12px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={!aiGoal.trim() || aiGenerating}
                        onClick={() => void handleGenerateAiDraft()}
                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-[12px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {aiGenerating ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        {aiGenerating ? copy.aiGenerating : copy.aiButton}
                      </button>
                    </div>
                  </div>
                )}

                {sourceTab === "learn" && (
                  <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0 space-y-1">
                      <p className="text-[12px] font-medium text-[var(--text-primary)]">{copy.learnDesc}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {timelineSegments.length > 0
                          ? copy.learnStats(timelineSegments.length, timelineDurationSec)
                          : copy.learnEmpty}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={timelineSegments.length === 0}
                      onClick={handleLearnFromTimeline}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      {copy.learnButton}
                    </button>
                  </div>
                )}
              </div>

              {/* Core Fields */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block sm:col-span-2 lg:col-span-4">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.nameLabel}
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => {
                      setSavedId(null);
                      setName(e.target.value);
                    }}
                    placeholder={copy.namePlaceholder}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.kindLabel}
                  </span>
                  <select
                    value={draftKind}
                    onChange={(e) => {
                      const next = e.target.value as BlueprintKind;
                      setSavedId(null);
                      setDraftKind(next);
                    }}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="video">{copy.kindVideo}</option>
                    <option value="short">{copy.kindShort}</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.durationLabel}
                  </span>
                  <input
                    type="number"
                    min={5}
                    max={14400}
                    value={targetDurationSec}
                    onChange={(e) => {
                      setSavedId(null);
                      setTargetDurationSec(Number(e.target.value));
                    }}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 font-mono text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.splitModeLabel}
                  </span>
                  <select
                    value={splitMode}
                    onChange={(e) => {
                      setSavedId(null);
                      setSplitMode(e.target.value as BlueprintSplitMode);
                    }}
                    className="mt-1 w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[12px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  >
                    <option value="single">{copy.splitModes.single}</option>
                    <option value="chapters">{copy.splitModes.chapters}</option>
                    <option value="scenes">{copy.splitModes.scenes}</option>
                  </select>
                </label>

                <label className="flex items-center gap-2 self-end pb-2 text-[11.5px] font-medium text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => {
                      setSavedId(null);
                      setIsDefault(e.target.checked);
                    }}
                    className="accent-check h-4 w-4 rounded"
                  />
                  <span className="truncate">{copy.defaultToggle}</span>
                </label>
              </div>

              {/* Editable Blocks with Drag Reorder */}
              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                        {copy.structureTitle}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                        <Clock className="h-2.5 w-2.5" />
                        {copy.totalPlanned}: {formatSec(totalBlockDurationSec)}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-[var(--text-muted)]">{copy.structureHint}</p>
                  </div>
                  <button
                    type="button"
                    onClick={addBlock}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Plus className="h-3 w-3" />
                    {copy.addBlock}
                  </button>
                </div>

                {/* Flow Preview Strip */}
                {structure.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/45 p-2">
                    {structure.map((b, i) => (
                      <div key={`flow-${b.id}`} className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-primary)]">
                          <span>{b.label || copy.blockTypes[b.type]}</span>
                          {b.durationSec ? (
                            <span className="font-mono text-[9.5px] text-[var(--text-muted)]">
                              {b.durationSec}s
                            </span>
                          ) : null}
                        </span>
                        {i < structure.length - 1 && (
                          <ArrowRight className="h-2.5 w-2.5 shrink-0 text-[var(--text-muted)]" />
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2">
                  {structure.map((block, index) => {
                    const isDragging = draggingIndex === index;
                    const isDragOver = dragOverIndex === index && draggingIndex !== null && draggingIndex !== index;
                    return (
                      <div
                        key={block.id}
                        draggable
                        onDragStart={(e) => {
                          dragIndexRef.current = index;
                          setDraggingIndex(index);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", String(index));
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                          if (dragOverIndex !== index) setDragOverIndex(index);
                        }}
                        onDragLeave={() => {
                          if (dragOverIndex === index) setDragOverIndex(null);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = dragIndexRef.current;
                          if (from !== null && from !== index) {
                            moveBlock(from, index);
                          }
                          dragIndexRef.current = null;
                          setDraggingIndex(null);
                          setDragOverIndex(null);
                        }}
                        onDragEnd={() => {
                          dragIndexRef.current = null;
                          setDraggingIndex(null);
                          setDragOverIndex(null);
                        }}
                        className={`space-y-2 rounded-xl border p-2.5 transition-all ${
                          isDragging
                            ? "border-[var(--accent)] bg-[var(--accent-soft)]/30 opacity-60"
                            : isDragOver
                              ? "border-[var(--accent)] bg-[var(--accent-soft)]/40 ring-1 ring-[var(--accent)]"
                              : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            title={copy.dragHandle}
                            className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] active:cursor-grabbing"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </span>

                          <select
                            value={block.type}
                            onChange={(e) =>
                              updateBlock(index, { type: e.target.value as BlueprintBlockType })
                            }
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          >
                            {BLOCK_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {copy.blockTypes[t]}
                              </option>
                            ))}
                          </select>

                          <input
                            type="text"
                            value={block.label}
                            onChange={(e) => updateBlock(index, { label: e.target.value })}
                            placeholder={copy.blockLabelPlaceholder}
                            className="min-w-[120px] flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />

                          <input
                            type="number"
                            min={0}
                            value={block.durationSec ?? ""}
                            onChange={(e) =>
                              updateBlock(index, {
                                durationSec: e.target.value === "" ? null : Number(e.target.value)
                              })
                            }
                            placeholder={copy.blockDurationPlaceholder}
                            className="w-18 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />

                          <div className="flex items-center gap-0.5">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={() => moveBlock(index, index - 1)}
                              title={copy.moveUp}
                              aria-label={copy.moveUp}
                              className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === structure.length - 1}
                              onClick={() => moveBlock(index, index + 1)}
                              title={copy.moveDown}
                              aria-label={copy.moveDown}
                              className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-35"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeBlock(index)}
                              title={copy.removeBlock}
                              aria-label={copy.removeBlock}
                              className="flex h-6 w-6 items-center justify-center rounded text-[var(--text-muted)] hover:bg-red-500/10 hover:text-red-500"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                          <input
                            type="text"
                            value={block.notes ?? ""}
                            onChange={(e) => updateBlock(index, { notes: e.target.value })}
                            placeholder={copy.blockNotesPlaceholder}
                            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <div className="flex min-w-0 items-center gap-1.5">
                            <input
                              type="text"
                              value={block.assetPath ?? ""}
                              onChange={(e) =>
                                updateBlock(index, { assetPath: e.target.value || null })
                              }
                              placeholder={copy.blockAssetPlaceholder}
                              className="min-w-0 flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-primary)] placeholder:font-sans placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void handlePickBlockAsset(index)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10.5px] font-semibold text-[var(--text-secondary)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <FolderOpen className="h-3 w-3" />
                              {copy.pickAsset}
                            </button>
                          </div>
                        </div>
                        {block.assetPath?.trim() && (
                          <div className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                            {getAssetBasename(block.assetPath)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Edit Preferences & Approval Policy */}
              <div className="space-y-2.5 border-t border-[var(--border-subtle)] pt-4">
                <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                  {copy.prefsTitle}
                </span>

                {/* Review Policy Marker Selector */}
                <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--text-primary)]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                      {copy.approvalLabel}
                    </span>
                    <div className="flex items-center gap-1">
                      {(["review", "auto"] as const).map((opt) => {
                        const active = (editPrefs.approval ?? "review") === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({ ...prev, approval: opt }));
                            }}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {copy.approvalOptions[opt]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
                    {copy.approvalDesc[editPrefs.approval ?? "review"]}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <Film className="h-3 w-3 text-[var(--accent)]" />
                      {copy.styleLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {([null, "balanced", "gaming", "dynamic", "natural"] as const).map((opt) => {
                        const active = editPrefs.style === opt;
                        return (
                          <button
                            key={opt ?? "unset"}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({ ...prev, style: opt }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {opt ? copy.styles[opt] : copy.unset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <Captions className="h-3 w-3 text-[var(--accent)]" />
                      {copy.captionsLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {([null, "off", "important", "all"] as const).map((opt) => {
                        const active = editPrefs.captions === opt;
                        return (
                          <button
                            key={opt ?? "unset"}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({ ...prev, captions: opt, animatedCaptions:opt==="off"||opt===null ? false : !!prev.animatedCaptions }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {opt ? copy.captions[opt] : copy.unset}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        aria-pressed={Boolean(editPrefs.animatedCaptions)}
                        title={copy.animatedCaptionsHint}
                        onClick={() => {
                          setSavedId(null);
                          setEditPrefs((prev) => ({
                            ...prev,
                            captions: !prev.animatedCaptions && (!prev.captions || prev.captions==="off") ? "all" : prev.captions,
                            animatedCaptions: !prev.animatedCaptions
                          }));
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                          editPrefs.animatedCaptions
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Sparkles className="h-3 w-3" />
                        {copy.animatedCaptions}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <AudioLines className="h-3 w-3 text-[var(--accent)]" />
                      {copy.sfxLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {([null, "off", "subtle", "punchy"] as const).map((opt) => {
                        const active = editPrefs.sfx === opt;
                        return (
                          <button
                            key={opt ?? "unset"}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({ ...prev, sfx: opt }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {opt ? copy.sfx[opt] : copy.unset}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <ZoomIn className="h-3 w-3 text-[var(--accent)]" />
                      {copy.effectsLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        aria-pressed={editPrefs.autoZoom}
                        onClick={() => {
                          setSavedId(null);
                          setEditPrefs((prev) => {
                            const nextAuto = !prev.autoZoom;
                            return {
                              ...prev,
                              autoZoom: nextAuto,
                              zoomStyle: nextAuto
                                ? prev.zoomStyle === "off"
                                  ? "punch"
                                  : prev.zoomStyle
                                : "off"
                            };
                          });
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                          editPrefs.autoZoom
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <ZoomIn className="h-3 w-3" />
                        {copy.autoZoom}
                      </button>
                      <button
                        type="button"
                        aria-pressed={editPrefs.autoReplay}
                        onClick={() => {
                          setSavedId(null);
                          setEditPrefs((prev) => ({ ...prev, autoReplay: !prev.autoReplay }));
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                          editPrefs.autoReplay
                            ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        <Repeat2 className="h-3 w-3" />
                        {copy.autoReplay}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Pro Zoom Style & Strength */}
                <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55 p-3">
                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <ZoomIn className="h-3 w-3 text-[var(--accent)]" />
                      {copy.zoomStyleLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {ZOOM_STYLES.map((style) => {
                        const active = editPrefs.zoomStyle === style;
                        return (
                          <button
                            key={style}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({
                                ...prev,
                                zoomStyle: style,
                                autoZoom: style !== "off"
                              }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {copy.zoomStyles[style]}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {editPrefs.zoomStyle !== "off" && (
                    <div className="flex items-center gap-3 pt-1">
                      <span className="shrink-0 text-[11px] font-medium text-[var(--text-secondary)]">
                        {copy.zoomStrengthLabel}
                      </span>
                      <input
                        type="range"
                        min={MIN_ZOOM_STRENGTH}
                        max={MAX_ZOOM_STRENGTH}
                        step={0.05}
                        value={clampZoomStrength(editPrefs.zoomStrength)}
                        onChange={(e) => {
                          setSavedId(null);
                          setEditPrefs((prev) => ({
                            ...prev,
                            zoomStrength: clampZoomStrength(Number(e.target.value))
                          }));
                        }}
                        className="h-1.5 flex-1 cursor-pointer accent-[var(--accent)]"
                      />
                      <span className="w-12 shrink-0 text-right font-mono text-[11px] font-semibold tabular-nums text-[var(--text-primary)]">
                        {clampZoomStrength(editPrefs.zoomStrength).toFixed(2)}x
                      </span>
                    </div>
                  )}
                </div>

                {/* 9:16 Framing Mode & Default Shorts Count */}
                <div
                  className={`space-y-2.5 rounded-xl border p-3 ${
                    draftKind === "short"
                      ? "border-[var(--accent)]/35 bg-[var(--accent-soft)]/35"
                      : "border-[var(--border-subtle)] bg-[var(--bg-elevated)]/55"
                  }`}
                >
                  <div className="space-y-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                      <Crop className="h-3 w-3 text-[var(--accent)]" />
                      {copy.framingLabel}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {FRAMING_MODES.map((mode) => {
                        const active = editPrefs.framingMode === mode;
                        return (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                              setSavedId(null);
                              setEditPrefs((prev) => ({ ...prev, framingMode: mode }));
                            }}
                            className={`rounded-lg border px-2 py-1 text-[10.5px] font-medium transition-colors ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {copy.framing[mode]}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[10.5px] text-[var(--text-muted)]">
                      {copy.framingHints[editPrefs.framingMode]}
                    </p>
                  </div>

                  {draftKind === "short" && (
                    <div className="space-y-1 border-t border-[var(--border-subtle)]/70 pt-2">
                      <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        <Hash className="h-3 w-3 text-[var(--accent)]" />
                        {copy.shortsCountLabel}
                      </span>
                      <div className="flex flex-wrap items-center gap-1">
                        {SHORTS_COUNT_PRESETS.map((cnt) => {
                          const active = clampShortsCount(editPrefs.shortsCount) === cnt;
                          return (
                            <button
                              key={cnt}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                setSavedId(null);
                                setEditPrefs((prev) => ({
                                  ...prev,
                                  shortsCount: clampShortsCount(cnt)
                                }));
                              }}
                              className={`min-w-[34px] rounded-lg border px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                                active
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                                  : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {cnt}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <OverlayPicker
                  language={language}
                  value={editPrefs.overlayId ?? null}
                  onChange={(overlayId) => {
                    setSavedId(null);
                    setEditPrefs((prev) => ({ ...prev, overlayId }));
                  }}
                />
                <SfxLibrary
                  isTr={isTr}
                  selectedId={editPrefs.customSoundId}
                  gain={editPrefs.customSoundGain}
                  onSelect={(id) => {
                    setSavedId(null);
                    setEditPrefs((prev) => ({ ...prev, customSoundId: id }));
                  }}
                  onGainChange={(gain) => {
                    setSavedId(null);
                    setEditPrefs((prev) => ({ ...prev, customSoundGain: gain }));
                  }}
                  onNotify={(kind, text) => setNotice({ kind, text })}
                />
                <label className="block">
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    <BookText className="h-3 w-3 text-[var(--accent)]" />
                    {copy.glossaryLabel}
                  </span>
                  <input
                    type="text"
                    value={glossaryDraft}
                    onChange={(e) => {
                      setSavedId(null);
                      setGlossaryDraft(e.target.value);
                    }}
                    placeholder={copy.glossaryPlaceholder}
                    className="mt-1 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>

              {/* Notes & Rules */}
              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-2">
                <label className="block">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.audioNotesLabel}
                  </span>
                  <textarea
                    rows={2}
                    value={audioSfxNotes}
                    onChange={(e) => {
                      setSavedId(null);
                      setAudioSfxNotes(e.target.value);
                    }}
                    placeholder={copy.audioNotesPlaceholder}
                    className="mt-1 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    {copy.rulesLabel}
                  </span>
                  <textarea
                    rows={2}
                    value={rulesText}
                    onChange={(e) => {
                      setSavedId(null);
                      setRulesText(e.target.value);
                    }}
                    placeholder={copy.rulesPlaceholder}
                    className="mt-1 w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </label>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 sm:px-5">
              <button
                type="button"
                onClick={handleCloneAsNewVersion}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[11.5px] font-semibold text-[var(--text-secondary)] transition-colors hover:border-[var(--accent)]/50 hover:text-[var(--accent)]"
              >
                <Copy className="h-3.5 w-3.5" />
                {copy.cloneVersion}
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleUseOnce}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3.5 py-2 text-[12px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
                >
                  <Play className="h-3.5 w-3.5 text-[var(--accent)]" />
                  {copy.useOnce}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="btn-crimson inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[12px] font-semibold"
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {saving ? copy.saving : copy.save}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <button
        type="button"
        onClick={openWorkshop}
        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
      >
        <Plus className="h-3 w-3" />
        <span>{copy.trigger}</span>
      </button>
      {typeof document !== "undefined" ? createPortal(modal, document.body) : null}
    </>
  );
}
