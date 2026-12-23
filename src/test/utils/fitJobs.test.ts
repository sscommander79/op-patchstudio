import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import type { PcmJobKind } from '../../audio/processing/kernels';
import { initialState, type AppState } from '../../context/AppContext';
import { convertAudioFormat } from '../../utils/audio';
import { audioContextManager } from '../../utils/audioContext';
import { audioBufferToWav } from '../../utils/wavExport';
import { findFitPlan, measureExportAudioBytes } from '../../utils/fitToSize';
import { generateDrumPatch } from '../../utils/patchGeneration';

const seen = vi.hoisted(() => ({
  jobs: [] as { kind: string; signal?: AbortSignal }[],
  onJob: undefined as ((kind: string) => void) | undefined,
}));
vi.mock('../../audio/processing/pcmWorkerClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/processing/pcmWorkerClient')>();
  const runPcmJob: typeof actual.runPcmJob = (kind: PcmJobKind, prepare, signal) => {
    seen.jobs.push({ kind, signal });
    seen.onJob?.(kind);
    return actual.runPcmJob(kind, prepare as never, signal) as never;
  };
  return { ...actual, runPcmJob };
});

function fixture(count = 2): AppState {
  const drumSamples = Array.from({ length: count }, (_, index) => {
    const audioBuffer = new AudioBuffer({ numberOfChannels: 2, length: 2000, sampleRate: 44100 });
    for (let channel = 0; channel < 2; channel++)
      audioBuffer.getChannelData(channel).fill(0.1 * (index + 1) * (channel ? -1 : 1));
    return {
      ...initialState.drumSamples[index],
      isLoaded: true,
      audioBuffer,
      file: new File(['source'], `pad-${index}.wav`),
      name: `pad-${index}.wav`,
      outPoint: audioBuffer.duration,
      originalSampleRate: 44100,
      originalBitDepth: 16,
    };
  });
  return {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, presetName: 'Fit', normalize: true },
    drumSamples,
  };
}
beforeEach(async () => {
  seen.jobs = [];
  seen.onJob = undefined;
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () => new AudioContext(),
    createOfflineContext: (numberOfChannels, length, sampleRate) => {
      const output = new AudioBuffer({ numberOfChannels, length, sampleRate });
      return {
        destination: {},
        createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn() }),
        createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
        startRendering: async () => output,
      } as unknown as OfflineAudioContext;
    },
  });
});
afterEach(async () => {
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});

describe('export and fit jobs', () => {
  it('conversion and encoding both run as jobs and never touch the project audio', async () => {
    const state = fixture();
    const before = state.drumSamples.map(({ audioBuffer }) => [...audioBuffer!.getChannelData(1)]);
    await measureExportAudioBytes(state, 'drum');
    expect(seen.jobs.map(({ kind }) => kind).sort()).toEqual([
      'condition',
      'condition',
      'encode',
      'encode',
    ]);
    state.drumSamples.forEach(({ audioBuffer }, index) =>
      expect([...audioBuffer!.getChannelData(1)]).toEqual(before[index]),
    );
  });

  it('measures the exact bytes of an actual export', async () => {
    const state = fixture();
    const zip = await JSZip.loadAsync(
      await (await generateDrumPatch(state, 'Fit', 44100, 16, 'keep')).arrayBuffer(),
    );
    const sizes = await Promise.all(
      Object.values(zip.files)
        .filter(({ name }) => name.endsWith('.wav'))
        .map(async (entry) => (await entry.async('uint8array')).byteLength),
    );
    expect(await measureExportAudioBytes(state, 'drum')).toBe(sizes.reduce((a, b) => a + b, 0));
  });

  it('hands the fit signal to every job, so an abort reaches the worker', async () => {
    const controller = new AbortController();
    const reason = new Error('closed');
    seen.onJob = (kind) => kind === 'encode' && controller.abort(reason);
    await expect(findFitPlan(fixture(), 'drum', false, { signal: controller.signal })).rejects.toBe(
      reason,
    );
    expect(seen.jobs.length).toBeGreaterThan(2);
    expect(seen.jobs.map(({ signal }) => signal?.reason)).toEqual(seen.jobs.map(() => reason));
  });

  it('an abort in the middle rejects as an abort, not as a failed sample, and starts no more jobs', async () => {
    const controller = new AbortController();
    seen.onJob = (kind) => kind === 'encode' && controller.abort();
    await expect(
      findFitPlan(fixture(), 'drum', false, { signal: controller.signal, budget: 1 }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    const started = seen.jobs.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(seen.jobs).toHaveLength(started);
  });

  it('stops between two files of the measured archive', async () => {
    const controller = new AbortController();
    const second = vi.fn(async () => new Uint8Array(1));
    const file = (name: string, read: () => Promise<Uint8Array>) => ({
      name,
      dir: false,
      async: read,
    });
    vi.spyOn(JSZip, 'loadAsync').mockResolvedValueOnce({
      files: {
        first: file('first.wav', async () => {
          controller.abort();
          return new Uint8Array(1);
        }),
        second: file('second.wav', second),
      },
    } as unknown as JSZip);
    await expect(
      measureExportAudioBytes(fixture(), 'drum', false, controller.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(second).not.toHaveBeenCalled();
  });

  it('a single conversion or encoding can be stopped too', async () => {
    const audio = fixture().drumSamples[0].audioBuffer!;
    const signal = AbortSignal.abort();
    await expect(convertAudioFormat(audio, { signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    await expect(audioBufferToWav(audio, 16, { signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});
