/**
 * FFmpeg filtergraph helpers for J/L audio cuts and duration-preserving speed ramps.
 *
 * Interface contract for `transitionFilters(index, duration, ramp, lead, tail)`:
 * - Expects input pads `[v{index}]` (30 fps video) and `[a{index}]` (48 kHz stereo audio),
 *   both already seeked/decoded so they start at PTS `0`.
 * - For positive `lead` / `tail` handles, the caller MUST have decoded that extra margin
 *   before/after the edit window (input duration = `max(0, lead) + duration + max(0, tail)`).
 * - For negative `lead` / `tail`, the input is NOT extended on that side; video still covers
 *   exact `duration`, while audio is trimmed inward by `|lead|` / `|tail|`.
 * - Produces output pads `[tv{index}]` (video, exact `duration`, 30 fps, PTS from 0) and
 *   `[ta{index}]` (audio, exact `duration + lead + tail`, 48 kHz stereo, PTS from 0) for
 *   separate audio-only concatenation:
 *   - J-cut (`lead = +0.25`): audio enters 0.25 s early; previous clip uses `tail = -0.25`.
 *   - L-cut (`tail = +0.25`): audio lingers 0.25 s late; next clip uses `lead = -0.25`.
 * - When `ramp` is `true` and there are no handles (`lead === 0 && tail === 0`) and
 *   `duration >= MIN_RAMP_DURATION_SEC`, applies a symmetric duration-preserving 3-segment
 *   speed ramp (1.5x / 0.6x / 1.5x across equal thirds of the input):
 *   `(D/3)/1.5 + (D/3)/0.6 + (D/3)/1.5 = (2/9 + 5/9 + 2/9) * D = D`.
 *   Audio uses matching `atempo` chunks so A/V remain synchronized. If non-zero handles are
 *   supplied, ramping is skipped so handle lengths remain exact for audio concatenation.
 */

const RAMP_FAST_SPEED = 1.5;
const RAMP_SLOW_SPEED = 0.6;
const MIN_RAMP_DURATION_SEC = 0.3;
const HANDLE_EPSILON_SEC = 1e-6;

function fmt(value: number): string {
  const rounded = Math.round(value * 1_000_000) / 1_000_000;
  return Object.is(rounded, -0) ? "0" : rounded.toFixed(6).replace(/\.?0+$/, "");
}

export function transitionFilters(
  index: number,
  duration: number,
  ramp: boolean,
  lead: number,
  tail: number
): string[] {
  if (!Number.isInteger(index) || index < 0) {
    throw new RangeError(`Expected non-negative integer index, received ${index}`);
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError(`Expected positive finite duration, received ${duration}`);
  }
  if (!Number.isFinite(lead) || !Number.isFinite(tail)) {
    throw new RangeError(`Expected finite lead/tail handles, received lead=${lead}, tail=${tail}`);
  }

  const audioDuration = duration + lead + tail;
  if (audioDuration <= 0) {
    throw new RangeError(
      `Resulting audio duration must be positive (duration=${duration}, lead=${lead}, tail=${tail})`
    );
  }

  const hasHandles = Math.abs(lead) >= HANDLE_EPSILON_SEC || Math.abs(tail) >= HANDLE_EPSILON_SEC;
  const applyRamp = ramp && !hasHandles && duration >= MIN_RAMP_DURATION_SEC;

  const vIn = `[v${index}]`;
  const aIn = `[a${index}]`;
  const vOut = `[tv${index}]`;
  const aOut = `[ta${index}]`;

  if (applyRamp) {
    const t1 = duration / 3;
    const t2 = (duration * 2) / 3;
    const dStr = fmt(duration);
    const t1Str = fmt(t1);
    const t2Str = fmt(t2);
    const fastStr = fmt(RAMP_FAST_SPEED);
    const slowStr = fmt(RAMP_SLOW_SPEED);

    const va = `[v${index}a]`;
    const vb = `[v${index}b]`;
    const vc = `[v${index}c]`;
    const tva = `[tv${index}a]`;
    const tvb = `[tv${index}b]`;
    const tvc = `[tv${index}c]`;

    const aa = `[a${index}a]`;
    const ab = `[a${index}b]`;
    const ac = `[a${index}c]`;
    const taa = `[ta${index}a]`;
    const tab = `[ta${index}b]`;
    const tac = `[ta${index}c]`;

    return [
      `${vIn}split=3${va}${vb}${vc}`,
      `${va}trim=start=0:end=${t1Str},setpts=(PTS-STARTPTS)/${fastStr}${tva}`,
      `${vb}trim=start=${t1Str}:end=${t2Str},setpts=(PTS-STARTPTS)/${slowStr}${tvb}`,
      `${vc}trim=start=${t2Str}:end=${dStr},setpts=(PTS-STARTPTS)/${fastStr}${tvc}`,
      `${tva}${tvb}${tvc}concat=n=3:v=1:a=0,fps=30,setpts=PTS-STARTPTS${vOut}`,
      `${aIn}asplit=3${aa}${ab}${ac}`,
      `${aa}atrim=start=0:end=${t1Str},asetpts=PTS-STARTPTS,atempo=${fastStr}${taa}`,
      `${ab}atrim=start=${t1Str}:end=${t2Str},asetpts=PTS-STARTPTS,atempo=${slowStr}${tab}`,
      `${ac}atrim=start=${t2Str}:end=${dStr},asetpts=PTS-STARTPTS,atempo=${fastStr}${tac}`,
      `${taa}${tab}${tac}concat=n=3:v=0:a=1,aresample=48000,asetpts=PTS-STARTPTS${aOut}`
    ];
  }

  // Video trims away positive lead/tail handles; negative handles are not present in video input.
  const videoStart = Math.max(0, lead);
  const videoEnd = videoStart + duration;

  // Audio preserves positive handles and trims inward on negative handles:
  // audioEnd - audioStart = (max(0, lead) - max(0, -lead)) + duration + tail = duration + lead + tail.
  const audioStart = Math.max(0, -lead);
  const audioEnd = videoStart + duration + tail;

  return [
    `${vIn}trim=start=${fmt(videoStart)}:end=${fmt(videoEnd)},setpts=PTS-STARTPTS,fps=30${vOut}`,
    `${aIn}atrim=start=${fmt(audioStart)}:end=${fmt(audioEnd)},asetpts=PTS-STARTPTS${aOut}`
  ];
}
