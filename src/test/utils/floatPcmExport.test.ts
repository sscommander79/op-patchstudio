import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { quantisePcm24 } from '../../utils/pcmQuantisation';
import { audioContextManager } from '../../utils/audioContext';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { readWavMetadataFromArrayBuffer } from '../../utils/audio';
import { initialState, type AppState } from '../../context/AppContext';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';

// Explicit float32 values below/above the positive half-LSB midpoint.
const below = 2 ** -24 + 2 ** -47;
const above = 2 ** -24 + 2 ** -46;
const channels = [
  [1, -1, 1.5, -1.5, NaN, Infinity, -Infinity, below, above],
  [0, 0.5, -0.5, 0.25, -0.25, 0, 0, above, below],
];

function floatWav(): ArrayBuffer {
  const frames = channels[0].length;
  const bytes = new ArrayBuffer(44 + frames * 2 * 4);
  const view = new DataView(bytes);
  const id = (offset: number, text: string) =>
    Array.from(text).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  id(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  id(8, 'WAVE');
  id(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 3, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * 8, true);
  view.setUint16(32, 8, true);
  view.setUint16(34, 32, true);
  id(36, 'data');
  view.setUint32(40, frames * 8, true);
  for (let i = 0; i < frames; i++)
    for (let ch = 0; ch < 2; ch++) view.setFloat32(44 + (i * 2 + ch) * 4, channels[ch][i], true);
  return bytes;
}

async function imported(input = floatWav()) {
  // Adapter at the browser decoder boundary: decode the file's actual float32 bytes.
  vi.spyOn(audioContextManager, 'getAudioContext').mockResolvedValue({
    decodeAudioData: async (bytes: ArrayBuffer) => {
      const view = new DataView(bytes);
      const buffer = new AudioBuffer({
        numberOfChannels: 2,
        length: channels[0].length,
        sampleRate: 44100,
      });
      for (let i = 0; i < buffer.length; i++)
        for (let ch = 0; ch < 2; ch++)
          buffer.getChannelData(ch)[i] = view.getFloat32(
            (view.getUint32(16, true) === 40 ? 68 : 44) + (i * 2 + ch) * 4,
            true,
          );
      return buffer;
    },
  } as AudioContext);
  const bytes = input;
  return readAudioMetadataFromArrayBuffer(bytes, 'float.wav', bytes.byteLength);
}

function integerData(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  for (let offset = 12; offset + 8 <= bytes.byteLength; ) {
    const id = String.fromCharCode(...new Uint8Array(bytes, offset, 4));
    const size = view.getUint32(offset + 4, true);
    if (id === 'data')
      return Array.from({ length: size / 3 }, (_, i) => {
        const p = offset + 8 + i * 3;
        return view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getInt8(p + 2) << 16);
      });
    offset += 8 + size + (size & 1);
  }
  throw new Error('Missing data');
}

afterEach(() => vi.restoreAllMocks());

describe('float PCM conversion contract', () => {
  it.each([
    [below, 0, 0, 0],
    [1, 8388607, 0, 0],
    [-1, -8388608, 0, 0],
    [1.5, 8388607, 0, 1],
    [Infinity, 0, 1, 0],
    [-Infinity, 0, 1, 0],
    [NaN, 0, 1, 0],
    [0.5 / 8388607, 1, 0, 0],
    [-0.5 / 8388608, -1, 0, 0],
    [-1.5, -8388608, 0, 1],
    [-(0.5 - 2 ** -54) / 8388608, 0, 0, 0],
  ])('quantises %s exactly', (value, expected, sanitisedSamples, clippedSamples) => {
    const result = quantisePcm24([value]);
    expect(Array.from(result.values)).toEqual([expected]);
    expect(result.sanitisedSamples).toBe(sanitisedSamples);
    expect(result.clippedSamples).toBe(clippedSamples);
  });

  it('counts each channel sample once and does not count sanitised infinity as clipping', () => {
    const result = quantisePcm24([NaN, Infinity, -Infinity, 1.5, -1.5, 1, -1]);
    expect(Array.from(result.values)).toEqual([0, 0, 0, 8388607, -8388608, 8388607, -8388608]);
    expect(result.sanitisedSamples).toBe(3);
    expect(result.clippedSamples).toBe(2);
  });

  it('recognises float32 WAV headers and preserves their format and depth', async () => {
    const metadata = await imported();
    expect(metadata.isFloat).toBe(true);
    expect(metadata.bitDepth).toBe(32);
    expect(metadata.format).toBe('wav');
    const bytes = floatWav();
    expect(
      await readWavMetadataFromArrayBuffer(bytes, 'float.wav', bytes.byteLength),
    ).toMatchObject({ format: 'IEEE Float', isFloat: true, bitDepth: 32 });
  });

  it.each([
    [3, 'IEEE Float', true],
    [1, 'PCM', false],
  ] as const)('resolves extensible subformat %s', async (tag, format, isFloat) => {
    await imported();
    const basic = new Uint8Array(floatWav());
    const bytes = new ArrayBuffer(basic.length + 24);
    const raw = new Uint8Array(bytes);
    raw.set(basic.subarray(0, 36));
    raw.set(basic.subarray(36), 60);
    const view = new DataView(bytes);
    view.setUint32(4, bytes.byteLength - 8, true);
    view.setUint32(16, 40, true);
    view.setUint16(20, 65534, true);
    view.setUint16(36, 22, true);
    view.setUint16(38, 32, true);
    raw.set([tag, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
    expect(await readWavMetadataFromArrayBuffer(bytes, 'ext.wav', bytes.byteLength)).toMatchObject({
      format,
      isFloat,
      bitDepth: 32,
    });
  });

  it.each(['drum', 'multisample'] as const)(
    'exports Original float sources as PCM24 for %s and warns on every preflight',
    async (instrument) => {
      const metadata = await imported();
      const sample = {
        ...initialState.drumSamples[0],
        name: 'float',
        file: new File([floatWav()], 'float.wav'),
        audioBuffer: metadata.audioBuffer,
        isLoaded: true,
        isAssigned: true,
        assignedKey: 0,
        originalBitDepth: metadata.bitDepth,
        originalSampleRate: 44100,
        originalChannels: 2,
        isFloat: metadata.isFloat,
        rootNote: 60,
        inPoint: 0,
        outPoint: metadata.duration,
        loopStart: 0,
        loopEnd: metadata.duration,
        duration: metadata.duration,
      };
      const state = {
        ...initialState,
        drumSettings: {
          ...initialState.drumSettings,
          presetName: 'Float',
          bitDepth: 0,
          sampleRate: 0,
          channels: 0,
          normalize: false,
        },
        multisampleSettings: {
          ...initialState.multisampleSettings,
          presetName: 'Float',
          bitDepth: 0,
          sampleRate: 0,
          channels: 0,
          normalize: false,
          cutAtLoopEnd: false,
        },
        drumSamples: [sample],
        multisampleFiles: [sample],
      } as AppState;
      const warning =
        '1 sound is 32-bit float and is changed to 24-bit. Too loud in places, which can distort: float (2 values). Broken values, which become silence: float (3 values).';
      for (let attempt = 0; attempt < 2; attempt++) {
        const preflight = buildDeviceExportPreflight(state, instrument);
        expect(preflight.warnings).toContain(warning);
        expect(preflight.formatSummary).toContain('24-bit');
        const blob =
          instrument === 'drum'
            ? await generateDrumPatch(state, 'Float')
            : await generateMultisamplePatch(state, 'Float');
        const zip = await JSZip.loadAsync(await blob.arrayBuffer());
        const audio = Object.values(zip.files).find((f) => f.name.endsWith('.wav'))!;
        const bytes = await audio.async('arraybuffer');
        const view = new DataView(bytes);
        expect(view.getUint16(20, true)).toBe(1);
        expect(view.getUint16(34, true)).toBe(24);
        // Expectations use the float32 values actually decoded from the source, not JS midpoints.
        const decoded = metadata.audioBuffer;
        const expected = Array.from({ length: decoded.length * 2 }, (_, i) => {
          const value = decoded.getChannelData(i % 2)[Math.floor(i / 2)];
          if (!Number.isFinite(value)) return 0;
          if (value >= 1) return 8388607;
          if (value <= -1) return -8388608;
          const magnitude = Math.abs(value) * (value < 0 ? 8388608 : 8388607);
          return (value < 0 ? -1 : 1) * Math.floor(magnitude + 0.5);
        });
        expect(integerData(bytes)).toEqual(expected);
        expect(expected.slice(-4)).toEqual([0, 1, 1, 0]);
      }
      state.drumSettings.bitDepth = 16;
      state.multisampleSettings.bitDepth = 16;
      expect(buildDeviceExportPreflight(state, instrument).warnings.join(' ')).toContain(
        'float and is changed to 16-bit',
      );
    },
  );
});

it('imports extensible float32 through the public metadata reader and exports warned PCM24', async () => {
  const basic = new Uint8Array(floatWav());
  const bytes = new ArrayBuffer(basic.length + 24),
    raw = new Uint8Array(bytes),
    view = new DataView(bytes);
  raw.set(basic.subarray(0, 36));
  raw.set(basic.subarray(36), 60);
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(16, 40, true);
  view.setUint16(20, 65534, true);
  view.setUint16(36, 22, true);
  view.setUint16(38, 32, true);
  raw.set([3, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
  const metadata = await imported(bytes);
  expect(metadata).toMatchObject({ isFloat: true, bitDepth: 32, sampleRate: 44100 });
  const sample = {
    ...initialState.drumSamples[0],
    name: 'Extensible',
    file: new File([bytes], 'ext.wav'),
    audioBuffer: metadata.audioBuffer,
    isLoaded: true,
    isAssigned: true,
    assignedKey: 0,
    originalBitDepth: metadata.bitDepth,
    originalSampleRate: metadata.sampleRate,
    isFloat: metadata.isFloat,
    inPoint: 0,
    outPoint: metadata.duration,
  };
  const state = {
    ...initialState,
    drumSamples: [sample],
    drumSettings: {
      ...initialState.drumSettings,
      presetName: 'Extensible',
      bitDepth: 0,
      sampleRate: 0,
      channels: 0,
      normalize: false,
    },
  } as AppState;
  expect(buildDeviceExportPreflight(state, 'drum').warnings.join(' ')).toContain(
    'float and is changed to 24-bit',
  );
  const zip = await JSZip.loadAsync(await generateDrumPatch(state, 'Extensible'));
  const member = Object.values(zip.files).find((file) => file.name.endsWith('.wav'))!;
  const result = await member.async('arraybuffer');
  expect(new DataView(result).getUint16(20, true)).toBe(1);
  expect(new DataView(result).getUint16(34, true)).toBe(24);
  expect(integerData(result).slice(0, 6)).toEqual([
    8388607, 0, -8388608, 4194304, 8388607, -4194304,
  ]);
});

it('uses container width for default loop times in 24-valid-bits-in-32 PCM', async () => {
  await imported();
  const basic = new Uint8Array(floatWav());
  const bytes = new ArrayBuffer(basic.length + 24),
    raw = new Uint8Array(bytes),
    view = new DataView(bytes);
  raw.set(basic.subarray(0, 36));
  raw.set(basic.subarray(36), 60);
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(16, 40, true);
  view.setUint16(20, 65534, true);
  view.setUint16(36, 22, true);
  view.setUint16(38, 24, true);
  raw.set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
  const metadata = await readWavMetadataFromArrayBuffer(bytes, 'valid24.wav', bytes.byteLength);
  expect(metadata.bitDepth).toBe(24);
  expect(metadata.hasLoopData).toBe(false);
  expect(metadata.loopStart).toBeCloseTo((9 / 44100) * 0.1, 12);
  expect(metadata.loopEnd).toBeCloseTo((9 / 44100) * 0.9, 12);
});
