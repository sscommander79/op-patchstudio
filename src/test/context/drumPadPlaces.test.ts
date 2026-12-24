import JSZip from 'jszip';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  appReducer,
  initialState,
  type AppAction,
  type AppState,
  type DrumSample,
} from '../../context/AppContext';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { indexedDB as db } from '../../utils/indexedDB';
import {
  deserializeLibraryPreset,
  savePresetToLibrary,
  type LibraryPreset,
} from '../../utils/libraryUtils';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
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

/** A sound that is known by its length, so the export tells which one is on a pad. */
function sound(frames: number, key?: number): DrumSample {
  const audioBuffer = new AudioContext().createBuffer(1, frames, RATE),
    file = new File([`${frames}`], `${frames}.wav`);
  audioBuffer.getChannelData(0).fill(0.25);
  return {
    ...initialState.drumSamples[0],
    file,
    audioBuffer,
    name: file.name,
    isLoaded: true,
    outPoint: audioBuffer.duration,
    duration: audioBuffer.duration,
    isAssigned: key !== undefined,
    assignedKey: key,
  };
}
const withSounds = (drumSamples: DrumSample[]): AppState => ({
  ...initialState,
  // The export converts nothing, for which there is no engine here.
  drumSettings: { ...initialState.drumSettings, sampleRate: 0, bitDepth: 0, presetName: 'Kit' },
  drumSamples,
});
const empty = (index: number) => initialState.drumSamples[index];
/** All pads have a sound of 100 frames and their index, but these, and two sounds wait. */
const kit = (without: number[] = []) =>
  withSounds([
    ...Array.from({ length: 24 }, (_, i) => (without.includes(i) ? empty(i) : sound(100 + i, i))),
    sound(200),
    sound(201),
  ]);
const move = (fromIndex: number, toIndex: number): AppAction => ({
  type: 'REORDER_DRUM_SAMPLES',
  payload: { fromIndex, toIndex },
});
const lengths = (state: AppState) =>
  state.drumSamples.map(({ audioBuffer }) => audioBuffer?.length ?? 0);
async function exported(state: AppState) {
  const zip = await JSZip.loadAsync(await (await generateDrumPatch(state, 'Kit')).arrayBuffer()),
    patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ lokey: number; framecount: number }>;
    };
  return patch.regions.map(({ lokey, framecount }) => [lokey - 53, framecount]);
}
/** What the pads show, which is what has to be exported. */
const shown = (state: AppState) =>
  lengths(state)
    .slice(0, 24)
    .flatMap((frames, index) => (frames ? [[index, frames]] : []));
function agrees(state: AppState) {
  state.drumSamples.forEach(({ isAssigned, assignedKey }, index) => {
    expect(isAssigned).toBe(index < 24);
    expect(assignedKey).toBe(index < 24 ? index : undefined);
  });
}

describe('moving a drum sound', () => {
  it('from a pad to the unassigned sounds leaves the pad empty and the others where they are', async () => {
    const moved = appReducer(kit(), move(2, 25));
    expect(lengths(moved)[2]).toBe(0);
    expect(lengths(moved).slice(24)).toEqual([200, 102, 201]);
    agrees(moved);
    expect(await exported(moved)).toEqual(shown(kit()).filter(([pad]) => pad !== 2));
  });

  it('from the unassigned sounds to a pad puts the sound there to the unassigned ones', async () => {
    const onto = appReducer(kit(), move(25, 0));
    expect(lengths(onto)[0]).toBe(201);
    expect(lengths(onto).slice(24)).toEqual([200, 100]);
    agrees(onto);
    const intoGap = appReducer(kit([5]), move(24, 5));
    expect(lengths(intoGap)[5]).toBe(200);
    expect(lengths(intoGap).slice(24)).toEqual([201]);
    agrees(intoGap);
    expect(await exported(intoGap)).toHaveLength(24);
  });

  it('agrees for every place to every other one, with all pads loaded and with gaps', () => {
    for (const from of kit().drumSamples.keys())
      for (const to of kit().drumSamples.keys())
        for (const type of ['REORDER_DRUM_SAMPLES', 'SWAP_DRUM_SAMPLES'] as const)
          for (const before of [kit(), kit([0, 7, 23])]) {
            const after = appReducer(before, {
              type,
              payload: { fromIndex: from, toIndex: to },
            });
            agrees(after);
            // No sound is lost, and none but the two that were named has another pad.
            const all = (state: AppState) => lengths(state).filter(Boolean).sort();
            expect(all(after)).toEqual(all(before));
            const changed = shown(after).filter(([pad, frames]) => lengths(before)[pad] !== frames);
            for (const [pad] of changed) expect([from, to]).toContain(pad);
          }
  });

  it('is taken back and done again, and stays in a saved project', async () => {
    const before = kit();
    let history = createHistory(before);
    history = reduceHistory(history, move(0, 24), appReducer);
    const moved = shown(before).slice(1);
    expect(await exported(history.present)).toEqual(moved);
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(await exported(history.present)).toEqual(shown(before));
    history = reduceHistory(history, { type: 'REDO' }, appReducer);
    expect(await exported(history.present)).toEqual(moved);
    await sessions.saveSession(history.present);
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await sessions.restoreSession(),
    });
    expect(await exported(restored)).toEqual(moved);
    expect(lengths(restored)).toEqual(lengths(history.present));
    expect(restored.notifications).toEqual([]);
  });
});

describe('a project that was saved after the old way of moving', () => {
  /** Pad 1 was dragged behind the pads. The others moved up and kept their keys. */
  const old = () => {
    const samples = [...kit().drumSamples];
    samples.splice(24, 0, samples.splice(0, 1)[0]);
    return withSounds(samples);
  };
  const says = /“101\.wav” is on pad 1 here and exported to pad 2; .*; and 22 more/;

  it('opens as it was saved, and says that pads and export differ', async () => {
    await sessions.saveSession(old());
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await sessions.restoreSession(),
    });
    expect(lengths(restored)).toEqual(lengths(old()));
    expect(await exported(restored)).toEqual(await exported(old()));
    expect(restored.notifications).toEqual([
      expect.objectContaining({ type: 'warning', message: expect.stringMatching(says) }),
    ]);
  });

  it('says it when it is opened from the Library, and before it is exported', async () => {
    expect(await savePresetToLibrary(old(), 'Kit', 'drum')).toEqual({ success: true });
    const [saved] = (await db.getAllPresets()) as LibraryPreset[],
      opened = appReducer(initialState, {
        type: 'RESTORE_LIBRARY',
        payload: { mode: 'drum', project: await deserializeLibraryPreset(saved) },
      });
    expect(opened.notifications).toEqual([
      expect.objectContaining({ message: expect.stringMatching(says) }),
    ]);
    expect(buildDeviceExportPreflight(opened, 'drum').warnings).toContainEqual(
      expect.stringMatching(says),
    );
    expect(buildDeviceExportPreflight(kit(), 'drum').warnings).not.toContainEqual(
      expect.stringMatching(/exported/),
    );
  });

  it('is put right for the pads that are moved or swapped', () => {
    const swapped = appReducer(old(), {
      type: 'SWAP_DRUM_SAMPLES',
      payload: { fromIndex: 0, toIndex: 1 },
    });
    expect(swapped.drumSamples.slice(0, 2).map(({ assignedKey }) => assignedKey)).toEqual([0, 1]);
  });
});
