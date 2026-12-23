import type { AppAction, AppState } from '../context/AppContext';
import {
  cleanupPcm,
  fadePcm,
  removeDcPcm,
  trimPcm,
  type CleanupOptions,
} from '../audio/processing/cleanupKernel';
import { copyPcm, toAudioBuffer } from '../audio/processing/pcm';
import { normalizeSecondRanges } from './loopEditing';

export type { CleanupOptions } from '../audio/processing/cleanupKernel';

export const DEFAULT_CLEANUP_OPTIONS: CleanupOptions = {
  trim: true,
  thresholdDb: -60,
  preRollMs: 5,
  fadeInMs: 0,
  fadeOutMs: 0,
  curve: 'linear',
  removeDc: false,
};

/* AudioBuffer adapters: every one copies first, so the source stays untouched. */
export function trimSilence(input: AudioBuffer, thresholdDb = -60, preRollMs = 5) {
  const { audio, startFrame } = trimPcm(copyPcm(input), thresholdDb, preRollMs);
  return { buffer: toAudioBuffer(audio), startFrame };
}
export function fadeAudio(
  input: AudioBuffer,
  fadeInMs: number,
  fadeOutMs: number,
  curve: CleanupOptions['curve'],
): AudioBuffer {
  const audio = copyPcm(input);
  fadePcm(audio, fadeInMs, fadeOutMs, curve);
  return toAudioBuffer(audio);
}
export function removeDcOffset(input: AudioBuffer): AudioBuffer {
  const audio = copyPcm(input);
  removeDcPcm(audio);
  return toAudioBuffer(audio);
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
    const { audio, startFrame } = cleanupPcm(copyPcm(original), options);
    const audioBuffer = toAudioBuffer(audio);
    const offset = startFrame / original.sampleRate;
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
              audioBuffer.length !== original.length
                ? {
                    loopCrossfade: {
                      // Normal editable crossfades use 0..0.75, as UPDATE_ALL_MULTI_SAMPLES does.
                      fraction: Math.min(
                        0.75,
                        Math.max(
                          0,
                          (sample.loopCrossfade.fraction * original.length) / audioBuffer.length,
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
