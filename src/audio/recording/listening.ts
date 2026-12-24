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
  /**
   * A note counts as heard this far above what was already there. It has to stay above
   * `aboveNoiseDb`: then a take that counts as heard is never at a level that counts as faded.
   * The 2 dB between them cover how much the peaks of a soft note in noise vary.
   */
  heardAboveDb: 8,
  /**
   * A note that is no louder than this above the loudest of the background is nothing but that
   * background: its peaks vary by 1 to 3 dB.
   */
  backgroundDb: 3,
  /** A steady level above this is a held sound, not background noise. */
  loudestNoiseDb: -40,
  /**
   * Background noise is only learned from this much listening without a trend, always judged over
   * the whole time. With the next value a sound that loses more than 0.4 dB per second is told
   * apart from noise; telling slower ones apart would take longer than anyone wants to wait.
   */
  noiseWindowSeconds: 2.5,
  /** Largest change over that time. */
  noiseTrendDb: 1,
  /** A take whose last moments are louder than the fade threshold was cut off. */
  endCheckSeconds: 0.25,
  /** With a very short tail, these last moments still say whether it was cut. */
  shortestEndCheckSeconds: 0.01,
  /** Default Release tail: the longest round value that lets 24 notes start at 48 kHz stereo. */
  tailSeconds: 6,
  /**
   * What a freshly opened input delivers first is not listened to. Opened 65 times on 2026-12-23
   * over a virtual device, Chrome began with up to 19 ms of zeros, and gaps of a few milliseconds
   * followed for up to 0.46 s. With the shortest listening after it, no note starts within 0.75 s
   * of the first audio.
   */
  inputStartSeconds: 0.5,
  /**
   * The same where an echo may still follow, because the last take did not end in a full window of
   * quiet, and before the first note. Zeros up to this long are then never taken for quiet.
   */
  carefulInputStartSeconds: 0.75,
  /**
   * The recorder reports its first recorded frame within milliseconds. No note is played before
   * that, and after this long the run gives up.
   */
  startConfirmSeconds: 1,
  /**
   * The recorder marks where a note begins and answers, and only then the note is played. After a
   * slower answer than this it is marked again: what is heard in between counts as the note.
   */
  noteMarkSeconds: 0.05,
  /**
   * The audio clock may fall this far behind the wall clock during a take. More means that a part
   * of the sound is missing. Normal jitter was 12 ms at most, also on an overloaded computer.
   */
  clockGapSeconds: 0.05,
  /**
   * After an interruption the listening before a note begins again. All of that together may take
   * this much longer than an undisturbed wait: one more look at the noise and one at the quiet.
   */
  listenAgainSeconds: 3.25,
  /** Time a take gets besides hold and tail: that report, and page timers that run late. */
  takeOverheadSeconds: 2,
} as const;

const NOISE_SLICES = 26,
  RECENT_SLICES = 50,
  /** The first and the last third of the noise window both have to show the noise. */
  END_SLICES = 9,
  LEAST_END_SLICES = 5,
  LEAST_FLOOR_SHARE = 2 / 3;
const gain = (db: number) => 10 ** (db / 20);
const QUIET = gain(LISTENING.quietDb),
  LOWEST = gain(LISTENING.lowestDb),
  BELOW_PEAK = gain(-LISTENING.belowPeakDb),
  ABOVE_NOISE = gain(LISTENING.aboveNoiseDb),
  HEARD_ABOVE = gain(LISTENING.heardAboveDb),
  BACKGROUND = gain(LISTENING.backgroundDb),
  LOUDEST_NOISE = gain(LISTENING.loudestNoiseDb),
  STEADY_SPREAD = gain(4),
  /** Noise below this moves no threshold, so there is no need to measure it. */
  NEGLIGIBLE_NOISE = LOWEST / HEARD_ABOVE;

/*
 * One order holds for every level and noise: fadeThreshold <= quietThreshold <= heardThreshold.
 * Listening and the diagnostics of a finished take both use these three and nothing else.
 */
/** The level under which a take has faded, given its own peak and the known background noise. */
export function fadeThreshold(peak: number, noise = 0) {
  return Math.max(LOWEST, Math.min(QUIET, peak * BELOW_PEAK), noise * ABOVE_NOISE);
}
/** The level under which the input is quiet before a note, given the known background noise. */
export function quietThreshold(noise = 0) {
  return Math.max(QUIET, noise * ABOVE_NOISE);
}
/** The level a note has to reach, given the loudest of what was there without it. */
export function heardThreshold(before = 0) {
  return Math.max(QUIET, before * HEARD_ABOVE);
}
/**
 * Whether a note shows nothing but the known background, on every channel and by each measurement
 * of it. Between this and `heardThreshold` it is not sure that a note was heard, so it needs a
 * listener, and so does a channel whose background is not known.
 */
export function isOnlyBackground(
  peaks: readonly number[],
  ...backgrounds: (readonly number[] | undefined)[]
) {
  return peaks.every((peak, channel) =>
    backgrounds.every((levels) => levels && peak <= levels[channel] * BACKGROUND),
  );
}
/** What was there before a note, for each channel that it is known of. */
export function levelsBefore({ level, levels }: QuietResult) {
  return levels ?? (level === undefined ? undefined : [level]);
}

export interface QuietRequest {
  windowSeconds: number;
  maxSeconds: number;
  /** How much of a freshly opened input is not listened to: `inputStartSeconds` when left out. */
  inputStartSeconds?: number;
  /** Known background noise, 0 for none. Leave it out to have it measured. */
  noise?: number;
}
export interface QuietResult {
  /** False when the wait ran out while something was still sounding. */
  settled: boolean;
  /** The background noise, when it was asked for and there was enough evidence to tell. */
  noise?: number;
  /**
   * The loudest sample of the final window: the quiet one when it settled, else the last 2.5 s.
   * Not background noise: it says what this one note has to rise above.
   */
  level?: number;
  /** The same for each channel, when it settled. Left out for a single one, which `level` is about. */
  levels?: number[];
}
export interface FadeRequest {
  windowSeconds: number;
  maxSeconds: number;
  noise?: number;
}

/**
 * Listens before a note is recorded. With known background noise it waits for unbroken quiet.
 * Without, it also measures the noise, and goes on until that is known or the time is up.
 */
export class QuietWait {
  private readonly threshold: number;
  private readonly window: number;
  private readonly limit: number;
  /** The limit for everything that was delivered, also before interruptions and right after them. */
  private readonly patience: number;
  private readonly slice: number;
  private readonly measuring: boolean;
  private waited = 0;
  private delivered = 0;
  private quiet = new Run();
  private negligible = new Run();
  private slices: number[] = [];
  private slicePeak = 0;
  private sliceLength = 0;

  constructor(request: QuietRequest, sampleRate: number) {
    this.threshold = quietThreshold(request.noise);
    this.window = Math.max(1, Math.round(request.windowSeconds * sampleRate));
    this.limit = Math.max(this.window, Math.round(request.maxSeconds * sampleRate));
    this.patience = this.limit + Math.round(LISTENING.listenAgainSeconds * sampleRate);
    this.slice = Math.max(
      1,
      Math.floor((LISTENING.noiseWindowSeconds * sampleRate) / NOISE_SLICES),
    );
    this.measuring = request.noise === undefined;
  }

  /**
   * Missing input breaks the quiet: what was not heard cannot be called silent. The listening then
   * begins again with its full time, or a short one could never find quiet any more.
   */
  interrupt() {
    this.waited = 0;
    this.quiet = new Run();
    this.negligible = new Run();
    this.slicePeak = this.sliceLength = 0;
    this.slices = [];
  }

  /** A frame that is not listened to, because the input has only just come back. */
  skip(): QuietResult | undefined {
    this.delivered += 1;
    return this.delivered < this.patience ? undefined : this.verdict();
  }

  push(peak: number): QuietResult | undefined {
    this.waited += 1;
    this.delivered += 1;
    this.quiet.push(peak, this.threshold);
    this.negligible.push(peak, NEGLIGIBLE_NOISE);
    if (this.measuring) {
      if (this.negligible.length >= this.window)
        return { settled: true, noise: 0, level: this.negligible.peak };
    } else if (this.quiet.length >= this.window) return { settled: true, level: this.quiet.peak };
    this.slicePeak = Math.max(this.slicePeak, peak);
    this.sliceLength += 1;
    if (this.sliceLength >= this.slice) {
      this.slices.push(this.slicePeak);
      if (this.slices.length > NOISE_SLICES) this.slices.shift();
      this.slicePeak = this.sliceLength = 0;
      const noise = this.measuring ? steadyNoise(this.slices, this.windowSlices) : undefined;
      if (noise !== undefined)
        return { settled: true, noise, level: this.loudest(this.windowSlices) };
    }
    if (this.waited < this.limit && this.delivered < this.patience) return undefined;
    return this.verdict();
  }

  /** What there is to say when the time is up. */
  private verdict(): QuietResult {
    return this.quiet.length >= this.window
      ? { settled: true, level: Math.min(this.quiet.peak, this.loudest(this.windowSlices)) }
      : { settled: false, level: this.loudest(NOISE_SLICES) };
  }

  private get windowSlices() {
    return Math.ceil(this.window / this.slice);
  }
  private loudest(slices: number) {
    return Math.max(this.slicePeak, ...this.slices.slice(-slices));
  }
}

/** The loudest sample of each channel in the last frames that were pushed, up to `window` of them. */
export class RecentPeaks {
  private readonly slice: number;
  private readonly slices: number[][] = [];
  private length = 0;

  constructor(windowSeconds: number, sampleRate: number) {
    this.slice = Math.max(1, Math.floor((windowSeconds * sampleRate) / RECENT_SLICES));
  }
  push(channels: readonly Float32Array[], offset: number) {
    if (this.length % this.slice === 0) {
      this.slices.push(channels.map(() => 0));
      if (this.slices.length > RECENT_SLICES) this.slices.shift();
    }
    this.length += 1;
    const latest = this.slices[this.slices.length - 1];
    for (let channel = 0; channel < channels.length; channel += 1)
      latest[channel] = Math.max(latest[channel], Math.abs(channels[channel][offset]));
  }
  levels() {
    return this.slices[0].map((_, channel) =>
      Math.max(...this.slices.map((slice) => slice[channel])),
    );
  }
}

/** Unbroken frames below a limit, and the loudest of them. */
class Run {
  length = 0;
  peak = 0;
  push(peak: number, limit: number) {
    if (peak < limit) {
      this.length += 1;
      this.peak = Math.max(this.peak, peak);
    } else this.length = this.peak = 0;
  }
}

/**
 * The loudest slice of steady background noise, or undefined when that cannot be told.
 *
 * Clicks may stand out from the noise, but not within the last `quietSlices`. Leaving them out
 * leaves less to go by; it does not shorten the time over which the level has to hold. So both
 * ends of the window have to show the noise, and the trend is that of the whole window.
 */
function steadyNoise(slices: readonly number[], quietSlices: number) {
  if (slices.length < NOISE_SLICES) return undefined;
  const limit = Math.min(...slices) * STEADY_SPREAD,
    isFloor = (level: number) => level <= limit,
    count = (part: readonly number[]) => part.filter(isFloor).length,
    loudest = Math.max(...slices.filter(isFloor));
  return loudest <= LOUDEST_NOISE &&
    count(slices) >= NOISE_SLICES * LEAST_FLOOR_SHARE &&
    count(slices.slice(0, END_SLICES)) >= LEAST_END_SLICES &&
    count(slices.slice(-END_SLICES)) >= LEAST_END_SLICES &&
    slices.slice(-quietSlices).every(isFloor) &&
    Math.abs(windowTrendDb(slices, isFloor)) <= LISTENING.noiseTrendDb
    ? loudest
    : undefined;
}

/** Change in dB over the whole window, from the straight line that fits the chosen slices best. */
function windowTrendDb(slices: readonly number[], chosen: (level: number) => boolean) {
  const points = slices.flatMap((level, index) =>
      chosen(level) ? [{ index, db: 20 * Math.log10(level) }] : [],
    ),
    mean = (values: readonly number[]) =>
      values.reduce((total, value) => total + value, 0) / values.length,
    middle = mean(points.map(({ index }) => index)),
    average = mean(points.map(({ db }) => db));
  let covariance = 0,
    variance = 0;
  for (const { index, db } of points) {
    covariance += (index - middle) * (db - average);
    variance += (index - middle) ** 2;
  }
  return (covariance / variance) * slices.length;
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
