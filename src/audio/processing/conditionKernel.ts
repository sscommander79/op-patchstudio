import type { PcmAudio } from './pcm';

/** The per-sample work around the browser's renderer: everything it needs prepared or measured. */
export interface ConditionOptions {
  /** Keep only this many leading frames. */
  frames?: number;
  /** Mix stereo to mono with the amplitude-preserving mean. */
  mono: boolean;
  /** Also find the largest absolute sample of the conditioned audio. */
  measurePeak: boolean;
}
export interface ConditionResult {
  /** Absent when the source needed no change, so the caller keeps its own buffer. */
  audio?: PcmAudio;
  peak: number;
}

/** Zero non-finite samples (never clamp), then cut, then mix down, then measure. */
export function conditionPcm(input: PcmAudio, options: ConditionOptions): ConditionResult {
  let { channels } = input;
  let changed = false;
  for (const data of channels)
    for (let i = 0; i < data.length; i++)
      if (!Number.isFinite(data[i])) {
        data[i] = 0;
        changed = true;
      }
  const { frames } = options;
  if (frames !== undefined && frames < channels[0].length) {
    channels = channels.map((data) => data.slice(0, frames));
    changed = true;
  }
  if (options.mono && channels.length === 2) {
    const [left, right] = channels;
    const mixed = new Float32Array(left.length);
    for (let i = 0; i < mixed.length; i++) mixed[i] = 0.5 * left[i] + 0.5 * right[i];
    channels = [mixed];
    changed = true;
  }
  let peak = 0;
  if (options.measurePeak)
    for (const data of channels)
      for (let i = 0; i < data.length; i++) {
        const amplitude = Math.abs(data[i]);
        if (amplitude > peak) peak = amplitude;
      }
  return { audio: changed ? { sampleRate: input.sampleRate, channels } : undefined, peak };
}
