import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { appReducer, initialState, type AppState } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { audioContextManager } from '../../utils/audioContext';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import {
  findFitPlan,
  fitAction,
  fitCandidates,
  measureExportAudioBytes,
} from '../../utils/fitToSize';

function fixture(frames = 4410): AppState {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 2, length: frames, sampleRate: 44100 });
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
    originalSampleRate: 44100,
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
    const history = createHistory(state);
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
    expect(history).toEqual(createHistory(state));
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
    const mapped = await measureExportAudioBytes(state, 'drum', false);
    expect(await measureExportAudioBytes(state, 'drum', true)).toBe(mapped * 2);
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
