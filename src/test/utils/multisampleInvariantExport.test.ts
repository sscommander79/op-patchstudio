import JSZip from 'jszip';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
import { describe, expect, it } from 'vitest';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import {
  buildLibraryBatchArchive,
  preflightSavedPreset,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import { encodeStoredAudio } from '../../utils/storedAudio';
import type { LibraryPreset } from '../../utils/libraryUtils';
import { legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';

export function legacyDuplicateLibrary(): LibraryPreset {
  const state = legacyDuplicateState();
  return {
    id: 'legacy-duplicate-library',
    name: 'Legacy duplicates',
    type: 'multisample',
    createdAt: 1,
    updatedAt: 1,
    isFavorite: false,
    data: {
      multisampleSettings: state.multisampleSettings,
      drumSamples: [],
      multisampleFiles: state.multisampleFiles.map(({ audioBuffer, ...zone }) => ({
        ...zone,
        audioBlob: encodeStoredAudio(audioBuffer!),
      })),
    },
  };
}
describe('multisample invariant on every device export entry', () => {
  it('blocks preflight with note and both zone names', () => {
    const result = buildDeviceExportPreflight(legacyDuplicateState(), 'multisample');
    expect(result.errors.join(' ')).toMatch(
      /Root-note conflict.*MIDI 60.*legacy-a.wav.*legacy-b.wav/,
    );
  });
  it('blocks direct editor export before processing audio', async () => {
    await expect(generateMultisamplePatch(legacyDuplicateState(), 'Legacy')).rejects.toThrow(
      /Root-note conflict.*MIDI 60/,
    );
  });
  it('blocks library preflight, single download and batch', async () => {
    const preset = legacyDuplicateLibrary();
    expect((await preflightSavedPreset(preset)).errors.join(' ')).toMatch(
      /Root-note conflict.*legacy-a.wav.*legacy-b.wav/,
    );
    await expect(renderSavedPreset(preset)).rejects.toThrow(/Root-note conflict/);
    await expect(buildLibraryBatchArchive([preset])).rejects.toThrow(/Root-note conflict/);
  });
  it('excluding, removing or editing a conflicting zone clears preflight', () => {
    for (const resolve of ['exclude', 'remove', 'edit']) {
      const state = legacyDuplicateState();
      if (resolve === 'exclude')
        state.multisampleFiles[1] = { ...state.multisampleFiles[1], included: false };
      if (resolve === 'remove') state.multisampleFiles.pop();
      if (resolve === 'edit') state.multisampleFiles[1].rootNote = 61;
      expect(buildDeviceExportPreflight(state, 'multisample').errors).toEqual([]);
      expect(buildDeviceExportPreflight(state, 'multisample').includedCount).toBe(
        resolve === 'edit' ? 2 : 1,
      );
    }
  });
});

it.each([72, 60])('exports contiguous 0..127 ranges with audio-less root %s', async (missing) => {
  const state = legacyDuplicateState();
  state.multisampleFiles = [72, 60, 48].map((root) => ({
    ...duplicateZone(`zone-${root}.wav`, root),
    ...(root === missing ? { audioBuffer: null, isLoaded: false } : {}),
  }));
  const zip = await JSZip.loadAsync(await generateMultisamplePatch(state, 'Ranges'));
  const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
  expect(
    patch.regions.map((region: { lokey: number; hikey: number }) => [region.lokey, region.hikey]),
  ).toEqual([
    [0, 48],
    [49, 127],
  ]);
  expect(
    patch.regions.map((region: { 'pitch.keycenter': number }) => region['pitch.keycenter']),
  ).toEqual(missing === 72 ? [48, 60] : [48, 72]);
  expect(buildDeviceExportPreflight(state, 'multisample').includedCount).toBe(2);
});

it.each([null, NaN, 60.5, -1, 128])(
  'invalid root %s has distinct preflight and generator wording',
  async (rootNote) => {
    const state = legacyDuplicateState();
    state.multisampleFiles = [{ ...duplicateZone('invalid.wav'), rootNote: rootNote as number }];
    const errors = buildDeviceExportPreflight(state, 'multisample').errors.join(' ');
    expect(errors).toMatch(/Invalid root note.*invalid.wav.*Edit the root/);
    expect(errors).not.toMatch(/Root-note conflict|assigned to more than/);
    await expect(generateMultisamplePatch(state, 'Invalid')).rejects.toThrow(/Invalid root note/);
  },
);
