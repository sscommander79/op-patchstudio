import type { AppAction, AppState, DrumSample, MultisampleFile } from '../context/AppContext';
import {
  cleanupPcm,
  fadePcm,
  removeDcPcm,
  trimPcm,
  type CleanupOptions,
  type CleanupResult,
} from '../audio/processing/cleanupKernel';
import { copyPcm, toAudioBuffer } from '../audio/processing/pcm';
import { runPcmJob } from '../audio/processing/pcmWorkerClient';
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

type Instrument = 'drum' | 'multisample';
type Sample = DrumSample | MultisampleFile;
/** The finished audio for every chosen sample, tied to the exact samples it was made from. */
export type CleanupCommit = Extract<AppAction, { type: 'COMMIT_GUARDED_EDIT' }>;

export const samplesOf = (state: AppState, instrument: Instrument): readonly Sample[] =>
  instrument === 'drum' ? state.drumSamples : state.multisampleFiles;

function loadedAudio(sample: Sample | undefined): AudioBuffer {
  if (!sample?.isLoaded || !sample.audioBuffer)
    throw new Error('A selected sample is no longer loaded.');
  return sample.audioBuffer;
}

function cleanupEdit(
  instrument: Instrument,
  index: number,
  sample: Sample,
  { audio, startFrame }: CleanupResult,
): AppAction {
  const original = loadedAudio(sample);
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
}

/** The same edits computed at once on this thread, as one ordinary batch. */
export function buildCleanupAction(
  state: AppState,
  instrument: Instrument,
  indices: number[],
  options: CleanupOptions,
): AppAction {
  const samples = samplesOf(state, instrument);
  const payload = [...new Set(indices)].map((index) => {
    const input = copyPcm(loadedAudio(samples[index]));
    return cleanupEdit(instrument, index, samples[index], cleanupPcm(input, options));
  });
  return { type: 'BATCH_EDIT', payload };
}

/**
 * Clean every chosen sample in the background. Nothing changes until the returned commit is
 * dispatched, and the reducer refuses it if the samples are no longer the ones read here.
 */
export async function prepareCleanup(
  state: AppState,
  instrument: Instrument,
  indices: number[],
  options: CleanupOptions,
  { signal, onProgress }: { signal?: AbortSignal; onProgress?: (done: number) => void } = {},
): Promise<CleanupCommit> {
  const samples = samplesOf(state, instrument);
  const edits: AppAction[] = [];
  for (const index of new Set(indices)) {
    const sample = samples[index];
    const source = loadedAudio(sample);
    const result = await runPcmJob('cleanup', () => ({ audio: copyPcm(source), options }), signal);
    edits.push(cleanupEdit(instrument, index, sample, result));
    onProgress?.(edits.length);
  }
  return {
    type: 'COMMIT_GUARDED_EDIT',
    payload: {
      operationId: crypto.randomUUID(),
      expected:
        instrument === 'drum'
          ? { drumSamples: state.drumSamples }
          : { multisampleFiles: state.multisampleFiles },
      edits,
    },
  };
}
