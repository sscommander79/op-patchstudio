import { afterEach, expect, it, vi } from 'vitest';
import {
  decodeAudioAtSourceRate,
  nativeRateFailure,
  NativeRateDecodeError,
  parseNativeAudioHeader,
} from '../../utils/nativeAudioDecoder';
import { reviewAiff, reviewWav } from '../fixtures/nativeReviewAudio';
import { initialState } from '../../context/AppContext';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
import { audioContextManager } from '../../utils/audioContext';
import JSZip from 'jszip';

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each([
  [
    'WAV stereo interleave',
    () => reviewWav([-16384, 8192, 16384, -24576], 16, 2),
    [
      [-0.5, 0.5],
      [0.25, -0.75],
    ],
  ],
  ['WAV unsigned 8', () => reviewWav([0, 64, 128, 192], 8), [[-1, -0.5, 0, 0.5]]],
  [
    'WAV 24',
    () => reviewWav([-8388608, -2097152, 2097152, 6291456], 24),
    [[-1, -0.25, 0.25, 0.75]],
  ],
  ['WAV float32', () => reviewWav([-1, -0.25, 0.25, 0.75], 32, 1, 3), [[-1, -0.25, 0.25, 0.75]]],
  ['WAV extensible', () => reviewWav([-16384, 8192], 16, 1, 1, 44100, true), [[-0.5, 0.25]]],
  ['AIFF signed 8', () => reviewAiff([-128, -64, 0, 64], 8), [[-1, -0.5, 0, 0.5]]],
  [
    'AIFF 24',
    () => reviewAiff([-8388608, -2097152, 2097152, 6291456], 24),
    [[-1, -0.25, 0.25, 0.75]],
  ],
  [
    'AIFF 32',
    () => reviewAiff([-2147483648, -536870912, 536870912, 1610612736], 32),
    [[-1, -0.25, 0.25, 0.75]],
  ],
  ['AIFC sowt', () => reviewAiff([-8388608, 4194304], 24, 'sowt'), [[-1, 0.5]]],
] as const)('decodes exact independent %s values', async (_name, fixture, expected) => {
  const bytes = fixture();
  const audio = await decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes));
  expect(
    Array.from({ length: audio.numberOfChannels }, (_, channel) =>
      Array.from(audio.getChannelData(channel)),
    ),
  ).toEqual(expected);
});
it.each([
  ['data past EOF', 'decoded'],
  ['zero data length', 'decoded'],
  ['odd PCM tail', 'decoded'],
  ['truncated before sound', 'ordinary'],
  ['SSND offset beyond size', 'ordinary'],
  ['odd chunk padding', 'decoded'],
  ['zero channels', 'ordinary'],
  ['allocation cap', 'ordinary'],
  ['unusable positive rate', 'native'],
] as const)('classifies malformed header %s as %s', async (kind, outcome) => {
  let bytes = reviewWav([-16384, 16384]);
  if (kind === 'data past EOF') new DataView(bytes).setUint32(40, 0xffffffff, true);
  if (kind === 'zero data length') new DataView(bytes).setUint32(40, 0, true);
  if (kind === 'odd PCM tail') {
    const out = new Uint8Array(bytes.byteLength + 1);
    out.set(new Uint8Array(bytes));
    bytes = out.buffer;
    new DataView(bytes).setUint32(40, 5, true);
  }
  if (kind === 'truncated before sound') {
    new Uint8Array(bytes, 36, 4).set(new TextEncoder().encode('JUNK'));
    new DataView(bytes).setUint32(40, 1000, true);
  }
  if (kind === 'SSND offset beyond size') {
    bytes = reviewAiff([16384, -16384]);
    new DataView(bytes).setUint32(46, 1000);
  }
  if (kind === 'odd chunk padding') {
    const out = new Uint8Array(bytes.byteLength + 10);
    out.set(new Uint8Array(bytes, 0, 36));
    out.set(new TextEncoder().encode('JUNK'), 36);
    new DataView(out.buffer).setUint32(40, 1, true);
    out[44] = 42;
    out.set(new Uint8Array(bytes, 36), 46);
    bytes = out.buffer;
  }
  if (kind === 'zero channels') new DataView(bytes).setUint16(22, 0, true);
  if (kind === 'allocation cap') {
    bytes = reviewAiff([0]);
    new DataView(bytes).setUint32(22, 40_000_000);
  }
  if (kind === 'unusable positive rate') {
    bytes = reviewWav([0, 0], 16, 1, 1, 4000);
    const Original = AudioBuffer;
    vi.stubGlobal(
      'AudioBuffer',
      class extends Original {
        constructor(options: AudioBufferOptions) {
          if (options.sampleRate === 4000)
            throw new DOMException('Unsupported rate', 'NotSupportedError');
          super(options);
        }
      },
    );
  }
  let error: unknown;
  let audio: AudioBuffer | undefined;
  try {
    audio = await decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes));
  } catch (reason) {
    error = reason;
  }
  if (outcome === 'decoded') {
    expect(error).toBeUndefined();
    expect(Array.from(audio!.getChannelData(0))).toEqual([-0.5, 0.5]);
  } else {
    expect(error).toBeInstanceOf(Error);
    expect(Boolean(nativeRateFailure(error))).toBe(outcome === 'native');
  }
  if (kind === 'allocation cap')
    expect((error as Error).message).toMatch(/decoded-audio project limit/);
});
it('blocks multisample fallback target zero and exports exact frames and rate with an explicit target', async () => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 480, sampleRate: 48000 });
  audioBuffer.getChannelData(0).fill(0.5);
  const sample = {
    ...duplicateZone('fallback.wav', 60),
    audioBuffer,
    inPoint: 0,
    outPoint: 0.01,
    loopStart: 0,
    loopEnd: 0.01,
    originalSampleRate: 44100,
    decodedSampleRate: 48000,
    resampled: true,
  };
  const state = {
    ...initialState,
    multisampleFiles: [sample],
    multisampleSettings: {
      ...initialState.multisampleSettings,
      presetName: 'Review',
      sampleRate: 0,
      bitDepth: 16,
      normalize: false,
    },
  };
  const blocked = buildDeviceExportPreflight(state, 'multisample');
  expect(blocked.errors.join(' ')).toMatch(/explicit sample rate/);
  expect(blocked.warnings.join(' ')).toMatch(/Resampled import.*44100.*48000/);
  await expect(generateMultisamplePatch(state, 'Fallback')).rejects.toThrow(/explicit sample rate/);
  state.multisampleSettings.sampleRate = 48000;
  const allowed = buildDeviceExportPreflight(state, 'multisample');
  expect(allowed.errors).toEqual([]);
  expect(allowed.warnings.join(' ')).toMatch(/Resampled import.*44100.*48000/);
  const zip = await JSZip.loadAsync(await generateMultisamplePatch(state, 'Fallback', 48000));
  const output = await Object.values(zip.files)
    .find((entry) => entry.name.endsWith('.wav'))!
    .async('arraybuffer');
  const header = parseNativeAudioHeader(output);
  expect(header.sampleRate).toBe(48000);
  expect(header.frames).toBe(480);
});
it('exports a fractional-rate native multisample without a false legacy mismatch', async () => {
  const rate = 22254.545454545456;
  const audioBuffer = new AudioBuffer({
    numberOfChannels: 1,
    length: 4,
    sampleRate: Math.fround(rate),
  });
  const state = {
    ...initialState,
    multisampleFiles: [
      {
        ...duplicateZone('fractional.aiff'),
        audioBuffer,
        originalSampleRate: rate,
        inPoint: 0,
        outPoint: audioBuffer.duration,
        loopStart: 0,
        loopEnd: audioBuffer.duration,
      },
    ],
    multisampleSettings: {
      ...initialState.multisampleSettings,
      presetName: 'Review',
      sampleRate: 0,
      bitDepth: 16,
      normalize: false,
    },
  };
  expect(buildDeviceExportPreflight(state, 'multisample').errors).toEqual([]);
  const zip = await JSZip.loadAsync(
    await generateMultisamplePatch(state, 'Native', undefined, 16, undefined, 0, 'aiff'),
  );
  const bytes = await Object.values(zip.files)
    .find((entry) => entry.name.endsWith('.aif'))!
    .async('arraybuffer');
  expect(Math.fround(parseNativeAudioHeader(bytes).sampleRate)).toBe(Math.fround(rate));
});
it('parses a positive sub-8 kHz AIFF rate then reports its native-rate limitation', async () => {
  const bytes = reviewAiff([16384], 16, undefined, 4000);
  expect(parseNativeAudioHeader(bytes).sampleRate).toBe(4000);
  const failure = await readAudioMetadataFromArrayBuffer(bytes, 'low.aiff', bytes.byteLength).then(
    () => undefined,
    (error: unknown) => nativeRateFailure(error),
  );
  expect(failure).toBeInstanceOf(NativeRateDecodeError);
  expect(failure?.sourceRate).toBe(4000);
});

it('preserves the original sub-8 kHz AIFF metadata rate after accepted fallback', async () => {
  const bytes = reviewAiff([16384], 16, undefined, 4000);
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: async () =>
          new AudioBuffer({ numberOfChannels: 1, length: 12, sampleRate: 48000 }),
      }) as unknown as AudioContext,
  });
  expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
  const metadata = await readAudioMetadataFromArrayBuffer(
    bytes,
    'low.aiff',
    bytes.byteLength,
    'C3',
    true,
  );
  expect(metadata.sourceSampleRate).toBe(4000);
  expect(metadata.audioBuffer.sampleRate).toBe(48000);
  expect(metadata.resampled).toBe(true);
});
