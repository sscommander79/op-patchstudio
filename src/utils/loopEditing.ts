export interface FrameRange {
  start: number;
  end: number;
}

export interface NormalizedSampleAndLoop {
  sample: FrameRange;
  loop: FrameRange;
}

const finite = (value: number | undefined, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.max(minimum, Math.min(value, maximum));

export function framesToSeconds(frame: number, sampleRate: number): number {
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  return frame / sampleRate;
}

export function secondsToFrames(
  seconds: number | undefined,
  sampleRate: number,
  frameCount: number,
): number {
  const safeFrameCount = Math.max(0, Math.floor(finite(frameCount, 0)));
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) return 0;
  return clamp(Math.round(finite(seconds, 0) * sampleRate), 0, safeFrameCount);
}

export function normalizeFrameRange(
  frameCount: number,
  range: Partial<FrameRange> | undefined,
): FrameRange {
  if (!Number.isInteger(frameCount) || frameCount < 1) {
    throw new RangeError('Frame count must be a positive integer');
  }
  const safeFrameCount = frameCount;
  const start = clamp(Math.round(finite(range?.start, 0)), 0, safeFrameCount - 1);
  const end = clamp(Math.round(finite(range?.end, safeFrameCount)), start + 1, safeFrameCount);
  return { start, end };
}

export function normalizeSampleAndLoop(
  frameCount: number,
  sampleRange: Partial<FrameRange> | undefined,
  loopRange: Partial<FrameRange> | undefined,
): NormalizedSampleAndLoop {
  const sample = normalizeFrameRange(frameCount, sampleRange);
  const requestedStart = Math.round(finite(loopRange?.start, sample.start));
  const requestedEnd = Math.round(finite(loopRange?.end, sample.end));

  if (requestedEnd <= sample.start) {
    return { sample, loop: { start: sample.start, end: sample.start + 1 } };
  }
  if (requestedStart >= sample.end) {
    return { sample, loop: { start: sample.end - 1, end: sample.end } };
  }

  const loopStart = clamp(requestedStart, sample.start, sample.end - 1);
  const loopEnd = clamp(requestedEnd, loopStart + 1, sample.end);
  return { sample, loop: { start: loopStart, end: loopEnd } };
}

export function normalizeSecondRanges(
  frameCount: number,
  sampleRate: number,
  sample: { start?: number; end?: number },
  loop?: { start?: number; end?: number },
): NormalizedSampleAndLoop {
  return normalizeSampleAndLoop(
    frameCount,
    {
      start: secondsToFrames(sample.start, sampleRate, frameCount),
      end: secondsToFrames(
        sample.end ?? framesToSeconds(frameCount, sampleRate),
        sampleRate,
        frameCount,
      ),
    },
    loop
      ? {
          start: secondsToFrames(loop.start, sampleRate, frameCount),
          end: secondsToFrames(
            loop.end ?? framesToSeconds(frameCount, sampleRate),
            sampleRate,
            frameCount,
          ),
        }
      : undefined,
  );
}

/** The frames between the in and out point of a drum sound, as the export writes them. */
export function trimmedFrames(
  audioBuffer: Pick<AudioBuffer, 'length' | 'sampleRate'>,
  { inPoint, outPoint }: { inPoint?: number; outPoint?: number },
): { inFrame: number; outFrame: number } {
  const { sample } = normalizeSecondRanges(audioBuffer.length, audioBuffer.sampleRate, {
    start: inPoint,
    end: outPoint,
  });
  return { inFrame: sample.start, outFrame: sample.end };
}

/**
 * Length of the preview's crossfade. It only uses real audio between the in and out point, so it is
 * at most as long as what leads into the loop, and at most half the loop.
 * Half, so that the fade in never meets the way out; the editor says when it is less than the setting.
 */
export function loopFadeFrames(
  { sample, loop }: NormalizedSampleAndLoop,
  requestedFrames: number,
  reverse: boolean,
): number {
  const leadIn = reverse ? sample.end - loop.end : loop.start - sample.start;
  const longest = Math.min(leadIn, Math.floor((loop.end - loop.start) / 2));
  return clamp(Math.round(finite(requestedFrames, 0)), 0, longest);
}

/**
 * Make a browser-preview copy with a crossfade at the loop's join: before the jump back, the sound
 * turns into the audio that leads into the loop. A loop that already matches stays as it is.
 * This is only an approximation of the OP-XY, which receives loop.crossfade as metadata; the
 * exported audio remains untouched.
 */
export function crossfadeLoopChannels(
  channels: readonly Float32Array[],
  bounds: NormalizedSampleAndLoop,
  requestedFrames: number,
  reverse = false,
): Float32Array[] {
  const { sample, loop } = bounds;
  const fade = loopFadeFrames(bounds, requestedFrames, reverse);
  // A released note may leave the loop and play on, so the way back to its own sound is faded too.
  const wayOut = Math.min(fade, reverse ? loop.start - sample.start : sample.end - loop.end);
  // In playing order: the first frame after the loop, and the first frame of the loop.
  const exit = reverse ? loop.start - 1 : loop.end;
  const entry = reverse ? loop.end - 1 : loop.start;
  const direction = reverse ? -1 : 1;
  return channels.map((source) => {
    const output = new Float32Array(source);
    for (let offset = -fade; offset < wayOut; offset += 1) {
      const weight =
        offset < 0 ? (fade + 1 + offset) / (fade + 1) : (wayOut - offset) / (wayOut + 1);
      const frame = exit + direction * offset;
      output[frame] += (source[entry + direction * offset] - source[frame]) * weight;
    }
    return output;
  });
}

/** Where to start playing so that the join is heard within `leadSeconds`, even in a long loop. */
export function loopAuditionStart(
  loop: FrameRange,
  sampleRate: number,
  reverse: boolean,
  leadSeconds = 2,
): number {
  const lead = Math.round(leadSeconds * sampleRate);
  return reverse ? Math.min(loop.end, loop.start + lead) : Math.max(loop.start, loop.end - lead);
}

export interface PreviewClock {
  startedAt: number;
  startFrame: number;
  sample: FrameRange;
  loop: FrameRange;
  loopEnabled: boolean;
  sampleRate: number;
  playbackRate: number;
  reverse: boolean;
}

export function previewFrameAtTime(clock: PreviewClock, currentTime: number): number {
  const elapsedFrames =
    Math.max(0, currentTime - clock.startedAt) *
    clock.sampleRate *
    Math.abs(clock.playbackRate || 1);
  const direction = clock.reverse ? -1 : 1;
  const raw = clock.startFrame + direction * elapsedFrames;
  if (!clock.loopEnabled) return clamp(Math.round(raw), clock.sample.start, clock.sample.end);

  const loopLength = clock.loop.end - clock.loop.start;
  if (loopLength <= 0) return clamp(Math.round(raw), clock.sample.start, clock.sample.end);
  if (!clock.reverse) {
    if (raw < clock.loop.start) return clamp(Math.round(raw), clock.sample.start, clock.sample.end);
    return Math.round(clock.loop.start + ((raw - clock.loop.start) % loopLength));
  }
  if (raw > clock.loop.end) return clamp(Math.round(raw), clock.sample.start, clock.sample.end);
  const travelled = clock.loop.end - raw;
  if (travelled <= loopLength) return Math.round(raw);
  return Math.round(clock.loop.end - (travelled % loopLength));
}
