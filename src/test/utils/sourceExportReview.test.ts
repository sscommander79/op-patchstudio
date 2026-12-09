import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { restoreLibrarySamples } from '../../utils/libraryUtils';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { audioBufferToWav } from '../../utils/wavExport';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { countPcm24Hazards, quantisePcm24, quantisePcm24Sample } from '../../utils/pcmQuantisation';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { planAudioConversion } from '../../utils/exportPlanning';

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
  it.each(['session/archive', 'library'] as const)(
    'repairs legacy float classification in memory on %s restore',
    async (route) => {
      const state = fixture();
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
