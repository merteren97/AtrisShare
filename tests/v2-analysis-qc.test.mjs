import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, open, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  analyzeMedia,
  cleanWhisperTranscript,
  computeBaseScore,
  listInstalledWhisperModels,
  loadCachedAnalysis,
  pickPrimaryKind,
  resolveWhisperModelPath
} from "../dist/services/local-api/src/v2/media-analyzer.js";
import {
  inspectRenderedMedia,
  lintTimelineSegments,
  parseQualityOutput
} from "../dist/services/local-api/src/v2/quality-check.js";

process.env.ATRIS_V2_DISABLE_WHISPER = "1";

function findBinary(name) {
  const res = spawnSync(name, ["-version"], { stdio: "ignore", windowsHide: true });
  return res.status === 0 ? name : null;
}

const FFMPEG_BIN = findBinary("ffmpeg");
const FFPROBE_BIN = findBinary("ffprobe");

describe("v2 quality-check", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it("parseQualityOutput returns pass for a clean 1080p 30fps 48kHz video", () => {
    const probe = {
      format: { duration: "42.0" },
      streams: [
        {
          codec_type: "video",
          width: 1920,
          height: 1080,
          avg_frame_rate: "30/1",
          start_time: "0.0",
          duration: "42.0"
        },
        {
          codec_type: "audio",
          sample_rate: "48000",
          start_time: "0.0",
          duration: "42.0"
        }
      ]
    };
    const stderr = `
[Parsed_ebur128_1 @ 0000] Summary:
  Integrated loudness:
    I:         -14.2 LUFS
    Threshold: -24.5 LUFS
  True peak:
    Peak:       -1.2 dBFS
`;
    const report = parseQualityOutput(probe, stderr, 42, "media-1");
    assert.equal(report.status, "pass");
    assert.equal(report.mediaId, "media-1");
    assert.equal(report.width, 1920);
    assert.equal(report.height, 1080);
    assert.equal(report.fps, 30);
    assert.equal(report.durationSec, 42);
    assert.equal(report.sampleRate, 48000);
    assert.equal(report.lufs, -14.2);
    assert.equal(report.peakDbfs, -1.2);
    assert.equal(report.issues.length, 0);
  });

  it("parseQualityOutput flags missing audio as fail", () => {
    const probe = {
      format: { duration: "10.0" },
      streams: [
        {
          codec_type: "video",
          width: 1280,
          height: 720,
          avg_frame_rate: "60/1",
          start_time: "0.0",
          duration: "10.0"
        }
      ]
    };
    const report = parseQualityOutput(probe, "", 10, "media-no-audio");
    assert.equal(report.status, "fail");
    assert.ok(report.issues.some((i) => i.code === "missing_audio" && i.severity === "error"));
  });

  it("parseQualityOutput flags A/V start drift, truncated Short audio mismatch, sample rate, and low fps", () => {
    const probe = {
      format: { duration: "30.0" },
      streams: [
        {
          codec_type: "video",
          width: 1080,
          height: 1920,
          avg_frame_rate: "20/1",
          start_time: "0.0",
          duration: "30.0"
        },
        {
          codec_type: "audio",
          sample_rate: "44100",
          start_time: "0.25",
          duration: "18.5"
        }
      ]
    };
    const report = parseQualityOutput(probe, "", 25, "short-broken");
    assert.equal(report.status, "fail");
    const codes = new Set(report.issues.map((i) => i.code));
    assert.ok(codes.has("av_start_drift"));
    assert.ok(codes.has("av_duration_mismatch"));
    assert.ok(codes.has("sample_rate_mismatch"));
    assert.ok(codes.has("low_fps"));
    assert.ok(codes.has("duration_mismatch"));
  });

  it("parseQualityOutput detects black, freeze, silence timestamps, LUFS out of range, and true peak", () => {
    const probe = {
      format: { duration: "20.0" },
      streams: [
        {
          codec_type: "video",
          width: 1920,
          height: 1080,
          avg_frame_rate: "30/1",
          start_time: "0",
          duration: "20.0"
        },
        {
          codec_type: "audio",
          sample_rate: "48000",
          start_time: "0",
          duration: "20.0"
        }
      ]
    };
    const stderr = `
[blackdetect @ 0x1] black_start:2.5 black_end:4.1 black_duration:1.6
[freezedetect @ 0x2] lavfi.freezedetect.freeze_start: 7.25
[silencedetect @ 0x3] silence_start: 11.5
  Integrated loudness:
    I:         -24.8 LUFS
  True peak:
    Peak:        0.2 dBFS
`;
    const report = parseQualityOutput(probe, stderr, 20, "media-warn");
    assert.equal(report.status, "warn");
    const black = report.issues.find((i) => i.code === "black_frame");
    const freeze = report.issues.find((i) => i.code === "freeze_frame");
    const silence = report.issues.find((i) => i.code === "silence_gap");
    const lufs = report.issues.find((i) => i.code === "loudness_out_of_range");
    const peak = report.issues.find((i) => i.code === "true_peak_high");
    assert.equal(black?.atSec, 2.5);
    assert.equal(freeze?.atSec, 7.25);
    assert.equal(silence?.atSec, 11.5);
    assert.ok(lufs);
    assert.ok(peak);
  });

  it("lintTimelineSegments passes on clean non-overlapping segments", async () => {
    const dir = await mkdtemp(join(tmpdir(), "atris-qc-lint-"));
    cleanups.push(() => rm(dir, { recursive: true, force: true }));
    const assetPath = join(dir, "card.png");
    await writeFile(assetPath, "fake-png");

    const res = lintTimelineSegments({
      format: "youtube_long",
      aspectRatio: "16:9",
      media: [{ id: "m1", durationSec: 120, filePath: join(dir, "v.mp4") }],
      segments: [
        {
          id: "s1",
          mediaId: "m1",
          label: "Intro",
          startSec: 0,
          endSec: 15,
          aspectRatio: "16:9",
          included: true
        },
        {
          id: "s2",
          mediaId: "m1",
          assetPath,
          label: "Title Card",
          startSec: 0,
          endSec: 4,
          aspectRatio: "16:9",
          included: true
        },
        {
          id: "s3",
          mediaId: "m1",
          label: "Highlight",
          startSec: 20,
          endSec: 45,
          aspectRatio: "16:9",
          included: true
        }
      ]
    });
    assert.equal(res.status, "pass");
    assert.equal(res.issues.length, 0);
  });

  it("lintTimelineSegments flags missing asset, missing media, out-of-bounds, overlap, and Shorts > 60s", () => {
    const res = lintTimelineSegments({
      format: "youtube_shorts",
      aspectRatio: "9:16",
      media: [{ id: "m1", durationSec: 50, filePath: "D:/missing/video.mp4" }],
      segments: [
        {
          id: "s1",
          mediaId: "m1",
          label: "Clip A",
          startSec: 10,
          endSec: 45,
          aspectRatio: "9:16",
          included: true
        },
        {
          id: "s2",
          mediaId: "m1",
          label: "Clip B",
          startSec: 40,
          endSec: 70,
          aspectRatio: "9:16",
          included: true
        },
        {
          id: "s3",
          mediaId: "m-missing",
          label: "Missing Source",
          startSec: 0,
          endSec: 5,
          aspectRatio: "9:16",
          included: true
        },
        {
          id: "s4",
          mediaId: "m1",
          assetPath: "D:/definitely-does-not-exist/asset.png",
          label: "Missing Asset",
          startSec: 0,
          endSec: 3,
          aspectRatio: "9:16",
          included: true
        }
      ]
    });

    assert.equal(res.status, "fail");
    const codes = new Set(res.issues.map((i) => i.code));
    assert.ok(codes.has("missing_asset"));
    assert.ok(codes.has("missing_media"));
    assert.ok(codes.has("segment_out_of_bounds"));
    assert.ok(codes.has("overlapping_segments"));
    assert.ok(codes.has("shorts_too_long"));
  });

  it("lintTimelineSegments fails when no segments are included", () => {
    const res = lintTimelineSegments({
      format: "youtube_long",
      aspectRatio: "16:9",
      media: [{ id: "m1", durationSec: 60, filePath: "v.mp4" }],
      segments: [
        {
          id: "s1",
          mediaId: "m1",
          label: "Excluded",
          startSec: 0,
          endSec: 10,
          aspectRatio: "16:9",
          included: false
        }
      ]
    });
    assert.equal(res.status, "fail");
    assert.ok(res.issues.some((i) => i.code === "no_included_segments"));
  });
});

describe("v2 media-analyzer", () => {
  const cleanups = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      await fn();
    }
  });

  it("resolveWhisperModelPath finds ggml model > 10MB and ignores tiny files", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "atris-whisper-resolve-"));
    cleanups.push(() => rm(dataDir, { recursive: true, force: true }));

    assert.equal(resolveWhisperModelPath(dataDir), null);

    const modelsDir = join(dataDir, "tools", "whisper", "models");
    await mkdir(modelsDir, { recursive: true });
    const tooSmall = join(modelsDir, "ggml-base.bin");
    await writeFile(tooSmall, "tiny");
    assert.equal(resolveWhisperModelPath(dataDir), null);

    const validModel = join(modelsDir, "ggml-small.bin");
    const fh = await open(validModel, "w");
    await fh.truncate(11 * 1024 * 1024);
    await fh.close();

    assert.equal(resolveWhisperModelPath(dataDir), validModel);
    assert.deepEqual(listInstalledWhisperModels(dataDir), ["small"]);

    const baseModel = join(modelsDir, "ggml-base.bin");
    const fhBase = await open(baseModel, "w");
    await fhBase.truncate(11 * 1024 * 1024);
    await fhBase.close();

    assert.equal(resolveWhisperModelPath(dataDir, "base"), baseModel);
    assert.equal(resolveWhisperModelPath(dataDir, "small"), validModel);
    assert.equal(resolveWhisperModelPath(dataDir, "large-v3-turbo-q5_0"), validModel);
    assert.deepEqual(listInstalledWhisperModels(dataDir), ["small", "base"]);
  });

  it("cleanWhisperTranscript detects laughter before stripping parens, pickPrimaryKind breaks ties, and computeBaseScore applies lowMotion penalty", () => {
    const laughed = cleanWhisperTranscript("(Gülüşmeler)\nNe yaptın oğlum ya!");
    assert.equal(laughed.hasLaughter, true);
    assert.equal(laughed.text, "Ne yaptın oğlum ya!");

    const laughOnly = cleanWhisperTranscript("[laughter]");
    assert.equal(laughOnly.hasLaughter, true);
    assert.equal(laughOnly.text, "");

    const plain = cleanWhisperTranscript("Merhaba arkadaşlar başlıyoruz");
    assert.equal(plain.hasLaughter, false);
    assert.equal(plain.text, "Merhaba arkadaşlar başlıyoruz");

    // Tie-break: comedy > action > story > reaction
    assert.equal(pickPrimaryKind({ comedy: 80, action: 80, story: 80, reaction: 80 }), "comedy");
    assert.equal(pickPrimaryKind({ comedy: 60, action: 80, story: 80, reaction: 80 }), "action");
    assert.equal(pickPrimaryKind({ comedy: 60, action: 60, story: 80, reaction: 80 }), "story");

    // lowMotion penalty: -26 normally, -8 for strong comedy with laughter/funny reason
    const active = computeBaseScore({ comedy: 50, action: 80, reaction: 60, story: 40 }, false, []);
    const lowNonComedy = computeBaseScore({ comedy: 50, action: 80, reaction: 60, story: 40 }, true, ["low_motion"]);
    assert.equal(lowNonComedy.penalized, true);
    assert.equal(active.score - lowNonComedy.score, 26);

    const comedyActive = computeBaseScore({ comedy: 88, action: 30, reaction: 50, story: 40 }, false, ["whisper_laughter"]);
    const comedyLow = computeBaseScore({ comedy: 88, action: 30, reaction: 50, story: 40 }, true, ["low_motion", "whisper_laughter"]);
    assert.equal(comedyLow.penalized, true);
    assert.equal(comedyActive.score - comedyLow.score, 8);
  });

  it("analyzeMedia + inspectRenderedMedia work on real synthetic FFmpeg video and hit cache", async (t) => {
    if (!FFMPEG_BIN || !FFPROBE_BIN) {
      t.skip("ffmpeg/ffprobe not available in PATH");
      return;
    }

    const workDir = await mkdtemp(join(tmpdir(), "atris-analyzer-e2e-"));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));
    const projectDir = join(workDir, "project");
    const dataDir = join(workDir, "data");
    await mkdir(projectDir, { recursive: true });
    await mkdir(dataDir, { recursive: true });

    const videoPath = join(workDir, "synth.mp4");
    const synth = spawnSync(
      FFMPEG_BIN,
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        "testsrc=duration=10:size=320x240:rate=25",
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=440:duration=10:sample_rate=48000",
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "ultrafast",
        "-c:a",
        "aac",
        "-shortest",
        videoPath
      ],
      { stdio: "pipe", windowsHide: true }
    );
    assert.equal(synth.status, 0, `ffmpeg synth failed: ${synth.stderr?.toString()}`);

    const first = await analyzeMedia({
      projectDir,
      media: {
        id: "synth-1",
        filePath: videoPath,
        durationSec: 10,
        hasAudio: true
      },
      audioProfile: "auto",
      language: "tr",
      ffmpegBin: FFMPEG_BIN,
      ffprobeBin: FFPROBE_BIN,
      whisperBin: null,
      dataDirectory: dataDir
    });

    assert.equal(first.schemaVersion, 2);
    assert.equal(first.mediaId, "synth-1");
    assert.equal(first.stats.motionScanned, true);
    assert.deepEqual(first.stats.tracksAnalyzed, [0]);
    assert.equal(first.stats.whisperUsed, false);
    assert.ok(first.waveform.length > 0);
    assert.ok(first.waveform.every((v) => Number.isInteger(v) && v >= 0 && v <= 100));
    assert.ok(first.moments.length >= 1);
    assert.ok(first.moments.every((m) => m.score >= 0 && m.score <= 100));

    // Verify disk cache hit
    const cached = await loadCachedAnalysis(
      projectDir,
      { id: "synth-1", filePath: videoPath },
      "auto",
      "tr"
    );
    assert.ok(cached);
    assert.equal(cached.analyzedAt, first.analyzedAt);

    const stages = [];
    const second = await analyzeMedia({
      projectDir,
      media: {
        id: "synth-1",
        filePath: videoPath,
        durationSec: 10,
        hasAudio: true
      },
      audioProfile: "auto",
      language: "tr",
      ffmpegBin: FFMPEG_BIN,
      ffprobeBin: FFPROBE_BIN,
      whisperBin: null,
      dataDirectory: dataDir,
      onProgress: (_pct, stage) => stages.push(stage)
    });
    assert.equal(second.analyzedAt, first.analyzedAt);
    assert.deepEqual(stages, ["cache_hit"]);

    // Verify inspectRenderedMedia creates cache and returns valid report
    const qcReport = await inspectRenderedMedia({
      projectDir,
      mediaId: "synth-1",
      filePath: videoPath,
      ffmpegBin: FFMPEG_BIN,
      ffprobeBin: FFPROBE_BIN,
      expectedDurationSec: 10
    });
    assert.equal(qcReport.mediaId, "synth-1");
    assert.equal(qcReport.width, 320);
    assert.equal(qcReport.height, 240);
    assert.equal(qcReport.sampleRate, 48000);

    const qcCacheStat = await stat(join(projectDir, "metadata", "qc-synth-1.json"));
    assert.ok(qcCacheStat.size > 0);
  });
});
