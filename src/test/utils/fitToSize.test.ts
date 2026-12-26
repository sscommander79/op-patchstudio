import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import {
  AppContextProvider,
  appReducer,
  initialState,
  useAppContext,
  type AppState,
} from '../../context/AppContext';
import { usePatchGeneration } from '../../hooks/usePatchGeneration';
import * as requests from '../../utils/deviceExportRequest';
import * as generator from '../../utils/patchGeneration';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { audioContextManager } from '../../utils/audioContext';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { buildCleanupAction, DEFAULT_CLEANUP_OPTIONS } from '../../utils/audioCleanup';
import {
  findFitPlan,
  fitAction,
  fitCandidates,
  measureExportAudioBytes,
} from '../../utils/fitToSize';

function fixture(frames = 4410, sourceRate = 44100): AppState {
  const audioBuffer = new AudioBuffer({
    numberOfChannels: 2,
    length: frames,
    sampleRate: sourceRate,
  });
  for (let channel = 0; channel < 2; channel++)
    audioBuffer.copyToChannel(
      Float32Array.from(
        { length: frames },
        (_, frame) => 0.2 * Math.sin(frame / (channel ? 13 : 17)),
      ),
      channel,
    );
  const sample = {
    ...initialState.drumSamples[0],
    isLoaded: true,
    audioBuffer,
    file: new File(['source'], 'source.wav'),
    name: 'source.wav',
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalSampleRate: sourceRate,
    originalBitDepth: 24,
    originalChannels: 2,
  };
  return {
    ...initialState,
    drumSettings: {
      ...initialState.drumSettings,
      presetName: 'Fit kit',
      normalize: false,
      bitDepth: 24,
    },
    multisampleSettings: {
      ...initialState.multisampleSettings,
      presetName: 'Fit instrument',
      normalize: false,
      bitDepth: 24,
    },
    drumSamples: [sample],
    multisampleFiles: [{ ...sample, rootNote: 60, loopStart: 0, loopEnd: audioBuffer.duration }],
  };
}

// Only the browser renderer boundary is substituted. The conversion graph, encoders,
// generator, ZIP and byte measurement are real. Browser e2e uses the real renderer.
beforeEach(async () => {
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () => new AudioContext(),
    createOfflineContext: (channels, length, rate) => {
      const output = new AudioBuffer({ numberOfChannels: channels, length, sampleRate: rate });
      const source = { buffer: null as AudioBuffer | null, connect: vi.fn(), start: vi.fn() };
      return {
        destination: {},
        createBufferSource: () => source,
        createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
        startRendering: async () => {
          for (let channel = 0; channel < channels; channel++) {
            const input = source.buffer!.getChannelData(
              Math.min(channel, source.buffer!.numberOfChannels - 1),
            );
            const data = output.getChannelData(channel);
            for (let i = 0; i < length; i++)
              data[i] =
                input[
                  Math.min(input.length - 1, Math.floor((i * source.buffer!.sampleRate) / rate))
                ];
          }
          return output;
        },
      } as unknown as OfflineAudioContext;
    },
  });
});
afterEach(async () => {
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('measured global fit to size', () => {
  it('visits current, lower rates, mono, then lower depths in a fixed order, never 12-bit', () => {
    expect(fitCandidates(fixture(), 'drum')).toEqual([
      { sampleRate: 44100, channels: 2, bitDepth: 24 },
      { sampleRate: 22050, channels: 2, bitDepth: 24 },
      { sampleRate: 11025, channels: 2, bitDepth: 24 },
      { sampleRate: 11025, channels: 1, bitDepth: 24 },
      { sampleRate: 11025, channels: 1, bitDepth: 16 },
      { sampleRate: 11025, channels: 1, bitDepth: 8 },
    ]);
    const state = fixture();
    state.drumSettings = { ...state.drumSettings, sampleRate: 22050, bitDepth: 8, channels: 1 };
    expect(fitCandidates(state, 'drum')).toEqual([
      { sampleRate: 22050, channels: 1, bitDepth: 8 },
      { sampleRate: 11025, channels: 1, bitDepth: 8 },
    ]);
    state.drumSettings.sampleRate = 0;
    state.drumSamples[0] = { ...state.drumSamples[0], resampled: true, originalSampleRate: 48000 };
    expect(fitCandidates(state, 'drum').every((candidate) => candidate.sampleRate > 0)).toBe(true);
  });

  it.each(['drum', 'multisample'] as const)(
    '%s measurement counts complete encoded WAV/AIFF entries, excluding JSON and ZIP overhead',
    async (instrument) => {
      for (const format of ['wav', 'aiff'] as const) {
        const state = fixture();
        if (instrument === 'drum')
          state.drumSettings = { ...state.drumSettings, audioFormat: format };
        else state.multisampleSettings = { ...state.multisampleSettings, audioFormat: format };
        const blob =
          instrument === 'drum'
            ? await generateDrumPatch(state, 'Fit kit', 44100, 24, 'keep', format)
            : await generateMultisamplePatch(state, 'Fit instrument', 44100, 24, 'keep', 0, format);
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        let expected = 0;
        for (const entry of Object.values(zip.files))
          if (entry.name !== 'patch.json') expected += (await entry.async('uint8array')).byteLength;
        expect(await measureExportAudioBytes(state, instrument)).toBe(expected);
        expect(expected).toBeGreaterThan(4410 * 2 * 3 + 44); // Metadata is counted too.
        expect(expected).toBeLessThan(blob.size);
      }
    },
  );

  it.each(['drum', 'multisample'] as const)(
    '%s returns the same first-fit plan and applies/undoes all settings in one step',
    async (instrument) => {
      const state = fixture();
      const key = instrument === 'drum' ? 'drumSettings' : 'multisampleSettings';
      const candidate = { ...state, [key]: { ...state[key], sampleRate: 22050 } };
      const budget = await measureExportAudioBytes(candidate, instrument);
      const first = await findFitPlan(state, instrument, false, { budget });
      const second = await findFitPlan(state, instrument, false, { budget });
      expect(first).toEqual(second);
      expect(first.status).toBe('fits');
      if (first.status !== 'fits') throw new Error('Expected fit');
      expect(first.plan.sampleRate).toBe(22050);
      expect(first.bytes).toBe(budget);
      let history = reduceHistory(createHistory(state), fitAction(state, first)!, appReducer);
      expect(history.past).toHaveLength(1);
      expect(await measureExportAudioBytes(history.present, instrument)).toBeLessThanOrEqual(
        budget,
      );
      history = reduceHistory(history, { type: 'UNDO' }, appReducer);
      expect(history.present[key]).toEqual(state[key]);
      expect(history.past).toHaveLength(0);
    },
  );

  it('fits a genuinely over-budget preset using the unchanged 8 MiB device budget and real exported bytes', async () => {
    const state = fixture(1_500_000);
    const beforeBytes = await measureExportAudioBytes(state, 'drum');
    expect(beforeBytes).toBe(9_000_088);
    expect(beforeBytes).toBeGreaterThan(AUDIO_CONSTANTS.PATCH_SIZE_LIMIT);
    const result = await findFitPlan(state, 'drum');
    expect(result.status).toBe('fits');
    if (result.status !== 'fits') throw new Error('Expected fit');
    expect(result.budget).toBe(8_388_608);
    expect(result.plan.sampleRate).toBe(22050);
    expect(result.bytes).toBe(4_500_088);
    const next = reduceHistory(createHistory(state), fitAction(state, result)!, appReducer).present;
    expect(await measureExportAudioBytes(next, 'drum')).toBe(result.bytes);
    expect(result.bytes).toBeLessThanOrEqual(8_388_608);
  });

  it('cannot fit reports the measured minimum shortfall without changing state, PCM, or history', async () => {
    const state = fixture();
    let history = createHistory(state);
    const before = JSON.stringify(state);
    const input = state.drumSamples[0].audioBuffer!;
    const pcm = [input.getChannelData(0).slice(), input.getChannelData(1).slice()];
    const minimum = {
      ...state,
      drumSettings: { ...state.drumSettings, sampleRate: 11025, channels: 1, bitDepth: 8 },
    };
    const bytes = await measureExportAudioBytes(minimum, 'drum');
    expect(bytes).toBe(1192);
    const result = await findFitPlan(state, 'drum', false, { budget: 1 });
    expect(result).toMatchObject({ status: 'cannot-fit', bytes, shortfall: bytes - 1 });
    expect(fitAction(state, result)).toBeNull();
    expect(JSON.stringify(state)).toBe(before);
    const dispatch = vi.fn((action: import('../../context/AppContext').AppAction) => {
      history = reduceHistory(history, action, appReducer);
    });
    const action = fitAction(state, result);
    if (action) dispatch(action);
    expect(dispatch).not.toHaveBeenCalled();
    expect(history.present).toBe(state);
    expect(history.past).toEqual([]);
    expect(history.future).toEqual([]);
    expect(input.getChannelData(0)).toEqual(pcm[0]);
    expect(input.getChannelData(1)).toEqual(pcm[1]);
  });

  it('uses the export membership choice for unassigned drums and excluded multisample zones', async () => {
    const state = fixture();
    state.drumSamples.push({
      ...state.drumSamples[0],
      name: 'unassigned',
      isAssigned: false,
      assignedKey: undefined,
    });
    const downloaded = await generateDrumPatch(state, 'membership', 44100, 24, 'keep');
    const zip = await JSZip.loadAsync(await downloaded.arrayBuffer());
    const encoded = await Promise.all(
      Object.values(zip.files)
        .filter((entry) => /\.wav$/i.test(entry.name))
        .map((entry) => entry.async('uint8array')),
    );
    expect(await measureExportAudioBytes(state, 'drum', true)).toBe(
      encoded.reduce((sum, bytes) => sum + bytes.byteLength, 0),
    );
    const original = await measureExportAudioBytes(state, 'multisample');
    state.multisampleFiles.push({ ...state.multisampleFiles[0], included: false });
    expect(await measureExportAudioBytes(state, 'multisample')).toBe(original);
  });

  it('rejects stale Apply and aborts measurement without an edit', async () => {
    const state = fixture();
    const result = await findFitPlan(state, 'drum');
    const changed = { ...state, drumSettings: { ...state.drumSettings, normalize: true } };
    expect(() => fitAction(changed, result)).toThrow(/changed|measure/i);
    const controller = new AbortController();
    controller.abort();
    await expect(findFitPlan(state, 'drum', false, { signal: controller.signal })).rejects.toThrow(
      /abort/i,
    );
  });
});

it('F1: keeps an already-fitting 22.05 kHz Original preset unchanged with no apply action', async () => {
  const state = fixture(4410, 22050);
  state.drumSettings = { ...state.drumSettings, sampleRate: 0 };
  const result = await findFitPlan(state, 'drum');
  expect(result.status).toBe('already-fits');
  expect(result.bytes).toBe(await measureExportAudioBytes(state, 'drum'));
  expect(fitAction(state, result)).toBeNull();
  const history = createHistory(state);
  const action = fitAction(state, result);
  const after = action ? reduceHistory(history, action, appReducer) : history;
  expect(after).toBe(history);
  expect(after.past).toHaveLength(0);
});

it('F1: over-budget Original sources never receive a rate above the highest included source', async () => {
  const state = fixture(4410, 22050);
  state.drumSettings = { ...state.drumSettings, sampleRate: 0 };
  expect(fitCandidates(state, 'drum').every((candidate) => candidate.sampleRate <= 22050)).toBe(
    true,
  );
  const lower = { ...state, drumSettings: { ...state.drumSettings, sampleRate: 11025 } };
  const budget = await measureExportAudioBytes(lower, 'drum');
  const result = await findFitPlan(state, 'drum', false, { budget });
  expect(result.status).toBe('fits');
  if (result.status !== 'fits') throw new Error('Expected reduction');
  expect(result.plan.sampleRate).toBe(11025);
});

it('F4: trim preserves 10000 exported crossfade frames when 50000 leading frames are removed', async () => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 100000, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 50000);
  const state = fixture();
  state.multisampleFiles = [
    {
      ...state.multisampleFiles[0],
      audioBuffer,
      inPoint: 0,
      outPoint: audioBuffer.duration,
      loopStart: 0,
      loopEnd: audioBuffer.duration,
      loopCrossfade: {
        fraction: 0.1,
        importedRaw: 10000,
        importedFramecount: 100000,
        sourceIdentity: 'source.wav',
      },
    },
  ];
  const next = reduceHistory(
    createHistory(state),
    buildCleanupAction(state, 'multisample', [0], { ...DEFAULT_CLEANUP_OPTIONS, preRollMs: 0 }),
    appReducer,
  ).present;
  expect(next.multisampleFiles[0].audioBuffer!.length).toBe(50000);
  const blob = await generateMultisamplePatch(next, 'crossfade', 44100, 16, 'keep');
  const zip = await JSZip.loadAsync(await blob.arrayBuffer());
  const patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
    regions: Array<{ 'loop.crossfade': number }>;
  };
  expect(patch.regions[0]['loop.crossfade']).toBe(10000);
  expect(next.multisampleFiles[0].loopCrossfade).toEqual({ fraction: 0.2 });
  expect(state.multisampleFiles[0].loopCrossfade!.fraction).toBe(0.1);
});

it.each(['drum', 'multisample'] as const)(
  'F2: %s measurement and the actual download hook share membership and arguments',
  async (instrument) => {
    const state = fixture();
    state.drumSamples.push({
      ...state.drumSamples[0],
      isAssigned: false,
      assignedKey: undefined,
      name: 'unassigned.wav',
    });
    state.multisampleFiles.push({ ...state.multisampleFiles[0], rootNote: 61, included: false });
    expect(requests.prepareDeviceExport(state, 'drum', false).samples).toHaveLength(1);
    expect(requests.prepareDeviceExport(state, 'drum', true).samples).toHaveLength(2);
    expect(requests.prepareDeviceExport(state, 'multisample').samples).toHaveLength(1);
    const helper = vi.spyOn(requests, 'prepareDeviceExport');
    const download = vi.spyOn(generator, 'downloadBlob').mockImplementation(() => {});
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AppContextProvider, null, children);
    const { result } = renderHook(() => ({ ...useAppContext(), ...usePatchGeneration() }), {
      wrapper,
    });
    act(() =>
      result.current.dispatch({
        type: 'RESTORE_SESSION',
        payload: {
          ...state,
          drumSamples: state.drumSamples.map((sample, originalIndex) => ({
            ...sample,
            originalIndex,
          })),
        },
      }),
    );
    const measured = await measureExportAudioBytes(result.current.state, instrument, true);
    await act(async () => {
      if (instrument === 'drum')
        await result.current.generateDrumPatchFile('real download', { includeUnassigned: true });
      else await result.current.generateMultisamplePatchFile('real download');
    });
    expect(helper).toHaveBeenCalledTimes(2);
    const blob = download.mock.calls[0][0];
    const zip = await JSZip.loadAsync(await blob.arrayBuffer());
    const sizes = await Promise.all(
      Object.values(zip.files)
        .filter((entry) => /\.(wav|aif|aiff)$/i.test(entry.name))
        .map(async (entry) => (await entry.async('uint8array')).byteLength),
    );
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(measured);
  },
);

it('F4: rescaled crossfade uses the existing 75 percent editable clamp', () => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 100000, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 50000);
  const state = fixture();
  state.multisampleFiles = [
    {
      ...state.multisampleFiles[0],
      audioBuffer,
      outPoint: audioBuffer.duration,
      loopEnd: audioBuffer.duration,
      loopCrossfade: { fraction: 0.7 },
    },
  ];
  const next = appReducer(
    state,
    (
      buildCleanupAction(state, 'multisample', [0], {
        ...DEFAULT_CLEANUP_OPTIONS,
        preRollMs: 0,
      }) as Extract<import('../../context/AppContext').AppAction, { type: 'BATCH_EDIT' }>
    ).payload[0],
  );
  expect(next.multisampleFiles[0].loopCrossfade!.fraction).toBe(0.75);
});

it('included samples alone set the rate ceiling, Original eligibility and bit-depth reductions', () => {
  const high = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 44100 });
  const state = fixture(8, 22050);
  state.drumSettings = { ...state.drumSettings, sampleRate: 0, bitDepth: 0 };
  state.drumSamples[0] = { ...state.drumSamples[0], originalBitDepth: 8 };
  state.drumSamples.push({
    ...state.drumSamples[0],
    audioBuffer: high,
    originalBitDepth: 24,
    originalSampleRate: 48000,
    resampled: true,
    isAssigned: false,
    assignedKey: undefined,
  });
  const excluded = fitCandidates(state, 'drum', false);
  const included = fitCandidates(state, 'drum', true);
  expect(excluded[0].sampleRate).toBe(0);
  expect(excluded.every((plan) => plan.sampleRate <= 22050 && plan.bitDepth !== 16)).toBe(true);
  expect(included.every((plan) => plan.sampleRate > 0)).toBe(true);
  expect(included.some((plan) => plan.bitDepth === 16)).toBe(true);
});

it('aborts while a measurement is pending and never visits a second candidate', async () => {
  const state = fixture();
  const controller = new AbortController();
  let release: (bytes: number) => void = () => {};
  let started: () => void = () => {};
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  const pending = new Promise<number>((resolve) => {
    release = resolve;
  });
  const measure = vi.fn(() => {
    started();
    return pending;
  });
  const run = findFitPlan(state, 'drum', false, { budget: 1, signal: controller.signal, measure });
  const rejected = expect(run).rejects.toThrow(/abort/i);
  await entered;
  controller.abort();
  release(100);
  await rejected;
  expect(measure).toHaveBeenCalledTimes(1);
});

it('FitResult keeps only primitive freshness tokens rather than retaining old project assets', async () => {
  const result = await findFitPlan(fixture(), 'drum');
  expect(result.source).not.toHaveProperty('state');
  expect(Object.values(result.source).every((value) => typeof value !== 'object')).toBe(true);
});

it('a source below the offered rate floor keeps Original while reducing channels and depth', async () => {
  const state = fixture(8, 8000);
  state.drumSettings = { ...state.drumSettings, sampleRate: 0 };
  expect(fitCandidates(state, 'drum')).toEqual([
    { sampleRate: 0, channels: 2, bitDepth: 24 },
    { sampleRate: 0, channels: 1, bitDepth: 24 },
    { sampleRate: 0, channels: 1, bitDepth: 16 },
    { sampleRate: 0, channels: 1, bitDepth: 8 },
  ]);
  const result = await findFitPlan(state, 'drum', false, { budget: 1 });
  expect(result.status).toBe('cannot-fit');
  expect(result).toMatchObject({ measuredSettings: { sampleRate: 0, channels: 1, bitDepth: 8 } });
  expect(fitAction(state, result)).toBeNull();
});

it.each([0, 11025])(
  'F7: 8 kHz sources can fit at current rate %s via mono or depth without a legal rate reduction',
  async (sampleRate) => {
    const state = fixture(800, 8000);
    state.drumSettings = { ...state.drumSettings, sampleRate };
    for (const bitDepth of [24, 16, 8]) {
      const target = { ...state, drumSettings: { ...state.drumSettings, channels: 1, bitDepth } };
      const budget = await measureExportAudioBytes(target, 'drum');
      expect(await measureExportAudioBytes(state, 'drum')).toBeGreaterThan(budget);
      const result = await findFitPlan(state, 'drum', false, { budget });
      expect(result).toMatchObject({
        status: 'fits',
        plan: { sampleRate, channels: 1, bitDepth },
        bytes: budget,
      });
      expect(fitCandidates(state, 'drum').every((plan) => plan.sampleRate === sampleRate)).toBe(
        true,
      );
    }
  },
);

it('F1: a resampled import rejects Original and cannot increase its known source rate', () => {
  const state = fixture();
  state.drumSettings = { ...state.drumSettings, sampleRate: 0 };
  state.drumSamples[0] = { ...state.drumSamples[0], originalSampleRate: 22050, resampled: true };
  const plans = fitCandidates(state, 'drum');
  expect(plans.every((plan) => plan.sampleRate > 0 && plan.sampleRate <= 22050)).toBe(true);
});

it('F8: excluding unassigned drums matches the real hook download and is strictly smaller', async () => {
  const state = fixture();
  state.drumSamples.push({
    ...state.drumSamples[0],
    name: 'unassigned.wav',
    isAssigned: false,
    assignedKey: undefined,
  });
  const download = vi.spyOn(generator, 'downloadBlob').mockImplementation(() => {});
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(AppContextProvider, null, children);
  const { result } = renderHook(() => ({ ...useAppContext(), ...usePatchGeneration() }), {
    wrapper,
  });
  act(() =>
    result.current.dispatch({
      type: 'RESTORE_SESSION',
      payload: {
        ...state,
        drumSamples: state.drumSamples.map((sample, originalIndex) => ({
          ...sample,
          originalIndex,
        })),
      },
    }),
  );
  const excluded = await measureExportAudioBytes(result.current.state, 'drum', false);
  const included = await measureExportAudioBytes(result.current.state, 'drum', true);
  await act(async () => {
    expect(
      await result.current.generateDrumPatchFile('mapped only', { includeUnassigned: false }),
    ).toMatchObject({ ok: true });
  });
  const zip = await JSZip.loadAsync(await download.mock.calls[0][0].arrayBuffer());
  const entries = Object.values(zip.files).filter((entry) => /\.(wav|aif|aiff)$/i.test(entry.name));
  expect(entries).toHaveLength(1);
  const bytes = await Promise.all(
    entries.map(async (entry) => (await entry.async('uint8array')).byteLength),
  );
  expect(excluded).toBe(bytes.reduce((sum, size) => sum + size, 0));
  expect(excluded).toBeLessThan(included);
});

it.each([
  {
    rootNote: 60,
    message:
      'Root-note conflict at C3 (MIDI 60): source.wav, other.wav. Change a key, leave a recording out, or remove it before the download.',
  },
  {
    rootNote: 128,
    message:
      'Invalid root note for other.wav: 128. Edit the root to a whole MIDI value from 0 to 127 before exporting.',
  },
])(
  'download preserves generator zone error text for root $rootNote',
  async ({ rootNote, message }) => {
    const state = fixture();
    state.multisampleFiles.push({ ...state.multisampleFiles[0], name: 'other.wav', rootNote });
    await expect(generateMultisamplePatch(state, 'invalid', 44100, 24, 'keep')).rejects.toThrow(
      message,
    );
    const download = vi.spyOn(generator, 'downloadBlob').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(AppContextProvider, null, children);
    const { result } = renderHook(() => ({ ...useAppContext(), ...usePatchGeneration() }), {
      wrapper,
    });
    act(() =>
      result.current.dispatch({
        type: 'RESTORE_SESSION',
        payload: {
          ...state,
          drumSamples: state.drumSamples.map((sample, originalIndex) => ({
            ...sample,
            originalIndex,
          })),
        },
      }),
    );
    await act(async () => {
      expect(await result.current.generateMultisamplePatchFile('invalid')).toEqual({
        ok: false,
        error: message,
      });
    });
    // Whoever asked tells it, because another project can be open by now.
    expect(result.current.state.error).toBeNull();
    expect(download).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalled();
  },
);
