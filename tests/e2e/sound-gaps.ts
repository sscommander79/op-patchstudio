/*
 * Whether the sound itself was damaged by the browser, measured apart from what the application
 * makes of it. Only what the browser left out is taken out of a recording, and the rest is judged.
 */

export type Gap = { frame: number; length: number };

/** Silences in both channels at once, with sound before and after them. */
function silences([left, right]: number[][]) {
  const found: Gap[] = [];
  const isSilent = (frame: number) => left[frame] === 0 && right[frame] === 0;
  for (let frame = 1; frame < left.length; frame += 1) {
    if (!isSilent(frame) || isSilent(frame - 1)) continue;
    let end = frame;
    while (end < left.length && isSilent(end)) end += 1;
    if (end < left.length) found.push({ frame, length: end - frame });
    frame = end;
  }
  return found;
}

/** The browser makes sound in blocks of this many frames, so a source stands still for one or more. */
const BLOCK = 128;

/**
 * Places in a recorded output where the source of the sound stood still: silence in both channels,
 * after which the tone goes on where it had stopped. A gain or a cut cannot do that, because the
 * tone would have gone on beneath it. The channels are the sine and the cosine of one tone.
 */
export function standstills(output: number[][], frequency: number, rate: number) {
  const [left, right] = output;
  const phase = (frame: number) => Math.atan2(left[frame], right[frame]) / (2 * Math.PI);
  return silences(output).filter(({ frame, length }) => {
    const passed = phase(frame + length) - phase(frame - 1) - frequency / rate;
    const cycles = Math.abs(passed - Math.round(passed));
    const beneath = (length * frequency) / rate;
    // Clearly nearer to a tone that stood still than to one that went on.
    return length >= BLOCK && cycles < 0.01 && Math.abs(beneath - Math.round(beneath)) > 0.05;
  });
}

/** A recording without these frames, in both channels. */
export const without = (output: number[][], gaps: Gap[]) =>
  output.map((data) =>
    data.filter((_, at) => !gaps.some(({ frame, length }) => at >= frame && at < frame + length)),
  );

/** One value between frames; the output runs at another rate than the sample. */
export const between = (data: ArrayLike<number>, position: number) => {
  const frame = Math.floor(position);
  return data[frame] + (data[frame + 1] - data[frame]) * (position - frame);
};

/**
 * Fits a recording to a loop that repeats. A `phase` is where in the loop frame 0 of the recording
 * would be, and `step` is how many frames of the loop pass in one frame of the recording.
 */
export function fitLoop(output: number[][], repeated: readonly Float32Array[], step: number) {
  const { length } = repeated[0];
  const inside = (phase: number) => ((phase % length) + length) % length;
  // Two frames more, to read between the last frame and the first.
  const loop = repeated.map((data) =>
    Float32Array.from({ length: length + 2 }, (_, frame) => data[frame % length]),
  );
  /** What the loop is at a frame of the recording. */
  const model = (channel: number, phase: number, frame: number) =>
    between(loop[channel], (phase + frame * step) % length);
  /** RMS error relative to the sound, for output from `from`, when the loop is at `phase`. */
  const errorAt = (phase: number, from: number, count: number, every = 1) => {
    const begin = inside(phase);
    let cross = 0;
    let expected = 0;
    let heard = 0;
    for (let frame = from; frame < from + count; frame += every)
      for (const channel of [0, 1]) {
        const value = model(channel, begin, frame);
        cross += value * output[channel][frame];
        expected += value * value;
        heard += output[channel][frame] ** 2;
      }
    // The best gain is fitted, so only the shape counts, but silence never matches.
    return heard > 0 ? Math.sqrt(Math.max(0, 1 - cross ** 2 / (expected * heard))) : 1;
  };
  /**
   * The phase that fits `count` frames from `from` best. A few wave periods off looks almost right,
   * so the best spot of every period is aligned to the frame before the periods are compared.
   */
  const findPhase = (from: number, count: number) => {
    const closest = (phases: number[], frames: number, every: number) =>
      phases
        .map(inside)
        .map((phase) => ({ phase, error: errorAt(phase, from, frames, every) }))
        .sort((a, b) => a.error - b.error);
    const around = (center: number, reach: number, by: number) =>
      Array.from({ length: Math.round((2 * reach) / by) + 1 }, (_, n) => center - reach + n * by);
    const short = Math.min(count, 8000);
    const coarse = Array.from({ length: Math.ceil(length / 8) }, (_, n) =>
      errorAt(n * 8, from, short, 20),
    );
    const guesses = coarse
      .flatMap((error, n) =>
        error <= (coarse[n - 1] ?? Infinity) && error <= (coarse[n + 1] ?? Infinity) ? [n * 8] : [],
      )
      .map((guess) => closest(around(guess, 8, 1), short, 20)[0])
      .sort((a, b) => a.error - b.error)
      .slice(0, 40);
    const [near] = closest(
      guesses.flatMap(({ phase }) => around(phase, 1, 0.25)),
      count,
      Math.ceil(count / 1900),
    );
    const [{ phase }] = closest(around(near.phase, 0.3, 0.02), count, Math.ceil(count / 6800));
    return phase;
  };
  return { model, errorAt, findPhase };
}

/** Below these errors a recording is the loop itself: on average, and for the worst sample. */
export const LOOP_ERROR = { whole: 0.005, click: 0.02 };
/** The most frames on either side of a silence that are compared, and the fewest that can tell. */
const MOST = 8000;
const FEWEST = 1000;

/**
 * The same for a recording of a known loop: silence of a block or more, the loop itself up to it,
 * and after it the loop from where it had stopped, clearly not from where it would be if it had
 * gone on beneath. So a cut, a wrong join and a loop that starts again are none.
 */
export function loopStandstills(
  output: number[][],
  repeated: readonly Float32Array[],
  step: number,
) {
  const gaps = silences(output);
  const { errorAt, findPhase } = fitLoop(output, repeated, step);
  return gaps.filter(({ frame, length }, n) => {
    const end = frame + length;
    const last = gaps[n - 1];
    const before = Math.min(MOST, frame - (last ? last.frame + last.length : 0));
    const after = Math.min(MOST, (gaps[n + 1]?.frame ?? output[0].length) - end);
    if (length < BLOCK || before < FEWEST || after < FEWEST) return false;
    const phase = findPhase(frame - before, before);
    return (
      errorAt(phase, frame - before, before) < LOOP_ERROR.whole &&
      errorAt(phase - length * step, end, after) < LOOP_ERROR.whole &&
      errorAt(phase, end, after) > 10 * LOOP_ERROR.whole
    );
  });
}

/**
 * Compares a recording with a loop that repeats: finds where in the loop the recording begins, then
 * measures the difference over all of it, on both sides and across every join.
 */
export function compareWithLoop(
  output: number[][],
  repeated: readonly Float32Array[],
  step: number,
) {
  const frames = output[0].length;
  const length = repeated[0].length;
  const { model, errorAt, findPhase } = fitLoop(output, repeated, step);
  const phase = findPhase(0, Math.min(88_200, frames));

  // An average hides a click, so the largest difference of any single sample counts too.
  let cross = 0;
  let expected = 0;
  for (let frame = 0; frame < frames; frame += 1)
    for (const channel of [0, 1]) {
      const value = model(channel, phase, frame);
      cross += value * output[channel][frame];
      expected += value * value;
    }
  const level = Math.sqrt(expected / (2 * frames));
  const gain = cross / expected;
  let click = 0;
  for (let frame = 0; frame < frames; frame += 1)
    for (const channel of [0, 1]) {
      const value = model(channel, phase, frame);
      click = Math.max(click, Math.abs(output[channel][frame] / gain - value) / level);
    }
  // Independent of what the loop should sound like: at every join, how much the step differs from
  // the one beside it, compared with the largest step of the sound itself. Per channel.
  const joins = Math.floor((phase + (frames - 1) * step) / length);
  const joinSteps = output.map((data) => {
    let ordinary = 0;
    let highest = 0;
    let previous = 0;
    for (let frame = 1; frame < frames; frame += 1) {
      const change = data[frame] - data[frame - 1];
      const turns = (phase + frame * step) / length;
      const nearest = Math.round(turns);
      const away = Math.abs(turns - nearest) * (length / step);
      if (nearest < 1 || away > 3) ordinary = Math.max(ordinary, Math.abs(change));
      else highest = Math.max(highest, Math.abs(change - previous));
      previous = change;
    }
    return highest / ordinary;
  });
  return {
    joins,
    joinSteps,
    whole: errorAt(phase, 0, frames),
    click,
    gain,
  };
}
