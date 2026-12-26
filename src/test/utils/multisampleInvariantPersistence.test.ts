import {
  legacySessionFixture,
  legacyLibraryFixture,
  legacyArchiveFixture,
} from '../fixtures/n5aLegacyStored';
import { describe, expect, it } from 'vitest';
import { appReducer } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { deserializeLibraryPreset } from '../../utils/libraryUtils';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import * as policy from '../../utils/multisampleZones';
import { duplicateZone, legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';
import type { LibraryPreset } from '../../utils/libraryUtils';

function expectConflict(project: Awaited<ReturnType<typeof deserializeProject>>) {
  expect(project.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(project.multisampleFiles.map((zone) => [...zone.audioBuffer!.getChannelData(0)])).toEqual([
    Array(8).fill(0.25),
    Array(8).fill(-0.5),
  ]);
  expect(policy.validateMultisampleZones(project.multisampleFiles).valid).toBe(false);
  for (const type of ['RESTORE_SESSION', 'IMPORT_PROJECT'] as const) {
    const restored = appReducer(legacyDuplicateState(), { type, payload: project });
    expect(restored.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
    expect(restored.notifications.at(-1)).toMatchObject({
      type: 'warning',
      title: 'Loaded project has root-note conflicts',
      message: expect.stringMatching(
        /C3.*MIDI 60.*legacy-a.wav.*legacy-b.wav.*Download for OP-XY waits until.*resolved/,
      ),
    });
  }
  const library = appReducer(legacyDuplicateState(), {
    type: 'RESTORE_LIBRARY',
    payload: { mode: 'multisample', project },
  });
  expect(library.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(library.notifications.at(-1)?.message).toMatch(
    /MIDI 60.*Download for OP-XY waits until.*resolved/,
  );
  const state = appReducer(legacyDuplicateState(), { type: 'RESTORE_SESSION', payload: project });
  expect(buildDeviceExportPreflight(state, 'multisample').errors.join(' ')).toMatch(
    /Root-note conflict.*legacy-a.wav.*legacy-b.wav/,
  );
  return state;
}
describe('non-destructive legacy duplicate persistence', () => {
  it('validates session load and save/reload without rewriting the stored session or sample bytes', async () => {
    const stored = legacySessionFixture();
    const before = JSON.stringify(stored.session);
    const blobs = await Promise.all(
      stored.samples.map(async (sample) =>
        Array.from(new Uint8Array(await sample.data.arrayBuffer())),
      ),
    );
    const project = await deserializeProject(
      stored.session,
      async (id) => stored.samples.find((sample) => sample.id === id) ?? null,
    );
    expect(policy.validateMultisampleZones(project.multisampleFiles).conflicts).toMatchObject([
      { reason: 'duplicate-root', rootNote: 60, names: ['legacy-a.wav', 'legacy-b.wav'] },
    ]);
    expect(
      buildDeviceExportPreflight(
        { ...legacyDuplicateState(), ...project },
        'multisample',
      ).errors.join(' '),
    ).toMatch(/Root-note conflict/);
    const resolved = appReducer(
      { ...legacyDuplicateState(), ...project },
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 1, updates: { included: false } } },
    );
    expect(policy.validateMultisampleZones(resolved.multisampleFiles).conflicts).toEqual([]);
    expect(buildDeviceExportPreflight(resolved, 'multisample').errors).toEqual([]);
    const state = expectConflict(project);
    expect(JSON.stringify(stored.session)).toBe(before);
    expect(
      await Promise.all(
        stored.samples.map(async (sample) =>
          Array.from(new Uint8Array(await sample.data.arrayBuffer())),
        ),
      ),
    ).toEqual(blobs);
    const saved = serializeProject(state);
    expectConflict(
      await deserializeProject(
        saved.session,
        async (id) => saved.samples.find((sample) => sample.id === id) ?? null,
      ),
    );
  });
  it('validates library load without changing its bytes and preserves both zones on save/reload', async () => {
    const preset = legacyLibraryFixture();
    const before = JSON.stringify(preset);
    const bytes = await Promise.all(
      preset.data.multisampleFiles.map(async (zone) =>
        Array.from(new Uint8Array(await zone.audioBlob.arrayBuffer())),
      ),
    );
    const project = await deserializeLibraryPreset(preset);
    expect(policy.validateMultisampleZones(project.multisampleFiles).conflicts).toMatchObject([
      { reason: 'duplicate-root', rootNote: 60, names: ['legacy-a.wav', 'legacy-b.wav'] },
    ]);
    expect(
      buildDeviceExportPreflight(
        { ...legacyDuplicateState(), ...project },
        'multisample',
      ).errors.join(' '),
    ).toMatch(/Root-note conflict/);
    const resolved = appReducer(
      { ...legacyDuplicateState(), ...project },
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 1, updates: { included: false } } },
    );
    expect(policy.validateMultisampleZones(resolved.multisampleFiles).conflicts).toEqual([]);
    expect(buildDeviceExportPreflight(resolved, 'multisample').errors).toEqual([]);
    const state = expectConflict(project);
    expect(JSON.stringify(preset)).toBe(before);
    expect(
      await Promise.all(
        preset.data.multisampleFiles.map(async (zone) =>
          Array.from(new Uint8Array(await zone.audioBlob.arrayBuffer())),
        ),
      ),
    ).toEqual(bytes);
    const saved: LibraryPreset = {
      ...preset,
      data: {
        ...preset.data,
        multisampleFiles: state.multisampleFiles.map(({ audioBuffer, ...zone }) => ({
          ...zone,
          audioBlob: encodeStoredAudio(audioBuffer!),
        })),
      },
    };
    expectConflict(await deserializeLibraryPreset(saved));
  });
  it('imports a legacy duplicate archive, retains its exact bytes and preserves conflicts on save/reload', async () => {
    const archive = legacyArchiveFixture();
    const before = new Uint8Array(await archive.arrayBuffer());
    const project = await importProjectArchive(archive);
    expect(policy.validateMultisampleZones(project.multisampleFiles).conflicts).toMatchObject([
      { reason: 'duplicate-root', rootNote: 60, names: ['legacy-a.wav', 'legacy-b.wav'] },
    ]);
    expect(
      buildDeviceExportPreflight(
        { ...legacyDuplicateState(), ...project },
        'multisample',
      ).errors.join(' '),
    ).toMatch(/Root-note conflict/);
    const resolved = appReducer(
      { ...legacyDuplicateState(), ...project },
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 1, updates: { included: false } } },
    );
    expect(policy.validateMultisampleZones(resolved.multisampleFiles).conflicts).toEqual([]);
    expect(buildDeviceExportPreflight(resolved, 'multisample').errors).toEqual([]);
    const state = expectConflict(project);
    expect(new Uint8Array(await archive.arrayBuffer())).toEqual(before);
    expectConflict(await importProjectArchive(await exportProjectArchive(state)));
  });
  it('preserves an excluded zone and its audio through session and archive save/reload', async () => {
    const state = {
      ...legacyDuplicateState(),
      multisampleFiles: [
        duplicateZone('included.wav'),
        { ...duplicateZone('excluded.wav'), included: false },
      ],
    };
    const stored = serializeProject(state);
    const project = await deserializeProject(
      stored.session,
      async (id) => stored.samples.find((sample) => sample.id === id) ?? null,
    );
    expect(project.multisampleFiles).toHaveLength(2);
    expect(project.multisampleFiles[1].included).toBe(false);
    expect(policy.validateMultisampleZones(project.multisampleFiles).valid).toBe(true);
    const archived = await importProjectArchive(await exportProjectArchive(state));
    expect(archived.multisampleFiles[1].included).toBe(false);
    expect(archived.multisampleFiles[1].audioBuffer!.length).toBe(8);
  });
});
