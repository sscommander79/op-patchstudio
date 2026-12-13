import type { AppAction, AppState } from '../context/AppContext';
import { normalizeSecondRanges } from './loopEditing';

export interface CleanupOptions {
  trim: boolean;
  thresholdDb: number;
  preRollMs: number;
  fadeInMs: number;
  fadeOutMs: number;
  curve: 'linear' | 'equal-power';
  removeDc: boolean;
}
export const DEFAULT_CLEANUP_OPTIONS: CleanupOptions = {
  trim: true,
  thresholdDb: -60,
  preRollMs: 5,
  fadeInMs: 0,
  fadeOutMs: 0,
  curve: 'linear',
  removeDc: false,
};

function nonnegative(value: number) {
  if (!Number.isFinite(value) || value < 0)
    throw new Error('Lengths must be finite and nonnegative.');
}
function copy(input: AudioBuffer, start = 0, end = input.length): AudioBuffer {
  const output = new AudioBuffer({
    numberOfChannels: input.numberOfChannels,
    length: end - start,
    sampleRate: input.sampleRate,
  });
  for (let channel = 0; channel < input.numberOfChannels; channel++) {
    const data = input.getChannelData(channel);
    for (const value of data)
      if (!Number.isFinite(value)) throw new Error('Cleanup requires finite audio samples.');
    output.copyToChannel(data.subarray(start, end), channel);
  }
  return output;
}

/** Any channel at or above the threshold is signal. Entirely quiet clips retain their length. */
export function trimSilence(input: AudioBuffer, thresholdDb = -60, preRollMs = 5) {
  if (!Number.isFinite(thresholdDb) || thresholdDb > 0 || thresholdDb < -160)
    throw new Error('Threshold must be between -160 and 0 dBFS.');
  nonnegative(preRollMs);
  const threshold = Math.fround(10 ** (thresholdDb / 20));
  let first = input.length,
    last = -1;
  for (let channel = 0; channel < input.numberOfChannels; channel++) {
    const data = input.getChannelData(channel);
    for (let frame = 0; frame < data.length; frame++) {
      if (!Number.isFinite(data[frame])) throw new Error('Cleanup requires finite audio samples.');
      if (Math.abs(data[frame]) >= threshold) {
        first = Math.min(first, frame);
        last = Math.max(last, frame);
      }
    }
  }
  const startFrame =
    last < 0 ? 0 : Math.max(0, first - Math.ceil((preRollMs * input.sampleRate) / 1000));
  return { buffer: copy(input, startFrame, last < 0 ? input.length : last + 1), startFrame };
}

/** N fade frames span gain zero to one inclusively; a one-frame fade is zero. */
export function fadeAudio(
  input: AudioBuffer,
  fadeInMs: number,
  fadeOutMs: number,
  curve: CleanupOptions['curve'],
): AudioBuffer {
  nonnegative(fadeInMs);
  nonnegative(fadeOutMs);
  if (curve !== 'linear' && curve !== 'equal-power') throw new Error('Unknown fade curve.');
  const output = copy(input);
  const fadeIn = Math.min(input.length, Math.round((fadeInMs * input.sampleRate) / 1000));
  const fadeOut = Math.min(input.length, Math.round((fadeOutMs * input.sampleRate) / 1000));
  const gain = (position: number, length: number) => {
    const fraction = length <= 1 ? 0 : position / (length - 1);
    return curve === 'linear' ? fraction : Math.sin((fraction * Math.PI) / 2);
  };
  for (let channel = 0; channel < output.numberOfChannels; channel++) {
    const data = output.getChannelData(channel);
    for (let frame = 0; frame < fadeIn; frame++) data[frame] *= gain(frame, fadeIn);
    for (let frame = 0; frame < fadeOut; frame++)
      data[input.length - 1 - frame] *= gain(frame, fadeOut);
  }
  return output;
}

export function removeDcOffset(input: AudioBuffer): AudioBuffer {
  const output = copy(input);
  for (let channel = 0; channel < output.numberOfChannels; channel++) {
    const data = output.getChannelData(channel);
    const mean = data.reduce((sum, value) => sum + value, 0) / data.length;
    for (let frame = 0; frame < data.length; frame++) {
      data[frame] -= mean;
      if (!Number.isFinite(data[frame]))
        throw new Error('DC removal exceeded the finite audio range.');
    }
  }
  return output;
}

/** Build everything before dispatch, so an error cannot apply a partial batch. */
export function buildCleanupAction(
  state: AppState,
  instrument: 'drum' | 'multisample',
  indices: number[],
  options: CleanupOptions,
): AppAction {
  const samples = instrument === 'drum' ? state.drumSamples : state.multisampleFiles;
  const payload = [...new Set(indices)].map((index): AppAction => {
    const sample = samples[index];
    if (!sample?.isLoaded || !sample.audioBuffer)
      throw new Error('A selected sample is no longer loaded.');
    const original = sample.audioBuffer;
    const trimmed = options.trim
      ? trimSilence(original, options.thresholdDb, options.preRollMs)
      : { buffer: copy(original), startFrame: 0 };
    let audioBuffer = fadeAudio(trimmed.buffer, options.fadeInMs, options.fadeOutMs, options.curve);
    // Last, so asymmetric fades cannot reintroduce a channel mean after DC removal.
    if (options.removeDc) audioBuffer = removeDcOffset(audioBuffer);
    const offset = trimmed.startFrame / original.sampleRate;
    const bounds = normalizeSecondRanges(
      audioBuffer.length,
      audioBuffer.sampleRate,
      { start: sample.inPoint - offset, end: sample.outPoint - offset },
      'loopStart' in sample
        ? { start: sample.loopStart - offset, end: sample.loopEnd - offset }
        : undefined,
    );
    const updates = {
      audioBuffer,
      duration: audioBuffer.duration,
      inPoint: bounds.sample.start / audioBuffer.sampleRate,
      outPoint: bounds.sample.end / audioBuffer.sampleRate,
    };
    return instrument === 'drum'
      ? {
          type: 'UPDATE_DRUM_SAMPLE',
          payload: { index, updates: { ...updates, hasBeenEdited: true } },
        }
      : {
          type: 'UPDATE_MULTISAMPLE_FILE',
          payload: {
            index,
            updates: {
              ...updates,
              loopStart: bounds.loop.start / audioBuffer.sampleRate,
              loopEnd: bounds.loop.end / audioBuffer.sampleRate,
              ...('loopCrossfade' in sample &&
              sample.loopCrossfade &&
              trimmed.buffer.length !== original.length
                ? {
                    loopCrossfade: {
                      // Normal editable crossfades use 0..0.75, as UPDATE_ALL_MULTI_SAMPLES does.
                      fraction: Math.min(
                        0.75,
                        Math.max(
                          0,
                          (sample.loopCrossfade.fraction * original.length) / trimmed.buffer.length,
                        ),
                      ),
                    },
                  }
                : {}),
            },
          },
        };
  });
  return { type: 'BATCH_EDIT', payload };
}
