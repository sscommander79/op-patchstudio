import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { nativeAudioDecoder } from '../../utils/nativeAudioDecoder';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { initialState, appReducer, type AppState } from '../../context/AppContext';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { restoreLibrarySamples } from '../../utils/libraryUtils';
import { serializeLibraryAudioAsset } from '../../utils/audioAssetSerialization';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { sineWav } from '../fixtures/nativeRateAudio';
import JSZip from 'jszip';

function decoded(rate = 48000) {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: rate, sampleRate: rate });
  for (let i = 0; i < rate; i++)
    audio.getChannelData(0)[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / rate);
  return audio;
}
beforeEach(async () => {
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: vi.fn(async () => decoded()),
      }) as unknown as AudioContext,
    createOfflineContext: () => {
      throw new DOMException('injected native context failure', 'NotSupportedError');
    },
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each(['context failure', 'AudioBuffer creation failure', 'rate mismatch'] as const)(
  'offers fallback explicitly for %s and records both accepted rates',
  async (failure) => {
    expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
    const original = nativeAudioDecoder.decode;
    vi.spyOn(nativeAudioDecoder, 'decode').mockImplementation(async (bytes, header) => {
      if (failure === 'context failure') return original(bytes, { ...header, encoding: 'browser' });
      if (failure === 'AudioBuffer creation failure') {
        const Original = AudioBuffer;
        vi.stubGlobal(
          'AudioBuffer',
          class extends Original {
            constructor(options: AudioBufferOptions) {
              if (options.sampleRate === 44100)
                throw new DOMException('injected native buffer failure', 'NotSupportedError');
              super(options);
            }
          },
        );
        return original(bytes, header);
      }
      return { sampleRate: 48000, channelData: [decoded().getChannelData(0)] };
    });
    const bytes = sineWav();
    await expect(
      readAudioMetadataFromArrayBuffer(bytes, 'sine.wav', bytes.byteLength),
    ).rejects.toThrow(/Native-rate import at 44100 Hz is unavailable.*Import resampled.*cancel/);
    const metadata = await readAudioMetadataFromArrayBuffer(
      bytes,
      'sine.wav',
      bytes.byteLength,
      'C3',
      true,
    );
    expect(metadata).toMatchObject({
      sourceSampleRate: 44100,
      decodedSampleRate: 48000,
      resampled: true,
    });
    expect(metadata.audioBuffer.sampleRate).toBe(48000);
    expect(metadata.audioBuffer.length).toBe(48000);
  },
);
it('retains a resample offer without committing any audio before consent', async () => {
  vi.spyOn(nativeAudioDecoder, 'decode').mockResolvedValue({
    sampleRate: 48000,
    channelData: [decoded().getChannelData(0)],
  });
  const file = new File([sineWav()], 'sine.wav', { type: 'audio/wav' });
  const result = await prepareAudioImportFiles(
    [{ id: 'sine', path: 'sine.wav', file }],
    'drum',
    0,
    'C3',
  );
  expect(result.assets).toHaveLength(0);
  expect(result.rejected[0].reason).toMatch(/Native-rate import/);
  expect(result).toMatchObject({ resampleOffers: [{ id: 'sine' }] });
});
function fallbackState(): AppState {
  const audio = decoded();
  return {
    ...initialState,
    drumSamples: [
      {
        ...initialState.drumSamples[0],
        name: 'sine.wav',
        file: new File([sineWav()], 'sine.wav'),
        audioBuffer: audio,
        isLoaded: true,
        originalSampleRate: 44100,
        originalBitDepth: 16,
        originalChannels: 1,
        decodedSampleRate: 48000,
        resampled: true,
        inPoint: 0,
        outPoint: 1,
        duration: 1,
      },
    ],
    drumSettings: {
      ...initialState.drumSettings,
      presetName: 'Fallback',
      sampleRate: 0,
      bitDepth: 0,
      normalize: false,
      channels: 0,
    },
  };
}
it.each(['session', 'archive', 'library'] as const)(
  'keeps the fallback notice and separate rates after %s reload',
  async (route) => {
    const state = fallbackState();
    let samples;
    if (route === 'archive')
      samples = (await importProjectArchive(await exportProjectArchive(state))).drumSamples;
    else if (route === 'session') {
      const { session, samples: saved } = serializeProject(state);
      const restored = await deserializeProject(
        session,
        async (id) => saved.find((s) => s.id === id) ?? null,
      );
      samples = appReducer(initialState, {
        type: 'RESTORE_SESSION',
        payload: restored,
      }).drumSamples;
    } else {
      const { source, audioBlob } = serializeLibraryAudioAsset(state.drumSamples[0]);
      samples = await restoreLibrarySamples([{ ...source, audioBlob, originalIndex: 0 }], 'drum');
    }
    const restored = samples.find((s) => s.isLoaded)!;
    expect(restored).toMatchObject({
      originalSampleRate: 44100,
      decodedSampleRate: 48000,
      resampled: true,
    });
    const result = buildDeviceExportPreflight({ ...state, drumSamples: samples }, 'drum');
    expect(result.warnings.join(' ')).toMatch(/Resampled import.*44100.*48000.*Re-import/);
    expect(result.errors.join(' ')).toMatch(/explicit sample rate/);
  },
);
it('derives legacy mismatch without rewriting saved data or a matching sample', async () => {
  const state = fallbackState();
  delete state.drumSamples[0].decodedSampleRate;
  delete state.drumSamples[0].resampled;
  const { session, samples } = serializeProject(state);
  const before = JSON.stringify(samples.map((s) => s.metadata));
  const restored = await deserializeProject(
    session,
    async (id) => samples.find((s) => s.id === id) ?? null,
  );
  expect(
    buildDeviceExportPreflight(
      { ...state, drumSamples: restored.drumSamples },
      'drum',
    ).warnings.join(' '),
  ).toMatch(/Resampled import.*Re-import/);
  expect(JSON.stringify(samples.map((s) => s.metadata))).toBe(before);
  expect(
    buildDeviceExportPreflight({ ...state, drumSamples: restored.drumSamples }, 'drum').errors.join(
      ' ',
    ),
  ).toMatch(/explicit sample rate/);
  await expect(
    generateDrumPatch({ ...state, drumSamples: restored.drumSamples }, 'Legacy'),
  ).rejects.toThrow(/explicit sample rate/);
  const matching = { ...state.drumSamples[0], originalSampleRate: 48000 };
  expect(
    buildDeviceExportPreflight({ ...state, drumSamples: [matching] }, 'drum').warnings.join(' '),
  ).not.toContain('Resampled import');
});
it('requires an explicit fallback export rate and exports frames, duration and pitch correctly', async () => {
  const state = fallbackState();
  await expect(generateDrumPatch(state, 'Fallback')).rejects.toThrow(/explicit sample rate/);
  state.drumSettings.sampleRate = 48000;
  const preflight = buildDeviceExportPreflight(state, 'drum');
  expect(preflight.errors).toEqual([]);
  expect(preflight.warnings.join(' ')).toMatch(/Resampled import/);
  const zip = await JSZip.loadAsync(await generateDrumPatch(state, 'Fallback', 48000));
  const bytes = await Object.values(zip.files)
      .find((f) => f.name.endsWith('.wav'))!
      .async('arraybuffer'),
    view = new DataView(bytes);
  expect(view.getUint32(24, true)).toBe(48000);
  let offset = 12;
  while (view.getUint32(offset, false) !== 0x64617461) {
    const size = view.getUint32(offset + 4, true);
    offset += 8 + size + (size & 1);
  }
  const frames = view.getUint32(offset + 4, true) / 2;
  expect(frames).toBe(48000);
  expect(frames / view.getUint32(24, true)).toBe(1);
  let crossings = 0;
  for (let i = 1; i < frames; i++)
    if (
      view.getInt16(offset + 8 + (i - 1) * 2, true) <= 0 &&
      view.getInt16(offset + 8 + i * 2, true) > 0
    )
      crossings++;
  expect(Math.abs(crossings / 440 - 1)).toBeLessThanOrEqual(0.005);
});
