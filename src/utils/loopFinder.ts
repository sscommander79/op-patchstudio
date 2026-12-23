import type { FrameRange } from './loopEditing';

/**
 * Finds loops in the sustained part of a recording.
 *
 * Pure and deterministic: plain channel data in, frame positions out. The search pauses regularly
 * so a page stays responsive; when it pauses never changes what it finds.
 *
 * A loop is half-open, `[start, end)`: after frame `end - 1` comes frame `start`. The join is
 * seamless when the audio around `start` equals the audio around `end`, so that is what is scored.
 */

/**
 * Worst join that is ever offered. 0 is identical; unrelated sounds score above 1.4. As an average
 * mismatch 0.15 is about 16 dB below the sound itself, as a click 20 dB. See `measureLoopJoin`.
 */
export const LOOP_JOIN_THRESHOLD = 0.15;
/** Below this a repeat is heard as a flutter or buzz, unless the sound does not change at all. */
export const MIN_LOOP_SECONDS = 0.3;
/** Shortest loop, only for a truly static stretch of sound where no normal loop fits. */
export const SHORTEST_STATIC_LOOP_SECONDS = 0.05;

const SHAPE_HALF_SECONDS = 0.02;
const SEAM_HALF_SECONDS = 0.001;
/** 0.15 on the join metric is then a level step of about 0.45 dB, below what is usually heard. */
const LEVEL_WEIGHT = 3;
/** Makes 0.15 on the join metric a click of a tenth of the sound's level, 20 dB below it. */
const CLICK_WEIGHT = 1.5;
/** How far the highest peak at the join may exceed the usual highest peak by chance. */
const USUAL_SPREAD = 1.25;
/** The most that noise can excuse, relative to the level: the peaks of noise at -26 dB. */
const NOISE_CEILING = 0.3;
/** The second difference of white noise is this many times larger than the noise itself. */
const NOISE_KINK = Math.sqrt(6);
/**
 * Channels more than 26 dB below the loudest are judged against that level, not their own.
 * Lower catches fainter mismatches; higher forgives more noise in an otherwise empty channel.
 * At 0.05 a gross mismatch in a channel 40 dB down is still refused, while preamp noise about 45 dB
 * or more below the sound does not cost a one-sided recording its loop.
 */
const QUIET_CHANNEL_RATIO = 0.05;
/**
 * A short loop repeats up to 20 times a second, so any change inside it turns into a buzz. The sound
 * must repeat ten times better than the join requires, about 36 dB below its level.
 */
const STATIC_THRESHOLD = LOOP_JOIN_THRESHOLD / 10;

const SILENCE_RMS = 0.0005;
const HOP_SECONDS = 0.01;
/** Parts more than 20 dB below the loudest are not the sustained sound. */
const SUSTAIN_FLOOR = 0.1;
const MAX_LOOP_SECONDS = 10;
const PREFERRED_LOOP_SECONDS = 2;
const COARSE_RATE = 6000;
const ANCHORS = 32;
const REFINED_PER_ANCHOR = 24;
const POLISHED = 24;
const SIMILAR_POLISHED = 6;
const MAX_CANDIDATES = 3;

export interface LoopCandidate extends FrameRange {
  /** `measureLoopJoin` for this loop; at most `LOOP_JOIN_THRESHOLD`. */
  join: number;
}

export type NoLoopReason = 'invalid' | 'too-short' | 'silent' | 'no-match';

export interface LoopSearchResult {
  /** At most three clearly different loops, best first. */
  candidates: LoopCandidate[];
  /** Why there are no candidates, or null when there are some. */
  reason: NoLoopReason | null;
  /** Best join measured, including rejected ones; null when no normal loop could be measured. */
  bestJoin: number | null;
}

export interface LoopSearchOptions {
  signal?: AbortSignal;
  /** Longest stretch of work between pauses. */
  sliceMs?: number;
  /** Gives control back to the page. */
  pause?: () => Promise<void>;
}

/**
 * The highest peak and kink of each ordinary 2 ms stretch, sorted. At most 20 per channel.
 * Shared, because a search measures many thousand joins.
 */
const usualPeaks = new Float64Array(32);
const usualKinks = new Float64Array(32);

function insertSorted(values: Float64Array, count: number, value: number) {
  let index = count;
  for (; index > 0 && values[index - 1] > value; index -= 1) values[index] = values[index - 1];
  values[index] = value;
}

/**
 * How badly a loop joins, 0 being perfect. A player hears the frames before `end` and then the
 * frames from `start`. The recording holds two sounds without a join to compare that with: the one
 * that runs on past `end`, and the one that leads into `start`. What is played differs from the
 * first only after the join and from the second only before it, both times by
 * `data[start + n] - data[end + n]`. For each channel, the result is the largest of:
 * - shape: RMS of that difference over the 40 ms around the join;
 * - seam: the same over the 2 ms around the join;
 * - level: three times the relative difference in level over the 40 ms;
 * - peak: 1.5 times the largest single difference in the 2 ms around the join;
 * - kink: 1.5 times the largest second difference (`x[n - 1] - 2 x[n] + x[n + 1]`) of the two
 *   errors there. It is twice the height of a one-frame click and the full height of a step.
 *
 * All are relative to the channel's own level without its DC offset. The worst channel counts.
 *
 * Peak and kink first lose what is ordinary for this sound: 1.25 times the median of the highest
 * values in the other 2 ms stretches of the 40 ms, so breath and hiss are not taken for clicks. A
 * median, so that a second click nearby excuses nothing; and never more than fits noise about 26 dB
 * below the sound, so that noise cannot excuse everything.
 *
 * On a clean tone, any difference that reaches a tenth of the sound's level (-20 dB) within 1 ms of
 * the join is therefore refused, and a one-frame click from half of that. Noise and other ordinary
 * differences hide more, but never anything above 0.4 of the level.
 *
 * What this cannot see:
 * - events elsewhere in the loop, or further than 1 ms from the join unless they show in the 40 ms;
 * - a click or edge that is the same at both markers, because it belongs to the sound;
 * - whether a slow change over the whole loop is noticed when it starts again.
 * No crossfade is considered. Infinity when the join is silent or too close to the ends to measure.
 */
export function measureLoopJoin(
  channels: readonly Float32Array[],
  sampleRate: number,
  loop: FrameRange,
): number {
  const half = Math.max(8, Math.round(SHAPE_HALF_SECONDS * sampleRate));
  const seam = Math.max(4, Math.round(SEAM_HALF_SECONDS * sampleRate));
  const { start, end } = loop;
  if (start - half < 0 || channels.some((data) => end + half > data.length)) return Infinity;
  const count = half * 2;
  // Stretches as long as the seam, side by side from the seam outwards; the outer rest is not used.
  const stretch = seam * 2;
  const rest = (half - seam) % stretch;

  const measured = channels.map((data) => {
    let sumA = 0;
    let sumB = 0;
    let squareA = 0;
    let squareB = 0;
    let difference = 0;
    let stretches = 0;
    let seamSquares = 0;
    let seamPeak = 0;
    let seamKink = 0;

    let squares = 0;
    let peak = 0;
    let kink = 0;
    let stretchStart = rest > 0 ? rest - half - stretch : -half;
    let before = 0;
    let current = data[start - half] - data[end - half];
    for (let offset = -half; offset < half; offset += 1) {
      const a = data[start + offset];
      const b = data[end + offset];
      sumA += a;
      sumB += b;
      squareA += a * a;
      squareB += b * b;
      squares += current * current;
      const size = Math.abs(current);
      if (size > peak) peak = size;

      const inside = offset + 1 < half;
      const next = inside ? data[start + offset + 1] - data[end + offset + 1] : 0;
      if (inside && offset > -half) {
        // Each error is zero on its own side of the join, so it starts or ends there.
        const left = offset === 0 ? 0 : before;
        const right = offset === -1 ? 0 : next;
        const bend = Math.abs(left - 2 * current + right);
        if (bend > kink) kink = bend;
        if ((offset === 0 || offset === -1) && size > kink) kink = size;
      }
      before = current;
      current = next;

      if (offset + 1 === stretchStart + stretch) {
        difference += squares;
        if (stretchStart === -seam) {
          seamSquares = squares;
          seamPeak = peak;
          seamKink = kink;
        } else if (stretchStart >= -half) {
          insertSorted(usualPeaks, stretches, peak);
          insertSorted(usualKinks, stretches, kink);
          stretches += 1;
        }
        stretchStart += stretch;
        squares = 0;
        peak = 0;
        kink = 0;
      }
    }
    difference += squares;

    const varianceA = Math.max(0, squareA / count - (sumA / count) ** 2);
    const varianceB = Math.max(0, squareB / count - (sumB / count) ** 2);
    const median = (stretches - 1) >> 1;
    return {
      levelA: Math.sqrt(varianceA),
      levelB: Math.sqrt(varianceB),
      level: Math.sqrt((varianceA + varianceB) / 2),
      shape: Math.sqrt(difference / count),
      seam: Math.sqrt(seamSquares / stretch),
      peak: seamPeak,
      kink: seamKink,
      usualPeak: stretches > 0 ? usualPeaks[median] : 0,
      usualKink: stretches > 0 ? usualKinks[median] : 0,
    };
  });
  let loudest = 0;
  for (const { level } of measured) loudest = Math.max(loudest, level);
  if (!(loudest > SILENCE_RMS)) return Infinity;
  let worst = 0;
  for (const channel of measured) {
    const floor = loudest * QUIET_CHANNEL_RATIO;
    const reference = Math.max(channel.level, floor);
    const levelStep =
      Math.abs(channel.levelA - channel.levelB) / Math.max(channel.levelA, channel.levelB, floor);
    const ordinaryPeak = Math.min(USUAL_SPREAD * channel.usualPeak, NOISE_CEILING * reference);
    const ordinaryKink = Math.min(
      USUAL_SPREAD * channel.usualKink,
      NOISE_CEILING * NOISE_KINK * reference,
    );
    worst = Math.max(
      worst,
      channel.shape / reference,
      channel.seam / reference,
      levelStep * LEVEL_WEIGHT,
      (CLICK_WEIGHT * (channel.peak - ordinaryPeak)) / reference,
      (CLICK_WEIGHT * (channel.kink - ordinaryKink)) / reference,
    );
  }
  return worst;
}

const waitForNextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Returns a checkpoint that pauses once a slice is used up, and throws when cancelled. */
function makeCheckpoint({ signal, sliceMs = 10, pause = waitForNextTask }: LoopSearchOptions) {
  signal?.throwIfAborted();
  let sliceStart = performance.now();
  return {
    due: () => performance.now() - sliceStart >= sliceMs,
    rest: async () => {
      await pause();
      signal?.throwIfAborted();
      sliceStart = performance.now();
    },
  };
}
type Checkpoint = ReturnType<typeof makeCheckpoint>;

interface Sustain {
  /** First frame after the attack. */
  start: number;
  end: number;
  /** Where the sound that is playing at a frame next falls silent; the frame itself in a gap. */
  soundsUntil: (frame: number) => number;
}

/** Level over time, used to leave out attack, silence, release and gaps. */
async function findSustain(
  channels: readonly Float32Array[],
  sampleRate: number,
  range: FrameRange,
  checkpoint: Checkpoint,
): Promise<Sustain | 'invalid' | 'silent'> {
  const hop = Math.max(1, Math.round(HOP_SECONDS * sampleRate));
  const hops = Math.max(1, Math.floor((range.end - range.start) / hop));
  const power = new Float64Array(hops);
  for (const data of channels) {
    const means = new Float64Array(hops);
    const squares = new Float64Array(hops);
    let total = 0;
    for (let index = 0; index < hops; index += 1) {
      let sum = 0;
      let square = 0;
      const from = range.start + index * hop;
      const to = Math.min(range.end, from + hop);
      for (let frame = from; frame < to; frame += 1) {
        sum += data[frame];
        square += data[frame] * data[frame];
      }
      if (!Number.isFinite(square)) return 'invalid';
      means[index] = sum / (to - from);
      squares[index] = square / (to - from);
      total += means[index];
      if (checkpoint.due()) await checkpoint.rest();
    }
    // Around the mean of the whole range, so low notes keep their level.
    const offset = total / hops;
    for (let index = 0; index < hops; index += 1)
      power[index] += Math.max(0, squares[index] - 2 * offset * means[index] + offset * offset);
  }

  // Averaged over 50 ms, so the level does not follow single cycles of a low note.
  const level = new Float64Array(hops);
  for (let index = 0; index < hops; index += 1) {
    const from = Math.max(0, index - 2);
    const to = Math.min(hops, index + 3);
    let sum = 0;
    for (let near = from; near < to; near += 1) sum += power[near];
    level[index] = Math.sqrt(sum / (to - from) / channels.length);
  }
  let peak = 0;
  for (const value of level) peak = Math.max(peak, value);
  if (!(peak > SILENCE_RMS)) return 'silent';

  const floor = peak * SUSTAIN_FLOOR;
  const active = Array.from(level)
    .filter((value) => value >= floor)
    .sort((a, b) => a - b);
  const typical = active[Math.floor(active.length / 2)];
  const attackEnd = level.findIndex((value) => value >= typical * 0.7);
  let last = hops - 1;
  while (last > attackEnd && level[last] < floor) last -= 1;

  // A tenth of a second of quiet is a gap between notes; the dips of a deep tremolo are not.
  const gapHops = Math.round(0.1 / HOP_SECONDS);
  const nextGap = new Int32Array(hops + 1).fill(hops);
  for (let index = hops - 1, quiet = 0; index >= 0; index -= 1) {
    quiet = level[index] >= floor ? 0 : quiet + 1;
    nextGap[index] = quiet >= gapHops ? index : nextGap[index + 1];
  }
  const settle = Math.round(0.05 / HOP_SECONDS);
  return {
    // Settling time only where the sound really starts inside the range.
    start: range.start + (attackEnd > 0 || level[0] < typical * 0.9 ? attackEnd + settle : 0) * hop,
    end: last === hops - 1 ? range.end : range.start + (last + 1) * hop,
    soundsUntil: (frame) => {
      const gap = nextGap[Math.min(hops - 1, Math.floor((frame - range.start) / hop))];
      return gap === hops ? range.end : range.start + gap * hop;
    },
  };
}

interface CoarseChannel {
  data: Float32Array;
  /** Running sum of squares, one longer than the data. */
  energy: Float64Array;
}

/** Low-rate copy for the wide search, with the DC offset removed. */
async function reduceRate(
  data: Float32Array,
  range: FrameRange,
  factor: number,
  checkpoint: Checkpoint,
): Promise<CoarseChannel> {
  const length = Math.floor((range.end - range.start) / factor);
  const reduced = new Float32Array(length);
  let total = 0;
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    const from = range.start + index * factor;
    for (let frame = from; frame < from + factor; frame += 1) sum += data[frame];
    reduced[index] = sum / factor;
    total += reduced[index];
    if (index % 4096 === 0 && checkpoint.due()) await checkpoint.rest();
  }
  const mean = total / Math.max(1, length);
  const energy = new Float64Array(length + 1);
  for (let index = 0; index < length; index += 1) {
    reduced[index] -= mean;
    energy[index + 1] = energy[index] + reduced[index] * reduced[index];
  }
  return { data: reduced, energy };
}

/**
 * Whether the audio after a loop is the same as the whole loop, on every channel and without a click.
 * Only then is a sound static enough for a loop shorter than `MIN_LOOP_SECONDS`.
 */
function repeatsThroughout(channels: readonly Float32Array[], loop: FrameRange): boolean {
  const length = loop.end - loop.start;
  let loudest = 0;
  const parts = channels.map((data) => {
    let sum = 0;
    let square = 0;
    let difference = 0;
    let peak = 0;
    for (let index = 0; index < length; index += 1) {
      const a = data[loop.start + index];
      const error = Math.abs(a - data[loop.end + index]);
      sum += a;
      square += a * a;
      difference += error * error;
      if (error > peak) peak = error;
    }
    const level = Math.sqrt(Math.max(0, square / length - (sum / length) ** 2));
    loudest = Math.max(loudest, level);
    return { level, difference: Math.sqrt(difference / length), peak };
  });
  return parts.every(({ level, difference, peak }) => {
    const reference = Math.max(level, loudest * QUIET_CHANNEL_RATIO);
    return (
      difference <= STATIC_THRESHOLD * reference &&
      peak * CLICK_WEIGHT <= LOOP_JOIN_THRESHOLD * reference
    );
  });
}

interface ScoredLoop extends LoopCandidate {
  score: number;
}

/** Clearly another choice: a different length, or a different part of the sound. */
function differs(a: FrameRange, b: FrameRange): boolean {
  const lengthA = a.end - a.start;
  const lengthB = b.end - b.start;
  return (
    Math.abs(lengthA - lengthB) > 0.2 * Math.max(lengthA, lengthB) ||
    Math.abs(a.start - b.start) > 0.25 * Math.min(lengthA, lengthB)
  );
}

/**
 * Proposes up to three loops inside `range`. Rejects with the signal's reason when cancelled.
 *
 * Several start points are compared with every later position at a low rate; the most promising
 * pairs are then aligned to the frame at the full rate and measured with `measureLoopJoin`.
 */
export async function findLoops(
  channels: readonly Float32Array[],
  sampleRate: number,
  range: FrameRange,
  options: LoopSearchOptions = {},
): Promise<LoopSearchResult> {
  const checkpoint = makeCheckpoint(options);
  const none = (reason: NoLoopReason, bestJoin: number | null = null): LoopSearchResult => ({
    candidates: [],
    reason,
    bestJoin,
  });
  if (
    channels.length === 0 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isInteger(range.start) ||
    !Number.isInteger(range.end) ||
    range.start < 0 ||
    channels.some((data) => data.length < range.end)
  )
    return none('invalid');

  const half = Math.max(8, Math.round(SHAPE_HALF_SECONDS * sampleRate));
  const shortest = Math.round(SHORTEST_STATIC_LOOP_SECONDS * sampleRate);
  const minimum = Math.round(MIN_LOOP_SECONDS * sampleRate);
  if (range.end - range.start < shortest + half * 2) return none('too-short');

  const sustain = await findSustain(channels, sampleRate, range, checkpoint);
  if (typeof sustain === 'string') return none(sustain);
  // Everything compared must lie inside the range, not only the markers.
  const low = Math.max(range.start + half, sustain.start);
  const high = Math.min(range.end - half, sustain.end);
  const room = high - low;
  if (room < shortest) return none('too-short');

  const factor = Math.max(1, Math.floor(sampleRate / COARSE_RATE));
  const coarse: CoarseChannel[] = [];
  for (const data of channels) coarse.push(await reduceRate(data, range, factor, checkpoint));
  const coarseLength = coarse[0].data.length;
  const coarseHalf = Math.max(4, Math.round(half / factor));
  const toCoarse = (frame: number) => Math.round((frame - range.start) / factor);

  const preferred = Math.min(PREFERRED_LOOP_SECONDS * sampleRate, room / 2);
  const penalty = ({ start, end }: FrameRange) =>
    0.5 * (1 - Math.min(1, (end - start) / preferred)) +
    0.3 * Math.max(0, 1 - (start - low) / (0.15 * room));

  const search = async (
    minLength: number,
    lastEndFor: (start: number) => number,
    isAllowed: (loop: FrameRange) => boolean = () => true,
  ) => {
    const refined: ScoredLoop[] = [];
    const span = room - minLength;
    for (let anchor = 0; anchor < ANCHORS && span >= 0; anchor += 1) {
      const start = low + Math.floor((span * anchor) / ANCHORS);
      const a = toCoarse(start);
      if (a - coarseHalf < 0) continue;
      const latest = Math.min(high, lastEndFor(start), sustain.soundsUntil(start));
      const lastEnd = Math.min(coarseLength - coarseHalf, toCoarse(latest));
      const templates = coarse.map(({ data, energy }) => ({
        data,
        energy,
        own: energy[a + coarseHalf] - energy[a - coarseHalf],
      }));
      const floorEnergy =
        Math.max(...templates.map(({ own }) => own)) * QUIET_CHANNEL_RATIO * QUIET_CHANNEL_RATIO;
      /** Squared mismatch at the low rate, worst channel. */
      const mismatchAt = (b: number) => {
        let worst = 0;
        for (const { data, energy, own } of templates) {
          let product = 0;
          for (let offset = -coarseHalf; offset < coarseHalf; offset += 1)
            product += data[a + offset] * data[b + offset];
          const other = energy[b + coarseHalf] - energy[b - coarseHalf];
          const mismatch =
            (own + other - 2 * product) / Math.max((own + other) / 2, floorEnergy, 1e-12);
          if (mismatch > worst) worst = mismatch;
        }
        return worst;
      };

      const minima: Array<{ end: number; rank: number }> = [];
      let before = Infinity;
      let current = Infinity;
      for (let b = a + Math.max(1, Math.floor(minLength / factor)); b <= lastEnd; b += 1) {
        const next = mismatchAt(b);
        if (current < before && current <= next) {
          // The dip between low-rate frames, from the parabola through three points.
          const curve = before - 2 * current + next;
          const shift = Number.isFinite(curve) && curve > 0 ? (before - next) / (2 * curve) : 0;
          const depth = Number.isFinite(before) ? current - ((before - next) * shift) / 4 : current;
          const end = start + Math.round((b - 1 - a + shift) * factor);
          minima.push({
            end,
            rank: Math.sqrt(Math.max(0, depth)) / LOOP_JOIN_THRESHOLD + penalty({ start, end }),
          });
        }
        before = current;
        current = next;
        if (b % 32 === 0 && checkpoint.due()) await checkpoint.rest();
      }

      minima.sort((x, y) => x.rank - y.rank || x.end - y.end);
      // The shortest and the longest loop have no neighbour on one side to show that they are a dip.
      const centers = [
        ...minima.slice(0, REFINED_PER_ANCHOR).map(({ end }) => end),
        start + minLength,
        latest,
      ];
      for (const center of centers) {
        let best: LoopCandidate | null = null;
        for (let end = center - factor; end <= center + factor; end += 1) {
          if (end - start < minLength || end > latest) continue;
          const join = measureLoopJoin(channels, sampleRate, { start, end });
          if (!best || join < best.join) best = { start, end, join };
        }
        if (best && Number.isFinite(best.join))
          refined.push({ ...best, score: best.join / LOOP_JOIN_THRESHOLD + penalty(best) });
        if (checkpoint.due()) await checkpoint.rest();
      }
    }

    // Slide both markers together: the length stays right while the join finds its calmest spot.
    const byScore = (x: ScoredLoop, y: ScoredLoop) =>
      x.score - y.score || x.start - y.start || x.end - y.end;
    refined.sort(byScore);
    const polished: ScoredLoop[] = [];
    let bestJoin: number | null = null;
    // Near copies of the best loop must not use up all places.
    const varied: ScoredLoop[] = [];
    for (const loop of refined) {
      if (varied.length === POLISHED) break;
      if (varied.filter((kept) => !differs(kept, loop)).length < SIMILAR_POLISHED)
        varied.push(loop);
    }
    const step = Math.max(1, Math.round(sampleRate / 12_000));
    const reach = Math.round(0.01 * sampleRate);
    for (const loop of varied) {
      let best: LoopCandidate = loop;
      for (let shift = -reach; shift <= reach; shift += step) {
        const moved = { start: loop.start + shift, end: loop.end + shift };
        const latest = Math.min(high, lastEndFor(moved.start), sustain.soundsUntil(moved.start));
        if (moved.start < low || moved.end > latest) continue;
        const join = measureLoopJoin(channels, sampleRate, moved);
        if (join < best.join) best = { ...moved, join };
      }
      if (checkpoint.due()) await checkpoint.rest();
      bestJoin = bestJoin === null ? best.join : Math.min(bestJoin, best.join);
      if (best.join <= LOOP_JOIN_THRESHOLD && isAllowed(best))
        polished.push({ ...best, score: best.join / LOOP_JOIN_THRESHOLD + penalty(best) });
    }
    polished.sort(byScore);
    const candidates: LoopCandidate[] = [];
    for (const { start, end, join } of polished) {
      if (candidates.length === MAX_CANDIDATES) break;
      if (candidates.every((chosen) => differs(chosen, { start, end })))
        candidates.push({ start, end, join });
    }
    return { candidates, bestJoin };
  };

  const normal = await search(
    minimum,
    (start) => start + Math.floor(MAX_LOOP_SECONDS * sampleRate),
  );
  if (normal.candidates.length > 0) return { ...normal, reason: null };
  // No normal loop, perhaps because each steady stretch is shorter than one. A sound that does not
  // change may repeat faster. The audio after such a loop must equal the whole loop, so what matters
  // is that it fits in the range twice, not how much room the sound has in all.
  if (range.end - low < shortest * 2) return none('no-match', normal.bestJoin);
  const quick = await search(
    shortest,
    (start) => Math.min(start + minimum, Math.floor((start + range.end) / 2)),
    (loop) => repeatsThroughout(channels, loop),
  );
  if (quick.candidates.length > 0) return { ...quick, reason: null };
  return none('no-match', normal.bestJoin);
}
