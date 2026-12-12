import JSZip from 'jszip';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { indexedDB as db } from '../../utils/indexedDB';
import { SessionStorageManagerIndexedDB } from '../../utils/sessionStorageIndexedDB';
import {
  deserializeLibraryPreset,
  savePresetToLibrary,
  type LibraryPreset,
} from '../../utils/libraryUtils';
import { appReducer, initialState } from '../../context/AppContext';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { legacyLibraryFixture, legacySessionFixture } from '../fixtures/n5aLegacyStored';
let sessions: SessionStorageManagerIndexedDB;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  await db.init();
  sessions = SessionStorageManagerIndexedDB.createForTesting();
});
afterEach(() => {
  sessions.dispose();
  vi.unstubAllGlobals();
});
it('restores legacy duplicates from IndexedDB without any stored-byte change, then saves and reloads both zones', async () => {
  const fixture = legacySessionFixture();
  for (const sample of fixture.samples) await db.saveSample(sample);
  await db.saveSession(fixture.session);
  const before = JSON.stringify(await db.getSession('current-session'));
  const bytes = await Promise.all(
    fixture.samples.map(async (sample) =>
      Array.from(
        new Uint8Array(
          (await db.getSample(sample.id))
            ? await (await db.getSample(sample.id))!.data.arrayBuffer()
            : new ArrayBuffer(0),
        ),
      ),
    ),
  );
  const project = await sessions.restoreSession();
  expect(project.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(JSON.stringify(await db.getSession('current-session'))).toBe(before);
  expect(
    await Promise.all(
      fixture.samples.map(async (sample) =>
        Array.from(new Uint8Array(await (await db.getSample(sample.id))!.data.arrayBuffer())),
      ),
    ),
  ).toEqual(bytes);
  const state = appReducer(initialState, { type: 'RESTORE_SESSION', payload: project });
  expect(buildDeviceExportPreflight(state, 'multisample').errors.join(' ')).toMatch(
    /Root-note conflict/,
  );
  await sessions.saveSession(state);
  const reloaded = await sessions.restoreSession();
  expect(reloaded.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(
    buildDeviceExportPreflight({ ...state, ...reloaded }, 'multisample').errors.join(' '),
  ).toMatch(/Root-note conflict/);
});
it('loads a legacy library record unchanged and uses the real library save/reload path without losing conflicts', async () => {
  const fixture = legacyLibraryFixture();
  await db.savePreset(fixture);
  const before = JSON.stringify(await db.getPreset(fixture.id));
  const stored = (await db.getPreset(fixture.id)) as LibraryPreset;
  const bytes = await Promise.all(
    stored.data.multisampleFiles.map(async (zone) =>
      Array.from(new Uint8Array(await zone.audioBlob.arrayBuffer())),
    ),
  );
  const project = await deserializeLibraryPreset(stored);
  expect(JSON.stringify(await db.getPreset(fixture.id))).toBe(before);
  const after = (await db.getPreset(fixture.id)) as LibraryPreset;
  expect(
    await Promise.all(
      after.data.multisampleFiles.map(async (zone) =>
        Array.from(new Uint8Array(await zone.audioBlob.arrayBuffer())),
      ),
    ),
  ).toEqual(bytes);
  const state = appReducer(initialState, {
    type: 'RESTORE_LIBRARY',
    payload: { mode: 'multisample', project },
  });
  expect(await savePresetToLibrary(state, 'Legacy saved copy', 'multisample')).toMatchObject({
    success: true,
  });
  const saved = (await db.getAllPresets()).find(
    (preset) => preset.name === 'Legacy saved copy',
  ) as LibraryPreset;
  const reloaded = await deserializeLibraryPreset(saved);
  expect(reloaded.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60]);
  expect(
    buildDeviceExportPreflight({ ...state, ...reloaded }, 'multisample').errors.join(' '),
  ).toMatch(/Root-note conflict.*legacy-a.wav.*legacy-b.wav/);
});

it('preserves exclusion and distinct audio in the real library save/load route and never exports the excluded zone', async () => {
  const state = legacyDuplicateState();
  state.multisampleFiles[1].included = false;
  state.multisampleFiles[0].audioBuffer!.getChannelData(0).fill(0.25);
  state.multisampleFiles[1].audioBuffer!.getChannelData(0).fill(-0.5);
  expect(await savePresetToLibrary(state, 'Excluded saved copy', 'multisample')).toMatchObject({
    success: true,
  });
  const saved = (await db.getAllPresets()).find(
    (preset) => preset.name === 'Excluded saved copy',
  ) as LibraryPreset;
  const project = await deserializeLibraryPreset(saved);
  expect(project.multisampleFiles.map((zone) => zone.included)).toEqual([undefined, false]);
  expect(project.multisampleFiles.map((zone) => [...zone.audioBuffer!.getChannelData(0)])).toEqual([
    Array(8).fill(0.25),
    Array(8).fill(-0.5),
  ]);
  const restored = appReducer(initialState, {
    type: 'RESTORE_LIBRARY',
    payload: { mode: 'multisample', project },
  });
  const zip = await JSZip.loadAsync(await generateMultisamplePatch(restored, 'Excluded'));
  const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
  expect(patch.regions).toHaveLength(1);
  expect(patch.regions[0].sample).toBe('legacy-a.wav');
  expect(Object.keys(zip.files)).not.toContain('legacy-b.wav');
});
