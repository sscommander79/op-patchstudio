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

/**
 * The in, out and loop points of a sound in frames of the audio that is exported for it.
 *
 * After a change of the sample rate a loop point usually lies between two frames. Rounding both
 * points on their own can change the length of the loop by nearly a frame, which at a low rate is a
 * large part of a period of a high note. So of the frames on either side of each point, the pair
 * that joins best is taken, by the measure that the loop finder uses. A point therefore never moves
 * by a whole frame. The rounded points stay where the join cannot be measured.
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

  const channels = Array.from({ length: exported.numberOfChannels }, (_, channel) =>
    exported.getChannelData(channel),
  );
  const around = (seconds: number, frame: number) => {
    const other = frame + Math.sign(seconds * sampleRate - frame);
    return other === frame ? [frame] : [frame, other];
  };
  let best: FrameRange = rounded.loop;
  let bestJoin = measureLoopJoin(channels, sampleRate, best);
  for (const start of around(loop.start, rounded.loop.start)) {
    for (const end of around(loop.end, rounded.loop.end)) {
      if (start < rounded.sample.start || end > rounded.sample.end || end <= start) continue;
      const join = measureLoopJoin(channels, sampleRate, { start, end }, bestJoin);
      if (join < bestJoin) {
        best = { start, end };
        bestJoin = join;
      }
    }
  }
  return { sample: rounded.sample, loop: best };
}
