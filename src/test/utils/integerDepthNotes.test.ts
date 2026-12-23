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

/** A four-frame mono WAV. `validBits` selects a WAVE_FORMAT_EXTENSIBLE header. */
function wavFile(kind: 'pcm' | 'float' | { validBits: number }): File {
  const extensible = typeof kind === 'object';
  const fmtSize = extensible ? 40 : 16;
  const bytes = new ArrayBuffer(12 + 8 + fmtSize + 8 + 16);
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
  view.setUint32(28, 176400, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 32, true);
  if (extensible) {
    view.setUint16(36, 22, true);
    view.setUint16(38, kind.validBits, true);
    new Uint8Array(bytes).set([1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113], 44);
  }
  text(20 + fmtSize, 'data');
  view.setUint32(24 + fmtSize, 16, true);
  return new File([bytes], 'legacy.wav', { type: 'audio/wav' });
}

interface Case {
  title: string;
  file: () => File;
  recorded: number | undefined;
  isFloat: boolean;
  restored: number | undefined;
  note: string | null;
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
  },
  {
    title: '28 valid bits, saved with the stale container depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 32,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
  },
  {
    title: '28 valid bits, saved with the true depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: 28,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
  },
  {
    title: '32-bit integer',
    file: () => wavFile('pcm'),
    recorded: 32,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
  },
  {
    title: 'float',
    file: () => wavFile('float'),
    recorded: 32,
    isFloat: true,
    restored: 32,
    note: null,
  },
  {
    title: 'unavailable header',
    file: () => new File(['not a wave file'], 'legacy.wav'),
    recorded: 32,
    isFloat: false,
    restored: 32,
    note: integerNote(32),
  },
  {
    title: '24 valid bits in a 32-bit container, saved without a depth',
    file: () => wavFile({ validBits: 24 }),
    recorded: undefined,
    isFloat: false,
    restored: 24,
    note: null,
  },
  {
    title: '28 valid bits, saved without a depth',
    file: () => wavFile({ validBits: 28 }),
    recorded: undefined,
    isFloat: false,
    restored: 28,
    note: integerNote(28),
  },
  {
    title: 'no saved depth and an unavailable header',
    file: () => new File(['not a wave file'], 'legacy.wav'),
    recorded: undefined,
    isFloat: false,
    restored: undefined,
    note: null,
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
    isFloat: false,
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

/** Everything the exporter does with an unknown depth stays as it was: 16-bit. */
const exportDepth = (c: Case) => (c.restored === undefined ? 16 : 24);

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
    expect(await expectExportDepth(await generateDrumPatch(state, 'Legacy'))).toBe(exportDepth(c));
  });

  it('through project archive restore and device export', async () => {
    const restored = await importProjectArchive(await exportProjectArchive(project(c)));
    expect(restored.drumSamples[0].originalBitDepth).toBe(c.restored);
    const state: AppState = { ...initialState, ...restored, drumSamples: restored.drumSamples };
    expectNotes(buildDeviceExportPreflight(state, 'drum').warnings, c);
    expect(await expectExportDepth(await generateDrumPatch(state, 'Legacy'))).toBe(exportDepth(c));
  });

  it('through library single export', async () => {
    const preset = savedPreset(c);
    const restored = await deserializeLibraryPreset(preset);
    expect(restored.drumSamples[0].originalBitDepth).toBe(c.restored);
    expectNotes((await preflightSavedPreset(preset)).warnings, c);
    expect(await expectExportDepth(await renderSavedPreset(preset))).toBe(exportDepth(c));
    expect(preset.data.drumSamples[0].originalBitDepth).toBe(c.recorded);
  });

  it('through library batch export', async () => {
    const onWarnings = vi.fn<(name: string, warnings: string[]) => void>();
    const archive = await buildLibraryBatchArchive([savedPreset(c)], { onWarnings });
    expectNotes(onWarnings.mock.calls[0][1], c);
    expect(await expectExportDepth(archive, 'Legacy kit.preset/')).toBe(exportDepth(c));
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
