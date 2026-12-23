import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { deserializeLibraryPreset, type LibraryPreset } from '../../utils/libraryUtils';
import {
  buildLibraryBatchArchive,
  preflightSavedPreset,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { audioBufferToWav } from '../../utils/wavExport';
import { resolveSourceEncoding } from '../../utils/floatSource';

/** A four-frame mono WAV. `validBits` selects a WAVE_FORMAT_EXTENSIBLE header. */
function wavFile(kind: 'pcm' | 'float' | { validBits: number } | { pcmBits: 8 | 16 | 24 }): File {
  const extensible = typeof kind === 'object' && 'validBits' in kind;
  const container = typeof kind === 'object' && 'pcmBits' in kind ? kind.pcmBits : 32;
  const fmtSize = extensible ? 40 : 16;
  const dataSize = (container / 8) * 4;
  const bytes = new ArrayBuffer(12 + 8 + fmtSize + 8 + dataSize);
  const view = new DataView(bytes);
  const text = (offset: number, id: string) =>
    Array.from(id).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, bytes.byteLength - 8, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, fmtSize, true);
  view.setUint16(20, extensible ? 65534 : kind === 'float' ? 3 : 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * (container / 8), true);
  view.setUint16(32, container / 8, true);
  view.setUint16(34, container, true);
  if (extensible) {
    view.setUint16(36, 22, true);
    view.setUint16(38, kind.validBits, true);
    new Uint8Array(bytes).set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
  }
  text(20 + fmtSize, 'data');
  view.setUint32(24 + fmtSize, dataSize, true);
  return new File([bytes], 'legacy.wav', { type: 'audio/wav' });
}

interface Case {
  title: string;
  file: () => File;
  recorded: number | undefined;
  /** What the saved record says about float; most legacy records say integer. */
  savedFloat?: boolean;
  savedFormat?: string;
  isFloat: boolean;
  restored: number | undefined;
  note: string | null;
  /** Bit depth of the WAV member the device export writes at "original" quality. */
  exported: number;
}

const integerNote = (depth: number) => `${depth}-bit integer audio is reduced to 24-bit`;

const CASES: Case[] = [
  {
    title: '24 valid bits in a 32-bit container, saved with the stale container depth',
    file: () => wavFile({ validBits: 24 }),
    recorded: 32,
    isFloat: false,
    restored: 24,
    note: null,
    exported: 24,
  },
  {
    title: '28 valid bits, saved with the stale container depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 32,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '28 valid bits, saved with the true depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 28,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '32-bit integer',
    file: () => wavFile('pcm'),
    recorded: 32,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
    exported: 24,
  },
  {
    title: 'float',
    file: () => wavFile('float'),
    recorded: 32,
    isFloat: true,
    restored: 32,
    note: null,
    exported: 24,
  },
  {
    title: 'unavailable header',
    file: () => new File(['not a wave file'], 'legacy.wav'),
    recorded: 32,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
    exported: 24,
  },
  {
    title: '24 valid bits in a 32-bit container, saved without a depth',
    file: () => wavFile({ validBits: 24 }),
    recorded: undefined,
    isFloat: false,
    restored: 24,
    note: null,
    exported: 24,
  },
  {
    title: '28 valid bits, saved without a depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: undefined,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: 'no saved depth and an unavailable header',
    file: () => new File(['not a wave file'], 'legacy.wav'),
    recorded: undefined,
    isFloat: false,
    restored: undefined,
    note: null,
    exported: 16,
  },
  {
    title: '24 valid bits, saved as 28',
    file: () => wavFile({ validBits: 24 }),
    recorded: 28,
    isFloat: false,
    restored: 24,
    note: null,
    exported: 24,
  },
  {
    title: '28 valid bits, saved as 24',
    file: () => wavFile({ validBits: 28 }),
    recorded: 24,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '25 valid bits, saved as 24',
    file: () => wavFile({ validBits: 25 }),
    recorded: 24,
    isFloat: false,
    restored: 25,
    note: integerNote(25),
    exported: 24,
  },
  {
    title: '31 valid bits, saved with the stale container depth',
    file: () => wavFile({ validBits: 31 }),
    recorded: 32,
    isFloat: false,
    restored: 31,
    note: integerNote(31),
    exported: 24,
  },
  {
    title: '8-bit, saved without a depth',
    file: () => wavFile({ pcmBits: 8 }),
    recorded: undefined,
    isFloat: false,
    restored: 8,
    note: null,
    exported: 8,
  },
  {
    title: '8-bit, saved as 16',
    file: () => wavFile({ pcmBits: 8 }),
    recorded: 16,
    isFloat: false,
    restored: 8,
    note: null,
    exported: 8,
  },
  {
    title: '16-bit, saved without a depth',
    file: () => wavFile({ pcmBits: 16 }),
    recorded: undefined,
    isFloat: false,
    restored: 16,
    note: null,
    exported: 16,
  },
  {
    title: '16-bit stored copy of a 24-bit source',
    file: () => wavFile({ pcmBits: 16 }),
    recorded: 24,
    isFloat: false,
    restored: 24,
    note: null,
    exported: 24,
  },
  {
    title: '16-bit stored copy of a 32-bit source',
    file: () => wavFile({ pcmBits: 16 }),
    recorded: 32,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
    exported: 24,
  },
  {
    title: '28 valid bits, saved as float with a 28-bit depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 28,
    savedFloat: true,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '28 valid bits, saved as float without a depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: undefined,
    savedFloat: true,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '24 valid bits in a 32-bit container, saved as float with the container depth',
    file: () => wavFile({ validBits: 24 }),
    recorded: 32,
    savedFloat: true,
    isFloat: false,
    restored: 24,
    note: null,
    exported: 24,
  },
  {
    title: '28 valid bits, saved as float with the container depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 32,
    savedFloat: true,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
    exported: 24,
  },
  {
    title: '32-bit integer, saved as float with the container depth',
    file: () => wavFile('pcm'),
    recorded: 32,
    savedFloat: true,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
    exported: 24,
  },
  {
    title: 'float file, saved as 28-bit integer',
    file: () => wavFile('float'),
    recorded: 28,
    isFloat: true,
    restored: 32,
    note: null,
    exported: 24,
  },
  {
    title: '16-bit stored copy of a source saved as float',
    file: () => wavFile({ pcmBits: 16 }),
    recorded: 32,
    savedFloat: true,
    isFloat: true,
    restored: 32,
    note: null,
    exported: 24,
  },
];

function audioBuffer(): AudioBuffer {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  audio.copyToChannel(Float32Array.from([0.5, -0.5, 0.25, -0.25]), 0);
  return audio;
}

const drumSettings = {
  ...initialState.drumSettings,
  presetName: 'Legacy kit',
  bitDepth: 0,
  sampleRate: 0,
  channels: 0,
  normalize: false,
};

function storedSample(c: Case, audio: AudioBuffer) {
  return {
    ...initialState.drumSamples[0],
    name: 'legacy.wav',
    file: c.file(),
    audioBuffer: audio,
    isLoaded: true,
    isAssigned: true,
    assignedKey: 0,
    originalBitDepth: c.recorded,
    originalSampleRate: 44100,
    originalChannels: 1,
    isFloat: c.savedFloat ?? false,
    ...(c.savedFormat ? { format: c.savedFormat } : {}),
    inPoint: 0,
    outPoint: audio.duration,
    duration: audio.duration,
  };
}

function project(c: Case): AppState {
  return { ...initialState, drumSamples: [storedSample(c, audioBuffer())], drumSettings };
}

function savedPreset(c: Case): LibraryPreset {
  const audio = audioBuffer();
  const { audioBuffer: _decoded, ...sample } = storedSample(c, audio);
  return {
    id: 'legacy',
    name: 'Legacy kit',
    type: 'drum',
    createdAt: 1,
    updatedAt: 1,
    isFavorite: false,
    data: {
      drumSettings,
      multisampleFiles: [],
      drumSamples: [{ ...sample, originalIndex: 0, audioBlob: encodeStoredAudio(audio) }],
    },
  };
}

function expectNotes(warnings: string[], c: Case) {
  const notes = warnings.filter((warning) => warning.includes('integer audio is reduced'));
  expect(notes).toEqual(c.note ? [expect.stringContaining(c.note)] : []);
}

async function expectExportDepth(archive: Blob, prefix = '') {
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  const member = Object.values(zip.files).find(
    (entry) => entry.name.startsWith(prefix) && entry.name.endsWith('.wav'),
  )!;
  return new DataView(await member.async('arraybuffer')).getUint16(34, true);
}

describe.each(CASES)('saved $title audio', (c) => {
  it('through session restore and device export', async () => {
    const { session, samples } = serializeProject(project(c));
    const metadata = structuredClone(samples[0].metadata);
    const restored = await deserializeProject(session, async () => samples[0]);
    expect(restored.drumSamples[0].originalBitDepth).toBe(c.restored);
    expect(restored.drumSamples[0].isFloat).toBe(c.isFloat);
    expect(samples[0].metadata).toEqual(metadata);
    const state: AppState = { ...initialState, ...restored, drumSamples: restored.drumSamples };
    expectNotes(buildDeviceExportPreflight(state, 'drum').warnings, c);
    expect(await expectExportDepth(await generateDrumPatch(state, 'Legacy'))).toBe(c.exported);
  });

  it('through project archive restore and device export', async () => {
    const saved = project(c);
    const restored = await importProjectArchive(await exportProjectArchive(saved));
    expect(restored.drumSamples[0].originalBitDepth).toBe(c.restored);
    expect(saved.drumSamples[0].originalBitDepth).toBe(c.recorded);
    const state: AppState = { ...initialState, ...restored, drumSamples: restored.drumSamples };
    expectNotes(buildDeviceExportPreflight(state, 'drum').warnings, c);
    expect(await expectExportDepth(await generateDrumPatch(state, 'Legacy'))).toBe(c.exported);
  });

  it('through library single export', async () => {
    const preset = savedPreset(c);
    const restored = await deserializeLibraryPreset(preset);
    expect(restored.drumSamples[0].originalBitDepth).toBe(c.restored);
    expectNotes((await preflightSavedPreset(preset)).warnings, c);
    expect(await expectExportDepth(await renderSavedPreset(preset))).toBe(c.exported);
    expect(preset.data.drumSamples[0].originalBitDepth).toBe(c.recorded);
  });

  it('through library batch export', async () => {
    const onWarnings = vi.fn<(name: string, warnings: string[]) => void>();
    const preset = savedPreset(c);
    const archive = await buildLibraryBatchArchive([preset], { onWarnings });
    expectNotes(onWarnings.mock.calls[0][1], c);
    expect(await expectExportDepth(archive, 'Legacy kit.preset/')).toBe(c.exported);
    expect(preset.data.drumSamples[0].originalBitDepth).toBe(c.recorded);
  });
});

describe('depth notes follow the exported depth', () => {
  it('corrects a stale depth kept only in legacy library metadata', async () => {
    const preset = savedPreset(CASES[0]);
    const sample = preset.data.drumSamples[0];
    delete sample.originalBitDepth;
    sample.metadata = { bitDepth: 32 };
    const restored = await deserializeLibraryPreset(preset);
    expect(restored.drumSamples[0].originalBitDepth).toBe(24);
    expect(sample.metadata).toEqual({ bitDepth: 32 });
    expectNotes((await preflightSavedPreset(preset)).warnings, CASES[0]);
  });

  // Before the Studio rewrite a library load replaced the sample's file with the 16-bit
  // copy the library had written, while keeping the true depth beside it.
  it.each([24, 32])(
    'keeps a saved %s-bit depth beside the 16-bit copy this app writes',
    async (depth) => {
      const preset = savedPreset({ ...CASES[0], recorded: undefined });
      const sample = preset.data.drumSamples[0];
      const copy = await audioBufferToWav(audioBuffer());
      delete sample.file;
      sample.audioBlob = copy;
      sample.metadata = { bitDepth: depth };
      const restored = await deserializeLibraryPreset(preset);
      expect(restored.drumSamples[0].originalBitDepth).toBe(depth);
      expect(restored.drumSamples[0].isFloat).toBe(false);
      expect(sample.metadata).toEqual({ bitDepth: depth });
    },
  );

  // Older library records name float only in their metadata format.
  it.each([32, undefined])(
    'keeps the float class of a 16-bit copy whose record says float (saved depth %s)',
    async (depth) => {
      const preset = savedPreset({ ...CASES[0], file: () => wavFile({ pcmBits: 16 }) });
      const sample = preset.data.drumSamples[0];
      sample.originalBitDepth = depth;
      delete sample.isFloat;
      sample.metadata = { format: 'IEEE Float' };
      const restored = await deserializeLibraryPreset(preset);
      expect(restored.drumSamples[0].isFloat).toBe(true);
      expect(restored.drumSamples[0].originalBitDepth).toBe(depth);
    },
  );

  it('reads only chunk headers and fmt from a shared source whose fmt is late', async () => {
    const original = new Uint8Array(await wavFile({ pcmBits: 24 }).arrayBuffer());
    const padding = 300_000;
    const raw = new Uint8Array(12 + 8 + padding + 24);
    raw.set(original.subarray(0, 12));
    raw.set(new TextEncoder().encode('data'), 12);
    new DataView(raw.buffer).setUint32(16, padding, true);
    raw.set(original.subarray(12, 36), 20 + padding);
    const shared = new Blob([raw]);
    const sizes: number[] = [];
    const read = Blob.prototype.arrayBuffer;
    vi.spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
      sizes.push(this.size);
      return read.call(this);
    });
    for (let sample = 0; sample < 24; sample++)
      expect(await resolveSourceEncoding({ originalBitDepth: 32 }, shared)).toEqual({
        isFloat: false,
        originalBitDepth: 24,
      });
    // Read once for all of them: the first window, two chunk headers, then fmt alone.
    expect(sizes).toEqual([65536, 8, 8, 36]);
  });

  // A library export restores one preset twice: once to check it, once to build it.
  it('reads a header once for many samples that share a stored file', async () => {
    const preset = savedPreset(CASES[0]);
    const [sample] = preset.data.drumSamples;
    const file = sample.file as File;
    const slice = vi.spyOn(file, 'slice');
    preset.data.drumSamples = Array.from({ length: 24 }, (_, originalIndex) => ({
      ...sample,
      originalIndex,
    }));
    for (let pass = 0; pass < 2; pass++) {
      const restored = await deserializeLibraryPreset(preset);
      expect(restored.drumSamples.map((item) => item.originalBitDepth)).toContain(24);
    }
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it('reads a header once when a project restores samples sharing a source', async () => {
    const { session, samples } = serializeProject(project(CASES[0]));
    const slice = vi.spyOn(samples[0].sourceFile as File, 'slice');
    for (let pass = 0; pass < 2; pass++) {
      const restored = await deserializeProject(session, async () => samples[0]);
      expect(restored.drumSamples[0].originalBitDepth).toBe(24);
    }
    expect(slice).toHaveBeenCalledTimes(1);
  });

  it('does not remember a failed read as an unreadable header', async () => {
    const file = wavFile({ validBits: 24 });
    vi.spyOn(file, 'slice').mockImplementationOnce(() => {
      const broken = new Blob();
      broken.arrayBuffer = () => Promise.reject(new DOMException('gone', 'NotReadableError'));
      return broken;
    });
    const record = { originalBitDepth: 32 };
    expect(await resolveSourceEncoding(record, file)).toEqual({
      isFloat: false,
      originalBitDepth: 32,
    });
    expect(await resolveSourceEncoding(record, file)).toEqual({
      isFloat: false,
      originalBitDepth: 24,
    });
  });

  it.each([
    { isFloat: true, originalBitDepth: 32 },
    { isFloat: false, originalBitDepth: 28 },
  ])('keeps a saved record ($isFloat, $originalBitDepth) beside no WAV header', async (record) => {
    const bytes = new Blob(['not a wave file']);
    expect(await resolveSourceEncoding(record, bytes)).toEqual(record);
  });

  it('keeps an explicit float flag when a readable header proves neither', async () => {
    const aLaw = new Uint8Array(await wavFile('pcm').arrayBuffer());
    aLaw[20] = 6;
    const record = { isFloat: true, originalBitDepth: 32 };
    expect(await resolveSourceEncoding(record, new Blob([aLaw]))).toEqual(record);
  });

  it('leaves the depth unknown when the header does not prove integer PCM', async () => {
    const aLaw = new Uint8Array(await wavFile('pcm').arrayBuffer());
    aLaw[20] = 6;
    const preset = savedPreset({
      ...CASES[0],
      file: () => new File([aLaw], 'legacy.wav'),
      recorded: undefined,
    });
    const restored = await deserializeLibraryPreset(preset);
    expect(restored.drumSamples[0].originalBitDepth).toBeUndefined();
  });

  it.each([25, 28, 31])('names a %s-bit integer source reduced to 24-bit WAV', (depth) => {
    const state = project({ ...CASES[3], recorded: depth });
    expect(buildDeviceExportPreflight(state, 'drum').warnings).toContain(
      `legacy.wav: ${depth}-bit integer audio is reduced to 24-bit`,
    );
  });

  it.each([28, 32])('names a %s-bit integer source reduced by a 16-bit AIFF export', (depth) => {
    const state = project({ ...CASES[3], recorded: depth });
    state.drumSettings = { ...state.drumSettings, audioFormat: 'aiff', bitDepth: 16 };
    expect(buildDeviceExportPreflight(state, 'drum').warnings).toContain(
      `legacy.wav: ${depth}-bit integer audio is reduced to 16-bit`,
    );
  });

  it.each([28, 32])('says nothing when AIFF keeps a %s-bit source at 32-bit', (depth) => {
    const state = project({ ...CASES[3], recorded: depth });
    state.drumSettings = { ...state.drumSettings, audioFormat: 'aiff', bitDepth: 0 };
    expect(buildDeviceExportPreflight(state, 'drum').warnings.join(' ')).not.toContain('reduced');
  });

  it('says nothing about a 24-bit source', () => {
    const state = project({ ...CASES[3], recorded: 24 });
    state.drumSettings = { ...state.drumSettings, bitDepth: 16 };
    expect(buildDeviceExportPreflight(state, 'drum').warnings.join(' ')).not.toContain('reduced');
  });
});
