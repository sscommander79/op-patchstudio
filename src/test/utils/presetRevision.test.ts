import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { indexedDB as database, STORES, type PresetData } from '../../utils/indexedDB';

const preset = (id: string, name = id): PresetData => ({
  id,
  name,
  type: 'multisample',
  data: { multisampleFiles: [{ name: 'MIDI 48', audioBlob: new Blob([new Uint8Array([1, 2])]) }] },
  createdAt: 1,
  updatedAt: 1,
});
const add = async (id: string) => {
  const outcome = await database.addNamedPreset(preset(id), (row) => row);
  if (outcome.status !== 'saved') throw new Error('Not saved');
  return outcome.summary.revisionToken!;
};
const rename = (name: string) => (row: PresetData) => ({ ...row, name });
const summary = async (id: string) =>
  (await database.getPresetSummaries()).find((row) => row.id === id);
const raw = () => (database as unknown as { db: IDBDatabase }).db;

describe('changing a stored preset only as long as nothing else did', () => {
  beforeAll(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await database.init();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    // Everything happens in the same millisecond.
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    await database.clearAll();
  });
  afterAll(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('gives the next revision with every change', async () => {
    const first = await add('a'),
      one = await database.changePresetAtRevision('a', first, rename('One'));
    expect(one).toEqual({ status: 'saved', revision: expect.any(String) });
    const second = (one as { revision: string }).revision;
    expect(second).not.toBe(first);
    expect(await database.changePresetAtRevision('a', first, rename('Late'))).toEqual({
      status: 'changed',
    });
    expect(await database.changePresetAtRevision('a', second, rename('Two'))).toMatchObject({
      status: 'saved',
    });
    expect(await database.getPreset('a')).toMatchObject({
      name: 'Two',
      createdAt: 1,
      updatedAt: 1_000,
    });
    expect(await summary('a')).toMatchObject({ name: 'Two', updatedAt: 1_000, sampleCount: 1 });
    // The audio is what it was.
    const { data } = (await database.getPreset('a'))!,
      { audioBlob } = (data as { multisampleFiles: Array<{ audioBlob: Blob }> })
        .multisampleFiles[0];
    expect([...new Uint8Array(await audioBlob.arrayBuffer())]).toEqual([1, 2]);
  });

  it.each<[string, () => Promise<unknown>]>([
    ['was saved again', () => database.savePreset(preset('a'))],
    ['was marked', () => database.updatePresetMetadata('a', { toggleFavorite: true })],
    ['was described', () => database.updatePresetMetadata('a', { description: '' })],
    [
      'was deleted and restored',
      async () => {
        await database.deletePreset('a');
        await database.savePreset(preset('a'));
      },
    ],
    [
      'was written by an earlier version in another tab',
      () =>
        new Promise((resolve) => {
          const tx = raw().transaction([STORES.PRESETS, STORES.PRESET_SUMMARIES], 'readwrite');
          tx.objectStore(STORES.PRESETS).put({ ...preset('a'), data: {} });
          // It makes the summary anew, from the fields that it knows.
          tx.objectStore(STORES.PRESET_SUMMARIES).put({ id: 'a', name: 'a', updatedAt: 1_000 });
          tx.oncomplete = resolve;
        }),
    ],
  ])('refuses in the same millisecond when the preset %s', async (_, change) => {
    const revision = await add('a');
    await change();
    const before = await database.getPreset('a');
    expect(await database.changePresetAtRevision('a', revision, rename('No'))).toEqual({
      status: 'changed',
    });
    expect(await database.getPreset('a')).toEqual(before);
  });

  it('refuses when the preset was deleted, and does not bring it back', async () => {
    const revision = await add('a');
    await database.deletePreset('a');
    expect(await database.changePresetAtRevision('a', revision, rename('No'))).toEqual({
      status: 'deleted',
    });
    expect(await database.getAllPresets()).toEqual([]);
    expect(await database.getPresetSummaries()).toEqual([]);
  });

  it('is not concerned by another preset', async () => {
    const revision = await add('a');
    await add('b');
    await database.updatePresetMetadata('b', { toggleFavorite: true });
    expect(await database.changePresetAtRevision('a', revision, rename('Yes'))).toMatchObject({
      status: 'saved',
    });
  });

  it('lets only one of two changes at the same revision through', async () => {
    const revision = await add('a'),
      outcomes = await Promise.all(
        ['One', 'Two'].map((name) => database.changePresetAtRevision('a', revision, rename(name))),
      );
    expect(outcomes.map(({ status }) => status)).toEqual(['saved', 'changed']);
    expect((await database.getPreset('a'))!.name).toBe('One');
  });

  it('changes nothing when the change or the storage fails, and the revision stays good', async () => {
    const revision = await add('a'),
      error = new Error('No.');
    expect(
      await database.changePresetAtRevision('a', revision, () => {
        throw error;
      }),
    ).toEqual({ status: 'failed', error });
    const full = new DOMException('x', 'QuotaExceededError'),
      put = IDBObjectStore.prototype.put,
      spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore['put']>
      ) {
        // The preset is written by then.
        if (this.name === STORES.PRESET_SUMMARIES) throw full;
        return put.apply(this, args);
      });
    expect(await database.changePresetAtRevision('a', revision, rename('No'))).toEqual({
      status: 'failed',
      error: full,
    });
    spy.mockRestore();
    expect((await database.getPreset('a'))!.name).toBe('a');
    expect(await database.changePresetAtRevision('a', revision, rename('Yes'))).toMatchObject({
      status: 'saved',
    });
  });

  it('keeps the revision out of the preset itself, so out of exports and backups', async () => {
    await add('a');
    expect(JSON.stringify(await database.getPreset('a'))).not.toMatch(/revision/i);
  });
});
