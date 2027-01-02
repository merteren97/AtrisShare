import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,existsSync,rmSync,statSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {applyVisualEffects,inspectScenes,zoomFilter} from "../dist/services/local-api/src/v2/visual-edit.js";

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
