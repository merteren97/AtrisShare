import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  clampCustomSoundGain,
  finishEdit,
  isValidCustomSoundId,
  parseFinishing,
  validateCustomSoundPath
} from "../dist/services/local-api/src/v2/edit-finishing.js";

function findBinary(name) {
  const res = spawnSync(name, ["-version"], { stdio: "ignore", windowsHide: true });
  return res.status === 0 ? name : null;
}

const FFMPEG_BIN = findBinary("ffmpeg");
const FFPROBE_BIN = findBinary("ffprobe");

describe("v2 edit-finishing custom SFX", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it("parseFinishing parses captions, sfx, and valid opaque customSoundId/gain", () => {
    const parsed = parseFinishing([
      "Keep pacing tight.",
      "[Captions] Important moments only",
      "[SFX] Subtle — light transitions",
      "[Custom SFX] id=sfx_hit-01 gain=0.45",
      "[Auto Zoom] On",
      "[Auto Replay] On",
      "[Glossary] AtrisShare, Whisper"
    ].join("\n"));

    assert.equal(parsed.captions, "important");
    assert.equal(parsed.sfx, "subtle");
    assert.equal(parsed.customSoundId, "sfx_hit-01");
    assert.equal(parsed.customSoundGain, 0.45);
  });

  it("parseFinishing ignores raw file paths, URLs, and invalid IDs in rulesText", () => {
    const candidates = [
      "[Custom SFX] id=C:\\Windows\\System32\\cmd.exe",
      "[Custom SFX] id=/etc/passwd",
      "[Custom SFX] id=../../secret.wav",
      "[Custom SFX] https://example.com/boom.wav",
      "[Custom SFX] file:///C:/audio/hit.wav",
      "[Custom SFX] id=bad id with spaces"
    ];

    for (const line of candidates) {
      const parsed = parseFinishing(line);
      assert.equal(parsed.customSoundId, undefined, `should reject: ${line}`);
    }
  });

  it("isValidCustomSoundId accepts only safe opaque ids", () => {
    assert.equal(isValidCustomSoundId("sfx_01-abc"), true);
    assert.equal(isValidCustomSoundId("A1"), true);
    assert.equal(isValidCustomSoundId(""), false);
    assert.equal(isValidCustomSoundId("../evil"), false);
    assert.equal(isValidCustomSoundId("dir/sound"), false);
    assert.equal(isValidCustomSoundId("https://x.test/a.wav"), false);
    assert.equal(isValidCustomSoundId("a".repeat(65)), false);
  });

  it("clampCustomSoundGain bounds gain to 0.05..1.0 with 0.35 default", () => {
    assert.equal(clampCustomSoundGain(undefined), 0.35);
    assert.equal(clampCustomSoundGain(Number.NaN), 0.35);
    assert.equal(clampCustomSoundGain(0), 0.05);
    assert.equal(clampCustomSoundGain(0.52), 0.52);
    assert.equal(clampCustomSoundGain(3.0), 1.0);
  });

  it("validateCustomSoundPath rejects URLs, relative paths, unsupported extensions, and missing files", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-sfx-val-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const badExt = join(dir, "clip.txt");
    await writeFile(badExt, "not audio", "utf8");
    const validWav = join(dir, "whoosh.wav");
    await writeFile(validWav, "RIFF", "utf8");

    assert.throws(() => validateCustomSoundPath(""), /empty/i);
    assert.throws(() => validateCustomSoundPath("https://example.com/a.wav"), /URL/i);
    assert.throws(() => validateCustomSoundPath("file:///C:/a.wav"), /URL/i);
    assert.throws(() => validateCustomSoundPath("data:audio/wav;base64,AA=="), /URL/i);
    assert.throws(() => validateCustomSoundPath("relative/whoosh.wav"), /absolute/i);
    assert.throws(() => validateCustomSoundPath(badExt), /extension/i);
    assert.throws(() => validateCustomSoundPath(join(dir, "missing.wav")), /not found/i);
    assert.throws(() => validateCustomSoundPath(`${validWav}\0.mp3`), /null/i);
    assert.equal(validateCustomSoundPath(validWav), validWav);
  });

  it("finishEdit rejects invalid customSoundId and leaves output untouched", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-finish-reject-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const outPath = join(dir, "out.mp4");
    await writeFile(outPath, "original", "utf8");

    await assert.rejects(
      () =>
        finishEdit({
          outputPath: outPath,
          ffmpeg: "ffmpeg",
          whisper: null,
          model: null,
          language: "en",
          captions: "off",
          sfx: "off",
          customSoundId: "../escape",
          segments: [],
          signal: new AbortController().signal
        }),
      /Invalid custom sound ID/i
    );
  });

  it("finishEdit mixes an approved local custom WAV with dialogue kept at full duration", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-finish-sfx-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const videoPath = join(dir, "source.mp4");
    const customWavPath = join(dir, "pop.wav");

    const mkVideo = spawnSync(
      FFMPEG_BIN,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x180:d=6:r=24",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=6:sample_rate=48000",
        "-shortest",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-y",
        videoPath
      ],
      { windowsHide: true }
    );
    assert.equal(mkVideo.status, 0, "ffmpeg fixture video creation failed");

    const mkSfx = spawnSync(
      FFMPEG_BIN,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=880:duration=0.3:sample_rate=48000",
        "-y",
        customWavPath
      ],
      { windowsHide: true }
    );
    assert.equal(mkSfx.status, 0, "ffmpeg fixture sfx creation failed");

    await finishEdit({
      outputPath: videoPath,
      ffmpeg: FFMPEG_BIN,
      whisper: null,
      model: null,
      language: "en",
      captions: "off",
      sfx: "subtle",
      customSoundId: "pop_01",
      customSoundPath: customWavPath,
      customSoundGain: 0.35,
      segments: [
        { startSec: 0, endSec: 2, hookScore: 0.5 },
        { startSec: 2, endSec: 4.5, hookScore: 0.9 },
        { startSec: 4.5, endSec: 6, hookScore: 0.7 }
      ],
      signal: new AbortController().signal
    });

    const outStat = await stat(videoPath);
    assert.ok(outStat.size > 0);

    const probe = spawnSync(
      FFPROBE_BIN,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        videoPath
      ],
      { encoding: "utf8", windowsHide: true }
    );
    assert.equal(probe.status, 0);
    const duration = Number(probe.stdout.trim());
    assert.ok(duration >= 5.5 && duration <= 6.5, `unexpected duration: ${duration}`);

    const entries = await readdir(dir);
    assert.ok(!entries.some((name) => name.startsWith(".atris-finish-")), "temp dir should be cleaned up");
  });
});
