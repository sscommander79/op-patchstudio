import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore, IDBTransaction } from 'fake-indexeddb';
import { indexedDB as database, STORES, type PresetData } from '../../utils/indexedDB';

const preset = (id: string, name = id): PresetData => ({
  id,
  name,
  type: 'multisample',
  data: {
    multisampleFiles: [{ name: 'MIDI 48', audioBlob: new Blob([new Uint8Array([1, 2, 3])]) }],
  },
  createdAt: 1,
  updatedAt: 1,
});
/** The wanted name with as many exclamation marks as it takes. */
const nameIt = (row: PresetData, taken: readonly string[]) => {
  let { name } = row;
  while (taken.includes(name)) name += '!';
  return { ...row, name };
};
const names = async () => (await database.getAllPresets()).map(({ name }) => name).sort();
const summaryNames = async () =>
  (await database.getPresetSummaries()).map(({ name }) => name).sort();

/** Runs something as soon as the summary, the last part of a preset, was written. */
function afterLastWrite(action: (transaction: IDBTransaction) => void) {
  const add = IDBObjectStore.prototype.add;
  return vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
    this: IDBObjectStore,
    ...args: Parameters<IDBObjectStore['add']>
  ) {
    const request = add.apply(this, args);
    if (this.name === STORES.PRESET_SUMMARIES)
      request.addEventListener('success', () => action(this.transaction));
    return request;
  });
}

describe('adding a preset under a free name', () => {
  beforeAll(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await database.init();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.clearAll();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('stores the preset and its summary, and tells the name that it got', async () => {
    await database.savePreset(preset('old', 'Bass'));
    const outcome = await database.addNamedPreset(preset('new', 'Bass'), nameIt);
    expect(outcome).toEqual({
      status: 'saved',
      summary: expect.objectContaining({
        id: 'new',
        name: 'Bass!',
        sampleCount: 1,
        hasPreview: true,
      }),
    });
    expect(await names()).toEqual(['Bass', 'Bass!']);
    expect(await summaryNames()).toEqual(['Bass', 'Bass!']);
  });

  it('gives different names to presets that are saved at the same moment', async () => {
    const outcomes = await Promise.all(
      ['a', 'b', 'c'].map((id) => database.addNamedPreset(preset(id, 'Bass'), nameIt)),
    );
    expect(outcomes.map(({ status }) => status)).toEqual(['saved', 'saved', 'saved']);
    expect(await names()).toEqual(['Bass', 'Bass!', 'Bass!!']);
  });

  it('never writes over a preset, not even over one with the same identity', async () => {
    await database.savePreset(preset('same', 'First'));
    const outcome = await database.addNamedPreset(preset('same', 'Second'), nameIt);
    expect(outcome.status).toBe('failed');
    expect(await names()).toEqual(['First']);
    expect(await summaryNames()).toEqual(['First']);
  });

  it('stores nothing when the summary cannot be stored', async () => {
    const failure = new DOMException('no space', 'QuotaExceededError');
    const add = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['add']>
    ) {
      if (this.name === STORES.PRESET_SUMMARIES) throw failure;
      return add.apply(this, args);
    });
    expect(await database.addNamedPreset(preset('a'), nameIt)).toEqual({
      status: 'failed',
      error: failure,
    });
    vi.restoreAllMocks();
    expect(await names()).toEqual([]);
    expect(await summaryNames()).toEqual([]);
  });

  it('opens no transaction when it was stopped while the audio was prepared', async () => {
    const stop = new AbortController(),
      transaction = vi.spyOn((database as unknown as { db: IDBDatabase }).db, 'transaction'),
      outcome = database.addNamedPreset(preset('a'), nameIt, stop.signal);
    stop.abort();
    expect(await outcome).toEqual({ status: 'stopped' });
    expect(transaction).not.toHaveBeenCalled();
    transaction.mockRestore();
    expect(await names()).toEqual([]);
  });

  it('takes everything back when it was stopped in the active transaction', async () => {
    const stop = new AbortController();
    afterLastWrite(() => stop.abort());
    expect(await database.addNamedPreset(preset('a'), nameIt, stop.signal)).toEqual({
      status: 'stopped',
    });
    vi.restoreAllMocks();
    expect(await names()).toEqual([]);
    expect(await summaryNames()).toEqual([]);
  });

  it('reports a preset as saved when the stop came while it was being committed', async () => {
    const stop = new AbortController(),
      abort = vi.spyOn(IDBTransaction.prototype, 'abort');
    afterLastWrite((transaction) => {
      transaction.commit();
      stop.abort();
    });
    expect(await database.addNamedPreset(preset('a'), nameIt, stop.signal)).toEqual({
      status: 'saved',
      summary: expect.objectContaining({ id: 'a' }),
    });
    // It did try, and was told that it is too late.
    expect(abort).toHaveBeenCalledOnce();
    expect(abort.mock.results[0].type).toBe('throw');
    vi.restoreAllMocks();
    expect(await names()).toEqual(['a']);
  });

  it('reports the failure when the commit fails after the stop', async () => {
    const stop = new AbortController();
    afterLastWrite((transaction) => {
      transaction.commit();
      stop.abort();
      // What a browser does when the disk is full at the end of the transaction.
      (transaction as unknown as { _abort: (name: string) => void })._abort('QuotaExceededError');
    });
    expect(await database.addNamedPreset(preset('a'), nameIt, stop.signal)).toEqual({
      status: 'failed',
      error: expect.objectContaining({ name: 'QuotaExceededError' }),
    });
    vi.restoreAllMocks();
    expect(await names()).toEqual([]);
    expect(await summaryNames()).toEqual([]);
  });

  it('is not changed by a stop that comes afterwards', async () => {
    const stop = new AbortController(),
      outcome = await database.addNamedPreset(preset('a'), nameIt, stop.signal);
    stop.abort();
    expect(outcome.status).toBe('saved');
    expect(await names()).toEqual(['a']);
  });

  it('is not hindered by an old summary without a name', async () => {
    await database.savePreset({ ...preset('odd'), name: undefined as unknown as string });
    expect((await database.addNamedPreset(preset('a', 'Bass'), nameIt)).status).toBe('saved');
  });
});
