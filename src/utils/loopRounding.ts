import {
  normalizeSecondRanges,
  type FrameRange,
  type NormalizedSampleAndLoop,
} from './loopEditing';
import { measureLoopJoin } from './loopFinder';

interface RangeSeconds {
  start?: number;
  end?: number;
}

/** What calculating with seconds may add to a whole frame, far below any real distance to one. */
const ROUNDING_NOISE = 1e-6;

/** The frames on either side of a place, or the one frame that it is. */
function framesAround(place: number): number[] {
  const nearest = Math.round(place);
  return Math.abs(place - nearest) < ROUNDING_NOISE
    ? [nearest]
    : [Math.floor(place), Math.ceil(place)];
}

/**
 * The in, out and loop points of a sound in frames of the audio that is exported for it.
 *
 * After a change of the sample rate a loop point usually lies between two frames. Rounding both
 * points on their own can change the length of the loop by nearly a frame, which at a low rate is a
 * large part of a period of a high note. So of the frames on either side of each point, the pair
 * that joins best is taken, by the measure that the loop finder uses. A point therefore never moves
 * by a whole frame. The rounded pair is the first choice, or the nearest one where that is none of
 * them, and it stays where its join cannot be measured.
 */
export function exportedRanges(
  source: AudioBuffer,
  exported: AudioBuffer,
  sample: RangeSeconds,
  loop: RangeSeconds,
): NormalizedSampleAndLoop {
  const { length, sampleRate } = exported;
  const rounded = normalizeSecondRanges(length, sampleRate, sample, loop);
  if (sampleRate === source.sampleRate || loop.start === undefined || loop.end === undefined)
    return rounded;

  const start = loop.start * sampleRate,
    end = loop.end * sampleRate;
  const isRounded = (pair: FrameRange) =>
    pair.start === rounded.loop?.start && pair.end === rounded.loop.end;
  const distance = (pair: FrameRange) =>
    isRounded(pair) ? -1 : Math.abs(pair.start - start) + Math.abs(pair.end - end);
  const pairs = framesAround(start)
    .flatMap((first) => framesAround(end).map((last) => ({ start: first, end: last })))
    .filter(
      (pair) =>
        pair.start >= rounded.sample.start &&
        pair.end <= rounded.sample.end &&
        pair.end > pair.start,
    )
    .sort((left, right) => distance(left) - distance(right));
  // Points that lie outside the in and out point, or on one frame, are put right as everywhere.
  if (!pairs.length) return rounded;

  const channels = Array.from({ length: exported.numberOfChannels }, (_, channel) =>
    exported.getChannelData(channel),
  );
  let [best] = pairs;
  let bestJoin = measureLoopJoin(channels, sampleRate, best);
  if (bestJoin !== Infinity)
    for (const pair of pairs.slice(1)) {
      const join = measureLoopJoin(channels, sampleRate, pair, bestJoin);
      if (join < bestJoin) {
        best = pair;
        bestJoin = join;
      }
    }
  return { sample: rounded.sample, loop: best };
}
