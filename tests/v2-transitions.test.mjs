import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { transitionFilters } from "../dist/services/local-api/src/v2/cut-transitions.js";

function findBinary(name) {
  const res = spawnSync(name, ["-version"], { stdio: "ignore", windowsHide: true });
  return res.status === 0 ? name : null;
}

const FFMPEG_BIN = findBinary("ffmpeg");
const FFPROBE_BIN = findBinary("ffprobe");

function runFfmpeg(args) {
  const res = spawnSync(FFMPEG_BIN, ["-nostdin", "-hide_banner", "-v", "error", ...args], {
    encoding: "utf8",
    windowsHide: true
  });
  assert.equal(res.status, 0, `ffmpeg failed: ${res.stderr || res.stdout}`);
}

function probeStreams(filePath) {
  const res = spawnSync(
    FFPROBE_BIN,
    ["-v", "error", "-print_format", "json", "-show_streams", "-show_format", filePath],
    { encoding: "utf8", windowsHide: true }
  );
  assert.equal(res.status, 0, `ffprobe failed: ${res.stderr || res.stdout}`);
  const data = JSON.parse(res.stdout);
  const video = data.streams.find((s) => s.codec_type === "video");
  const audio = data.streams.find((s) => s.codec_type === "audio");
  return {
    video,
    audio,
    format: data.format,
    videoDuration: video ? Number(video.duration ?? data.format.duration) : 0,
    audioDuration: audio ? Number(audio.duration ?? data.format.duration) : 0
  };
}

function parseFrameRate(rate) {
  if (!rate) return 0;
  const [num, den] = rate.split("/").map(Number);
  return den ? num / den : num;
}

function makeClip(filePath, durationSec, color = "blue", freqHz = 440) {
  runFfmpeg([
    "-f", "lavfi", "-i", `color=c=${color}:s=320x180:r=30:d=${durationSec}`,
    "-f", "lavfi", "-i", `sine=frequency=${freqHz}:sample_rate=48000:duration=${durationSec}`,
    "-ac", "2",
    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-r", "30",
    "-c:a", "pcm_s16le", "-ar", "48000",
    "-y", filePath
  ]);
}

describe("v2 cut-transitions", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it("validates arguments and rejects non-positive resulting audio duration", () => {
    assert.throws(() => transitionFilters(-1, 2, false, 0, 0), RangeError);
    assert.throws(() => transitionFilters(0, 0, false, 0, 0), RangeError);
    assert.throws(() => transitionFilters(0, 1, false, Number.NaN, 0), RangeError);
    assert.throws(() => transitionFilters(0, 0.2, false, -0.1, -0.1), RangeError);
  });

  it("builds trim/audio filters for J/L handles and skips ramp when handles are present", () => {
    const jNext = transitionFilters(1, 2, false, 0.25, 0);
    assert.equal(jNext.length, 2);
    assert.equal(jNext[0], "[v1]trim=start=0.25:end=2.25,setpts=PTS-STARTPTS,fps=30[tv1]");
    assert.equal(jNext[1], "[a1]atrim=start=0:end=2.25,asetpts=PTS-STARTPTS[ta1]");

    const jPrev = transitionFilters(0, 2, true, 0, -0.25);
    assert.equal(jPrev.length, 2);
    assert.equal(jPrev[0], "[v0]trim=start=0:end=2,setpts=PTS-STARTPTS,fps=30[tv0]");
    assert.equal(jPrev[1], "[a0]atrim=start=0:end=1.75,asetpts=PTS-STARTPTS[ta0]");

    const lPrev = transitionFilters(0, 2, false, 0, 0.25);
    assert.equal(lPrev[0], "[v0]trim=start=0:end=2,setpts=PTS-STARTPTS,fps=30[tv0]");
    assert.equal(lPrev[1], "[a0]atrim=start=0:end=2.25,asetpts=PTS-STARTPTS[ta0]");

    const lNext = transitionFilters(1, 2, false, -0.25, 0);
    assert.equal(lNext[0], "[v1]trim=start=0:end=2,setpts=PTS-STARTPTS,fps=30[tv1]");
    assert.equal(lNext[1], "[a1]atrim=start=0.25:end=2,asetpts=PTS-STARTPTS[ta1]");

    const ramped = transitionFilters(2, 3, true, 0, 0);
    assert.ok(ramped.length > 2);
    assert.match(ramped.join(";"), /atempo=1\.5/);
    assert.match(ramped.join(";"), /atempo=0\.6/);
    assert.match(ramped.join(";"), /\[tv2\];/);
    assert.match(ramped.join(";"), /\[ta2\]$/);
  });

  it("FFmpeg preserves exact video duration/fps and audio handles for J-cut concat", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-jcut-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const c0 = join(dir, "c0.mkv");
    const c1 = join(dir, "c1.mkv");
    const outV0 = join(dir, "v0.mkv");
    const outA0 = join(dir, "a0.wav");
    const outV1 = join(dir, "v1.mkv");
    const outA1 = join(dir, "a1.wav");
    const concatOut = join(dir, "concat.mkv");

    // Clip 0: duration=2.0, lead=0, tail=-0.25 -> input decoded 2.0s
    makeClip(c0, 2.0, "red", 440);
    // Clip 1: duration=2.0, lead=+0.25, tail=0 -> input decoded 2.25s
    makeClip(c1, 2.25, "green", 660);

    const f0 = transitionFilters(0, 2.0, false, 0, -0.25);
    const f1 = transitionFilters(1, 2.0, false, 0.25, 0);

    const graph = [
      "[0:v]setpts=PTS-STARTPTS[v0]",
      "[0:a]asetpts=PTS-STARTPTS[a0]",
      "[1:v]setpts=PTS-STARTPTS[v1]",
      "[1:a]asetpts=PTS-STARTPTS[a1]",
      ...f0,
      ...f1,
      "[tv0]split=2[tv0_s][tv0_c]",
      "[tv1]split=2[tv1_s][tv1_c]",
      "[ta0]asplit=2[ta0_s][ta0_c]",
      "[ta1]asplit=2[ta1_s][ta1_c]",
      "[tv0_c][tv1_c]concat=n=2:v=1:a=0[vcat]",
      "[ta0_c][ta1_c]concat=n=2:v=0:a=1[acat]"
    ].join(";");

    runFfmpeg([
      "-i", c0,
      "-i", c1,
      "-filter_complex", graph,
      "-map", "[tv0_s]", "-c:v", "libx264", "-preset", "ultrafast", "-y", outV0,
      "-map", "[ta0_s]", "-c:a", "pcm_s16le", "-y", outA0,
      "-map", "[tv1_s]", "-c:v", "libx264", "-preset", "ultrafast", "-y", outV1,
      "-map", "[ta1_s]", "-c:a", "pcm_s16le", "-y", outA1,
      "-map", "[vcat]", "-map", "[acat]", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "pcm_s16le", "-y", concatOut
    ]);

    const pV0 = probeStreams(outV0);
    const pA0 = probeStreams(outA0);
    const pV1 = probeStreams(outV1);
    const pA1 = probeStreams(outA1);
    const pCat = probeStreams(concatOut);

    assert.ok(Math.abs(pV0.videoDuration - 2.0) <= 0.04, `v0 duration drift: ${pV0.videoDuration}`);
    assert.ok(Math.abs(parseFrameRate(pV0.video.r_frame_rate) - 30) < 0.01, `v0 fps: ${pV0.video.r_frame_rate}`);
    assert.ok(Math.abs(pA0.audioDuration - 1.75) <= 0.02, `a0 duration: ${pA0.audioDuration}`);

    assert.ok(Math.abs(pV1.videoDuration - 2.0) <= 0.04, `v1 duration drift: ${pV1.videoDuration}`);
    assert.ok(Math.abs(parseFrameRate(pV1.video.r_frame_rate) - 30) < 0.01, `v1 fps: ${pV1.video.r_frame_rate}`);
    assert.ok(Math.abs(pA1.audioDuration - 2.25) <= 0.02, `a1 duration: ${pA1.audioDuration}`);

    assert.ok(Math.abs(pCat.videoDuration - 4.0) <= 0.05, `concat video duration: ${pCat.videoDuration}`);
    assert.ok(Math.abs(pCat.audioDuration - 4.0) <= 0.02, `concat audio duration: ${pCat.audioDuration}`);
  });

  it("FFmpeg preserves exact durations for L-cut pair and dual positive handles", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-lcut-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const c0 = join(dir, "c0.mkv");
    const c1 = join(dir, "c1.mkv");
    const c2 = join(dir, "c2.mkv");
    const outV2 = join(dir, "v2.mkv");
    const outA2 = join(dir, "a2.wav");
    const concatOut = join(dir, "lconcat.mkv");

    makeClip(c0, 2.25, "blue", 330);   // duration=2.0, lead=0, tail=+0.25
    makeClip(c1, 2.0, "yellow", 550);  // duration=2.0, lead=-0.25, tail=0
    makeClip(c2, 2.0, "purple", 770);  // duration=1.5, lead=+0.25, tail=+0.25

    const graph = [
      "[0:v]setpts=PTS-STARTPTS[v0]",
      "[0:a]asetpts=PTS-STARTPTS[a0]",
      "[1:v]setpts=PTS-STARTPTS[v1]",
      "[1:a]asetpts=PTS-STARTPTS[a1]",
      "[2:v]setpts=PTS-STARTPTS[v2]",
      "[2:a]asetpts=PTS-STARTPTS[a2]",
      ...transitionFilters(0, 2.0, false, 0, 0.25),
      ...transitionFilters(1, 2.0, false, -0.25, 0),
      ...transitionFilters(2, 1.5, false, 0.25, 0.25),
      "[tv0][tv1]concat=n=2:v=1:a=0[vcat]",
      "[ta0][ta1]concat=n=2:v=0:a=1[acat]"
    ].join(";");

    runFfmpeg([
      "-i", c0,
      "-i", c1,
      "-i", c2,
      "-filter_complex", graph,
      "-map", "[vcat]", "-map", "[acat]", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "pcm_s16le", "-y", concatOut,
      "-map", "[tv2]", "-c:v", "libx264", "-preset", "ultrafast", "-y", outV2,
      "-map", "[ta2]", "-c:a", "pcm_s16le", "-y", outA2
    ]);

    const pCat = probeStreams(concatOut);
    const pV2 = probeStreams(outV2);
    const pA2 = probeStreams(outA2);

    assert.ok(Math.abs(pCat.videoDuration - 4.0) <= 0.05, `L-cut video duration: ${pCat.videoDuration}`);
    assert.ok(Math.abs(pCat.audioDuration - 4.0) <= 0.02, `L-cut audio duration: ${pCat.audioDuration}`);
    assert.ok(Math.abs(pV2.videoDuration - 1.5) <= 0.04, `dual handle video duration: ${pV2.videoDuration}`);
    assert.ok(Math.abs(pA2.audioDuration - 2.0) <= 0.02, `dual handle audio duration: ${pA2.audioDuration}`);
  });

  it("FFmpeg duration-preserving speed ramp keeps video and audio synchronized at 30fps/48kHz", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-ramp-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const src = join(dir, "src.mkv");
    const out = join(dir, "ramped.mkv");
    const duration = 3.0;

    makeClip(src, duration, "orange", 520);

    const graph = [
      "[0:v]setpts=PTS-STARTPTS[v0]",
      "[0:a]asetpts=PTS-STARTPTS[a0]",
      ...transitionFilters(0, duration, true, 0, 0)
    ].join(";");

    runFfmpeg([
      "-i", src,
      "-filter_complex", graph,
      "-map", "[tv0]", "-map", "[ta0]",
      "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "pcm_s16le",
      "-y", out
    ]);

    const p = probeStreams(out);
    assert.ok(Math.abs(p.videoDuration - duration) <= 0.05, `ramp video duration drift: ${p.videoDuration}`);
    assert.ok(Math.abs(p.audioDuration - duration) <= 0.05, `ramp audio duration drift: ${p.audioDuration}`);
    assert.ok(Math.abs(p.videoDuration - p.audioDuration) <= 0.05, `ramp A/V drift: v=${p.videoDuration} a=${p.audioDuration}`);
    assert.ok(Math.abs(parseFrameRate(p.video.r_frame_rate) - 30) < 0.01, `ramp fps: ${p.video.r_frame_rate}`);
    assert.equal(Number(p.audio.sample_rate), 48000, `ramp sample rate: ${p.audio.sample_rate}`);
    assert.equal(p.audio.channels, 2, `ramp channels: ${p.audio.channels}`);
  });
});
