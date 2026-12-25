import { test, expect, type Download, type Locator, type Page } from './control-audit-test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport } from './import-helpers';
import { nativeControlKeys } from './keyboard-policy';
import { openWorkspace, projectAction } from './workspace-actions';

interface Gate {
  holdAudioReads(): void;
  releaseAudioReads(): void;
  advanceAudioReads(): void;
  heldAudioReads(): number;
}

/** Holds decoding of saved audio, so one export stays in progress for as long as needed. */
async function installGate(page: Page) {
  await page.addInitScript(() => {
    const read = Blob.prototype.arrayBuffer;
    let holding = false;
    const waiting: Array<() => void> = [];
    const advance = () => waiting.splice(0).forEach((resume) => resume());
    Object.assign(window, {
      holdAudioReads() {
        holding = true;
      },
      releaseAudioReads() {
        holding = false;
        advance();
      },
      advanceAudioReads: advance,
      heldAudioReads: () => waiting.length,
    });
    Blob.prototype.arrayBuffer = async function () {
      if (holding && this.type === 'application/vnd.op-patchstudio.float32')
        await new Promise<void>((resume) => waiting.push(resume));
      return read.call(this);
    };
  });
}
const hold = (page: Page) => page.evaluate(() => (window as unknown as Gate).holdAudioReads());
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as Gate).releaseAudioReads());
const heldReads = (page: Page) => page.evaluate(() => (window as unknown as Gate).heldAudioReads());

/** Lets the running export finish while the next one stays held at its first decode. */
async function finishRunningExport(page: Page, files: Download[]) {
  const finished = files.length + 1;
  // An export decodes once to check the preset and once to build it.
  for (let decode = 0; decode < 2; decode++) {
    await expect.poll(() => heldReads(page)).toBe(1);
    await page.evaluate(() => (window as unknown as Gate).advanceAudioReads());
  }
  await expect.poll(() => files.length).toBe(finished);
  await expect.poll(() => heldReads(page)).toBe(1);
}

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
  // The reload that follows offers to restore only once the session is written.
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await copyPreset(page, names.slice(1));
}

/**
 * Copies the first saved preset. A copy named in `damaged` always fails to export; one named in
 * `float` is exported with a warning.
 */
async function copyPreset(
  page: Page,
  names: string[],
  damaged: string[] = [],
  float: string[] = [],
) {
  await page.evaluate(
    async ({ names, damaged, float }) => {
      const done = <T>(request: IDBRequest<T>) =>
        new Promise<T>((resolve, reject) => {
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
      const db = await done(indexedDB.open('op-patchstudio-db'));
      const tx = db.transaction(['presets', 'presetSummaries'], 'readwrite');
      const [preset] = await done(tx.objectStore('presets').getAll());
      const [summary] = await done(tx.objectStore('presetSummaries').getAll());
      names.forEach((name) => {
        const copy = structuredClone(preset);
        copy.id = `copy-${name}`;
        copy.name = name;
        if (damaged.includes(name)) {
          copy.data.multisampleFiles[0].audioBlob = {
            __opPatchBinary: 1,
            bytes: new ArrayBuffer(8),
            mime: 'application/vnd.op-patchstudio.float32',
          };
        }
        if (float.includes(name))
          Object.assign(copy.data.multisampleFiles[0], { isFloat: true, originalBitDepth: 32 });
        tx.objectStore('presets').put(copy);
        tx.objectStore('presetSummaries').put({ ...summary, id: copy.id, name });
      });
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { names, damaged, float },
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
  context,
}) => {
  const keys = await nativeControlKeys(context);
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

  const cancel = page.getByRole('button', {
    name: 'Cancel waiting download of Queue C (Multisample)',
  });
  const box = (await cancel.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.width).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('group', { name: 'Current export: “Queue A”' })).toBeFocused();
  await page.keyboard.press(keys.forward);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toBeFocused();
  expect(files).toHaveLength(0);

  await release(page);
  await expect.poll(() => files.length).toBe(2);
  expect(await Promise.all(files.map(presetName))).toEqual(['Queue A', 'Queue B']);
  await expect(waiting).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toHaveCount(0);
});

async function startTwoHeld(page: Page) {
  await installGate(page);
  await savePresets(page, ['Queue A', 'Queue B']);
  await reopenLibrary(page);
  const files: Download[] = [];
  page.on('download', (file) => files.push(file));
  await hold(page);
  await download(page, 'Queue A');
  await download(page, 'Queue B');
  return files;
}

/** The export that took over is still running and delivers its file. */
async function expectBothDownloaded(page: Page, files: Download[]) {
  await expect(page.getByRole('status', { name: 'Library export status' })).toContainText(
    'Preparing “Queue B”…',
  );
  await release(page);
  await expect.poll(() => files.length).toBe(2);
  expect(await Promise.all(files.map(presetName))).toEqual(['Queue A', 'Queue B']);
}

test('Space held across the hand-over cannot cancel the next export', async ({ page }) => {
  const files = await startTwoHeld(page);
  await page.getByRole('button', { name: 'Cancel export', exact: true }).focus();
  await page.keyboard.down('Space');
  await finishRunningExport(page, files);
  await page.keyboard.up('Space');
  await expect(page.getByRole('group', { name: 'Current export: “Queue B”' })).toBeFocused();
  await expectBothDownloaded(page, files);
});

test('a mouse press held across the hand-over cannot cancel the next export', async ({ page }) => {
  const files = await startTwoHeld(page);
  await page.getByRole('button', { name: 'Cancel export', exact: true }).hover();
  await page.mouse.down();
  await finishRunningExport(page, files);
  await page.mouse.up();
  await expectBothDownloaded(page, files);
});

test('a repeating Enter cannot cancel a second export, and Cancel stays reachable', async ({
  page,
}) => {
  const files = await startTwoHeld(page);
  await page.getByRole('button', { name: 'Cancel export', exact: true }).focus();
  // The first keydown cancels Queue A, which was asked for. Repeats arrive after the hand-over.
  await page.keyboard.down('Enter');
  await expect.poll(() => heldReads(page)).toBe(1);
  // Resume only Queue A, so Queue B is held when it starts.
  await page.evaluate(() => (window as unknown as Gate).advanceAudioReads());
  await expect.poll(() => heldReads(page)).toBe(1);
  await expect(page.getByRole('group', { name: 'Current export: “Queue B”' })).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await release(page);
  await expect.poll(() => files.length).toBe(1);
  expect(await presetName(files[0])).toBe('Queue B');
});

test('canceling the last export from the keyboard keeps focus on the export group', async ({
  page,
}) => {
  await installGate(page);
  await savePresets(page, ['Queue A']);
  await reopenLibrary(page);
  await hold(page);
  await download(page, 'Queue A');
  await page.getByRole('button', { name: 'Cancel export', exact: true }).focus();
  await page.keyboard.press('Enter');
  await release(page);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Last export' })).toBeFocused();
});

test('one queue pop-up stays on screen through many clicks and goes when it is untrue', async ({
  page,
}) => {
  await installGate(page);
  await savePresets(page, ['Queue A', 'Queue B', 'Queue C']);
  await page.setViewportSize({ width: 390, height: 844 });
  await reopenLibrary(page);
  await hold(page);
  await download(page, 'Queue A');
  await download(page, 'Queue B');
  for (let click = 0; click < 12; click++) await download(page, 'Queue B');
  await download(page, 'Queue C');

  const popups = page
    .getByRole('region', { name: 'Notifications' })
    .locator('[data-notification-type="info"]')
    .filter({ hasText: /waiting|download/i });
  await expect(popups).toHaveCount(1);
  await expect(popups).toContainText('“Queue C” will download after the downloads ahead of it.');
  await expect(popups).toBeInViewport({ ratio: 1 });

  await page.getByRole('button', { name: /^Cancel waiting download of Queue C/ }).click();
  await expect(popups).toHaveCount(1);
  await expect(popups).toHaveText(/Canceled the waiting download of “Queue C”\./);
  await release(page);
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

test('a page kept for the back button downloads nothing from before it was left', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen = window as unknown as { pagehides: number };
    seen.pagehides = 0;
    window.addEventListener('pagehide', () => seen.pagehides++);
  });
  const pagehides = () =>
    page.evaluate(() => (window as unknown as { pagehides: number }).pagehides);
  await installGate(page);
  await savePresets(page, ['Queue A', 'Queue B']);
  await reopenLibrary(page);
  const files: Download[] = [];
  page.on('download', (file) => files.push(file));
  await download(page, 'Queue A');
  await expect.poll(() => files.length).toBe(1);
  // Starting a download must not look like leaving.
  expect(await pagehides()).toBe(0);

  await hold(page);
  await download(page, 'Queue A');
  await download(page, 'Queue B');
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await expect(page.getByRole('list', { name: 'Waiting downloads' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cancel export', exact: true })).toHaveCount(0);
  await release(page);

  // The next file the browser receives is the one asked for after returning.
  await download(page, 'Queue B');
  await expect.poll(() => files.length).toBe(2);
  expect(await presetName(files[1])).toBe('Queue B');
});

test('the queue message stays fully visible above finished and failed downloads', async ({
  page,
}) => {
  const long = (letter: string) => `${letter.repeat(28)} long preset name ${letter}`;
  const [running, queued, ...broken] = ['R', 'Q', 'X', 'Y', 'Z'].map(long);
  await installGate(page);
  await savePresets(page, [running]);
  await copyPreset(page, [queued, ...broken], broken);
  // Short enough that the older cards cannot all fit.
  await page.setViewportSize({ width: 390, height: 480 });
  await reopenLibrary(page);
  const region = page.getByRole('region', { name: 'Notifications' });
  for (const [index, name] of broken.entries()) {
    await download(page, name);
    await expect(region.locator('[data-notification-type="error"]')).toHaveCount(index + 1);
  }
  const file = page.waitForEvent('download');
  await download(page, running);
  await file;

  await hold(page);
  await download(page, running);
  await download(page, queued);
  const card = region
    .locator('[data-notification-type]')
    .filter({ hasText: 'will download when the current export finishes' });
  await expect(card).toBeInViewport({ ratio: 1 });
  await expect(card).toHaveAttribute('aria-live', 'off');
  await expect(region).toBeInViewport({ ratio: 1 });
  // The older cards are what scrolls.
  const stack = region.locator('[data-notification-stack]');
  expect(await stack.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  // Leave by keyboard: the cards may lie over the navigation.
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview', exact: true })
    .press('Enter');
  const notice = region
    .locator('[data-notification-type]')
    .filter({ hasText: 'Leaving the library canceled' });
  await expect(notice).toBeInViewport({ ratio: 1 });
  expect(await stack.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  // It still ends by itself, unlike the failures under it.
  await expect(notice).toHaveCount(0, { timeout: 10_000 });
  await expect(region.locator('[data-notification-type="error"]')).toHaveCount(3);
  await release(page);
});

for (const link of ['Feedback', 'Support']) {
  test(`leaving through the ${link} link cancels the downloads and still says so`, async ({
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
    await page.locator(`footer a[href="#/${link === 'Feedback' ? 'feedback' : 'donate'}"]`).click();
    const notice = page.getByRole('region', { name: 'Notifications' });
    await expect(notice).toContainText(
      'Leaving the library canceled “Queue A”, “Queue B”. Nothing was downloaded.',
    );
    await expect(notice).not.toContainText('will download');
    await release(page);
    await expect(page.getByRole('link', { name: /Back to the studio/ })).toBeVisible();
    expect(files).toHaveLength(0);
  });
}

test('every page has one notification region that covers nothing until a message', async ({
  page,
}) => {
  const region = page.getByRole('region', { name: 'Notifications' });
  for (const route of [
    '/',
    '/#/studio/drum',
    '/#/studio/multisample',
    '/#/studio/library',
    '/#/studio/transfer',
    '/#/feedback',
    '/#/donate',
  ]) {
    await page.goto(route);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(region).toHaveCount(1);
    await expect(region).toHaveAttribute('aria-live', 'polite');
    // Nothing in it has a size, so there is nothing to see and nothing to catch a click.
    const sized = await region.evaluate((node) =>
      [node, ...node.querySelectorAll('*')]
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.width > 0 && box.height > 0)
        .map((box) => `${box.width}x${box.height}`),
    );
    expect(sized, route).toEqual([]);
  }
});

test('the newest pinned card stays visible below a long one', async ({ page }) => {
  const long = [1, 2, 3, 4].map((index) => `Queue ${index} ${'with a long name '.repeat(4)}`);
  await installGate(page);
  await savePresets(page, ['Queue A']);
  await copyPreset(page, ['Queue B', ...long]);
  await page.setViewportSize({ width: 390, height: 480 });
  await reopenLibrary(page);
  await hold(page);
  for (const name of long) await download(page, name.trim());
  const navigation = page.getByRole('navigation', { name: 'Workspace' });
  await navigation.getByRole('button', { name: 'Overview', exact: true }).click();
  const region = page.getByRole('region', { name: 'Notifications' });
  const left = region.getByText('Leaving the library canceled');
  await expect(left).toBeVisible();
  // From the keyboard: the older notice may lie over the buttons until it expires.
  await navigation.getByRole('button', { name: 'Library', exact: true }).press('Enter');
  for (const name of ['Queue A', 'Queue B'])
    await page.getByRole('button', { name: `Download ${name}`, exact: true }).press('Enter');
  const queued = region
    .locator('[data-notification-type="info"]')
    .filter({ hasText: '“Queue B” will download' });
  // While the older notice is still up: it would free the space by expiring.
  await expect(left).toBeAttached();
  await expect(queued).toBeInViewport({ ratio: 1, timeout: 1000 });
  await expect(left).toBeAttached({ timeout: 1 });
});

test('long names wrap inside the screen while exporting, in warnings and in failures', async ({
  page,
}) => {
  const warned = 'W'.repeat(80);
  const broken = 'M'.repeat(80);
  await installGate(page);
  await savePresets(page, ['Queue A']);
  await copyPreset(page, [warned, broken], [broken], [warned]);
  await page.setViewportSize({ width: 320, height: 720 });
  await reopenLibrary(page);
  const inside = async (text: Locator) => {
    await expect(text).toBeVisible();
    const overflow = await text.evaluate((element) => ({
      cut: element.scrollWidth - element.clientWidth,
      beyond: element.getBoundingClientRect().right - document.documentElement.clientWidth,
    }));
    expect(overflow.cut).toBeLessThanOrEqual(0);
    expect(overflow.beyond).toBeLessThanOrEqual(0);
  };
  await hold(page);
  await download(page, warned);
  await inside(page.getByRole('status', { name: 'Library export status' }));
  await release(page);
  await inside(page.getByLabel('Library export preflight').getByRole('listitem'));
  await download(page, broken);
  await inside(page.getByRole('alert').filter({ hasText: broken }));
});

for (const [width, height] of [
  [320, 720],
  [1440, 900],
])
  test(`a press counts although an export ends under it, at ${width}px`, async ({ page }) => {
    const warned = 'W'.repeat(80);
    const broken = 'M'.repeat(80);
    await installGate(page);
    await savePresets(page, ['Queue A']);
    await copyPreset(page, [warned, broken], [broken], [warned]);
    await page.setViewportSize({ width, height });
    await reopenLibrary(page);
    await hold(page);
    await download(page, warned);
    const status = page.getByRole('status', { name: 'Library export status' });
    await expect(status).toHaveText(`Preparing “${warned}”…`);
    const button = page.getByRole('button', { name: `Download ${broken}`, exact: true });
    await button.scrollIntoViewIfNeeded();
    const before = (await button.boundingBox())!;
    await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
    await page.mouse.down();
    const finished = page.waitForEvent('download');
    await release(page);
    await finished;
    // The warning, the result and its notice are all due now. None of them moves the button.
    await page.waitForTimeout(300);
    expect(await button.boundingBox()).toEqual(before);
    await page.mouse.up();
    await expect(page.getByRole('alert').filter({ hasText: broken })).toBeVisible();
    await expect(page.getByLabel('Library export status')).toHaveCount(0);
  });
