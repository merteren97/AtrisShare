import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, open, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  ANALYSIS_VERSION,
  analyzeMedia,
  analyzeSceneDialogue,
  applyTranscriptScoring,
  areNearDuplicateTranscripts,
  buildWhisperPrompt,
  classifyMomentStage,
  cleanWhisperTranscript,
  computeBaseScore,
  detectLaughterCues,
  diarizeMixedTrackSegments,
  formatTurnsForPrompt,
  listInstalledWhisperModels,
  loadCachedAnalysis,
  mergeAndOrderTurns,
  normalizeTurkishText,
  normalizeVocabulary,
  parseWhisperTimestampedOutput,
  pickContextualPrimaryKind,
  pickPrimaryKind,
  refineFinalMoments,
  resolveSpeakerTracks,
  resolveWhisperModelPath,
  selectLongFormHighlights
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

  it("applyTranscriptScoring handles Turkish case-folding, Unicode boundaries, graded hits, and soft filler guard", () => {
    assert.equal(normalizeTurkishText("İSTANBUL IŞIK ŞAKA ÖLDÜ"), "istanbul ışık şaka öldü");

    // Turkish non-ASCII boundary words (şaka, öldü, koş, kaç, çünkü, önce)
    const comedyScored = applyTranscriptScoring(
      { comedy: 30, action: 20, reaction: 25, story: 20 },
      ["dialogue_turn"],
      "ŞAKA MI BU? İnanılmaz komik, patladım haha!",
      true
    );
    assert.equal(comedyScored.kind, "comedy");
    assert.ok(comedyScored.reasons.includes("whisper_laughter"));
    assert.ok(comedyScored.reasons.includes("speech_funny"));
    assert.ok(comedyScored.scores.comedy >= 90);

    // Multiple action cues score higher than a single cue
    const singleAction = applyTranscriptScoring(
      { comedy: 10, action: 30, reaction: 20, story: 10 },
      [],
      "Kaç!",
      false
    );
    const multiAction = applyTranscriptScoring(
      { comedy: 10, action: 30, reaction: 20, story: 10 },
      [],
      "KOŞ, KAÇ! ÖLDÜK, PATLIYOR, YARDIM!",
      false
    );
    assert.ok(singleAction.reasons.includes("speech_action"));
    assert.ok(multiAction.reasons.includes("speech_action"));
    assert.ok(multiAction.scores.action > singleAction.scores.action);

    // Soft filler alone without comedy context does NOT trigger speech_funny
    const fillerOnly = applyTranscriptScoring(
      { comedy: 20, action: 20, reaction: 20, story: 20 },
      [],
      "lan abi bana göre tamam",
      false
    );
    assert.ok(!fillerOnly.reasons.includes("speech_funny"));
    assert.equal(fillerOnly.scores.comedy, 20);

    // Story Turkish boundary words (önce, çünkü, başardık)
    const storyScored = applyTranscriptScoring(
      { comedy: 10, action: 10, reaction: 10, story: 20 },
      [],
      "Önce plan yaptık çünkü görev zordu, sonunda başardık!",
      false
    );
    assert.ok(storyScored.reasons.includes("speech_story"));
    assert.ok(storyScored.scores.story >= 50);
  });

  it("classifyMomentStage and selectLongFormHighlights handle 3h -> 25-30m edits with 8-act coverage, story links, and repeat suppression", () => {
    assert.equal(classifyMomentStage({ kind: "story", transcript: "Sonunda başardık!", reasons: [] }), "outcome");
    assert.equal(classifyMomentStage({ kind: "story", transcript: "Bir daha deneyelim", reasons: [] }), "retry");
    assert.equal(classifyMomentStage({ kind: "story", transcript: "Önce hedef belirleyip plan yapalım", reasons: [] }), "setup");
    assert.equal(classifyMomentStage({ kind: "comedy", transcript: "Ne yaptın ya", reasons: [] }), "reaction");
    assert.equal(classifyMomentStage({ kind: "action", transcript: "Kapı açıldı", reasons: [] }), "event");

    const makeMoment = (id, startSec, endSec, score, kind, transcript, overrides = {}) => ({
      id,
      startSec,
      endSec,
      peakSec: (startSec + endSec) / 2,
      kind,
      score,
      scores: {
        comedy: kind === "comedy" ? score : 25,
        action: kind === "action" ? score : 25,
        reaction: kind === "reaction" ? score : 25,
        story: kind === "story" ? score : 25,
        ...(overrides.scores ?? {})
      },
      lowMotion: overrides.lowMotion ?? false,
      transcript,
      reasons: overrides.reasons ?? []
    });

    const threeHours = 10800;
    const moments = [];
    // Populate 8 acts across 3h with 15 moments each (120 total, ~24s each)
    for (let act = 0; act < 8; act += 1) {
      const base = act * 1350 + 60;
      for (let j = 0; j < 15; j += 1) {
        const start = base + j * 80;
        const kind = j % 3 === 0 ? "comedy" : j % 3 === 1 ? "action" : "story";
        // Put high scores in act 0 so a naive top-N selector would starve later acts
        const score = act === 0 ? 85 - j : 72 - (j % 10);
        moments.push(
          makeMoment(`m-${act}-${j}`, start, start + 24, score, kind, `Benzersiz sahne içerik act ${act} kesit ${j}`)
        );
      }
    }

    // Add a setup -> outcome pair in act 5 (setup just before outcome, lower raw score)
    moments.push(
      makeMoment("setup-pair", 7000, 7022, 40, "story", "Önce plan yapalım hedef kapıyı açmak")
    );
    moments.push(
      makeMoment("outcome-pair", 7045, 7069, 92, "story", "Sonunda başardık görevi tamamladık!")
    );

    // Add repeated hallucination/catchphrase lines with high score
    const repeatedText = "Bu aynı tekrarlanan uzun altyazı cümlesi test için burada";
    moments.push(makeMoment("rep-1", 4000, 4024, 91, "comedy", repeatedText));
    moments.push(makeMoment("rep-2", 4060, 4084, 90, "comedy", repeatedText));
    moments.push(makeMoment("rep-3", 4120, 4144, 89, "comedy", repeatedText));

    const targetSeconds = 1650; // 27.5 minutes (inside 25-30m range)
    const selected = selectLongFormHighlights(moments, {
      durationSec: threeHours,
      targetSeconds,
      intent: "comedy",
      preferActiveMotion: true,
      minGapSec: 2
    });

    const totalSec = selected.reduce((sum, m) => sum + (m.endSec - m.startSec), 0);
    assert.ok(totalSec <= targetSeconds, `totalSec ${totalSec} exceeded targetSeconds ${targetSeconds}`);
    assert.ok(totalSec >= 1500, `expected >= 25m edit, got ${totalSec}s`);

    // Strictly chronological & non-overlapping
    for (let i = 1; i < selected.length; i += 1) {
      assert.ok(selected[i].startSec >= selected[i - 1].endSec + 2);
    }

    // All 8 acts represented
    const coveredActs = new Set(selected.map((m) => Math.floor(m.peakSec / 1350)));
    assert.equal(coveredActs.size, 8, `expected all 8 acts covered, got ${[...coveredActs].join(",")}`);

    // Story link attached setup-pair before outcome-pair
    assert.ok(selected.some((m) => m.id === "outcome-pair"));
    assert.ok(selected.some((m) => m.id === "setup-pair"));

    // Repeat suppression: rep-2 and rep-3 should not crowd out unique moments when budget is tight
    const tightSelected = selectLongFormHighlights(moments, {
      durationSec: threeHours,
      targetSeconds: 480, // 8 minutes
      intent: "comedy"
    });
    const repCount = tightSelected.filter((m) => m.transcript === repeatedText).length;
    assert.ok(repCount <= 1, `expected repeat suppression to keep at most 1 repeated line, got ${repCount}`);
  });

  it("selectLongFormHighlights merges tightly related overlapping Turkish setup/reply pairs within budget without duplicating dialogue", () => {
    const makeMoment = (id, startSec, endSec, score, kind, transcript, overrides = {}) => ({
      id,
      startSec,
      endSec,
      peakSec: overrides.peakSec ?? (startSec + endSec) / 2,
      kind,
      score,
      scores: {
        comedy: kind === "comedy" ? score : 25,
        action: kind === "action" ? score : 25,
        reaction: kind === "reaction" ? score : 25,
        story: kind === "story" ? score : 25,
        ...(overrides.scores ?? {})
      },
      lowMotion: false,
      transcript,
      reasons: overrides.reasons ?? []
    });

    // Backward merge: punchline/reaction seeds first, setup 20s earlier (22s windows overlap 2s)
    const setupReply = [
      makeMoment(
        "setup-1",
        100,
        122,
        72,
        "story",
        "Önce kapıyı yavaşça açmayı deneyelim",
        { peakSec: 110 }
      ),
      makeMoment(
        "reply-1",
        120,
        142,
        92,
        "comedy",
        "açmayı deneyelim dedik kapı patladı haha!",
        { peakSec: 130, reasons: ["whisper_laughter"] }
      )
    ];
    const setupOrig = { ...setupReply[0] };
    const replyOrig = { ...setupReply[1] };

    const merged = selectLongFormHighlights(setupReply, {
      durationSec: 600,
      targetSeconds: 60,
      intent: "comedy",
      minGapSec: 2
    });
    assert.equal(merged.length, 1);
    assert.equal(merged[0].id, "reply-1");
    assert.equal(merged[0].startSec, 100);
    assert.equal(merged[0].endSec, 142);
    assert.ok(merged[0].reasons.includes("context_merged"));
    assert.equal(
      merged[0].transcript,
      "Önce kapıyı yavaşça açmayı deneyelim dedik kapı patladı haha!"
    );
    // Input moments must not be mutated
    assert.deepEqual(setupReply[0], setupOrig);
    assert.deepEqual(setupReply[1], replyOrig);

    // Forward merge: setup seeds first, reaction punchline 20s later (2s overlap)
    const forwardPair = [
      makeMoment("setup-f", 100, 122, 92, "story", "Önce plan yaptık şimdi düğmeye basalım", {
        peakSec: 110
      }),
      makeMoment("reply-f", 120, 142, 70, "comedy", "düğmeye basalım dedik ve her şey uçtu haha!", {
        peakSec: 130,
        reasons: ["whisper_laughter"]
      })
    ];
    const forwardMerged = selectLongFormHighlights(forwardPair, {
      durationSec: 600,
      targetSeconds: 60,
      intent: "story",
      minGapSec: 2
    });
    assert.equal(forwardMerged.length, 1);
    assert.equal(forwardMerged[0].startSec, 100);
    assert.equal(forwardMerged[0].endSec, 142);
    assert.equal(
      forwardMerged[0].transcript,
      "Önce plan yaptık şimdi düğmeye basalım dedik ve her şey uçtu haha!"
    );

    // Plain Turkish dialogue event + reaction merge when both have transcripts
    const eventReaction = [
      makeMoment("ev-1", 200, 222, 65, "action", "Kanka bu köprü kesin sağlam duruyor", {
        peakSec: 210
      }),
      makeMoment("re-1", 220, 242, 90, "comedy", "sağlam duruyor dediği an çöktü şaka mı bu", {
        peakSec: 230
      })
    ];
    const evMerged = selectLongFormHighlights(eventReaction, {
      durationSec: 600,
      targetSeconds: 60,
      minGapSec: 2
    });
    assert.equal(evMerged.length, 1);
    assert.equal(evMerged[0].startSec, 200);
    assert.equal(evMerged[0].endSec, 242);
    assert.equal(
      evMerged[0].transcript,
      "Kanka bu köprü kesin sağlam duruyor dediği an çöktü şaka mı bu"
    );

    // Budget guard: do not merge if expanded duration exceeds targetSeconds
    const tightBudget = selectLongFormHighlights(setupReply, {
      durationSec: 600,
      targetSeconds: 30,
      intent: "comedy",
      minGapSec: 2
    });
    assert.equal(tightBudget.length, 1);
    assert.equal(tightBudget[0].startSec, 120);
    assert.equal(tightBudget[0].endSec, 142);

    // Overlap guard: > 8s overlap must not merge
    const heavyOverlap = selectLongFormHighlights(
      [
        makeMoment("h-1", 100, 122, 70, "story", "Önce şu planı bir konuşalım"),
        makeMoment("h-2", 110, 132, 90, "comedy", "Şaka mı bu ne oldu haha!")
      ],
      { durationSec: 600, targetSeconds: 80, minGapSec: 2 }
    );
    assert.equal(heavyOverlap.length, 1);
    assert.equal(heavyOverlap[0].id, "h-2");

    // Span guard: merged span > 60s must not merge
    const tooLong = selectLongFormHighlights(
      [
        makeMoment("l-1", 100, 135, 70, "story", "Önce uzun bir hazırlık planı yaptık"),
        makeMoment("l-2", 133, 168, 90, "comedy", "Sonunda patladık gülmekten haha!")
      ],
      { durationSec: 600, targetSeconds: 120, minGapSec: 2 }
    );
    assert.equal(tooLong.length, 1);
    assert.equal(tooLong[0].id, "l-2");

    // Duplicate transcript guard: identical long dialogue must not merge
    const dupLine = "Aynı tekrarlanan uzun türkçe cümle burada duruyor";
    const dupResult = selectLongFormHighlights(
      [
        makeMoment("d-1", 100, 122, 70, "story", dupLine),
        makeMoment("d-2", 120, 142, 90, "comedy", dupLine)
      ],
      { durationSec: 600, targetSeconds: 80, minGapSec: 2 }
    );
    assert.equal(dupResult.length, 1);
    assert.equal(dupResult[0].id, "d-2");

    // Neighbor minGapSec guard: expanded start must not collide with another selected clip
    const neighborConflict = selectLongFormHighlights(
      [
        makeMoment("n-prev", 80, 101, 95, "action", "Koş kaç geliyor buradan!"),
        makeMoment("n-setup", 100, 122, 68, "story", "Önce plan yapalım kapıya girelim"),
        makeMoment("n-reply", 120, 142, 90, "comedy", "Kapıya girelim dedik patladı haha!")
      ],
      { durationSec: 600, targetSeconds: 120, minGapSec: 2 }
    );
    assert.ok(neighborConflict.every((m, idx, arr) => idx === 0 || m.startSec >= arr[idx - 1].endSec + 2));
    assert.ok(neighborConflict.some((m) => m.id === "n-prev"));
    assert.ok(neighborConflict.some((m) => m.id === "n-reply"));
    const keptReply = neighborConflict.find((m) => m.id === "n-reply");
    assert.equal(keptReply.startSec, 120);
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

  it("speaker separation helpers handle OBS tracks, dynamic vocabulary prompt, timestamp parsing, and cache invalidation", async () => {
    const trTracks = resolveSpeakerTracks([3, 2], "obs_game_discord_mic", "tr");
    assert.deepEqual(trTracks, [
      { trackIndex: 3, role: "mic", speakerId: "mic", label: "Sen" },
      { trackIndex: 2, role: "discord", speakerId: "discord", label: "Discord" }
    ]);
    const enTracks = resolveSpeakerTracks([3, 1], "obs_discord_game_mic", "en");
    assert.deepEqual(enTracks, [
      { trackIndex: 3, role: "mic", speakerId: "mic", label: "You" },
      { trackIndex: 1, role: "discord", speakerId: "discord", label: "Discord" }
    ]);
    const mixedTracks = resolveSpeakerTracks([0], "single", "tr");
    assert.deepEqual(mixedTracks, [
      { trackIndex: 0, role: "mixed", speakerId: "unknown", label: "Bilinmiyor" }
    ]);

    // Dynamic vocabulary sanitization, dedupe, and cache key stability
    const v1 = normalizeVocabulary("Lethal Company, jester, JESTER, \n Bracken; <coil-head>");
    const v2 = normalizeVocabulary("bracken, Lethal Company, coil-head, jester");
    assert.equal(v1.terms.length, 4);
    assert.equal(v1.key, v2.key);
    assert.ok(v1.key.length > 0);
    const promptTr = buildWhisperPrompt("tr", "Lethal Company, Bracken");
    assert.ok(promptTr.includes("Terimler: Lethal Company, Bracken."));
    const promptEn = buildWhisperPrompt("en", "Valorant, Spike");
    assert.ok(promptEn.includes("Terms: Valorant, Spike."));
    assert.equal(normalizeVocabulary("  ").key, "");

    // Whisper timestamped output parsing & fallback
    const parsed = parseWhisperTimestampedOutput(
      [
        "[00:00:01.200 --> 00:00:03.500]  (Gülüşmeler) Koş kanka!",
        "[00:00:04.000 --> 00:00:06.100]  Altyazı M.K.",
        "[00:00:07.000 --> 00:00:19.000]  Kapıyı kapat"
      ].join("\n"),
      10,
      20,
      cleanWhisperTranscript
    );
    assert.equal(parsed.length, 2);
    assert.equal(parsed[0].startSec, 11.2);
    assert.equal(parsed[0].endSec, 13.5);
    assert.equal(parsed[0].hasLaughter, true);
    assert.equal(parsed[0].text, "Koş kanka!");
    assert.equal(parsed[1].startSec, 17);
    assert.equal(parsed[1].endSec, 20); // clamped to windowEndSec

    const fallback = parseWhisperTimestampedOutput("Sade metin çıktı", 5, 12, cleanWhisperTranscript);
    assert.equal(fallback.length, 1);
    assert.equal(fallback[0].startSec, 5);
    assert.equal(fallback[0].endSec, 12);

    // Ordering & prompt formatting
    const ordered = mergeAndOrderTurns([
      {
        startSec: 12.2,
        endSec: 14.0,
        speakerId: "discord",
        speakerLabel: "Discord",
        role: "discord",
        trackIndex: 2,
        text: "Patladı!",
        hasLaughter: true,
        confidence: 0.92,
        uncertain: false,
        source: "separate_tracks"
      },
      {
        startSec: 10.5,
        endSec: 12.1,
        speakerId: "mic",
        speakerLabel: "Sen",
        role: "mic",
        trackIndex: 3,
        text: "Sakın basma",
        confidence: 0.92,
        uncertain: false,
        source: "separate_tracks"
      }
    ]);
    const formatted = formatTurnsForPrompt(ordered, 900, "tr");
    assert.ok(formatted.startsWith("[10.5-12.1] Sen: Sakın basma\n[12.2-14.0] Discord: Patladı! (gülüşme)"));

    // Cache invalidation: legacy missing analysisVersion, vocabulary mismatch, diarizeMixedTrack mismatch
    const workDir = await mkdtemp(join(tmpdir(), "atris-cache-compat-"));
    cleanups.push(() => rm(workDir, { recursive: true, force: true }));
    const mediaPath = join(workDir, "video.mp4");
    await writeFile(mediaPath, "dummy-media");
    const mediaStat = await stat(mediaPath);
    const metaDir = join(workDir, "metadata");
    await mkdir(metaDir, { recursive: true });
    const cacheFile = join(metaDir, "analysis-m1.json");

    const baseCache = {
      schemaVersion: 2,
      mediaId: "m1",
      fileSize: mediaStat.size,
      mtimeMs: mediaStat.mtimeMs,
      audioProfile: "obs_game_discord_mic",
      language: "tr",
      whisperModel: "base",
      waveform: [10],
      moments: [],
      stats: {
        durationSec: 10,
        tracksAnalyzed: [3, 2],
        motionScanned: true,
        whisperUsed: false,
        whisperModelPath: null,
        lowMotionFilteredCount: 0,
        candidateCount: 0
      },
      analyzedAt: new Date().toISOString()
    };

    // Legacy cache (no analysisVersion) must be invalidated
    await writeFile(cacheFile, JSON.stringify(baseCache));
    assert.equal(
      await loadCachedAnalysis(workDir, { id: "m1", filePath: mediaPath }, "obs_game_discord_mic", "tr", "base"),
      null
    );

    // Current cache hits only when analysisVersion, vocabularyKey, and diarizeMixedTrack match
    await writeFile(
      cacheFile,
      JSON.stringify({
        ...baseCache,
        analysisVersion: ANALYSIS_VERSION,
        vocabularyKey: v1.key,
        diarizeMixedTrack: true
      })
    );
    assert.ok(
      await loadCachedAnalysis(
        workDir,
        { id: "m1", filePath: mediaPath },
        "obs_game_discord_mic",
        "tr",
        "base",
        { vocabulary: "bracken, Lethal Company, coil-head, jester", diarizeMixedTrack: true }
      )
    );
    assert.equal(
      await loadCachedAnalysis(
        workDir,
        { id: "m1", filePath: mediaPath },
        "obs_game_discord_mic",
        "tr",
        "base",
        { vocabulary: "different game", diarizeMixedTrack: true }
      ),
      null
    );
    assert.equal(
      await loadCachedAnalysis(
        workDir,
        { id: "m1", filePath: mediaPath },
        "obs_game_discord_mic",
        "tr",
        "base",
        { vocabulary: "Lethal Company, jester, bracken, coil-head", diarizeMixedTrack: false }
      ),
      null
    );
  });

  it("diarizeMixedTrackSegments produces anonymous uncertain clusters on distinct tones and refuses uncertain homogeneous audio", () => {
    function makePcm16Wav(sampleRate, segmentSpecs) {
      const totalSamples = segmentSpecs.reduce((s, seg) => s + Math.floor(seg.durSec * sampleRate), 0);
      const dataSize = totalSamples * 2;
      const buf = Buffer.alloc(44 + dataSize);
      buf.write("RIFF", 0, "ascii");
      buf.writeUInt32LE(36 + dataSize, 4);
      buf.write("WAVE", 8, "ascii");
      buf.write("fmt ", 12, "ascii");
      buf.writeUInt32LE(16, 16);
      buf.writeUInt16LE(1, 20); // PCM
      buf.writeUInt16LE(1, 22); // mono
      buf.writeUInt32LE(sampleRate, 24);
      buf.writeUInt32LE(sampleRate * 2, 28);
      buf.writeUInt16LE(2, 32);
      buf.writeUInt16LE(16, 34);
      buf.write("data", 36, "ascii");
      buf.writeUInt32LE(dataSize, 40);

      let offset = 0;
      for (const seg of segmentSpecs) {
        const count = Math.floor(seg.durSec * sampleRate);
        for (let i = 0; i < count; i += 1) {
          const t = i / sampleRate;
          const wave = Math.sin(2 * Math.PI * seg.freq * t) * seg.amp;
          const sample = Math.max(-1, Math.min(1, wave));
          buf.writeInt16LE(Math.round(sample * 32767), 44 + (offset + i) * 2);
        }
        offset += count;
      }
      return buf;
    }

    const distinctWav = makePcm16Wav(16000, [
      { durSec: 1.0, freq: 120, amp: 0.45 },
      { durSec: 1.0, freq: 260, amp: 0.35 },
      { durSec: 1.0, freq: 122, amp: 0.44 },
      { durSec: 1.0, freq: 258, amp: 0.36 }
    ]);
    const segs = [
      { startSec: 10, endSec: 11, text: "Birinci", hasLaughter: false },
      { startSec: 11, endSec: 12, text: "İkinci", hasLaughter: false },
      { startSec: 12, endSec: 13, text: "Üçüncü", hasLaughter: false },
      { startSec: 13, endSec: 14, text: "Dördüncü", hasLaughter: false }
    ];
    const distinct = diarizeMixedTrackSegments(segs, distinctWav, 10, "tr");
    assert.equal(distinct.method, "mixed_audio_features");
    assert.equal(distinct.speakerCount, 2);
    assert.equal(distinct.uncertain, true);
    assert.equal(distinct.turns[0].speakerId, "speaker_1");
    assert.equal(distinct.turns[1].speakerId, "speaker_2");
    assert.equal(distinct.turns[2].speakerId, "speaker_1");
    assert.equal(distinct.turns[3].speakerId, "speaker_2");
    assert.ok(distinct.turns.every((t) => t.uncertain === true && t.role === "anonymous"));
    assert.ok(formatTurnsForPrompt(distinct.turns, 900, "tr").includes("Konuşmacı 1?: Birinci"));

    const sameWav = makePcm16Wav(16000, [
      { durSec: 1.0, freq: 160, amp: 0.4 },
      { durSec: 1.0, freq: 160, amp: 0.4 }
    ]);
    const sameRes = diarizeMixedTrackSegments(segs.slice(0, 2), sameWav, 10, "en");
    assert.equal(sameRes.method, "none");
    assert.equal(sameRes.uncertain, true);
    assert.ok(sameRes.turns.every((t) => t.speakerId === "unknown" && t.uncertain === true));
  });

  it("scene-story detects Turkish irony, humor, setup/payoff, laughter reactions, and lets comedy/story beat generic action", () => {
    assert.equal(ANALYSIS_VERSION, 3);

    // Inline Turkish laughter detection
    const laugh = detectLaughterCues("Koptum gülmekten sjsj ahahah!!");
    assert.equal(laugh.hasLaughter, true);
    assert.ok(laugh.inlineLaughHits >= 2);
    assert.equal(laugh.reactionBurst, true);

    // Contrast irony: positive framing paired with failure/collapse
    const ironySig = analyzeSceneDialogue(
      "Çok güzel oldu, harika plan! Köprü sağlam duruyor dedik ama çöktü patladı."
    );
    assert.equal(ironySig.hasIronyContext, true);
    assert.ok(ironySig.ironyHits >= 2);
    assert.ok(ironySig.setupHits >= 0);
    assert.ok(ironySig.payoffHits >= 1);

    // Explicit comedy beats high generic motion/audio action score
    const comedyOverAction = applyTranscriptScoring(
      { comedy: 44, action: 86, reaction: 74, story: 38 },
      ["audio_burst", "audio_peak", "high_motion", "dialogue_turn"],
      "Tabii canım çok zekice harika plan! Koptum gülmekten haha şaka gibi.",
      true,
      [
        {
          startSec: 10,
          endSec: 12,
          speakerId: "mic",
          speakerLabel: "Sen",
          role: "mic",
          trackIndex: 3,
          text: "Tabii canım çok zekice harika plan!",
          confidence: 0.92,
          uncertain: false,
          source: "separate_tracks"
        },
        {
          startSec: 12.1,
          endSec: 14.5,
          speakerId: "discord",
          speakerLabel: "Discord",
          role: "discord",
          trackIndex: 2,
          text: "Koptum gülmekten haha şaka gibi.",
          hasLaughter: true,
          confidence: 0.92,
          uncertain: false,
          source: "separate_tracks"
        }
      ]
    );
    assert.equal(comedyOverAction.kind, "comedy");
    assert.ok(comedyOverAction.reasons.includes("speech_irony"));
    assert.ok(comedyOverAction.reasons.includes("laugh_reaction"));
    assert.ok(comedyOverAction.reasons.includes("whisper_laughter"));

    // Story arc beats generic high-motion action when there is no action speech
    const storyOverAction = applyTranscriptScoring(
      { comedy: 20, action: 82, reaction: 68, story: 48 },
      ["audio_burst", "audio_peak", "high_motion", "dialogue_turn"],
      "Önce plan yaptık, hedef kapıyı açmaktı. Çünkü anahtar içerideydi ve sonunda başardık!",
      false
    );
    assert.equal(storyOverAction.kind, "story");
    assert.ok(storyOverAction.reasons.includes("speech_setup"));
    assert.ok(storyOverAction.reasons.includes("speech_payoff"));
    assert.ok(storyOverAction.reasons.includes("story_arc"));

    // Explicit action speech still stays action
    const pureAction = applyTranscriptScoring(
      { comedy: 20, action: 78, reaction: 62, story: 25 },
      ["audio_burst", "audio_peak", "high_motion"],
      "Koş kaç! Ateş ediyorlar, öldük, yardım et!",
      false
    );
    assert.equal(pureAction.kind, "action");

    // Near-duplicate detection catches minor Whisper phrasing differences
    assert.equal(
      areNearDuplicateTranscripts(
        "Önce şu kapıyı yavaşça açmayı deneyelim kanka",
        "Önce şu kapıyı yavaşça açmayı deneyelim kankalar"
      ),
      true
    );
    assert.equal(
      areNearDuplicateTranscripts(
        "Önce şu kapıyı yavaşça açmayı deneyelim",
        "Köprü tamamen çöktü herkes suya düştü"
      ),
      false
    );

    // Contextual tie-break prefers comedy/story only with real cues
    assert.equal(
      pickContextualPrimaryKind({ comedy: 65, action: 84, reaction: 70, story: 40 }, ["speech_irony"]),
      "comedy"
    );
    assert.equal(
      pickContextualPrimaryKind({ comedy: 20, action: 80, reaction: 60, story: 62 }, ["story_arc"]),
      "story"
    );
  });

  it("refineFinalMoments trims long prep/tail, merges setup/payoff continuity pairs, and suppresses near-duplicates", () => {
    const setupCand = {
      id: "c-setup",
      startSec: 90,
      endSec: 120,
      peakSec: 108,
      kind: "story",
      score: 72,
      scores: { comedy: 25, action: 74, reaction: 50, story: 68 },
      lowMotion: false,
      transcript: "Önce plan yapalım kapıyı sessizce açalım",
      turns: [
        {
          startSec: 102,
          endSec: 112,
          speakerId: "mic",
          speakerLabel: "Sen",
          role: "mic",
          trackIndex: 3,
          text: "Önce plan yapalım kapıyı sessizce açalım",
          confidence: 0.92,
          uncertain: false,
          source: "separate_tracks"
        }
      ],
      reasons: ["audio_peak", "speech_setup"]
    };
    const payoffCand = {
      id: "c-payoff",
      startSec: 116,
      endSec: 146,
      peakSec: 126,
      kind: "comedy",
      score: 88,
      scores: { comedy: 86, action: 76, reaction: 72, story: 62 },
      lowMotion: false,
      transcript: "sessizce açalım dedik kapı patladı haha!",
      turns: [
        {
          startSec: 118,
          endSec: 128,
          speakerId: "discord",
          speakerLabel: "Discord",
          role: "discord",
          trackIndex: 2,
          text: "sessizce açalım dedik kapı patladı haha!",
          hasLaughter: true,
          confidence: 0.92,
          uncertain: false,
          source: "separate_tracks"
        }
      ],
      reasons: ["whisper_laughter", "speech_funny", "speech_payoff"]
    };
    const dupCand = {
      id: "c-dup",
      startSec: 300,
      endSec: 322,
      peakSec: 310,
      kind: "comedy",
      score: 70,
      scores: { comedy: 70, action: 40, reaction: 50, story: 30 },
      lowMotion: false,
      transcript: "Önce plan yapalım kapıyı sessizce açalım dedik kapı patladı haha",
      reasons: ["speech_funny"]
    };

    const setupSnapshot = structuredClone(setupCand);
    const refined = refineFinalMoments([setupCand, payoffCand, dupCand], {
      durationSec: 600,
      maxFinalMoments: 20,
      minPeakGapSec: 18,
      language: "tr"
    });

    assert.equal(refined.mergedCount, 1);
    assert.equal(refined.trimmedCount, 2);
    assert.equal(refined.suppressedDuplicates, 1);
    assert.equal(refined.moments.length, 1);

    const out = refined.moments[0];
    assert.equal(out.id, "c-payoff");
    assert.ok(out.startSec >= 98 && out.startSec <= 101, `expected trimmed start near 100, got ${out.startSec}`);
    assert.ok(out.endSec >= 129 && out.endSec <= 132, `expected trimmed end near 130.5, got ${out.endSec}`);
    assert.ok(out.reasons.includes("long_prep_trimmed"));
    assert.ok(out.reasons.includes("context_merged"));
    assert.ok(out.reasons.includes("story_arc"));
    assert.equal(
      out.transcript,
      "Önce plan yapalım kapıyı sessizce açalım dedik kapı patladı haha!"
    );
    assert.ok(out.promptTranscript && out.promptTranscript.includes("Sen:"));
    assert.ok(out.promptTranscript && out.promptTranscript.includes("Discord:"));
    assert.deepEqual(setupCand, setupSnapshot);
  });
});
