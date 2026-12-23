import { test, expect, type Download, type Page } from './control-audit-test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport } from './import-helpers';
import { openWorkspace, projectAction } from './workspace-actions';

interface Gate {
  holdAudioReads(): void;
  releaseAudioReads(): void;
}

/** Holds decoding of saved audio, so one export stays in progress for as long as needed. */
async function installGate(page: Page) {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer;
    let gate: Promise<void> | null = null;
    let open = () => {};
    Object.assign(window, {
      holdAudioReads() {
        gate = new Promise<void>((resolve) => (open = resolve));
      },
      releaseAudioReads() {
        open();
        gate = null;
      },
    });
    Blob.prototype.arrayBuffer = async function () {
      if (gate && this.type === 'application/vnd.op-patchstudio.float32') await gate;
      return read.call(this);
    };
  });
}
const hold = (page: Page) => page.evaluate(() => (window as unknown as Gate).holdAudioReads());
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as Gate).releaseAudioReads());

function tone() {
  const rate = 44100,
    frames = rate / 2,
    buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++)
    buffer.writeInt16LE(Math.round(3000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + 2 * i);
  return { name: 'Queue-C4.wav', mimeType: 'audio/wav', buffer };
}

/** Saves one real preset through the app, then copies it under each further name. */
async function savePresets(page: Page, names: string[]) {
  await page.goto('/');
  await openWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(tone());
  await applyAudioImport(page);
  await page.getByLabel('Instrument name', { exact: true }).fill(names[0]);
  await page.getByLabel('Instrument name', { exact: true }).blur();
  await projectAction(page, 'Save to library');
  await expect(
    page.getByText(`Saved playable instrument “${names[0]}” to the library in this browser.`, {
      exact: true,
    }),
  ).toBeVisible();
  await copyPreset(page, names.slice(1));
}

/**
 * Copies the first saved preset. `validBits` replaces its source file with a 32-bit
 * container WAV and records the depth the way older releases did: the container width.
 */
async function copyPreset(page: Page, names: string[], validBits: (number | null)[] = []) {
  await page.evaluate(
    async ({ names, validBits }) => {
      const done = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await done(indexedDB.open('op-patchstudio-db'));
      const tx = db.transaction(['presets', 'presetSummaries'], 'readwrite');
      const [preset] = await done(tx.objectStore('presets').getAll());
      const [summary] = await done(tx.objectStore('presetSummaries').getAll());
      names.forEach((name, index) => {
        const copy = structuredClone(preset);
        copy.id = `copy-${name}`;
        copy.name = name;
        const bits = validBits[index];
        if (bits !== undefined) {
          const extensible = bits !== null;
          const fmtSize = extensible ? 40 : 16;
          const bytes = new ArrayBuffer(28 + fmtSize + 16);
          const view = new DataView(bytes);
          const text = (offset: number, id: string) =>
            Array.from(id).forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
          text(0, 'RIFF');
          view.setUint32(4, bytes.byteLength - 8, true);
          text(8, 'WAVE');
          text(12, 'fmt ');
          view.setUint32(16, fmtSize, true);
          view.setUint16(20, extensible ? 65534 : 1, true);
          view.setUint16(22, 1, true);
          view.setUint32(24, 44100, true);
          view.setUint32(28, 176400, true);
          view.setUint16(32, 4, true);
          view.setUint16(34, 32, true);
          if (bits !== null) {
            view.setUint16(36, 22, true);
            view.setUint16(38, bits, true);
            new Uint8Array(bytes).set(
              [1, 0, 0, 0, 0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113],
              44,
            );
          }
          text(20 + fmtSize, 'data');
          view.setUint32(24 + fmtSize, 16, true);
          const sample = copy.data.multisampleFiles[0];
          sample.file = {
            __opPatchBinary: 1,
            bytes,
            mime: 'audio/wav',
            name: `${name}.wav`,
            lastModified: 0,
          };
          sample.originalBitDepth = 32;
          sample.isFloat = false;
          sample.metadata = { ...sample.metadata, bitDepth: 32 };
          copy.data.multisampleSettings.bitDepth = 0;
        }
        tx.objectStore('presets').put(copy);
        tx.objectStore('presetSummaries').put({ ...summary, id: copy.id, name });
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { names, validBits },
  );
}

/** Reload so the library lists the copied records. */
async function reopenLibrary(page: Page) {
  await page.reload();
  await page.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await openWorkspace(page, 'library');
}

const download = (page: Page, name: string) =>
  page.getByRole('button', { name: `Download ${name}`, exact: true }).click();

async function presetName(file: Download) {
  expect(await file.failure()).toBeNull();
  const zip = await JSZip.loadAsync(await readFile((await file.path())!));
  return JSON.parse(await zip.file('patch.json')!.async('string')).name as string;
}

test('a download clicked during an export waits, can be canceled, and runs once', async ({
  page,
}) => {
  await installGate(page);
  await savePresets(page, ['Queue A', 'Queue B', 'Queue C']);
  await page.setViewportSize({ width: 390, height: 844 });
  await reopenLibrary(page);
  const files: Download[] = [];
  page.on('download', (file) => files.push(file));

  await hold(page);
  await download(page, 'Queue A');
  await download(page, 'Queue B');
  await expect(
    page.locator('[aria-live="polite"]', {
      hasText: '“Queue B” will download when the current export finishes.',
    }),
  ).not.toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Download waiting',
  );
  await expect(page.getByRole('region', { name: 'Notifications' })).toBeInViewport();
  await download(page, 'Queue B');
  await download(page, 'Queue C');
  const waiting = page.getByRole('list', { name: 'Waiting downloads' });
  await expect(waiting.getByRole('listitem')).toHaveCount(2);

  const cancel = page.getByRole('button', { name: 'Cancel waiting download of Queue C' });
  const box = (await cancel.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toBeFocused();
  expect(files).toHaveLength(0);

  await release(page);
  await expect.poll(() => files.length).toBe(2);
  expect(await Promise.all(files.map(presetName))).toEqual(['Queue A', 'Queue B']);
  await expect(waiting).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toHaveCount(0);
});

test('leaving the library cancels the running and waiting downloads and says so', async ({
  page,
}) => {
  await installGate(page);
  await savePresets(page, ['Queue A', 'Queue B']);
  await reopenLibrary(page);
  const files: Download[] = [];
  page.on('download', (file) => files.push(file));

  await hold(page);
  await download(page, 'Queue A');
  await download(page, 'Queue B');
  await openWorkspace(page, 'multisample');
  await expect(page.getByRole('region', { name: 'Notifications' })).toContainText(
    'Leaving the library canceled “Queue A”, “Queue B”. Nothing was downloaded.',
  );
  await release(page);
  await openWorkspace(page, 'library');
  await expect(page.getByRole('list', { name: 'Waiting downloads' })).toHaveCount(0);
  // A fresh request after returning is the only file the browser receives.
  await download(page, 'Queue B');
  await expect.poll(() => files.length).toBe(1);
  expect(await presetName(files[0])).toBe('Queue B');
});

test('legacy saved depth is read from the original WAV header during library export', async ({
  page,
}) => {
  await savePresets(page, ['Source']);
  await copyPreset(page, ['Legacy 24', 'Legacy 28', 'Legacy 32'], [24, 28, null]);
  await reopenLibrary(page);
  const review = page.getByLabel('Library export preflight');
  for (const [name, note] of [
    ['Legacy 24', null],
    ['Legacy 28', '28-bit integer audio is reduced to 24-bit'],
    ['Legacy 32', '32-bit integer audio is reduced to 24-bit'],
  ] as const) {
    const file = page.waitForEvent('download');
    await download(page, name);
    expect(await presetName(await file)).toBe(name);
    if (note) await expect(review).toContainText(`${name}: `);
    if (note) await expect(review).toContainText(note);
    else await expect(review.getByText('integer audio is reduced')).toHaveCount(0);
  }
});
