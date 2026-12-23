/**
 * How automatic sampling listens for the start and end of a sound.
 *
 * Every default lives here. Levels are sample peaks relative to full scale. The figures come from
 * recordings of nine software instruments made on 2026-12-22 and 2026-12-23.
 */
export const LISTENING = {
  /**
   * Unbroken quiet that counts as "the sound has ended". Longer than one quarter-note echo at
   * 80 beats per minute, and than one cycle of any tremolo faster than 1.4 Hz.
   */
  fadeWindowSeconds: 0.75,
  /** Enough to confirm quiet when the previous take already ended in a full quiet window. */
  briefWindowSeconds: 0.25,
  /** A slow pad losing 10 dB per second goes from its -15 dBFS peak to quiet in about 5 s. */
  quietWaitSeconds: 8,
  /** Nothing louder than this counts as quiet, unless it is steady background noise. */
  quietDb: -60,
  /** A quiet instrument has to fade further: this far below its own peak... */
  belowPeakDb: 50,
  /** ...but never beyond this, which 16-bit dither would already reach. */
  lowestDb: -80,
  /** Block peaks of steady noise vary by 1 to 3 dB. This keeps them under the threshold. */
  aboveNoiseDb: 6,
  /** A note has to be this much louder than the background noise to count as heard. */
  heardAboveNoiseDb: 3,
  /** A steady level above this is a held sound, not background noise. */
  loudestNoiseDb: -40,
  /**
   * A level above `quietDb` is only accepted as background noise after it was watched this long
   * without a trend. With the next value, a sound that loses 0.45 dB per second or more is
   * told apart from noise; anything slower would take over 40 s to fade from -40 dBFS.
   */
  noiseWindowSeconds: 2.5,
  /** Largest difference between the two halves of that time. */
  noiseTrendDb: 0.5,
  /** A take whose last moments are louder than the fade threshold was cut off. */
  endCheckSeconds: 0.25,
  /** Every measured instrument needed at least 35 ms to answer, so this holds none of the note. */
  startCheckSeconds: 0.01,
  /** Default Release tail: the longest round value that lets 24 notes start at 48 kHz stereo. */
  tailSeconds: 6,
  /** Least time a take gets besides hold and tail: the lead-in, and page timers that run late. */
  takeOverheadSeconds: 2,
  /** Allowance for late page timers when the lead-in uses up the whole readiness timeout. */
  lateTimerSeconds: 0.5,
} as const;

const NOISE_SLICES = 26,
  LEAST_FLOOR_SHARE = 2 / 3;
const gain = (db: number) => 10 ** (db / 20);
const QUIET = gain(LISTENING.quietDb),
  LOWEST = gain(LISTENING.lowestDb),
  BELOW_PEAK = gain(-LISTENING.belowPeakDb),
  ABOVE_NOISE = gain(LISTENING.aboveNoiseDb),
  LOUDEST_NOISE = gain(LISTENING.loudestNoiseDb),
  STEADY_SPREAD = gain(4),
  STEADY_TREND = gain(LISTENING.noiseTrendDb),
  LEAST_AUDIBLE = 0.001,
  HEARD_ABOVE_NOISE = gain(LISTENING.heardAboveNoiseDb);

/** The level under which the input is quiet before a note, given the known background noise. */
export function quietThreshold(noise = 0) {
  return Math.max(QUIET, noise * ABOVE_NOISE);
}
/** The level under which a take has faded, given its own peak and the known background noise. */
export function fadeThreshold(peak: number, noise = 0) {
  return Math.max(LOWEST, Math.min(QUIET, peak * BELOW_PEAK), noise * ABOVE_NOISE);
}
/** Whether a take with this peak holds more than silence or the known background noise. */
export function isHeard(peak: number, noise = 0) {
  return peak >= Math.max(LEAST_AUDIBLE, noise * HEARD_ABOVE_NOISE);
}
export function couldBeNoise(level: number) {
  return level <= LOUDEST_NOISE;
}

export interface QuietRequest {
  windowSeconds: number;
  maxSeconds: number;
  /** Known background noise, 0 for none. Leave it out to let steady noise be learned. */
  noise?: number;
}
export interface QuietResult {
  /** False when the wait ran out while something was still sounding. */
  settled: boolean;
  /** Loudest sample in the quiet window. */
  noise?: number;
}
export interface FadeRequest {
  windowSeconds: number;
  maxSeconds: number;
  noise?: number;
}

/** Counts unbroken quiet frame by frame, before a note is recorded. */
export class QuietWait {
  private readonly threshold: number;
  private readonly window: number;
  private readonly limit: number;
  private readonly slice: number;
  private readonly learnNoise: boolean;
  private waited = 0;
  private quiet = 0;
  private quietPeak = 0;
  private slices: number[] = [];
  private slicePeak = 0;
  private sliceLength = 0;

  constructor(request: QuietRequest, sampleRate: number) {
    this.threshold = quietThreshold(request.noise);
    this.window = Math.max(1, Math.round(request.windowSeconds * sampleRate));
    this.limit = Math.max(this.window, Math.round(request.maxSeconds * sampleRate));
    this.slice = Math.max(
      1,
      Math.floor((LISTENING.noiseWindowSeconds * sampleRate) / NOISE_SLICES),
    );
    this.learnNoise = request.noise === undefined;
  }

  /** Missing input breaks the quiet: what was not heard cannot be called silent. */
  interrupt() {
    this.quiet = this.quietPeak = this.slicePeak = this.sliceLength = 0;
    this.slices = [];
  }

  push(peak: number): QuietResult | undefined {
    this.waited += 1;
    if (peak < this.threshold) {
      this.quiet += 1;
      this.quietPeak = Math.max(this.quietPeak, peak);
      if (this.quiet >= this.window) return { settled: true, noise: this.quietPeak };
    } else this.quiet = this.quietPeak = 0;
    if (this.learnNoise) {
      this.slicePeak = Math.max(this.slicePeak, peak);
      this.sliceLength += 1;
      if (this.sliceLength >= this.slice) {
        this.slices.push(this.slicePeak);
        if (this.slices.length > NOISE_SLICES) this.slices.shift();
        this.slicePeak = this.sliceLength = 0;
        const noise = steadyNoise(this.slices, Math.ceil(this.window / this.slice));
        if (noise !== undefined) return { settled: true, noise };
      }
    }
    return this.waited >= this.limit ? { settled: false } : undefined;
  }
}

/**
 * The loudest slice of steady background noise, or undefined when that is not what was heard.
 * Clicks may stand out from the noise, but not within the last `quietSlices`. Noise holds its
 * level; a sound that is dying away is quieter in the second half.
 */
function steadyNoise(slices: readonly number[], quietSlices: number) {
  if (slices.length < NOISE_SLICES) return undefined;
  const limit = Math.min(...slices) * STEADY_SPREAD,
    isFloor = (level: number) => level <= limit,
    half = NOISE_SLICES / 2,
    first = slices.slice(0, half).filter(isFloor),
    second = slices.slice(half).filter(isFloor),
    loudest = Math.max(...first, ...second),
    mean = (values: readonly number[]) =>
      values.reduce((total, value) => total + value, 0) / values.length;
  return couldBeNoise(loudest) &&
    first.length > 0 &&
    first.length + second.length >= NOISE_SLICES * LEAST_FLOOR_SHARE &&
    slices.slice(-quietSlices).every(isFloor) &&
    mean(first) <= mean(second) * STEADY_TREND &&
    mean(second) <= mean(first) * STEADY_TREND
    ? loudest
    : undefined;
}

/** Decides, frame by frame after note-off, when a take has faded or has used up its tail. */
export class FadeWatch {
  private readonly window: number;
  private readonly limit: number;
  private readonly noise?: number;
  private threshold: number;
  private peak: number;
  private elapsed = 0;
  private quiet = 0;

  constructor(request: FadeRequest, sampleRate: number, takePeak: number) {
    this.window = Math.max(1, Math.round(request.windowSeconds * sampleRate));
    this.limit = Math.max(1, Math.round(request.maxSeconds * sampleRate));
    this.noise = request.noise;
    this.peak = takePeak;
    this.threshold = fadeThreshold(takePeak, request.noise);
  }

  push(peak: number): 'fade' | 'tail' | undefined {
    // A short note can reach its loudest point after note-off.
    if (peak > this.peak) {
      this.peak = peak;
      this.threshold = fadeThreshold(peak, this.noise);
    }
    this.elapsed += 1;
    this.quiet = peak < this.threshold ? this.quiet + 1 : 0;
    if (this.quiet >= this.window) return 'fade';
    return this.elapsed >= this.limit ? 'tail' : undefined;
  }
}
