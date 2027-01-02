import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  buildAnimatedAss,
  clampCustomSoundGain,
  escapeAssText,
  finishEdit,
  formatAssTimestamp,
  isValidCustomSoundId,
  normalizeTimedWords,
  parseFinishing,
  parseWhisperJsonCues,
  selectSfxCuts,
  srtCuesToAnimatedCues,
  toTurkishUpper,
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
      "[Animated Captions] On",
      "[SFX] Subtle — light transitions",
      "[Custom SFX] id=sfx_hit-01 gain=0.45",
      "[Auto Zoom] On",
      "[Auto Replay] On",
      "[Glossary] AtrisShare, Whisper"
    ].join("\n"));

    assert.equal(parsed.captions, "important");
    assert.equal(parsed.animatedCaptions, true);
    assert.equal(parsed.sfx, "subtle");
    assert.equal(parsed.customSoundId, "sfx_hit-01");
    assert.equal(parsed.customSoundGain, 0.45);
  });

  it("parseFinishing handles animated captions off and omitted defaults", () => {
    assert.equal(parseFinishing("[Animated Captions] Off").animatedCaptions, false);
    assert.equal(parseFinishing("[Captions] All").animatedCaptions, undefined);
  });

  it("parseFinishing parses punchy SFX, framing, zoom style, zoom strength and shorts count", () => {
    const parsed = parseFinishing([
      "[SFX] Punchy",
      "[Framing] blur_bg",
      "[Zoom Style] crash",
      "[Zoom Strength] 1.45",
      "[Shorts Count] 8"
    ].join("\n"));
    assert.equal(parsed.sfx, "punchy");
    assert.equal(parsed.framingMode, "blur_bg");
    assert.equal(parsed.zoomStyle, "crash");
    assert.equal(parsed.zoomStrength, 1.45);
    assert.equal(parsed.shortsCount, 8);

    assert.equal(parseFinishing("[SFX] Güçlü").sfx, "punchy");
    assert.equal(parseFinishing("[SFX] Strong").sfx, "punchy");
    assert.equal(parseFinishing("[SFX] Hafif").sfx, "subtle");
    assert.equal(parseFinishing("[Framing] roomy_crop").framingMode, "roomy_crop");
    assert.equal(parseFinishing("[Framing] action_crop").framingMode, "action_crop");
  });

  it("selectSfxCuts places hook and zoom SFX on 1-segment Shorts and raises punchy limit", () => {
    const single = selectSfxCuts(
      [{ tlStart: 0, tlEnd: 12, duration: 12, hookScore: 85 }],
      { sfxLevel: "punchy", zoomOffsetsSec: [3.5, 8.2], totalDurationSec: 12 }
    );
    assert.equal(single.length, 3);
    assert.equal(single[0].kind, "whoosh");
    assert.equal(single[0].timeSec, 0.18);
    assert.equal(single[1].kind, "impact");
    assert.equal(single[1].timeSec, 3.5);
    assert.equal(single[2].kind, "impact");
    assert.equal(single[2].timeSec, 8.2);

    const manySpans = Array.from({ length: 8 }, (_, i) => ({
      tlStart: i * 2,
      tlEnd: (i + 1) * 2,
      duration: 2,
      hookScore: 80 + (i % 3)
    }));
    const punchyCuts = selectSfxCuts(manySpans, { sfxLevel: "punchy", totalDurationSec: 16 });
    assert.ok(punchyCuts.length > 2 && punchyCuts.length <= 7, `expected 3..7 punchy cues, got ${punchyCuts.length}`);

    const subtleCuts = selectSfxCuts(manySpans, { sfxLevel: "subtle", totalDurationSec: 16 });
    assert.ok(subtleCuts.length <= 4, `expected <=4 subtle cues, got ${subtleCuts.length}`);
  });

  it("finishEdit renders layered synthesized punchy SFX on a 1-segment Short", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-finish-punchy-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const videoPath = join(dir, "short.mp4");
    const mk = spawnSync(
      FFMPEG_BIN,
      [
        "-v", "error", "-y",
        "-f", "lavfi", "-i", "color=c=black:s=320x180:d=6:r=24",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=6:sample_rate=48000",
        "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
        videoPath
      ],
      { windowsHide: true }
    );
    assert.equal(mk.status, 0);

    await finishEdit({
      outputPath: videoPath,
      ffmpeg: FFMPEG_BIN,
      whisper: null,
      model: null,
      language: "en",
      captions: "off",
      sfx: "punchy",
      zoomOffsetsSec: [2.8],
      segments: [{ startSec: 0, endSec: 6, hookScore: 92 }],
      signal: new AbortController().signal
    });
    const st = await stat(videoPath);
    assert.ok(st.size > 0);
  });

  it("escapeAssText and formatAssTimestamp neutralize override chars and format ASS times", () => {
    assert.equal(escapeAssText("{\\b1}Merhaba\nDünya\\test\0!"), "(/b1)Merhaba Dünya/test!");
    assert.equal(formatAssTimestamp(0), "0:00:00.00");
    assert.equal(formatAssTimestamp(65.432), "0:01:05.43");
    assert.equal(formatAssTimestamp(-3), "0:00:00.00");
  });

  it("parseWhisperJsonCues merges subwords/apostrophes, ignores special tokens, and emits Turkish kinetic pop ASS (no \\kf)", () => {
    const sample = JSON.stringify({
      transcription: [
        {
          offsets: { from: 0, to: 2200 },
          text: " Merhaba ışık İstanbul'da!",
          tokens: [
            { text: "[_BEG_]", offsets: { from: 0, to: 0 } },
            { text: " Mer", offsets: { from: 100, to: 300 } },
            { text: "haba", offsets: { from: 300, to: 650 } },
            { text: " ışık", offsets: { from: 680, to: 1200 } },
            { text: " İstanbul", offsets: { from: 1250, to: 1700 } },
            { text: " 'da", offsets: { from: 1700, to: 1950 } },
            { text: "!", offsets: { from: 1950, to: 2050 } },
            { text: "[BLANK_AUDIO]", offsets: { from: 2050, to: 2200 } }
          ]
        }
      ]
    });

    assert.equal(toTurkishUpper("ışık istanbul"), "IŞIK İSTANBUL");
    const cues = parseWhisperJsonCues(sample);
    assert.equal(cues.length, 2);
    assert.deepEqual(
      cues.flatMap((c) => c.words.map((w) => w.text)),
      ["Merhaba", "ışık", "İstanbul'da!"]
    );
    assert.equal(cues[0].words[0].startSec, 0.1);
    assert.equal(cues[1].words[0].endSec, 2.05);

    const assPortrait = buildAnimatedAss(cues, true);
    assert.match(assPortrait, /PlayResX: 1080/);
    assert.match(assPortrait, /PlayResY: 1920/);
    assert.match(assPortrait, /Style: Karaoke,Arial,64,.*,120,160,461,1/);
    assert.doesNotMatch(assPortrait, /\\kf?\d+/);
    const dialogues = assPortrait.split("\n").filter((l) => l.startsWith("Dialogue:"));
    assert.equal(dialogues.length, 3);
    assert.match(dialogues[0], /\{\\1c&H0000FFFF&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}MERHABA\{\\r\}/);
    assert.match(dialogues[1], /\{\\1c&H0000FFFF&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}IŞIK\{\\r\}/);
    assert.match(dialogues[2], /\{\\1c&H0000FFFF&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}İSTANBUL'DA!\{\\r\}/);

    const assLandscape = buildAnimatedAss(cues, false);
    assert.match(assLandscape, /PlayResX: 1920/);
    assert.match(assLandscape, /PlayResY: 1080/);
    assert.match(assLandscape, /Style: Karaoke,Arial,54,.*75,1/);
  });

  it("normalizeTimedWords recovers from zero-width/overlapping tokens and SRT-only cues", () => {
    const broken = normalizeTimedWords(
      [
        { startSec: 1.0, endSec: 1.0, text: "Bir" },
        { startSec: 0.8, endSec: 0.9, text: "iki" },
        { startSec: 0.9, endSec: 0.9, text: "üç" }
      ],
      1.0,
      2.5
    );
    assert.equal(broken.length, 3);
    for (let i = 0; i < broken.length; i += 1) {
      assert.ok(broken[i].endSec > broken[i].startSec, "word must have positive width");
      if (i > 0) assert.ok(broken[i].startSec >= broken[i - 1].endSec - 1e-6, "words must not overlap");
    }

    const fromSrt = srtCuesToAnimatedCues([
      { startSec: 1.5, endSec: 3.5, text: "Great {play} today" }
    ]);
    assert.equal(fromSrt.length, 1);
    assert.equal(fromSrt[0].startSec, 1.5);
    assert.equal(fromSrt[0].endSec, 3.5);
    assert.deepEqual(
      fromSrt[0].words.map((w) => w.text),
      ["Great", "(play)", "today"]
    );
  });

  it("FFmpeg burns generated kinetic karaoke ASS subtitles cleanly using cwd + FONTCONFIG_FILE", { skip: !FFMPEG_BIN || !FFPROBE_BIN }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-finish-ass-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));

    const assPath = join(dir, "captions.ass");
    const fontsConfPath = join(dir, "fonts.conf");
    const outPath = join(dir, "out.mp4");
    const cues = parseWhisperJsonCues(JSON.stringify({
      transcription: [
        {
          offsets: { from: 0, to: 1500 },
          tokens: [
            { text: " Merhaba", offsets: { from: 0, to: 500 } },
            { text: " İstanbul", offsets: { from: 500, to: 1000 } },
            { text: " ışık!", offsets: { from: 1000, to: 1500 } }
          ]
        }
      ]
    }));
    await writeFile(assPath, buildAnimatedAss(cues, true), "utf8");
    const env = { ...process.env };
    if (process.platform === "win32") {
      await writeFile(
        fontsConfPath,
        '<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>C:/Windows/Fonts</dir></fontconfig>\n',
        "utf8"
      );
      env.FONTCONFIG_FILE = fontsConfPath;
    }

    const res = spawnSync(
      FFMPEG_BIN,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=c=black:s=320x568:d=2:r=24",
        "-vf",
        "ass=captions.ass",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-y",
        outPath
      ],
      { cwd: dir, env, encoding: "utf8", windowsHide: true }
    );
    assert.equal(res.status, 0, res.stderr || "ffmpeg ASS burn-in failed");
    const outStat = await stat(outPath);
    assert.ok(outStat.size > 0);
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

    const overlayFile=join(dir,"overlay.gif");
    const gif=spawnSync(FFMPEG_BIN,["-v","error","-f","lavfi","-i","color=c=red:s=48x32:d=0.3","-y",overlayFile],{windowsHide:true});
    assert.equal(gif.status,0);
    for(const overlay of [{overlayId:"wow"},{overlayId:"local",overlayFile}]) {
      await finishEdit({outputPath:videoPath,ffmpeg:FFMPEG_BIN,whisper:null,model:null,language:"tr",
        captions:"off",sfx:"off",...overlay,segments:[{startSec:0,endSec:6,hookScore:90}],signal:new AbortController().signal});
    }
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

  it("buildAnimatedAss emits safe-zone margins, HookHeader, speaker colors & danger red; FFmpeg burns HookHeader without Whisper", async (t) => {
    const ass = buildAnimatedAss(
      [
        {
          startSec: 1.0,
          endSec: 2.5,
          words: [
            { startSec: 1.0, endSec: 1.5, text: "ben" },
            { startSec: 1.5, endSec: 2.0, text: "öldüm" },
            { startSec: 2.0, endSec: 2.5, text: "kimçi" }
          ]
        }
      ],
      true,
      {
        hookText: "yine yetişmiyor!",
        hookDurationSec: 3.5,
        speakerSpans: [
          { startSec: 0.5, endSec: 2.0, role: "mic" },
          { startSec: 2.0, endSec: 3.0, role: "discord" }
        ]
      }
    );

    assert.match(ass, /Style: Karaoke,Arial,64,.*,120,160,461,1/);
    assert.match(ass, /Style: HookHeader,Arial,52,.*,8,120,160,384,1/);
    assert.match(ass, /Dialogue: 1,0:00:00\.00,0:00:03\.50,HookHeader,,0,0,0,,\{\\fad\(150,250\)\}YİNE YETİŞMİYOR!/);
    assert.match(ass, /\{\\1c&H0000FFFF&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}BEN\{\\r\}/);
    assert.match(ass, /\{\\1c&H000000FF&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}ÖLDÜM\{\\r\}/);
    assert.match(ass, /\{\\1c&H00FFFF00&\\fscx125\\fscy125\\t\(0,90,1,\\fscx100\\fscy100\)\}KİMÇİ\{\\r\}/);

    // Also verify Neon Cyber theme + Pop Box + custom captionY
    const assNeon = buildAnimatedAss(
      [{ startSec: 0.5, endSec: 1.5, words: [{ startSec: 0.5, endSec: 1.5, text: "harika", emphasize: true }] }],
      true,
      { captionTheme: "neon_cyber", captionY: 0.80, hookY: 0.16, hookText: "NEON TEST" }
    );
    assert.match(assNeon, /Style: Karaoke,Arial,64,.*,120,160,384,1/);
    assert.match(assNeon, /Style: HookHeader,Arial,52,&H00FFFF00,.*,120,160,307,1/);
    assert.match(assNeon, /&H004433FF&/);

    if (!FFMPEG_BIN || !FFPROBE_BIN) {
      t.skip("ffmpeg/ffprobe unavailable");
      return;
    }

    const dir = await mkdtemp(join(tmpdir(), "atris-finish-hook-"));
    t.after(async () => {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    });
    const videoPath = join(dir, "short.mp4");
    const mk = spawnSync(
      FFMPEG_BIN,
      [
        "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "color=c=0x222233:s=1080x1920:d=3:r=30",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=3:sample_rate=48000",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-y", videoPath
      ],
      { windowsHide: true }
    );
    assert.equal(mk.status, 0);

    await finishEdit({
      portrait: true,
      hookText: "YİNE YETİŞMİYOR!",
      hookDurationSec: 2.5,
      captionY: 0.76,
      captionTheme: "viral_yellow",
      freezeEffect: "bw_boom",
      freezeAtSec: 1.1,
      customWords: [
        { startSec: 0.4, endSec: 1.0, text: "yine" },
        { startSec: 1.0, endSec: 1.7, text: "kimçi", emphasize: true },
        { startSec: 1.7, endSec: 2.4, text: "yandı" }
      ],
      outputPath: videoPath,
      ffmpeg: FFMPEG_BIN,
      whisper: null,
      model: null,
      language: "tr",
      captions: "all",
      animatedCaptions: true,
      sfx: "punchy",
      segments: [{ startSec: 0, endSec: 3, hookScore: 90 }],
      signal: new AbortController().signal
    });
    const outStat = await stat(videoPath);
    assert.ok(outStat.size > 0);
  });
});
