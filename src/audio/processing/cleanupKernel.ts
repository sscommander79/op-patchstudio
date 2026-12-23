import type { PcmAudio } from './pcm';

export interface CleanupOptions {
  trim: boolean;
  thresholdDb: number;
  preRollMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  curve: 'linear' | 'equal-power';
  removeDc: boolean;
}
export interface CleanupResult {
  audio: PcmAudio;
  /** First kept frame of the source, for moving its markers. */
  startFrame: number;
}

function nonnegative(value: number) {
  if (!Number.isFinite(value) || value < 0)
    throw new Error('Lengths must be finite and nonnegative.');
}
function requireFinite({ channels }: PcmAudio) {
  for (const data of channels)
    for (const value of data)
      if (!Number.isFinite(value)) throw new Error('Cleanup requires finite audio samples.');
}

/** Any channel at or above the threshold is signal. Entirely quiet clips retain their length. */
export function trimPcm(input: PcmAudio, thresholdDb: number, preRollMs: number): CleanupResult {
  if (!Number.isFinite(thresholdDb) || thresholdDb > 0 || thresholdDb < -160)
    throw new Error('Threshold must be between -160 and 0 dBFS.');
  nonnegative(preRollMs);
  requireFinite(input);
  const { channels, sampleRate } = input;
  const length = channels[0].length;
  const threshold = Math.fround(10 ** (thresholdDb / 20));
  let first = length,
    last = -1;
  for (const data of channels)
    for (let frame = 0; frame < length; frame++)
      if (Math.abs(data[frame]) >= threshold) {
        if (frame < first) first = frame;
        if (frame > last) last = frame;
      }
  const startFrame = last < 0 ? 0 : Math.max(0, first - Math.ceil((preRollMs * sampleRate) / 1000));
  const end = last < 0 ? length : last + 1;
  return {
    audio:
      startFrame === 0 && end === length
        ? input
        : { sampleRate, channels: channels.map((data) => data.slice(startFrame, end)) },
    startFrame,
  };
}

/** N fade frames span gain zero to one inclusively; a one-frame fade is zero. Works in place. */
export function fadePcm(
  audio: PcmAudio,
  fadeInMs: number,
  fadeOutMs: number,
  curve: CleanupOptions['curve'],
): void {
  nonnegative(fadeInMs);
  nonnegative(fadeOutMs);
  if (curve !== 'linear' && curve !== 'equal-power') throw new Error('Unknown fade curve.');
  requireFinite(audio);
  const { channels, sampleRate } = audio;
  const length = channels[0].length;
  const fadeIn = Math.min(length, Math.round((fadeInMs * sampleRate) / 1000));
  const fadeOut = Math.min(length, Math.round((fadeOutMs * sampleRate) / 1000));
  const gain = (position: number, frames: number) => {
    const fraction = frames <= 1 ? 0 : position / (frames - 1);
    return curve === 'linear' ? fraction : Math.sin((fraction * Math.PI) / 2);
  };
  for (const data of channels) {
    for (let frame = 0; frame < fadeIn; frame++) data[frame] *= gain(frame, fadeIn);
    for (let frame = 0; frame < fadeOut; frame++) data[length - 1 - frame] *= gain(frame, fadeOut);
  }
}

/** Works in place. */
export function removeDcPcm(audio: PcmAudio): void {
  requireFinite(audio);
  for (const data of audio.channels) {
    let sum = 0;
    for (let frame = 0; frame < data.length; frame++) sum += data[frame];
    const mean = sum / data.length;
    for (let frame = 0; frame < data.length; frame++) {
      data[frame] -= mean;
      if (!Number.isFinite(data[frame]))
        throw new Error('DC removal exceeded the finite audio range.');
    }
  }
}

export function cleanupPcm(input: PcmAudio, options: CleanupOptions): CleanupResult {
  const result = options.trim
    ? trimPcm(input, options.thresholdDb, options.preRollMs)
    : { audio: input, startFrame: 0 };
  fadePcm(result.audio, options.fadeInMs, options.fadeOutMs, options.curve);
  // Last, so asymmetric fades cannot reintroduce a channel mean after DC removal.
  if (options.removeDc) removeDcPcm(result.audio);
  return result;
}
