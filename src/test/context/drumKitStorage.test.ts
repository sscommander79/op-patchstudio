import JSZip from 'jszip';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appReducer, initialState, type AppState } from '../../context/AppContext';
import { decidePad } from '../../utils/drumPads';
import { indexedDB as db } from '../../utils/indexedDB';
import { buildLibraryBatchArchive } from '../../utils/libraryBatchExport';
import {
  deserializeLibraryPreset,
  savePresetToLibrary,
  type LibraryPreset,
} from '../../utils/libraryUtils';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { prepareRecordingApplication } from '../../utils/recordingApplication';
import { SessionStorageManagerIndexedDB } from '../../utils/sessionStorageIndexedDB';

const RATE = 8_000;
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

/** Records these pads, counted from 1. Each sound has a length of its own. */
async function record(state: AppState, sounds: Array<[pad: number, frames: number]>) {
  const prepared = await prepareRecordingApplication({
    instrument: 'drum',
    state,
    target: { kind: 'drum' },
    takes: sounds.map(([pad, frames]) => {
      const audioBuffer = new AudioContext().createBuffer(1, frames, RATE);
      audioBuffer.getChannelData(0).fill(0.25);
      return {
        id: `take-${frames}`,
        name: `Take ${frames}`,
        audioBuffer,
        rootNote: 60,
        pad: decidePad(pad - 1, state.drumSamples, true),
      };
    }),
  });
  return appReducer(state, {
    type: 'COMMIT_PREPARED_RECORDINGS',
    payload: { operationId: 'add', prepared },
  });
}
/** The export converts nothing, for which there is no engine here. */
const asRecorded = { ...initialState.drumSettings, sampleRate: 0, bitDepth: 0 };
/** Silent notes left gaps, pad 24 is used, and the first sound of pad 7 waits without a pad. */
const kitWithGaps = async () =>
  record(
    await record({ ...initialState, drumSettings: asRecorded }, [
      [2, 102],
      [7, 107],
    ]),
    [
      [7, 207],
      [24, 124],
    ],
  );
const sounds = [
  [2, 102],
  [7, 207],
  [24, 124],
];
async function regions(archive: Blob, folder = '') {
  const zip = await JSZip.loadAsync(await archive.arrayBuffer()),
    patch = JSON.parse(await zip.file(`${folder}patch.json`)!.async('string')) as {
      regions: Array<{ lokey: number; framecount: number }>;
    };
  return patch.regions.map(({ lokey, framecount }) => [lokey - 52, framecount]);
}
const exported = async (state: AppState) => regions(await generateDrumPatch(state, 'Kit'));

it('keeps the pads of a recorded kit with gaps when the session is restored', async () => {
  const kit = await kitWithGaps();
  expect(await exported(kit)).toEqual(sounds);
  await sessions.saveSession(kit);
  const restored = appReducer(initialState, {
    type: 'RESTORE_SESSION',
    payload: await sessions.restoreSession(),
  });
  expect(await exported(restored)).toEqual(sounds);
  expect(restored.drumSamples[24]).toMatchObject({ isLoaded: true, isAssigned: false });
  expect(restored.drumSamples[24].audioBuffer).toHaveLength(107);
});

it('keeps them in the Library, in a project opened from it and in a batch export', async () => {
  expect(await savePresetToLibrary(await kitWithGaps(), 'Kit', 'drum')).toEqual({ success: true });
  const [saved] = (await db.getAllPresets()) as LibraryPreset[],
    opened = appReducer(initialState, {
      type: 'RESTORE_LIBRARY',
      payload: { mode: 'drum', project: await deserializeLibraryPreset(saved) },
    });
  expect(await exported(opened)).toEqual(sounds);
  expect(await regions(await buildLibraryBatchArchive([saved]), 'Kit.preset/')).toEqual(sounds);
});
