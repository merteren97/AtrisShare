import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,existsSync,rmSync,statSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {
  applyVisualEffects,
  buildFramingFilter,
  buildFramingGraph,
  focusFilter,
  inspectScenes,
  trackFocus,
  trackFocusTimeline,
  zoomFilter
} from "../dist/services/local-api/src/v2/visual-edit.js";

test("visual strips are isolated, matched by index, confidence filtered and removed",{skip:spawnSync("ffmpeg",["-version"],{windowsHide:true}).status!==0},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"test-scenes-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,"input.mp4");
 const filter=zoomFilter("fps=30",{startSec:0,endSec:4,zoomAtSec:2},"9:16");
 const run=spawnSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=d=4:size=160x90","-vf",filter,"-preset","ultrafast",file]);
 assert.equal(run.status,0,run.stderr.toString());
 let folder;
 const scenes=await inspectScenes({ffmpeg:"ffmpeg",file,provider:"codex",language:"tr",moments:[{peakSec:2,score:80}]},async opts=>{
   folder=opts.cwd;
   assert.deepEqual(opts.images,["scene-1.jpg"]);
   assert.ok(statSync(join(folder,opts.images[0])).size>512);
   const hit={index:1,kind:"action",confidence:0.9,description:"Test görüntüsü"};
   return {ok:true,text:JSON.stringify({scenes:[{...hit,confidence:0.1},{...hit,index:2},hit,hit]})};
 });
 assert.equal(existsSync(folder),false);
 assert.deepEqual(scenes.map(s=>s.peakSec),[2]);
});
test("replay respects budget, assets, source, opt-in and zoom timing",()=>{
 const clips=[{mediaId:"a",included:true,label:"clip",startSec:0,endSec:10}];
 const hits=[{kind:"reaction",peakSec:6,score:90}];
 const rules="[Auto Replay] On\n[Auto Zoom] On";
 const apply=(src,rule=rules,items=clips)=>applyVisualEffects(items,rule,hits,src,true,10,"tr");
 assert.deepEqual(apply("a",""),clips);
 assert.equal(apply("b").length,1);
 assert.equal(apply("a",rules,[{...clips[0],assetPath:"intro"}]).length,1);
 const result=apply("a");
 assert.equal(result.length,2);
 assert.equal(result[0].zoomAtSec,6);
 assert.ok(result[1].label.includes("Tekrar"));
 assert.ok(result.reduce((n,c)=>n+c.endSec-c.startSec,0)<=10.001);
 const long=applyVisualEffects(clips, rules, hits,"a",false,1800,"tr");
 assert.equal(long.length,3);
 assert.equal(long[0].endSec,long[2].startSec);
 assert.equal(long[2].endSec,10);
 assert.equal(long[2].zoomAtSec,null);
 assert.equal(clips[0].endSec,10);
});
test("focusFilter replaces 9:16 center crop, clamps coords and keeps smart punch zoom",()=>{
 const base916="crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920:flags=lanczos,setsar=1,fps=30,format=yuv420p";
 const focused=focusFilter(base916,{startSec:1,endSec:5,zoomAtSec:3},"9:16",{x:0.8,y:0.4});
 assert.ok(focused.includes("crop='min(iw,ih*9/16)':'min(ih,iw*16/9)':'clip(iw*0.8-ow/2,0,iw-ow)':'clip(ih*0.4-oh/2,0,ih-oh)'"));
 assert.ok(focused.includes("scale=1080:1920:flags=lanczos"));
 assert.ok(focused.includes("zoompan=z='if(between(on,"));
 assert.ok(focused.includes(",1.3,"));
 assert.ok(focused.includes("x='clip(iw*0.5-iw/zoom/2,0,iw-iw/zoom)':y='clip(ih*0.5-ih/zoom/2,0,ih-ih/zoom)':d=1:s=1080x1920:fps=30"));
 const clamped=focusFilter(base916,{startSec:0,endSec:4,zoomAtSec:null},"9:16",{x:1.8,y:Number.NaN});
 assert.ok(clamped.includes("'clip(iw*1-ow/2,0,iw-ow)':'clip(ih*0.5-oh/2,0,ih-oh)'"));
 assert.ok(!clamped.includes("zoompan="));
 const base169="scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p";
 const wide=focusFilter(base169,{startSec:0,endSec:4,zoomAtSec:2},"16:9",{x:0.25,y:0.35});
 assert.ok(wide.startsWith(base169+",zoompan="));
 assert.ok(wide.includes("x='clip(iw*0.25-iw/zoom/2,0,iw-iw/zoom)':y='clip(ih*0.35-ih/zoom/2,0,ih-ih/zoom)'"));
 assert.equal(focusFilter(base169,{startSec:0,endSec:4},"16:9",{x:0.2,y:0.8}),base169);
});
test("trackFocus tracks off-center motion, ignores HUD edges, falls back safely and renders cleanly",{skip:spawnSync("ffmpeg",["-version"],{windowsHide:true}).status!==0},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"test-focus-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const moving=join(dir,"moving.mp4");
 const hudOnly=join(dir,"hud.mp4");
 const still=join(dir,"still.mp4");
 const out=join(dir,"out.mp4");
 const movingCmd=spawnSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=black:s=320x180:d=2:r=10","-f","lavfi","-i","color=c=white:s=40x40:d=2:r=10","-filter_complex","[0:v][1:v]overlay=x=220:y='60+25*sin(t*8)'","-pix_fmt","yuv420p","-preset","ultrafast",moving],{windowsHide:true});
 assert.equal(movingCmd.status,0,movingCmd.stderr.toString());
 const gen=(file,vf)=>assert.equal(spawnSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=black:s=320x180:d=2:r=10","-vf",vf,"-pix_fmt","yuv420p","-preset","ultrafast",file],{windowsHide:true}).status,0);
 gen(hudOnly,"drawbox=x=20:y=2:w=280:h=16:color=white:t=fill:enable='mod(floor(t*5),2)'");
 gen(still,"null");
 const ac=new AbortController();
 const tracked=await trackFocus("ffmpeg",moving,{startSec:0,endSec:2},ac.signal);
 assert.ok(tracked.x>0.65 && tracked.x<0.9, `expected right focus, got ${JSON.stringify(tracked)}`);
 assert.ok(tracked.y>0.25 && tracked.y<0.75, `expected mid-y focus, got ${JSON.stringify(tracked)}`);
 assert.deepEqual(await trackFocus("ffmpeg",hudOnly,{startSec:0,endSec:2},ac.signal),{x:0.5,y:0.5});
 assert.deepEqual(await trackFocus("ffmpeg",still,{startSec:0,endSec:2},ac.signal),{x:0.5,y:0.5});
 assert.deepEqual(await trackFocus("ffmpeg",moving,{startSec:2,endSec:2},ac.signal),{x:0.5,y:0.5});
 assert.deepEqual(await trackFocus("ffmpeg",join(dir,"missing.mp4"),{startSec:0,endSec:2},ac.signal),{x:0.5,y:0.5});
 const aborted=new AbortController(); aborted.abort();
 assert.deepEqual(await trackFocus("ffmpeg",moving,{startSec:0,endSec:2},aborted.signal),{x:0.5,y:0.5});
 const vf=focusFilter("crop='min(iw,ih*9/16)':'min(ih,iw*16/9)',scale=1080:1920:flags=lanczos,setsar=1,fps=30,format=yuv420p",{startSec:0,endSec:2,zoomAtSec:1},"9:16",tracked);
 const render=spawnSync("ffmpeg",["-v","error","-y","-i",moving,"-vf",vf,"-frames:v","10","-preset","ultrafast",out],{windowsHide:true});
 assert.equal(render.status,0,render.stderr.toString());
});

test("buildFramingFilter & buildFramingGraph support all 7 vertical modes and 16:9",()=>{
 const wide=buildFramingFilter({aspect:"16:9"});
 assert.equal(wide.isComplexGraph,false);
 assert.ok(wide.filter.includes("scale=1920:1080"));

 const center=buildFramingFilter({aspect:"9:16",framingMode:"center_crop"});
 assert.equal(center.isComplexGraph,false);
 assert.ok(center.filter.includes("scale=1080:1920:flags=lanczos"));

 const fit=buildFramingFilter({aspect:"9:16",framingMode:"full_fit"});
 assert.equal(fit.isComplexGraph,false);
 assert.ok(fit.filter.includes("color=#09090b"));

 const smart=buildFramingFilter({
  aspect:"9:16",
  framingMode:"smart_follow",
  keyframes:[{timeSec:0,x:0.2,y:0.4},{timeSec:2,x:0.8,y:0.6}]
 });
 assert.equal(smart.isComplexGraph,false);
 assert.ok(smart.filter.includes("between(t,0,2)"));
 assert.ok(smart.filter.includes("clip((iw-ow)*("));

 const blur=buildFramingFilter({aspect:"9:16",framingMode:"blur_bg"});
 assert.equal(blur.isComplexGraph,true);
 assert.ok(blur.filter.includes("scale=270:480"));
 assert.ok(blur.filter.includes("boxblur=6:2"));
 assert.ok(blur.filter.includes("crop=w=1920:h=1080"));
 assert.ok(blur.filter.includes("scale=1080:608:flags=lanczos"));
 assert.ok(blur.filter.includes("overlay=(W-w)/2:(H-h)/2:shortest=1"));

 const roomy=buildFramingFilter({aspect:"9:16",framingMode:"roomy_crop"});
 assert.equal(roomy.isComplexGraph,true);
 assert.ok(roomy.filter.includes("crop=w=1200:h=900"));
 assert.ok(roomy.filter.includes("scale=1080:810:flags=lanczos"));
 assert.ok(roomy.filter.includes("overlay=(W-w)/2:(H-h)/2:shortest=1"));

 const action=buildFramingFilter({aspect:"9:16",framingMode:"action_crop"});
 assert.equal(action.isComplexGraph,true);
 assert.ok(action.filter.includes("crop=w=810:h=900"));
 assert.ok(action.filter.includes("scale=1080:1200:flags=lanczos"));
 assert.ok(action.filter.includes("overlay=(W-w)/2:(H-h)/2:shortest=1"));

 const split=buildFramingFilter({
  aspect:"9:16",
  framingMode:"split_zoom",
  keyframes:[{timeSec:0,x:0.3,y:0.5},{timeSec:3,x:0.7,y:0.5}]
 });
 assert.equal(split.isComplexGraph,true);
 assert.ok(split.filter.includes("1080:1056"));
 assert.ok(split.filter.includes("1080:864"));
 assert.ok(split.filter.includes("vstack=inputs=2"));

 // Bokeh foreground-only zoom & multi-waypoint smoothstep tracking:
 // scale=eval=frame MUST happen inside [fg_src]...[fg] BEFORE overlay, never on [bg]!
 const graph=buildFramingGraph("0:v","vout",{
  aspect:"9:16",
  framingMode:"blur_bg",
  keyframes:[{timeSec:0,x:0.25,y:0.45},{timeSec:3,x:0.75,y:0.55}],
  zoom:{cut:{startSec:0,endSec:5,zoomAtSec:2},config:{style:"punch",strength:1.35}}
 });
 const overlayIdx=graph.indexOf("[bg][fg]overlay=");
 const fgScaleIdx=graph.indexOf("[fg_src]scale=w='trunc((1920*(1+(");
 assert.ok(fgScaleIdx>0,"expected foreground smoothstep scale on [fg_src]");
 assert.ok(overlayIdx>fgScaleIdx,"zoom scale MUST occur before overlay");
 assert.ok(graph.includes("*(1920*(1+("),"crop x must use explicit scaled width to prevent FFmpeg iw drift during zoom");
 assert.ok(!graph.includes("zoompan="),"bokeh mode must not use jittery 1x zoompan");
 assert.ok(graph.includes("eval=frame:flags=lanczos"));
 assert.ok(graph.includes("between(t,0,3)"));
 assert.ok(graph.includes("0.35*pow(st(0,"));
 assert.ok(graph.endsWith("[vout]"));
});

test("zoomFilter presets apply hold plateau, custom focus, strength clamp and off mode",()=>{
 const base="scale=1080:1920";
 const cut={startSec:0,endSec:6,zoomAtSec:2.5};
 assert.equal(zoomFilter(base,cut,"9:16",{style:"off"}),base);
 assert.equal(zoomFilter(base,{startSec:0,endSec:6,zoomAtSec:null},"9:16",{style:"punch"}),base);
 assert.equal(zoomFilter(base,{startSec:0,endSec:6,zoomAtSec:0.05},"9:16",{style:"punch"}),base);

 const punch=zoomFilter(base,cut,"9:16",{style:"punch"});
 assert.ok(punch.includes(",1.3,"));
 assert.ok(punch.includes("pow(1-("));

 const dramatic=zoomFilter(base,cut,"9:16",{style:"dramatic",focusX:0.25,focusY:0.7});
 assert.ok(dramatic.includes(",1.38,"));
 assert.ok(dramatic.includes("iw*0.25-iw/zoom/2"));
 assert.ok(dramatic.includes("ih*0.7-ih/zoom/2"));

 const smooth=zoomFilter(base,cut,"9:16",{style:"smooth_hold"});
 assert.ok(smooth.includes(",1.22,"));

 const crashClamped=zoomFilter(base,cut,"9:16",{style:"crash",strength:2.5});
 assert.ok(crashClamped.includes(",1.65,"));

 const lowClamped=zoomFilter(base,cut,"9:16",{style:"punch",strength:0.8});
 assert.ok(lowClamped.includes(",1.1,"));
});

test("applyVisualEffects allows up to 5 zoom cues on Shorts with 5s spacing",()=>{
 const clips=Array.from({length:6},(_,i)=>({mediaId:"a",included:true,label:`clip-${i}`,startSec:i*6,endSec:i*6+5,hookScore:90-i}));
 const hits=clips.map((c,i)=>({kind:"reaction",peakSec:c.startSec+2.5,score:90-i}));
 const result=applyVisualEffects(clips,"[Auto Zoom] On",hits,"a",true,40,"en");
 assert.equal(result.filter(c=>c.zoomAtSec!=null).length,5);
});

test("FFmpeg smoke renders blur_bg, roomy_crop, action_crop, split_zoom, smart_follow and smoothstep zoom cleanly",{skip:spawnSync("ffmpeg",["-version"],{windowsHide:true}).status!==0},async t=>{
 const dir=mkdtempSync(join(tmpdir(),"test-framing-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const src=join(dir,"src.mp4");
 const gen=spawnSync("ffmpeg",["-v","error","-y","-f","lavfi","-i","color=c=black:s=320x180:d=4:r=10","-f","lavfi","-i","color=c=white:s=36x36:d=4:r=10","-filter_complex","[0:v][1:v]overlay=x='40+200*t/4':y='70'","-pix_fmt","yuv420p","-preset","ultrafast",src],{windowsHide:true});
 assert.equal(gen.status,0,gen.stderr.toString());

 const timeline=await trackFocusTimeline({ffmpegBin:"ffmpeg",filePath:src,startSec:0,endSec:4});
 assert.ok(timeline.length>=2,`expected multiple keyframes, got ${JSON.stringify(timeline)}`);
 assert.ok(timeline[timeline.length-1].x>timeline[0].x,`expected motion tracking left->right, got ${JSON.stringify(timeline)}`);

 const blurGraph=buildFramingGraph("0:v","vout",{
  aspect:"9:16",
  framingMode:"blur_bg",
  keyframes:timeline,
  zoom:{cut:{startSec:0,endSec:4,zoomAtSec:2},config:{style:"punch"}}
 });
 const rBlur=spawnSync("ffmpeg",["-v","error","-y","-i",src,"-filter_complex",blurGraph,"-map","[vout]","-frames:v","10","-preset","ultrafast",join(dir,"blur.mp4")],{windowsHide:true});
 assert.equal(rBlur.status,0,rBlur.stderr.toString());

 const roomyGraph=buildFramingGraph("0:v","vout",{
  aspect:"9:16",
  framingMode:"roomy_crop",
  keyframes:timeline,
  zoom:{cut:{startSec:0,endSec:4,zoomAtSec:2},config:{style:"punch",strength:1.25}}
 });
 const rRoomy=spawnSync("ffmpeg",["-v","error","-y","-i",src,"-filter_complex",roomyGraph,"-map","[vout]","-frames:v","10","-preset","ultrafast",join(dir,"roomy.mp4")],{windowsHide:true});
 assert.equal(rRoomy.status,0,rRoomy.stderr.toString());

 const actionGraph=buildFramingGraph("0:v","vout",{
  aspect:"9:16",
  framingMode:"action_crop",
  keyframes:timeline
 });
 const rAction=spawnSync("ffmpeg",["-v","error","-y","-i",src,"-filter_complex",actionGraph,"-map","[vout]","-frames:v","10","-preset","ultrafast",join(dir,"action.mp4")],{windowsHide:true});
 assert.equal(rAction.status,0,rAction.stderr.toString());

 const splitGraph=buildFramingGraph("0:v","vout",{aspect:"9:16",framingMode:"split_zoom",keyframes:timeline});
 const rSplit=spawnSync("ffmpeg",["-v","error","-y","-i",src,"-filter_complex",splitGraph,"-map","[vout]","-frames:v","10","-preset","ultrafast",join(dir,"split.mp4")],{windowsHide:true});
 assert.equal(rSplit.status,0,rSplit.stderr.toString());

 const smartFilter=buildFramingFilter({aspect:"9:16",framingMode:"smart_follow",keyframes:timeline}).filter;
 const rSmart=spawnSync("ffmpeg",["-v","error","-y","-i",src,"-vf",smartFilter,"-frames:v","10","-preset","ultrafast",join(dir,"smart.mp4")],{windowsHide:true});
 assert.equal(rSmart.status,0,rSmart.stderr.toString());
});
