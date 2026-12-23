import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import {
  serializeProject,
  deserializeProject,
  decodeSampleData,
} from '../../utils/projectSerialization';
import { restoreLibrarySamples } from '../../utils/libraryUtils';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { resolveSourceEncoding } from '../../utils/floatSource';
import {
  audioBufferToWavWithMetadata,
  readAudioMetadataFromArrayBuffer,
} from '../../utils/audioFormats';
import { convertAudioFormat, normalizeAudioBuffer, parseWavHeader } from '../../utils/audio';
import { downmixStereoToMono, resampleAudioBuffer } from '../../utils/audioBufferConversion';
import { audioContextManager } from '../../utils/audioContext';
import { audioBufferToWav } from '../../utils/wavExport';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { countPcm24Hazards, quantisePcm24, quantisePcm24Sample } from '../../utils/pcmQuantisation';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { planAudioConversion, exportBitDepth } from '../../utils/exportPlanning';

function fixture(float = true): AppState {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  audio.copyToChannel(Float32Array.from([1, -1, 0.5, -0.5]), 0);
  const bytes = new ArrayBuffer(60);
  const view = new DataView(bytes);
  for (const [offset, id] of [
    [0, 'RIFF'],
    [8, 'WAVE'],
    [12, 'fmt '],
    [36, 'data'],
  ] as const)
    Array.from(id).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  view.setUint32(4, 52, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  view.setUint32(40, 16, true);
  for (let i = 0; i < 4; i++) view.setFloat32(44 + i * 4, audio.getChannelData(0)[i], true);
  const sample = {
    ...initialState.drumSamples[0],
    name: 'legacy',
    file: new File([bytes], 'legacy.wav'),
    audioBuffer: audio,
    isLoaded: true,
    isAssigned: true,
    assignedKey: 0,
    originalBitDepth: 32,
    originalSampleRate: 44100,
    originalChannels: 1,
    isFloat: false,
    rootNote: 60,
    inPoint: 0,
    outPoint: audio.duration,
    duration: audio.duration,
    loopStart: 0,
    loopEnd: audio.duration,
  };
  return {
    ...initialState,
    drumSamples: [sample],
    multisampleFiles: [sample],
    drumSettings: {
      ...initialState.drumSettings,
      presetName: 'Legacy',
      bitDepth: 0,
      sampleRate: 0,
      channels: 0,
      normalize: false,
    },
    multisampleSettings: {
      ...initialState.multisampleSettings,
      presetName: 'Legacy',
      bitDepth: 0,
      sampleRate: 0,
      channels: 0,
      normalize: false,
      cutAtLoopEnd: false,
    },
  } as AppState;
}
function chunk(bytes: ArrayBuffer, wanted: string, little: boolean) {
  const view = new DataView(bytes);
  for (let p = 12; p + 8 <= bytes.byteLength; ) {
    const id = String.fromCharCode(...new Uint8Array(bytes, p, 4));
    if (id === wanted) return p + 8;
    const size = view.getUint32(p + 4, little);
    p += 8 + size + (size & 1);
  }
  throw new Error(`Missing ${wanted}`);
}

describe('reviewed source classification and output planning', () => {
  it.each(
    ['session/archive', 'library'].flatMap((route) =>
      [32, undefined, 64, 48].map((depth) => ({ route, depth })),
    ),
  )(
    'repairs legacy float classification in memory on $route restore at depth $depth',
    async ({ route, depth }) => {
      const state = fixture();
      state.drumSamples[0].originalBitDepth = depth;
      const { session, samples } = serializeProject(state);
      const original = samples[0].metadata.isFloat;
      const restored =
        route === 'session/archive'
          ? (
              await deserializeProject(
                session,
                async (id) => samples.find((s) => s.id === id) ?? null,
              )
            ).drumSamples
          : await restoreLibrarySamples(
              [
                {
                  ...state.drumSamples[0],
                  originalIndex: 0,
                  audioBlob: encodeStoredAudio(state.drumSamples[0].audioBuffer!),
                },
              ],
              'drum',
            );
      expect(restored[0].isFloat).toBe(true);
      expect(samples[0].metadata.isFloat).toBe(original);
      for (const audioFormat of ['wav', 'aiff'] as const) {
        const exportState = {
          ...state,
          drumSamples: restored,
          drumSettings: { ...state.drumSettings, audioFormat },
        };
        expect(buildDeviceExportPreflight(exportState, 'drum').warnings.join(' ')).toContain(
          'float audio will be converted to 24-bit PCM',
        );
        const zip = await JSZip.loadAsync(
          await generateDrumPatch(
            exportState,
            'Legacy',
            undefined,
            undefined,
            undefined,
            audioFormat,
          ),
        );
        const member = Object.values(zip.files).find((f) => /\.(wav|aif|aiff)$/.test(f.name))!;
        const bytes = await member.async('arraybuffer');
        const view = new DataView(bytes);
        expect(
          audioFormat === 'wav'
            ? view.getUint16(34, true)
            : view.getUint16(chunk(bytes, 'COMM', false) + 6),
        ).toBe(24);
      }
    },
  );
  it('reclassifies a legacy project archive from retained source bytes', async () => {
    const state = fixture();
    const restored = await importProjectArchive(await exportProjectArchive(state));
    expect(restored.drumSamples[0].isFloat).toBe(true);
    expect(restored.multisampleFiles[0].isFloat).toBe(true);
    expect(state.drumSamples[0].isFloat).toBe(false);
  });
  it('uses library metadata when source bytes are absent and gives headers priority', async () => {
    const state = fixture(false);
    const sample = {
      ...state.drumSamples[0],
      originalIndex: 0,
      metadata: { format: 'IEEE Float' },
      audioBlob: encodeStoredAudio(state.drumSamples[0].audioBuffer!),
    };
    expect((await restoreLibrarySamples([sample], 'drum'))[0].isFloat).toBe(false);
    expect((await restoreLibrarySamples([{ ...sample, file: null }], 'drum'))[0].isFloat).toBe(
      true,
    );
  });
  it('falls back to stored format metadata when original bytes are unavailable', async () => {
    const state = fixture();
    const { session, samples } = serializeProject(state);
    const saved = {
      ...samples[0],
      sourceFile: undefined,
      metadata: { ...samples[0].metadata, format: 'IEEE Float' },
    };
    const restored = await deserializeProject(
      { ...session, multisampleFiles: [] },
      async () => saved,
    );
    expect(restored.drumSamples[0].isFloat).toBe(true);
    expect(saved.metadata.isFloat).toBe(false);
  });
  it.each(['wav', 'aiff'] as const)(
    'plans Original integer32 correctly for %s with a distinct note',
    async (audioFormat) => {
      const state = fixture(false);
      state.drumSettings.audioFormat = audioFormat;
      const preflight = buildDeviceExportPreflight(state, 'drum');
      expect(preflight.warnings.some((w) => w.includes('float audio'))).toBe(false);
      expect(
        preflight.warnings.some((w) => w.includes('32-bit integer audio is reduced to 24-bit')),
      ).toBe(audioFormat === 'wav');
      if (audioFormat === 'wav') {
        expect(preflight.formatSummary).toContain('24-bit');
        expect(preflight.estimatedBytes).toBe(44 + 4 * 3);
      }
      const zip = await JSZip.loadAsync(
        await generateDrumPatch(state, 'Integer', undefined, undefined, undefined, audioFormat),
      );
      const bytes = await Object.values(zip.files)
        .find((f) => /\.(wav|aif|aiff)$/.test(f.name))!
        .async('arraybuffer');
      const view = new DataView(bytes);
      expect(
        audioFormat === 'wav'
          ? view.getUint16(34, true)
          : view.getUint16(chunk(bytes, 'COMM', false) + 6),
      ).toBe(audioFormat === 'wav' ? 24 : 32);
      if (audioFormat === 'aiff')
        expect(view.getInt32(chunk(bytes, 'SSND', false) + 8)).toBe(2147483647);
    },
  );
  it('clamps explicit WAV32 in the plan instead of inside the encoder', () => {
    expect(
      planAudioConversion({
        sourceBuffer: fixture(false).drumSamples[0].audioBuffer!,
        originalBitDepth: 32,
        targetBitDepth: 32,
        normalize: false,
      }).bitDepth,
    ).toBe(24);
  });
  it.each(['drum', 'multisample'] as const)(
    'writes AIFF Original PCM24 and explicit32 fl32 for %s',
    async (instrument) => {
      const state = fixture();
      state.drumSamples[0].isFloat = true;
      for (const depth of [0, 32]) {
        state.drumSettings.audioFormat = state.multisampleSettings.audioFormat = 'aiff';
        state.drumSettings.bitDepth = state.multisampleSettings.bitDepth = depth;
        expect(
          buildDeviceExportPreflight(state, instrument).warnings.some((w) =>
            w.includes('float audio'),
          ),
        ).toBe(depth === 0);
        const blob =
          instrument === 'drum'
            ? await generateDrumPatch(
                state,
                'Aiff',
                undefined,
                depth || undefined,
                undefined,
                'aiff',
              )
            : await generateMultisamplePatch(
                state,
                'Aiff',
                undefined,
                depth || undefined,
                undefined,
                undefined,
                'aiff',
              );
        const zip = await JSZip.loadAsync(blob);
        const bytes = await Object.values(zip.files)
          .find((f) => /\.aif/.test(f.name))!
          .async('arraybuffer');
        const view = new DataView(bytes);
        const comm = chunk(bytes, 'COMM', false);
        const data = chunk(bytes, 'SSND', false) + 8;
        expect(view.getUint16(comm + 6)).toBe(depth || 24);
        expect(String.fromCharCode(...new Uint8Array(bytes, 8, 4))).toBe(depth ? 'AIFC' : 'AIFF');
        if (depth) {
          expect(String.fromCharCode(...new Uint8Array(bytes, comm + 18, 4))).toBe('fl32');
          expect(Array.from({ length: 4 }, (_, i) => view.getFloat32(data + i * 4))).toEqual([
            1, -1, 0.5, -0.5,
          ]);
        } else
          expect(
            Array.from(
              { length: 4 },
              (_, i) =>
                (view.getInt8(data + i * 3) << 16) |
                (view.getUint8(data + i * 3 + 1) << 8) |
                view.getUint8(data + i * 3 + 2),
            ),
          ).toEqual([8388607, -8388608, 4194304, -4194304]);
      }
    },
  );
});

describe('PCM sanitisation and allocation contract', () => {
  it.each(['wav', 'aiff'] as const)('sanitises every PCM depth for %s', async (format) => {
    const buffer = fixture().drumSamples[0].audioBuffer!;
    buffer.copyToChannel(Float32Array.from([Infinity, -Infinity, NaN, 0]), 0);
    for (const depth of [8, 12, 16, 24, ...(format === 'aiff' ? [32] : [])]) {
      const blob =
        format === 'wav'
          ? await audioBufferToWav(buffer, depth)
          : await audioBufferToAiff(buffer, { bitDepth: depth });
      const bytes = await blob.arrayBuffer();
      const offset =
        chunk(bytes, format === 'wav' ? 'data' : 'SSND', format === 'wav') +
        (format === 'aiff' ? 8 : 0);
      if (depth === 8)
        expect(Array.from(new Uint8Array(bytes, offset, 4))).toEqual(
          format === 'wav' ? [128, 128, 128, 128] : [0, 0, 0, 0],
        );
      else
        expect(
          Array.from(new Uint8Array(bytes, offset, 4 * (depth === 12 ? 2 : depth / 8))),
        ).toEqual(Array(4 * (depth === 12 ? 2 : depth / 8)).fill(0));
      if (format === 'aiff' && depth === 8) {
        buffer.copyToChannel(Float32Array.from([-1, 0, 1, 0]), 0);
        const signed = await (await audioBufferToAiff(buffer, { bitDepth: 8 })).arrayBuffer();
        expect(Array.from(new Int8Array(signed, chunk(signed, 'SSND', false) + 8, 4))).toEqual([
          -127, 0, 127, 0,
        ]);
        buffer.copyToChannel(Float32Array.from([Infinity, -Infinity, NaN, 0]), 0);
      }
    }
  });
  it('counts hazards without allocating result arrays, identical to the unit quantiser', () => {
    const samples = [NaN, Infinity, -Infinity, 1.5, -1.5, 1, -1, 0.5 / 8388607, -0.5 / 8388608];
    const result = quantisePcm24(samples);
    expect(countPcm24Hazards(samples)).toEqual({ sanitisedSamples: 3, clippedSamples: 2 });
    expect(samples.map(quantisePcm24Sample)).toEqual(Array.from(result.values));
    // ArrayLike access works without iterator/copy or a proportional temporary array.
    expect(countPcm24Hazards({ length: 1000000, 0: Infinity })).toEqual({
      sanitisedSamples: 1000000,
      clippedSamples: 0,
    });
  });
  it.each(['wav', 'aiff'] as const)(
    'pins non-float asymmetric PCM24 values and negative full scale in %s',
    async (format) => {
      const buffer = fixture(false).drumSamples[0].audioBuffer!;
      const blob =
        format === 'wav'
          ? await audioBufferToWav(buffer, 24)
          : await audioBufferToAiff(buffer, { bitDepth: 24, isFloat: false });
      const bytes = await blob.arrayBuffer();
      const view = new DataView(bytes);
      const p =
        chunk(bytes, format === 'wav' ? 'data' : 'SSND', format === 'wav') +
        (format === 'aiff' ? 8 : 0);
      const integers = Array.from({ length: 4 }, (_, i) =>
        format === 'wav'
          ? view.getUint8(p + i * 3) |
            (view.getUint8(p + i * 3 + 1) << 8) |
            (view.getInt8(p + i * 3 + 2) << 16)
          : (view.getInt8(p + i * 3) << 16) |
            (view.getUint8(p + i * 3 + 1) << 8) |
            view.getUint8(p + i * 3 + 2),
      );
      expect(integers).toEqual([8388607, -8388608, 4194304, -4194304]);
      expect(integers[1] / 8388608).toBe(-1);
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const restoreFloatSource = async (...args: Parameters<typeof resolveSourceEncoding>) =>
  (await resolveSourceEncoding(...args)).isFloat;

describe('round-2 source recovery and strict encoders', () => {
  it('keeps missing integer sources non-float', async () => {
    expect(await restoreFloatSource({ originalBitDepth: 32, isFloat: false, format: 'PCM' })).toBe(
      false,
    );
  });
  it('reads only bounded slices of a source already classified float', async () => {
    const bytes = fixture().drumSamples[0].file!;
    const slice = vi.spyOn(bytes, 'slice');
    const read = vi.spyOn(bytes, 'arrayBuffer');
    expect(await restoreFloatSource({ originalBitDepth: 32, isFloat: true }, bytes)).toBe(true);
    expect(slice.mock.calls).toEqual([[0, 65536]]);
    expect(read).not.toHaveBeenCalled();
  });
  it('uses only the bounded header slice for ordinary sources', async () => {
    const bytes = new Blob([
      await fixture().drumSamples[0].file!.arrayBuffer(),
      new Uint8Array(100000),
    ]);
    const slice = vi.spyOn(bytes, 'slice');
    const read = vi.spyOn(bytes, 'arrayBuffer');
    expect(await restoreFloatSource({ originalBitDepth: 32 }, bytes)).toBe(true);
    expect(slice).toHaveBeenCalledWith(0, 65536);
    expect(read).not.toHaveBeenCalled();
  });
  it.each(['truncated fmt', 'fmt after data', 'fmt beyond window'])(
    'restores loaded audio with %s',
    async (kind) => {
      const state = fixture();
      const original = new Uint8Array(await state.drumSamples[0].file!.arrayBuffer());
      let bytes: Uint8Array;
      if (kind === 'truncated fmt') bytes = original.slice(0, 22);
      else {
        const padding = kind === 'fmt beyond window' ? 70000 : 16;
        bytes = new Uint8Array(12 + 8 + padding + 24);
        bytes.set(original.subarray(0, 12));
        bytes.set(new TextEncoder().encode('data'), 12);
        new DataView(bytes.buffer).setUint32(16, padding, true);
        bytes.set(original.subarray(12, 36), 20 + padding);
      }
      state.drumSamples[0].file = new File([bytes as Uint8Array<ArrayBuffer>], 'legacy.wav');
      const { session, samples } = serializeProject(state);
      const loaded = await deserializeProject(
        { ...session, multisampleFiles: [] },
        async () => samples[0],
      );
      expect(loaded.drumSamples[0].audioBuffer!.length).toBe(4);
      expect(loaded.drumSamples[0].isFloat).toBe(kind !== 'truncated fmt');
      const library = await restoreLibrarySamples(
        [
          {
            ...state.drumSamples[0],
            originalIndex: 0,
            audioBlob: encodeStoredAudio(state.drumSamples[0].audioBuffer!),
          },
        ],
        'drum',
      );
      expect(library[0].audioBuffer!.length).toBe(4);
      expect(library[0].isFloat).toBe(kind !== 'truncated fmt');
    },
  );
  it('uses metadata fallback on malformed bytes', async () => {
    const bytes = (await fixture().drumSamples[0].file!.arrayBuffer()).slice(0, 22);
    expect(
      await restoreFloatSource({ originalBitDepth: 64, format: 'fl64' }, new Blob([bytes])),
    ).toBe(true);
  });
  it.each([20, 32, 64])('rejects WAV encoder depth %s instead of replacing it', async (depth) => {
    await expect(audioBufferToWav(fixture().drumSamples[0].audioBuffer!, depth)).rejects.toThrow(
      'Unsupported bit depth',
    );
  });
  it.each([20, 64])('rejects integer AIFF depth %s', async (depth) => {
    await expect(
      audioBufferToAiff(fixture().drumSamples[0].audioBuffer!, { bitDepth: depth }),
    ).rejects.toThrow('Unsupported bit depth');
  });
  it.each([20, 32, 64])('metadata WAV helper rejects unsupported depth %s', async (depth) => {
    await expect(
      audioBufferToWavWithMetadata(
        fixture().drumSamples[0].audioBuffer!,
        {} as Parameters<typeof audioBufferToWavWithMetadata>[1],
        depth,
      ),
    ).rejects.toThrow('Unsupported bit depth');
  });
  it('does not advertise a 16-bit fallback for float audio of unknown depth', () => {
    const state = fixture();
    state.drumSamples[0].isFloat = true;
    state.drumSamples[0].originalBitDepth = undefined;
    const preflight = buildDeviceExportPreflight(state, 'drum');
    expect(preflight.warnings.join(' ')).toContain('24-bit PCM');
    expect(preflight.warnings.join(' ')).not.toContain('16-bit export fallback');
  });
  it.each([0, 16, 24, 32])('notes integer32 WAV depth reduction on request %s', (depth) => {
    const state = fixture(false);
    state.drumSettings.bitDepth = depth;
    const preflight = buildDeviceExportPreflight(state, 'drum');
    expect(preflight.warnings.join(' ')).toContain(
      `32-bit integer audio is reduced to ${depth && depth < 24 ? depth : 24}-bit`,
    );
  });
  it.each([0, 24, 33])(
    'ignores invalid or uses valid extensible PCM effective depth %s',
    async (valid) => {
      const original = new Uint8Array(await fixture(false).drumSamples[0].file!.arrayBuffer());
      const bytes = new Uint8Array(original.length + 24);
      bytes.set(original.subarray(0, 36));
      bytes.set(original.subarray(36), 60);
      const view = new DataView(bytes.buffer);
      view.setUint32(16, 40, true);
      view.setUint16(20, 65534, true);
      view.setUint16(36, 22, true);
      view.setUint16(38, valid, true);
      bytes.set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
      expect(parseWavHeader(view)).toMatchObject({
        format: 'PCM',
        isFloat: false,
        bitDepth: valid === 24 ? 24 : 32,
      });
    },
  );
  it.each([32, 64])(
    'sanitises float AIFF%s while preserving finite over-range samples',
    async (depth) => {
      const buffer = fixture().drumSamples[0].audioBuffer!;
      buffer.copyToChannel(Float32Array.from([Infinity, -Infinity, NaN, 1.5]), 0);
      const bytes = await (
        await audioBufferToAiff(buffer, { bitDepth: depth, isFloat: true })
      ).arrayBuffer();
      const p = chunk(bytes, 'SSND', false) + 8,
        view = new DataView(bytes);
      expect(
        Array.from({ length: 4 }, (_, i) =>
          depth === 32 ? view.getFloat32(p + i * 4) : view.getFloat64(p + i * 8),
        ),
      ).toEqual([0, 0, 0, 1.5]);
    },
  );
});

describe('sanitisation before signal processing', () => {
  it('normalises Inf plus finite audio audibly without pre-clamping or mutating source', async () => {
    const buffer = fixture().drumSamples[0].audioBuffer!;
    buffer.copyToChannel(Float32Array.from([Infinity, 2, 1, -1]), 0);
    const result = await normalizeAudioBuffer(buffer, 0);
    expect(Array.from(result.getChannelData(0))).toEqual([0, 1, 0.5, -0.5]);
    expect(Array.from(buffer.getChannelData(0))).toEqual([Infinity, 2, 1, -1]);
  });
  it.each([false, true])(
    'passes clean unclamped data to resampling (hazard=%s)',
    async (hazard) => {
      const buffer = fixture().drumSamples[0].audioBuffer!;
      buffer.copyToChannel(Float32Array.from([hazard ? NaN : 0, 2, 1, -1]), 0);
      const source = { buffer: null as AudioBuffer | null, connect: vi.fn(), start: vi.fn() };
      const gain = { gain: { value: 1 }, connect: vi.fn() };
      vi.spyOn(audioContextManager, 'createOfflineContext').mockReturnValue({
        createBufferSource: () => source,
        createGain: () => gain,
        destination: {},
        startRendering: async () => {
          expect(Array.from(source.buffer!.getChannelData(0))).toEqual([0, 2, 1, -1]);
          expect(source.buffer === buffer).toBe(!hazard);
          return source.buffer!;
        },
      } as unknown as OfflineAudioContext);
      await convertAudioFormat(buffer, { sampleRate: 22050 });
      expect(Number.isNaN(buffer.getChannelData(0)[0])).toBe(hazard);
    },
  );
});

it('zeroes non-finite samples before downmix without clamping finite over-range samples', () => {
  const buffer = new AudioBuffer({ numberOfChannels: 2, length: 4, sampleRate: 44100 });
  buffer.copyToChannel(Float32Array.from([NaN, Infinity, -Infinity, 2]), 0);
  buffer.copyToChannel(Float32Array.from([1, 1, -1, 2]), 1);
  expect(Array.from(downmixStereoToMono(buffer).getChannelData(0))).toEqual([0.5, 0.5, -0.5, 2]);
  expect(Number.isNaN(buffer.getChannelData(0)[0])).toBe(true);
});
it('zeroes non-finite samples before direct encoder resampling without altering the original buffer', async () => {
  const buffer = fixture().drumSamples[0].audioBuffer!;
  buffer.copyToChannel(Float32Array.from([NaN, 2, 1, -1]), 0);
  const source = { buffer: null as AudioBuffer | null, connect: vi.fn(), start: vi.fn() };
  vi.stubGlobal(
    'OfflineAudioContext',
    class {
      destination = {};
      createBufferSource() {
        return source;
      }
      async startRendering() {
        expect(Array.from(source.buffer!.getChannelData(0))).toEqual([0, 2, 1, -1]);
        return source.buffer!;
      }
    },
  );
  await resampleAudioBuffer(buffer, 22050);
  expect(Number.isNaN(buffer.getChannelData(0)[0])).toBe(true);
});

describe('round-3 depth routing and retained-source regressions', () => {
  it.each(
    ['wav', 'aiff'].flatMap((format) =>
      [
        [18, 24],
        [20, 24],
        [10, 12],
        [4, 8],
      ].map(([depth, expected]) => ({ format, depth, expected })),
    ),
  )('rounds Original integer $depth up to $expected for $format', ({ format, depth, expected }) => {
    expect(exportBitDepth({ originalBitDepth: depth, isFloat: false }, undefined, format)).toBe(
      expected,
    );
    expect(exportBitDepth({ originalBitDepth: depth, isFloat: false }, 16, format)).toBe(16);
    expect(exportBitDepth({ originalBitDepth: depth, isFloat: true }, undefined, format)).toBe(24);
  });

  it.each(
    (['drum', 'multisample'] as const).flatMap((instrument) =>
      (['wav', 'aiff'] as const).map((format) => ({ instrument, format })),
    ),
  )(
    'imports 20-in-24 and exports Original PCM24 for $instrument / $format',
    async ({ instrument, format }) => {
      // Four mono 20-bit PCM integers, left-aligned in their 24-bit containers.
      const integers = [-524288, -262144, 262144, 524287];
      const bytes = new ArrayBuffer(68 + integers.length * 3);
      const view = new DataView(bytes);
      const raw = new Uint8Array(bytes);
      for (const [offset, text] of [
        [0, 'RIFF'],
        [8, 'WAVE'],
        [12, 'fmt '],
        [60, 'data'],
      ] as const)
        raw.set(new TextEncoder().encode(text), offset);
      view.setUint32(4, bytes.byteLength - 8, true);
      view.setUint32(16, 40, true);
      view.setUint16(20, 65534, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, 44100, true);
      view.setUint32(28, 44100 * 3, true);
      view.setUint16(32, 3, true);
      view.setUint16(34, 24, true);
      view.setUint16(36, 22, true);
      view.setUint16(38, 20, true);
      raw.set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
      view.setUint32(64, integers.length * 3, true);
      integers.forEach((value, i) => {
        const aligned = value * 16;
        raw[68 + i * 3] = aligned & 255;
        raw[69 + i * 3] = (aligned >> 8) & 255;
        raw[70 + i * 3] = (aligned >> 16) & 255;
      });
      // Only the browser decoder is adapted; parse metadata from the actual source header.
      vi.spyOn(audioContextManager, 'getAudioContext').mockResolvedValue({
        decodeAudioData: async (input: ArrayBuffer) => {
          const source = new DataView(input);
          const audio = new AudioBuffer({
            numberOfChannels: 1,
            length: integers.length,
            sampleRate: 44100,
          });
          for (let i = 0; i < integers.length; i++) {
            const p = 68 + i * 3;
            audio.getChannelData(0)[i] =
              (source.getUint8(p) | (source.getUint8(p + 1) << 8) | (source.getInt8(p + 2) << 16)) /
              8388608;
          }
          return audio;
        },
      } as AudioContext);
      const metadata = await readAudioMetadataFromArrayBuffer(
        bytes,
        'valid20.wav',
        bytes.byteLength,
      );
      expect(metadata).toMatchObject({ bitDepth: 20, isFloat: false, sampleRate: 44100 });
      const state = fixture(false);
      const sample = {
        ...state.drumSamples[0],
        file: new File([bytes], 'valid20.wav'),
        rootNote: 60,
        loopStart: 0,
        audioBuffer: metadata.audioBuffer,
        originalBitDepth: metadata.bitDepth,
        originalSampleRate: metadata.sampleRate,
        isFloat: metadata.isFloat,
        inPoint: 0,
        outPoint: metadata.duration,
        loopEnd: metadata.duration,
      };
      state.drumSamples = [sample];
      state.multisampleFiles = [sample];
      state.drumSettings.audioFormat = state.multisampleSettings.audioFormat = format;
      const kind = instrument;
      const preflight = buildDeviceExportPreflight(state, kind);
      expect(preflight.errors).toEqual([]);
      expect(preflight.formatSummary).toContain('24-bit');
      // Preflight estimates a 44-byte header for both formats; PCM payload must be 3 bytes/frame.
      expect(preflight.estimatedBytes).toBe(44 + integers.length * 3);
      const blob =
        kind === 'drum'
          ? await generateDrumPatch(state, 'Valid20', undefined, undefined, undefined, format)
          : await generateMultisamplePatch(
              state,
              'Valid20',
              undefined,
              undefined,
              undefined,
              undefined,
              format,
            );
      const zip = await JSZip.loadAsync(blob);
      const member = Object.values(zip.files).find((file) => /\.(wav|aif|aiff)$/.test(file.name))!;
      const output = await member.async('arraybuffer');
      const result = new DataView(output);
      if (format === 'wav') {
        expect(parseWavHeader(result)).toMatchObject({
          format: 'PCM',
          bitDepth: 24,
          dataLength: integers.length * 3,
        });
      } else {
        expect(String.fromCharCode(...new Uint8Array(output, 0, 4))).toBe('FORM');
        expect(String.fromCharCode(...new Uint8Array(output, 8, 4))).toBe('AIFF');
        const comm = chunk(output, 'COMM', false);
        expect(result.getUint16(comm)).toBe(1);
        expect(result.getUint32(comm + 2)).toBe(integers.length);
        expect(result.getUint16(comm + 6)).toBe(24);
        expect(result.getUint32(chunk(output, 'SSND', false) - 4)).toBe(8 + integers.length * 3);
      }
      const data =
        chunk(output, format === 'wav' ? 'data' : 'SSND', format === 'wav') +
        (format === 'aiff' ? 8 : 0);
      expect(output.byteLength - data).toBe(integers.length * 3);
      expect(Array.from(new Uint8Array(output, data)).some((value) => value !== 0)).toBe(true);
    },
  );

  it.each([undefined, 32])(
    'keeps missing session original bytes non-float at depth %s',
    async (depth) => {
      const { samples } = serializeProject(fixture(false));
      const restored = await decodeSampleData({
        ...samples[0],
        sourceFile: undefined,
        metadata: { ...samples[0].metadata, format: 'PCM', isFloat: false, bitDepth: depth },
      });
      expect(restored.metadata.isFloat).toBe(false);
      expect(String.fromCharCode(...new Uint8Array(await restored.file.arrayBuffer(), 0, 4))).toBe(
        'OPAS',
      );
      expect(restored.audioBuffer.length).toBe(4);
    },
  );

  it.each(
    ['drum', 'multisample'].flatMap((mode) => [undefined, 32].map((depth) => ({ mode, depth }))),
  )(
    'keeps missing library original bytes non-float for $mode at depth $depth',
    async ({ mode, depth }) => {
      const state = fixture(false);
      const stored = {
        ...state.drumSamples[0],
        originalIndex: 0,
        file: null,
        originalBitDepth: depth,
        isFloat: false,
        metadata: { format: 'PCM', isFloat: false, bitDepth: depth },
        audioBlob: encodeStoredAudio(state.drumSamples[0].audioBuffer!),
      };
      const [restored] =
        mode === 'drum'
          ? await restoreLibrarySamples([stored], 'drum')
          : await restoreLibrarySamples([stored], 'multisample');
      expect(restored.isFloat).toBe(false);
      expect(String.fromCharCode(...new Uint8Array(await restored.file!.arrayBuffer(), 0, 4))).toBe(
        'OPAS',
      );
      expect(restored.audioBuffer!.length).toBe(4);
    },
  );

  it.each([
    { extensible: false, fmtStart: 65526 },
    { extensible: true, fmtStart: 65526 },
    { extensible: true, fmtStart: 65500 },
  ])(
    'restores float with fmt crossing window (extensible=$extensible, start=$fmtStart)',
    async ({ extensible, fmtStart }) => {
      const original = new Uint8Array(await fixture().drumSamples[0].file!.arrayBuffer());
      const fmtSize = extensible ? 40 : 16;
      const dataStart = fmtStart + 8 + fmtSize;
      const raw = new Uint8Array(dataStart + 24);
      const view = new DataView(raw.buffer);
      raw.set(original.subarray(0, 12));
      view.setUint32(4, raw.length - 8, true);
      raw.set(new TextEncoder().encode('JUNK'), 12);
      view.setUint32(16, fmtStart - 20, true);
      raw.set(original.subarray(12, 36), fmtStart);
      view.setUint32(fmtStart + 4, fmtSize, true);
      if (extensible) {
        view.setUint16(fmtStart + 8, 65534, true);
        view.setUint16(fmtStart + 24, 22, true);
        view.setUint16(fmtStart + 26, 32, true);
        raw.set([3, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], fmtStart + 32);
      }
      raw.set(original.subarray(36), dataStart);
      expect(parseWavHeader(view).isFloat).toBe(true);
      const bytes = new Blob([raw]);
      const fullRead = vi.spyOn(bytes, 'arrayBuffer');
      const sizes: number[] = [];
      const read = Blob.prototype.arrayBuffer;
      vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
        sizes.push(this.size);
        return read.call(this);
      });
      expect(
        await restoreFloatSource({ originalBitDepth: 32, isFloat: false, format: 'PCM' }, bytes),
      ).toBe(true);
      expect(fullRead).not.toHaveBeenCalled();
      // The first window, two chunk headers, then the RIFF preamble with the fmt chunk alone.
      expect(sizes).toEqual([65536, 8, 8, 12 + 8 + fmtSize]);
    },
  );
});
