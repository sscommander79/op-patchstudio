import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { midiNoteToString } from '../../utils/audio';
import type { NoteComparison } from '../../utils/heardNote';
import { indexedDB as database } from '../../utils/indexedDB';
import { deserializeLibraryPreset, type LibraryPreset } from '../../utils/libraryUtils';
import { correctSavedSound, type SavedSound } from '../../utils/savedSoundCorrection';
import { saveSoundPreset } from '../../utils/soundPreset';

const audio = (level: number) => {
  const audioBuffer = new AudioContext().createBuffer(2, 64, 44_100);
  audioBuffer.getChannelData(0).fill(level);
  audioBuffer.getChannelData(1).fill(-level);
  return audioBuffer;
};
const heard = (sent: number, semitones: number | null): NoteComparison =>
  semitones === null
    ? { kind: 'unclear' }
    : semitones
      ? { kind: 'different', heardNote: sent + semitones, semitones, cents: 0 }
      : { kind: 'same', heardNote: sent, cents: 0 };
const stored = async (id: string) => (await database.getPreset(id)) as LibraryPreset;

/** Saves takes on the notes that were sent, of which the levels tell them apart. */
async function save(
  sent: Array<[note: number, semitones: number | null]>,
  roots = sent.map(([note]) => note),
  midiNoteMapping: 'C3' | 'C4' = 'C3',
): Promise<SavedSound> {
  const outcome = await saveSoundPreset({
    name: 'Bass',
    otherNames: [],
    midiNoteMapping,
    takes: sent.map((_, index) => ({
      id: `take ${index}`,
      rootNote: roots[index],
      audioBuffer: audio((index + 1) / 8),
    })),
  });
  if (outcome.status !== 'saved') throw new Error('Not saved');
  return {
    presetId: outcome.presetId,
    name: outcome.name,
    revision: outcome.revision,
    midiNoteMapping,
    takes: sent.map(([note, semitones], index) => ({
      id: `take ${index}`,
      name: midiNoteToString(note, midiNoteMapping),
      nameGiven: 'app',
      rootNote: note,
      sentNote: note,
      comparison: heard(note, semitones),
      run: 3,
    })),
  };
}
const correct = (sound: SavedSound, of: Parameters<typeof correctSavedSound>[1] = { run: 3 }) =>
  correctSavedSound(sound, of);
async function corrected(
  sound: SavedSound,
  of: Parameters<typeof correctSavedSound>[1] = { run: 3 },
) {
  const outcome = await correctSavedSound(sound, of);
  if (outcome.status !== 'corrected') throw new Error(outcome.message);
  return outcome.sound;
}
/** Root and level of the zones, as the preset opens. */
const zones = async (id: string) =>
  (await deserializeLibraryPreset(await stored(id))).multisampleFiles.map(
    ({ rootNote, audioBuffer }) => [rootNote, audioBuffer!.getChannelData(0)[0]],
  );
/** All of a preset, with what differs between any two saves left out. */
async function content(id: string) {
  const { data, ...preset } = await stored(id);
  return {
    ...preset,
    id: '',
    data: {
      ...data,
      multisampleFiles: await Promise.all(
        data.multisampleFiles.map(async ({ audioBlob, file, ...rest }) => ({
          ...rest,
          audio: [...new Uint8Array(await audioBlob.arrayBuffer())].join(),
          file: [file!.name, file!.type, [...new Uint8Array(await file!.arrayBuffer())].join()],
        })),
      ),
    },
  };
}

describe('correcting a saved sound', () => {
  beforeAll(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await database.init();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    // Whatever happens, happens in the same millisecond.
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    await database.clearAll();
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(['C3', 'C4'] as const)(
    'gives the preset that recording at the heard notes would have given (middle C is %s)',
    async (mapping) => {
      const sound = await save(
          [
            [48, -12],
            [60, -12],
            [72, null],
          ],
          undefined,
          mapping,
        ),
        moved = await corrected(sound),
        after = await content(sound.presetId);
      expect(moved).toMatchObject({ presetId: sound.presetId, name: 'Bass' });
      expect(moved.revision).not.toBe(sound.revision);
      expect(moved.takes.map(({ name, rootNote, sentNote }) => [name, rootNote, sentNote])).toEqual(
        mapping === 'C3'
          ? [
              ['C1', 36, 48],
              ['C2', 48, 60],
              ['C3', 60, 72],
            ]
          : [
              ['C2', 36, 48],
              ['C3', 48, 60],
              ['C4', 60, 72],
            ],
      );
      await database.clearAll();
      const fresh = await save(
        [
          [48, -12],
          [60, -12],
          [72, null],
        ],
        [36, 48, 60],
        mapping,
      );
      expect(after).toEqual(await content(fresh.presetId));
      expect(await zones(fresh.presetId)).toEqual([
        [60, 0.375],
        [48, 0.25],
        [36, 0.125],
      ]);
    },
  );

  it('tells a conflict in the notes that the preset was saved with', async () => {
    const taken: Parameters<typeof save>[0] = [
      [48, 12],
      [60, 0],
    ];
    expect(await correct(await save(taken, undefined, 'C4'), { take: 'take 0' })).toMatchObject({
      status: 'refused',
      message: expect.stringMatching(/^Nothing was changed\. “C3” would go to C4, and “C4” in/),
    });
  });

  it('corrects one take after another, each time from the last revision', async () => {
    const first = await save([
      [48, 1],
      [60, 0],
      [72, -20],
    ]);
    const second = await corrected(first, { take: 'take 0' });
    expect(await zones(first.presetId)).toEqual([
      [72, 0.375],
      [60, 0.25],
      [49, 0.125],
    ]);
    await corrected(second, { take: 'take 2' });
    // Sorted anew, because the take has passed another.
    expect(await zones(first.presetId)).toEqual([
      [60, 0.25],
      [52, 0.375],
      [49, 0.125],
    ]);
    expect(await correct(first, { take: 'take 2' })).toMatchObject({
      status: 'refused',
      reason: 'changed',
    });
  });

  it.each<[string, (id: string) => Promise<unknown>, string, RegExp]>([
    [
      'changed',
      (id) => database.updatePresetMetadata(id, { description: 'x' }),
      'changed',
      /“Bass” was changed somewhere else.*not corrected.*Library/,
    ],
    ['deleted', (id) => database.deletePreset(id), 'deleted', /“Bass” is no longer in the Library/],
  ])('refuses when the preset was %s between two corrections', async (_, act, reason, message) => {
    const sound = await corrected(
      await save([
        [48, 1],
        [60, 2],
      ]),
      { take: 'take 0' },
    );
    await act(sound.presetId);
    const before = await stored(sound.presetId);
    expect(await correct(sound, { take: 'take 1' })).toEqual({
      status: 'refused',
      reason,
      message: expect.stringMatching(message),
    });
    expect(await stored(sound.presetId)).toEqual(before);
  });

  it.each<
    [
      string,
      Array<[number, number | null]>,
      Parameters<typeof correctSavedSound>[1],
      string,
      RegExp,
    ]
  >([
    [
      'the key is taken',
      [
        [48, 12],
        [60, 0],
      ],
      { take: 'take 0' },
      'conflict',
      /^Nothing was changed\. “C2” would go to C3, and “C3” in this preset already/,
    ],
    [
      'one take would leave the range',
      [
        [6, -12],
        [60, -12],
      ],
      { run: 3 },
      'conflict',
      /^Nothing was changed\. “F#-2” .*0 to 127/,
    ],
    [
      'the takes do not differ alike',
      [
        [48, -12],
        [60, -5],
      ],
      { run: 3 },
      'nothing',
      /nothing left/,
    ],
  ])('refuses all of it when %s', async (_, sent, of, reason, message) => {
    const sound = await save(sent),
      before = await content(sound.presetId),
      write = vi.spyOn(database, 'changePresetAtRevision');
    expect(await correct(sound, of)).toEqual({
      status: 'refused',
      reason,
      message: expect.stringMatching(message),
    });
    expect(write).not.toHaveBeenCalled();
    expect(await content(sound.presetId)).toEqual(before);
  });

  it('refuses in plain words when the storage fails, and can be tried again', async () => {
    const sound = await save([
        [48, -12],
        [60, -12],
      ]),
      before = await content(sound.presetId),
      put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('x', 'QuotaExceededError');
      });
    expect(await correct(sound)).toEqual({
      status: 'refused',
      reason: 'storage',
      message: expect.stringMatching(/storage .*is full, so “Bass” was not corrected/),
    });
    put.mockRestore();
    expect(await content(sound.presetId)).toEqual(before);
    await corrected(sound);
  });
});
