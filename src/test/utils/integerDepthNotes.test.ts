import { describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import type { LibraryPreset } from '../../utils/libraryUtils';
import {
  buildLibraryBatchArchive,
  preflightSavedPreset,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { encodeStoredAudio } from '../../utils/storedAudio';

/** A four-frame mono WAV. `validBits` selects a WAVE_FORMAT_EXTENSIBLE header. */
function wavFile(kind: 'float' | { pcmBits: 24 | 32 } | { validBits: number }): File {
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
  depth: number;
  isFloat: boolean;
  note: string | null;
}

const integerNote = (depth: number) => `${depth}-bit integer audio is reduced to 24-bit`;

const integer = (depth: number, file: Case['file']): Case => ({
  title: `${depth}-bit integer`,
  file,
  depth,
  isFloat: false,
  note: depth > 24 ? integerNote(depth) : null,
});

const CASES: Case[] = [
  integer(24, () => wavFile({ pcmBits: 24 })),
  ...[25, 28, 31].map((depth) => integer(depth, () => wavFile({ validBits: depth }))),
  integer(32, () => wavFile({ pcmBits: 32 })),
  { title: 'float', file: () => wavFile('float'), depth: 32, isFloat: true, note: null },
];

function audioBuffer(): AudioBuffer {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  audio.copyToChannel(Float32Array.from([0.5, -0.5, 0.25, -0.25]), 0);
  return audio;
}

const drumSettings = {
  ...initialState.drumSettings,
  presetName: 'Depth kit',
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
    originalBitDepth: c.depth,
    originalSampleRate: 44100,
    originalChannels: 1,
    isFloat: c.isFloat,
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
    id: 'depth',
    name: 'Depth kit',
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

/** A restored project keeps the depth, says so in its note, and writes 24-bit. */
async function expectRestored(restored: Partial<AppState>, c: Case) {
  const state: AppState = { ...initialState, ...restored };
  expect(state.drumSamples[0].originalBitDepth).toBe(c.depth);
  expectNotes(buildDeviceExportPreflight(state, 'drum').warnings, c);
  expect(await expectExportDepth(await generateDrumPatch(state, 'Depth'))).toBe(24);
}

describe.each(CASES)('saved $title audio', (c) => {
  it('through session restore and device export', async () => {
    const { session, samples } = serializeProject(project(c));
    await expectRestored(await deserializeProject(session, async () => samples[0]), c);
  });

  it('through project archive restore and device export', async () => {
    await expectRestored(await importProjectArchive(await exportProjectArchive(project(c))), c);
  });

  it('through library single export', async () => {
    const preset = savedPreset(c);
    expectNotes((await preflightSavedPreset(preset)).warnings, c);
    expect(await expectExportDepth(await renderSavedPreset(preset))).toBe(24);
    expect(preset.data.drumSamples[0].originalBitDepth).toBe(c.depth);
  });

  it('through library batch export', async () => {
    const onWarnings = vi.fn<(name: string, warnings: string[]) => void>();
    const preset = savedPreset(c);
    const archive = await buildLibraryBatchArchive([preset], { onWarnings });
    expectNotes(onWarnings.mock.calls[0]?.[1] ?? [], c);
    expect(await expectExportDepth(archive, 'Depth kit.preset/')).toBe(24);
    expect(preset.data.drumSamples[0].originalBitDepth).toBe(c.depth);
  });
});

describe('depth notes follow the exported depth', () => {
  const notes = (depth: number, settings: Partial<AppState['drumSettings']>) => {
    const state = project(integer(depth, () => wavFile({ pcmBits: 32 })));
    state.drumSettings = { ...state.drumSettings, ...settings };
    return buildDeviceExportPreflight(state, 'drum').warnings;
  };

  it.each([28, 32])('names a %s-bit integer source reduced by a 16-bit AIFF export', (depth) => {
    expect(notes(depth, { audioFormat: 'aiff', bitDepth: 16 })).toContain(
      `legacy.wav: ${depth}-bit integer audio is reduced to 16-bit`,
    );
  });

  it.each([28, 32])('says nothing when AIFF keeps a %s-bit source at 32-bit', (depth) => {
    expect(notes(depth, { audioFormat: 'aiff', bitDepth: 0 }).join(' ')).not.toContain('reduced');
  });

  it('says nothing about a 24-bit source', () => {
    expect(notes(24, { bitDepth: 16 }).join(' ')).not.toContain('reduced');
  });
});
