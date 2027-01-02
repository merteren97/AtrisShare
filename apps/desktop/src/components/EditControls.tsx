import { useEffect, useState } from "react";
import { Eye, BarChart3, Check, ChevronDown, ClipboardCheck, Play, Zap, X } from "lucide-react";
import { decideEdit, getChannelAnalytics } from "../lib/api.ts";
import { formatDuration } from "../lib/format.ts";
import type { ChannelAnalyticsResponse, JobItem, Language, PaceMode, ProjectDetail, TimelineSegment } from "../lib/types.ts";

export interface Advice {
  key: string;
  pace: PaceMode;
  seconds?: number;
  historyOnly?: boolean;
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a,b) => a-b);
  return ((sorted[Math.floor((sorted.length-1)/2)] ?? 0) + (sorted[Math.floor(sorted.length/2)] ?? 0)) / 2;
};

export function EditControls({ language, channelId, shorts, blueprint, auto, setAuto, locked, provider, visual, setVisual, advice, onAdvice, scope }: {
  language: Language; channelId?: string | null; shorts: boolean; blueprint: boolean;
  provider:string; visual:boolean; setVisual:(value:boolean)=>void;
  locked:boolean; auto: boolean; setAuto: (auto:boolean) => void; advice: Advice | null;
  onAdvice: (value: Advice | null) => void; scope: string;
}) {
  const tr = language === "tr";
  const [data,setData] = useState<ChannelAnalyticsResponse | null>(null);
  const [error,setError] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError(false);
    if (channelId) void getChannelAnalytics(channelId).then(result => {
      if (active) setData(result);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [channelId]);
  const list = data?.videos.filter(v => v.isShort === shorts && v.durationSec > 0) ?? [];
  const measured = list.filter(v => v.avgViewPercentage != null && v.avgViewDurationSec != null);
  const groups = (shorts ? [[0,25],[25,40],[40,60]] : [[0,1200],[1200,1800],[1800,Infinity]])
    .map(([lo = 0,hi = Infinity]) => {
      const rows = measured.filter(v => v.durationSec > lo && v.durationSec <= hi);
      return { rows, retention: median(rows.map(v => v.avgViewPercentage!)), watch: median(rows.map(v => v.avgViewDurationSec!)),
        duration: Math.round(median(rows.map(v => v.durationSec))), lo, hi };
    });
  const eligible = groups.filter(g => g.rows.length >= 3);
  const best = eligible.sort((a,b) => b.retention-a.retention || b.watch-a.watch)[0];
  const pace = best ? (shorts ? best.duration <= 25 ? "fast" : best.duration <= 40 ? "balanced" : "story"
    : best.duration <= 1200 ? "fast" : best.duration <= 1800 ? "balanced" : "story") : null;
  const label = pace && (tr ? {fast:"Hızlı",balanced:"Dengeli",story:"Hikâye"}[pace] : pace);
  const history = (data?.editHistory ?? []).filter(h => h.format === (shorts ? "shorts" : "long")).slice(0, 12);
  const remembered = (["fast","balanced","story"] as const).map(value => {
    const trials = history.filter(h => h.pace === value);
    const accepted = trials.filter(h => h.decision === "accepted").length;
    return {value, accepted, total: trials.length, score: 2*accepted-trials.length};
  }).sort((a,b)=>b.score-a.score)[0];
  const unit = shorts ? (tr ? "sn" : "s") : (tr ? "dk" : "min");
  const seconds = shorts && !blueprint && best ? Math.max(18,Math.min(55,best.duration)) : undefined;
  return <div className="space-y-2 text-[11px] text-[var(--text-secondary)]">
    <div className="flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-1">
      {[false,true].map(value => <button key={String(value)} type="button" aria-pressed={auto === value}
        disabled={locked && value} onClick={() => setAuto(value)} className="disabled:opacity-40 flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 font-semibold aria-pressed:bg-[var(--bg-surface)] aria-pressed:text-[var(--accent)]">
        {value ? <Zap className="size-3.5"/> : <ClipboardCheck className="size-3.5"/>}
        {value ? (tr ? "Otomatik" : "Automatic") : (tr ? "Önce onay" : "Review first")}
      </button>)}
    </div>
    {["codex","opencode"].includes(provider) ? <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-[var(--border-subtle)] p-2">
      <Eye className="mt-0.5 size-4 shrink-0"/><span className="grow">{tr ? "Görsel analiz" : "Visual review"} · {provider}
      <small className="block text-[10px]">{tr ? "Bu kurgu için en fazla 30 kareyi sağlayıcıya gönder." : "Send up to 30 frames to the provider for this edit."}</small></span>
      <input type="checkbox" checked={visual} onChange={e=>setVisual(e.target.checked)} /></label>
      : <details><summary className="flex items-center gap-1.5 cursor-pointer"><Eye className="size-3.5"/>{tr?"Görsel analiz":"Visual review"}</summary>
        <p className="mt-1">{tr?"Kare analizi için ayarlardan Codex veya OpenCode seç. Yerel hareket analizi açık.":"Choose Codex or OpenCode in settings to review frames. Local motion analysis is enabled."}</p></details>}
    <p>{auto ? (tr ? "Kurgu ve video bilgileri değişir, MP4 render başlar." : "Replaces the edit and metadata, then renders MP4.")
      : (tr ? "Onayına kadar mevcut kurgu korunur." : "Your edit stays unchanged until approval.")}</p>
    {remembered && remembered.accepted >= 3 && remembered.score >= 2 && !advice &&
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-1 rounded-lg bg-[var(--bg-elevated)] p-2 text-left"
        onClick={()=>onAdvice({key:scope,pace:remembered.value,historyOnly:true})}>
        <span>{tr ? "Geçmişte onayladığın tempo" : "Previously approved pace"} · {remembered.accepted}/{remembered.total}</span>
        <strong className="text-[var(--accent)]">{tr ? {fast:"Hızlı",balanced:"Dengeli",story:"Hikâye"}[remembered.value] + " uygula" : "Apply " + remembered.value}</strong>
      </button>}
    {advice?.historyOnly && <button type="button" className="text-[var(--accent)]" onClick={()=>onAdvice(null)}>
      {tr ? "Geçmiş tempo seçimini geri al" : "Undo previous pace"}
    </button>}
    {channelId && <details className="group rounded-xl border border-[var(--border-subtle)] p-2.5">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium">
        <BarChart3 className="size-4 text-[var(--accent)]"/>{tr ? "YouTube önerisi" : "YouTube guidance"}
        <span className="ml-auto tabular-nums">{advice && !advice.historyOnly ? <Check className="size-4 text-emerald-500"/> : data ? measured.length + "/" + list.length : "—"}</span>
        <ChevronDown className="size-3.5 group-open:rotate-180"/>
      </summary>
      <div className="mt-2 space-y-2">
        <p>{shorts ? "Shorts" : tr ? "Uzun video" : "Long videos"} · {measured.length}/{list.length} {tr ? "ölçüldü" : "measured"} · {data?.summary.lastSyncedAt?.slice(0,10) ?? "—"}</p>
        {error ? <p>{tr ? "Kanal verisi okunamadı." : "Channel data unavailable."}</p> : !data ? "…" : <>
          {measured.length > 0 && <div>
            <p className="mb-1">{tr ? "Medyan izlenme · oran ve süre" : "Median viewed · percent and time"}</p>
            {groups.map(g => g.rows.length > 0 && <div key={g.lo} className="flex items-center gap-2 py-1 tabular-nums">
              <span className="w-20">{g.lo/(shorts?1:60)+1}{isFinite(g.hi) ? "–"+g.hi/(shorts?1:60) : "+"} {unit} ({g.rows.length})</span>
              <span className="h-1 flex-1 rounded bg-[var(--bg-elevated)]"><span className="block h-full rounded bg-[var(--accent)]" style={{width: Math.min(100,g.retention)+"%"}}/></span>
              <span>{g.retention.toFixed(1)}% · {formatDuration(g.watch)}</span>
            </div>)}
          </div>}
          {best && pace && eligible.length >= 2 ? <>
            <p>{tr ? "Deneme önerisi" : "Suggested trial"} · {label} {seconds ? " · "+seconds+" "+unit : ""}</p>
            <p>{tr ? "Yalnız bu kurgu için tempo ve kanal anahtar kelimelerini kullanır. Blueprint süresi korunur." : "Uses pacing and channel keywords for this edit only. Blueprint timing takes priority."}</p>
            <button type="button" aria-pressed={!!advice && !advice.historyOnly} onClick={() => onAdvice(advice && !advice.historyOnly ? null : {key:scope,pace,...(seconds ? {seconds} : {})})}
              className="w-full rounded-lg bg-[var(--accent-soft)] p-2 font-semibold text-[var(--accent)]">
              {advice && !advice.historyOnly ? tr ? "Onayı geri al" : "Withdraw approval" : tr ? "Bu kurgu için onayla" : "Approve for this edit"}
            </button>
          </> : <p>{tr ? "Karşılaştırma için en az iki süre grubunda üçer ölçüm gerekli. Tempo değişmedi." : "Need three measurements in two duration groups. Pace unchanged."}</p>}
        </>}
      </div>
    </details>}
  </div>;
}

type Plan = {engine:string;visualScenes?:{peakSec:number;description:string}[]; proposal:{alternative?:TimelineSegment[];segments:TimelineSegment[];youtubePackage:{title:string};baseUpdatedAt:string}};
export function EditReview({jobs,project,language,dirty,onApply,onPreview}:{
  onPreview:(segments:TimelineSegment[])=>void; jobs:JobItem[];project:ProjectDetail;language:Language;dirty:boolean;onApply:(updated:ProjectDetail)=>void;
}) {
  const [busy,setBusy] = useState(false);
  const [choice,setChoice]=useState("");
  const [closed,setClosed] = useState("");
  const [failed,setFailed] = useState(false);
  const tr = language === "tr";
  const job = jobs.find(j=>j.projectId===project.id && j.type==="ai_generate" && j.status==="completed");
  if (!job?.resultJson || job.id===closed) return null;
  let result:Plan;
  try { result=JSON.parse(job.resultJson); } catch { return null; }
  if (!result?.proposal) return null;
  const {youtubePackage,baseUpdatedAt} = result.proposal;
  const alternate = choice===job.id && !!result.proposal.alternative;
  const segments=alternate ? result.proposal.alternative! : result.proposal.segments;
  const stale = project.updatedAt!==baseUpdatedAt;
  async function decide(id:string,accept:boolean) {
    setBusy(true); setFailed(false);
    try {
      const detail = await decideEdit(project.id,id,accept,alternate);
      setClosed(id);
      if (accept) onApply(detail);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  return <section className="studio-island shrink-0 space-y-2 border border-[var(--accent)]/50 p-3 text-[11px] text-[var(--text-secondary)]">
    <div className="flex items-center gap-2 font-semibold text-[var(--text-primary)]"><ClipboardCheck className="size-4 text-[var(--accent)]"/>
      {tr ? "Kurgu önerisi" : "Proposed edit"} <span className="ml-auto">{segments.length} {tr ? "kesit" : "cuts"} · {formatDuration(segments.reduce((n,s)=>n+s.endSec-s.startSec,0))}</span>
    </div>
    {result.proposal.alternative && <div className="flex gap-1">{[false,true].map(second=>
      <button key={String(second)} type="button" disabled={busy} aria-pressed={second===alternate} onClick={()=>setChoice(second?job.id:"")}
        className="flex-1 rounded-lg p-2 aria-pressed:bg-[var(--accent-soft)] aria-pressed:text-[var(--accent)]">
        {second?(tr?"B · Kısa":"B · Tighter"):(tr?"A · Ana":"A · Main")}</button>)}</div>}
    <p className="break-words">{youtubePackage.title}</p>
    {result.visualScenes && <details><summary className="cursor-pointer">{result.visualScenes.length ? (tr?"Görsel analiz":"Visual review")+" · "+result.visualScenes.length : tr?"Görsel analiz alınamadı · yerel sinyaller kullanıldı":"Visual review unavailable · using local signals"}</summary>
      {result.visualScenes.map(s=><p key={s.peakSec}>{formatDuration(s.peakSec)} · {s.description}</p>)}</details>}
    <details><summary className="cursor-pointer">{tr ? "Kesitleri göster" : "Show cuts"} · {result.engine}</summary>
      <ol className="max-h-40 overflow-y-auto">{segments.map((s,i)=><li key={i} className="flex justify-between gap-1 py-1">
        <span className="truncate">{s.zoomAtSec!=null?"⊕ ":""}{s.label}</span><span className="shrink-0 tabular-nums">{formatDuration(s.startSec)}–{formatDuration(s.endSec)}</span>
      </li>)}</ol>
    </details>
    <p>{stale || dirty || failed ? tr ? "Proje değişti veya öneri uygulanamadı. Kurgunu kaydet ve yeniden oluştur." : "Project changed or review failed. Save and regenerate."
      : tr ? "Onay mevcut kesitleri ve video bilgilerini değiştirir. Render ayrıca başlatılır." : "Approval replaces cuts and metadata. Render separately."}</p>
    <button type="button" disabled={stale} className="flex w-full items-center justify-center gap-1 rounded-lg bg-[var(--bg-elevated)] p-2 font-medium hover:text-[var(--accent)]"
      onClick={()=>onPreview(segments.map((seg,index)=>({...seg,id:"proposal:"+job.id+":"+index})))}>
      <Play className="size-3.5"/>{tr?"Öneriyi izle":"Preview proposal"}
    </button>
    <div className="flex gap-2">
      <button type="button" className="btn-crimson flex flex-1 items-center justify-center gap-1 rounded-lg p-2" disabled={busy||dirty||stale} onClick={()=>void decide(job.id,true)}><Check className="size-4"/>{tr?"Kurguyu uygula":"Apply edit"}</button>
      <button type="button" className="flex items-center gap-1 p-2" disabled={busy} onClick={()=>void decide(job.id,false)}><X className="size-4"/>{tr?"Reddet":"Dismiss"}</button>
    </div>
  </section>;
}
