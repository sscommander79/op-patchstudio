import type { Page } from '@playwright/test';
import { test, expect } from './control-audit-test';
import { openLab, readExport } from './sound-preset-lab';

/** Saves a sound of which every note is an octave too low, and keeps it in the page. */
const saveLowSound = (page: Page) =>
  page.evaluate(async () => {
    // Everything that this tab writes from now on is written in the same millisecond.
    Date.now = () => 1_700_000_000_000;
    const { save, take } = window.lab,
      outcome = await save('Bass', [take(48, 0.25), take(60, 0.5)]);
    window.sound = {
      presetId: outcome.presetId,
      name: outcome.name,
      revision: outcome.revision,
      takes: [48, 60].map((note) => ({
        id: `take ${note}`,
        name: `note ${note}`,
        nameGiven: 'app',
        rootNote: note,
        sentNote: note,
        run: 0,
        comparison: { kind: 'different', heardNote: note - 12, semitones: -12, cents: 0 },
      })),
    };
  });
/** Corrects the sound that the page keeps, and keeps what that gives. */
const correct = (page: Page, of: object) =>
  page.evaluate(async (what) => {
    const url = '/src/utils/savedSoundCorrection.ts',
      { correctSavedSound } = await import(url),
      outcome = await correctSavedSound(window.sound, what, (note: number) => `note ${note}`);
    if (outcome.status === 'corrected') window.sound = outcome.sound;
    return { status: outcome.status, reason: outcome.reason };
  }, of);
const opened = (page: Page) => page.evaluate(() => window.lab.opened());
declare global {
  interface Window {
    sound: unknown;
  }
}

test('a corrected sound opens and exports on its new roots, with its own audio', async ({
  context,
}) => {
  const page = await openLab(context);
  await saveLowSound(page);
  expect(await correct(page, { take: 'take 48' })).toEqual({ status: 'corrected' });
  expect(await opened(page)).toEqual({
    Bass: [
      [60, 0.5, -0.5],
      [36, 0.25, -0.25],
    ],
  });
  expect(await correct(page, { take: 'take 60' })).toEqual({ status: 'corrected' });
  expect(await opened(page)).toEqual({
    Bass: [
      [48, 0.5, -0.5],
      [36, 0.25, -0.25],
    ],
  });
  const { 'Bass.preset': regions } = await readExport(
    await page.evaluate(() => window.lab.exported()),
  );
  expect(regions).toEqual([
    [36, 'note 36.wav', expect.closeTo(0.25, 1)],
    [48, 'note 48.wav', expect.closeTo(0.5, 1)],
  ]);
  expect(await correct(page, { run: 0 })).toEqual({ status: 'refused', reason: 'nothing' });
});

for (const [change, reason] of [
  ['marks', 'changed'],
  ['deletes', 'deleted'],
] as const)
  test(`a correction is refused when another tab ${change} the preset in the same millisecond`, async ({
    context,
  }) => {
    const page = await openLab(context),
      other = await openLab(context);
    await saveLowSound(page);
    await other.evaluate(async (what) => {
      Date.now = () => 1_700_000_000_000;
      const { db } = window.lab,
        [{ id }] = await db.getPresetSummaries();
      if (what === 'marks') await db.updatePresetMetadata(id, { toggleFavorite: true });
      else await db.deletePreset(id);
    }, change);
    const before = await opened(other);
    expect(await correct(page, { run: 0 })).toEqual({ status: 'refused', reason });
    expect(await opened(other)).toEqual(before);
  });

test('a correction that the storage does not take leaves the preset as it was', async ({
  context,
}) => {
  const page = await openLab(context);
  await saveLowSound(page);
  await page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args),
        { transaction } = this;
      if (this.name === 'presetSummaries')
        request.addEventListener('success', () => {
          IDBObjectStore.prototype.put = put;
          transaction.abort();
        });
      return request;
    };
  });
  expect(await correct(page, { run: 0 })).toEqual({ status: 'refused', reason: 'storage' });
  expect(await opened(page)).toEqual({
    Bass: [
      [60, 0.5, -0.5],
      [48, 0.25, -0.25],
    ],
  });
  expect(await correct(page, { run: 0 })).toEqual({ status: 'corrected' });
});

test('presets from before there were revisions go on working', async ({ context }) => {
  const page = await openLab(context);
  await saveLowSound(page);
  const result = await page.evaluate(async () => {
    const { db } = window.lab,
      [{ revisionToken, ...summary }] = await db.getPresetSummaries(),
      raw = await new Promise<IDBDatabase>((resolve) => {
        const request = indexedDB.open('op-patchstudio-db');
        request.onsuccess = () => resolve(request.result);
      });
    await new Promise((resolve) => {
      const tx = raw.transaction('presetSummaries', 'readwrite');
      tx.objectStore('presetSummaries').put(summary);
      tx.oncomplete = resolve;
    });
    raw.close();
    const [old] = await db.getPresetSummaries(),
      marked = await db.updatePresetMetadata(old.id, { toggleFavorite: true });
    return { had: typeof revisionToken, old: 'revisionToken' in old, marked: marked.isFavorite };
  });
  expect(result).toEqual({ had: 'string', old: false, marked: true });
  expect(await opened(page)).toEqual({
    Bass: [
      [60, 0.5, -0.5],
      [48, 0.25, -0.25],
    ],
  });
  expect(Object.keys(await readExport(await page.evaluate(() => window.lab.exported())))).toEqual([
    'Bass.preset',
  ]);
});
