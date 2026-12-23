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
 * Worst join that is ever offered (0 = identical, about 1.41 = unrelated). See `measureLoopJoin`.
 * 0.15 is a mismatch about 16 dB below the sound itself.
 */
export const LOOP_JOIN_THRESHOLD = 0.15;
/** Below this a repeat is heard as a flutter or buzz, unless the sound does not change at all. */
export const MIN_LOOP_SECONDS = 0.3;
/** Shortest loop for a truly static sound that has no room for a longer one. */
export const SHORTEST_STATIC_LOOP_SECONDS = 0.05;

const SHAPE_HALF_SECONDS = 0.02;
const SEAM_HALF_SECONDS = 0.001;
/** The few frames where one side of the join meets the other. */
const LOCAL_HALF_SECONDS = 0.0001;
/** 0.15 on the join metric is then a level step of about 0.45 dB, below what is usually heard. */
const LEVEL_WEIGHT = 3;
/** Differences up to this many times the usual one are ordinary variation, even in noise. */
const USUAL_SPREAD = 3;
/**
 * Channels more than 26 dB below the loudest are judged against that level, not their own.
 * Lower catches fainter mismatches; higher forgives more noise in an otherwise empty channel.
 * At 0.05 a gross mismatch in a channel 40 dB down is still refused, while preamp noise about 45 dB
 * or more below the sound does not cost a one-sided recording its loop.
 */
const QUIET_CHANNEL_RATIO = 0.05;
/** A static sound must repeat over the whole loop this much better than the join requires. */
const STATIC_THRESHOLD = LOOP_JOIN_THRESHOLD / 3;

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
  /** Best join measured, including rejected ones; null when nothing was worth measuring. */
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
 * How badly a loop joins, 0 being perfect. For each channel, the largest of:
 * - shape: RMS difference between the 40 ms around `start` and around `end`;
 * - seam: the same over the 2 ms at the join;
 * - level: three times the relative difference in level;
 * - step and slope: jump and change of direction in the few frames at the join itself.
 *
 * The first three are relative to the channel's own level without its DC offset; slope is relative
 * to the channel's own usual slope. Step and slope count only as far as they stand out from the
 * differences elsewhere in the 40 ms: breath, hiss and bright overtones differ everywhere, a click
 * differs in one place. The worst channel counts. No crossfade is considered.
 * Infinity when the join is silent or too close to the ends to measure.
 */
export function measureLoopJoin(
  channels: readonly Float32Array[],
  sampleRate: number,
  loop: FrameRange,
): number {
  const half = Math.max(8, Math.round(SHAPE_HALF_SECONDS * sampleRate));
  const seam = Math.max(4, Math.round(SEAM_HALF_SECONDS * sampleRate));
  const local = Math.max(3, Math.round(LOCAL_HALF_SECONDS * sampleRate));
  const { start, end } = loop;
  if (start - half < 0 || channels.some((data) => end + half > data.length)) return Infinity;

  const measured = channels.map((data) => {
    let sumA = 0;
    let sumB = 0;
    let squareA = 0;
    let squareB = 0;
    let difference = 0;
    let seamDifference = 0;
    for (let offset = -half; offset < half; offset += 1) {
      const a = data[start + offset];
      const b = data[end + offset];
      const error = (a - b) * (a - b);
      sumA += a;
      sumB += b;
      squareA += a * a;
      squareB += b * b;
      difference += error;
      if (offset >= -seam && offset < seam) seamDifference += error;
    }
    const count = half * 2;
    const varianceA = Math.max(0, squareA / count - (sumA / count) ** 2);
    const varianceB = Math.max(0, squareB / count - (sumB / count) ** 2);
    const usualDifference = Math.sqrt(
      Math.max(0, difference - seamDifference) / (count - seam * 2),
    );

    // Least-squares slope over the local frames, in amplitude per frame.
    const slopeAt = (center: number) => {
      let rise = 0;
      for (let offset = 1; offset <= local; offset += 1)
        rise += offset * (data[center + offset] - data[center - offset]);
      return rise / ((local * (local + 1) * (2 * local + 1)) / 3);
    };
    let slopes = 0;
    let slopeSquares = 0;
    let slopeDifferences = 0;
    for (let offset = -half + local; offset < half - local; offset += local) {
      if (Math.abs(offset) < seam) continue;
      const a = slopeAt(start + offset);
      const b = slopeAt(end + offset);
      slopeSquares += (a * a + b * b) / 2;
      slopeDifferences += (a - b) * (a - b);
      slopes += 1;
    }
    let step = 0;
    for (let offset = -local; offset <= local; offset += 1)
      step += (data[start + offset] - data[end + offset]) ** 2;
    return {
      levelA: Math.sqrt(varianceA),
      levelB: Math.sqrt(varianceB),
      level: Math.sqrt((varianceA + varianceB) / 2),
      shape: Math.sqrt(difference / count),
      seam: Math.sqrt(seamDifference / (seam * 2)),
      step: Math.sqrt(step / (local * 2 + 1)) - USUAL_SPREAD * usualDifference,
      usualSlope: Math.sqrt(slopeSquares / slopes),
      slope:
        Math.abs(slopeAt(start) - slopeAt(end)) -
        USUAL_SPREAD * Math.sqrt(slopeDifferences / slopes),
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
    worst = Math.max(
      worst,
      channel.shape / reference,
      channel.seam / reference,
      levelStep * LEVEL_WEIGHT,
      channel.step / reference,
      // A quiet channel counts for less here too, by the same factor as its level.
      channel.usualSlope > 0
        ? ((channel.slope / channel.usualSlope) * channel.level) / reference
        : 0,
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

/** Mismatch over whole loops, for sounds too short for a normal loop. Worst channel. */
function bodyMismatch(channels: readonly Float32Array[], loop: FrameRange): number {
  const length = loop.end - loop.start;
  let loudest = 0;
  const parts = channels.map((data) => {
    let sum = 0;
    let square = 0;
    let difference = 0;
    for (let index = 0; index < length; index += 1) {
      const a = data[loop.start + index];
      const error = a - data[loop.end + index];
      sum += a;
      square += a * a;
      difference += error * error;
    }
    const level = Math.sqrt(Math.max(0, square / length - (sum / length) ** 2));
    loudest = Math.max(loudest, level);
    return { level, difference: Math.sqrt(difference / length) };
  });
  return Math.max(
    ...parts.map(
      ({ level, difference }) => difference / Math.max(level, loudest * QUIET_CHANNEL_RATIO),
    ),
  );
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
  if (room >= minimum * 2) return none('no-match', normal.bestJoin);
  // Too little room for a normal loop: only a sound that does not change may repeat faster.
  // The audio after the loop must equal the whole loop, so it has to fit in the range twice.
  const quick = await search(
    shortest,
    (start) => Math.floor((start + range.end) / 2),
    (loop) => bodyMismatch(channels, loop) <= STATIC_THRESHOLD,
  );
  if (quick.candidates.length > 0) return { ...quick, reason: null };
  return none('no-match', normal.bestJoin ?? quick.bestJoin);
}
