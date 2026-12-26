import {
  test,
  expect,
  type BrowserContext,
  type Locator,
  type Page,
  type TestInfo,
} from './control-audit-test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { ADD_SOUNDS, applyAudioImport, assignImportKey } from './import-helpers';
import { addButton, recorder, recordings } from './recorder-actions';
import {
  downloadAdvanced,
  expectMultisampleLoaded,
  gotoWorkspace,
  openAdvanced,
  openRecordingSettings,
  openWorkspace,
} from './workspace-actions';

const PRODUCTION = process.env.PLAYWRIGHT_PRODUCTION === '1';
const OFFLINE_ONLY_IN_PRODUCTION =
  'Only a production build has the service worker and the precached worker file.';

/** Quiet edges, an offset and two different channels, so every cleanup step has work to do. */
function stereoWav(name: string, period: number) {
  const frames = 60_000,
    edge = 6_000,
    bytes = Buffer.alloc(44 + frames * 4);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(2, 22);
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(44100 * 4, 28);
  bytes.writeUInt16LE(4, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 4, 40);
  for (let frame = edge; frame < frames - edge; frame++) {
    bytes.writeInt16LE(Math.round(2000 + 9000 * Math.sin(frame / period)), 44 + frame * 4);
    bytes.writeInt16LE(Math.round(7000 * Math.cos(frame / (period + 4))), 46 + frame * 4);
  }
  return { name, mimeType: 'audio/wav', buffer: bytes };
}

interface Job {
  kind: string;
  where: string;
  reason: string | undefined;
}
/** The application records where each audio job really ran. Only jobs begun at `since` or later. */
const jobs = (page: Page, since = 0): Promise<Job[]> =>
  page.evaluate(
    (from) =>
      performance
        .getEntriesByType('measure')
        .filter((entry) => entry.name.startsWith('opstudio:audio-job:') && entry.startTime >= from)
        .map((entry) => {
          const [, , kind, where] = entry.name.split(':');
          const detail = (entry as PerformanceMeasure).detail as { reason?: string } | null;
          return { kind, where, reason: detail?.reason };
        }),
    since,
  );
const places = (list: Job[], kind: string) => [
  ...new Set(list.filter((job) => job.kind === kind).map((job) => job.where)),
];

async function importFile(page: Page, file: ReturnType<typeof stereoWav>) {
  await page.getByLabel('choose multisample audio files').setInputFiles(file);
  await applyAudioImport(page);
}

/** Cleans every sample, checks the announcement, then fits and exports. */
async function cleanFitAndExport(page: Page, count: number) {
  const output = await openAdvanced(page, /Audio output and processing/);
  // An unchanged format skips conversion, which would leave the conditioning job untested.
  await output.locator('#sample-rate').selectOption('22050');
  await output.locator('#channels').selectOption('1');
  await page.getByRole('button', { name: 'Processing', exact: true }).click();
  const processing = page.getByRole('dialog', { name: 'Processing', exact: true });
  const all = processing.getByRole('checkbox', { name: 'Select all', exact: true });
  if (!(await all.isChecked())) await processing.getByText('Select all', { exact: true }).click();
  await processing.getByRole('spinbutton', { name: 'Fade in (ms)', exact: true }).fill('2');
  await processing.getByRole('spinbutton', { name: 'Fade out (ms)', exact: true }).fill('5');
  await processing.getByText('Remove DC offset', { exact: true }).click();
  await processing.getByRole('button', { name: 'Apply cleanup', exact: true }).click();
  await expect(processing).toBeHidden();
  await expect(page.getByRole('status', { name: 'Cleanup result' })).toHaveText(
    count === 1
      ? 'Cleanup applied to 1 sample. Undo restores it.'
      : `Cleanup applied to ${count} samples. Undo restores them.`,
  );

  await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Background');
  await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true });
  await downloadAdvanced(dialog).click();
  const beforeFit = await page.evaluate(() => performance.now());
  await dialog.getByRole('button', { name: 'Find fit plan', exact: true }).click();
  const fit = dialog.getByRole('status', { name: 'Fit plan' });
  await expect(fit).toContainText('Already fits.');
  // Read before the download below, which runs the same kinds of job again.
  const duringFit = await jobs(page, beforeFit);
  const measured = Number(
    (await fit.textContent())!.match(/([\d,]+) \/ [\d,]+ bytes/)![1].replaceAll(',', ''),
  );
  const event = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const zip = await JSZip.loadAsync(await readFile(await (await event).path()));
  const audio = await Promise.all(
    Object.values(zip.files)
      .filter((entry) => entry.name.endsWith('.wav'))
      .map(async (entry) => {
        const bytes = await entry.async('uint8array');
        return {
          name: entry.name,
          size: bytes.byteLength,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      }),
  );
  expect(audio).toHaveLength(count);
  expect(audio.reduce((sum, { size }) => sum + size, 0)).toBe(measured);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  return { audio, duringFit };
}
/** Fit itself converted and encoded every sample, and did it in this one place. */
function expectFitRanIn(where: 'worker' | 'main', duringFit: Job[], samples: number) {
  for (const kind of ['condition', 'encode'])
    expect(
      duringFit.filter((job) => job.kind === kind).map((job) => job.where),
      `${kind} during Fit`,
    ).toEqual(Array(samples).fill(where));
}

async function wholeJourney(context: BrowserContext) {
  const page = await context.newPage();
  const workers: string[] = [];
  page.on('worker', (worker) => workers.push(worker.url()));
  await gotoWorkspace(page, 'multisample');
  await importFile(page, stereoWav('first-C4.wav', 19));
  await expectMultisampleLoaded(page, 1);
  const { audio, duringFit } = await cleanFitAndExport(page, 1);
  return { audio, duringFit, workers, ran: await jobs(page) };
}

test('import, cleanup, Fit and export run in the audio worker, and give the same files without it', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const run = async (sabotage?: (context: BrowserContext) => Promise<void>) => {
    // No service worker, so a blocked worker file cannot come from the cache instead.
    const context = await browser.newContext({ serviceWorkers: 'block' });
    try {
      await sabotage?.(context);
      return await wholeJourney(context);
    } finally {
      await context.close();
    }
  };

  const normal = await run();
  expect(normal.workers.filter((url) => url.includes('pcmWorker'))).not.toHaveLength(0);
  for (const kind of ['decode', 'cleanup', 'condition', 'encode'])
    expect(places(normal.ran, kind), kind).toEqual(['worker']);

  expectFitRanIn('worker', normal.duringFit, 1);

  const refused = await run((context) =>
    context.addInitScript(() => {
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(url: string | URL, options?: WorkerOptions) {
          if (String(url).includes('pcmWorker')) throw new Error('Workers are not allowed here');
          super(url, options);
        }
      };
    }),
  );
  const unloadable = await run((context) =>
    // Only the worker: the development server also has the module pcmWorkerClient, which starts it.
    context.route(/pcmWorker(?!Client)/, (route) => route.abort('failed')),
  );
  for (const broken of [refused, unloadable]) {
    for (const kind of ['decode', 'cleanup', 'condition', 'encode'])
      expect(places(broken.ran, kind), kind).toEqual(['main']);
    expectFitRanIn('main', broken.duringFit, 1);
    expect(broken.ran.every(({ reason }) => Boolean(reason))).toBe(true);
    expect(broken.audio).toEqual(normal.audio);
  }
});

test('the audio worker is precached and does the same work offline', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(!PRODUCTION, OFFLINE_ONLY_IN_PRODUCTION);
  test.skip(
    browserName === 'webkit',
    "Playwright's offline mode breaks WebKit itself: even reading an in-memory File fails.",
  );
  test.setTimeout(120_000);
  await gotoWorkspace(page, 'multisample');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const cached = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys())
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    return urls.filter((url) => /\/assets\/pcmWorker-[^/]+\.js/.test(url));
  });
  expect(cached).toHaveLength(1);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  // No page here has started the worker yet, so offline its file has to come from the install.
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openWorkspace(page, 'multisample');
  await importFile(page, stereoWav('offline-C4.wav', 23));
  await importFile(page, stereoWav('offline-D4.wav', 29));
  await expectMultisampleLoaded(page, 2);
  const { duringFit } = await cleanFitAndExport(page, 2);
  expectFitRanIn('worker', duringFit, 2);
  const ran = await jobs(page);
  for (const kind of ['decode', 'cleanup', 'condition', 'encode'])
    expect(places(ran, kind), kind).toEqual(['worker']);
  await context.setOffline(false);
});

const question = (dialog: Locator) =>
  dialog.getByRole('button', { name: 'Apply without Undo', exact: true });
const agreement = (dialog: Locator) =>
  dialog.getByRole('checkbox', { name: 'Clear Undo history for this session', exact: true });
const warning = (dialog: Locator) => dialog.getByText(/^This change is too large to keep in Undo/);

/** Holds a real key: the browser repeats it before the question opens and long after. */
async function holdEnterThroughQuestion(page: Page, button: Locator, dialog: Locator) {
  await button.focus();
  const repeat = async (times: number) => {
    for (let press = 0; press < times; press++) {
      await page.keyboard.down('Enter');
      await page.waitForTimeout(35);
    }
  };
  await repeat(1);
  await expect(async () => {
    await repeat(5);
    expect(await question(dialog).count()).toBe(1);
  }).toPass({ timeout: 60_000 });
  // And on, well after the question is there.
  await repeat(20);
  await page.keyboard.up('Enter');
  await expect(warning(dialog)).toBeFocused();
}
/** Two real presses in the same place, as fast as a person makes them. */
async function pressTwice(page: Page, control: Locator, touch: boolean) {
  await control.scrollIntoViewIfNeeded();
  const box = (await control.boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  if (touch) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else await page.mouse.dblclick(x, y, { delay: 20 });
}
/** Tab stays inside the dialog, in both directions, and never lands on something disabled. */
async function expectTabStaysInside(page: Page, dialog: Locator, backLabel: string) {
  await warning(dialog).focus();
  await page.keyboard.press('Shift+Tab');
  const focused = () =>
    dialog.evaluate((element) => {
      const active = document.activeElement;
      return element.contains(active) && !active!.matches(':disabled') && active !== element;
    });
  expect(await focused()).toBe(true);
  await warning(dialog).focus();
  // The answer that is still disabled is no stop; it becomes one with the tick.
  const back = dialog.getByRole('button', { name: backLabel, exact: true });
  await page.keyboard.press('Tab');
  await expect(agreement(dialog)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Space');
  await expect(agreement(dialog)).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(question(dialog)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(back).toBeFocused();
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Tab');
    expect(await focused()).toBe(true);
  }
}

/** 48 MiB of 16-bit audio is 96 MiB once decoded; Undo keeps at most 128 MiB. */
async function largeRecording(testInfo: TestInfo) {
  const big = Buffer.alloc(48 * 1024 * 1024);
  const { buffer } = stereoWav('header', 19);
  buffer.copy(big);
  big.writeUInt32LE(big.length - 8, 4);
  big.writeUInt32LE(big.length - 44, 40);
  const path = testInfo.outputPath('large-C4.wav');
  await writeFile(path, big);
  return path;
}

test('replacing a zone too large for Undo asks first, on a phone-sized screen', async ({
  page,
  browserName,
  hasTouch,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const path = await largeRecording(testInfo);

  await gotoWorkspace(page, 'multisample');
  const input = page.getByLabel('choose multisample audio files');
  await input.setInputFiles(path);
  await applyAudioImport(page);
  await expectMultisampleLoaded(page, 1);
  await expect(page.getByText('large-C4.wav', { exact: true }).first()).toBeVisible();

  await input.setInputFiles(stereoWav('small-C4.wav', 23));
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await assignImportKey(page, 'small-C4.wav', 72);
  await dialog.getByLabel('Assignment for small-C4.wav').selectOption('replace');
  const add = dialog.getByRole('button', { name: ADD_SOUNDS });
  const back = dialog.getByRole('button', { name: 'Back to import', exact: true });
  const confirm = question(dialog);
  const box = agreement(dialog);
  await holdEnterThroughQuestion(page, add, dialog);
  await expect(confirm).toHaveAccessibleDescription(/too large to keep in Undo/);
  await expect(box).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  // The label belongs to the box, so the whole row can be pressed. All of it is on the screen.
  for (const target of [
    dialog.locator('label', { hasText: 'Clear Undo history' }),
    confirm,
    back,
  ]) {
    const area = (await target.boundingBox())!;
    expect(area.height).toBeGreaterThanOrEqual(44);
    expect(area.x + area.width).toBeLessThanOrEqual(390);
    await expect(target).toBeInViewport({ ratio: 1 });
  }
  await dialog.screenshot({ path: testInfo.outputPath('undo-loss.png') });
  // Safari's own setting decides whether Tab stops at buttons, so its order is not ours to check.
  if (browserName !== 'webkit') await expectTabStaysInside(page, dialog, 'Back to import');

  await back.click();
  await expect(add).toBeFocused();
  await pressTwice(page, add, Boolean(hasTouch));
  await expect(warning(dialog)).toBeVisible();
  // Its second press may at most have ticked the box. Nor does one on the answer or the box apply.
  await box.uncheck();
  await pressTwice(page, confirm, Boolean(hasTouch));
  await pressTwice(page, box, Boolean(hasTouch));
  await expect(box).not.toBeChecked();
  await page.waitForTimeout(300);
  await expect(confirm).toBeDisabled();

  await box.press('Space');
  await expect(confirm).toBeEnabled();
  await back.click();
  await add.click();
  await expect(box).not.toBeChecked();
  await expect(confirm).toBeDisabled();

  await box.press('Enter');
  await expect(box).not.toBeChecked();
  await box.press('Space');
  await confirm.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('small-C4.wav', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('large-C4.wav', { exact: true })).toHaveCount(0);
});

test('opening a project asks first when Undo cannot keep the one that is open, from both places', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const copyPage = () =>
    page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name: 'Copy to OP-XY', exact: true })
      .click();
  await gotoWorkspace(page, 'multisample');
  await copyPage();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Back up project', exact: true }).click();
  const backup = testInfo.outputPath('small.opstudio');
  await (await downloading).saveAs(backup);

  await openWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles(await largeRecording(testInfo));
  await applyAudioImport(page);
  await expectMultisampleLoaded(page, 1);

  await copyPage();
  const dialog = page.getByRole('dialog', { name: 'Open project', exact: true });
  const keep = dialog.getByRole('button', { name: 'Keep the current project', exact: true });
  const field = page.getByLabel('Project backup file');
  await field.setInputFiles(backup);
  await expect(warning(dialog)).toBeFocused();
  await expect(question(dialog)).toBeDisabled();
  for (const target of [question(dialog), keep]) await expect(target).toBeInViewport({ ratio: 1 });
  await dialog.screenshot({ path: testInfo.outputPath('open-project.png') });
  await keep.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeFocused();
  await expect(page.getByText('small.opstudio was not opened.', { exact: false })).toBeVisible();
  await expect(page.getByText(/^Opened project backup/)).toHaveCount(0);

  await openWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 1);
  await field.setInputFiles(backup);
  await agreement(dialog).check();
  await question(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Opened project backup small.opstudio')).toBeVisible();
  await expectMultisampleLoaded(page, 0);
});

test('a cleanup too large for Undo waits for a separate yes', async ({
  page,
  browserName,
  hasTouch,
}) => {
  // No import can bring enough audio for this: the limits of a project and of Undo are the same.
  // So the page gets a smaller Undo budget, in the one place where the application defines it.
  let shrunk = 0;
  const budget =
    /=\s*128\s*\*\s*1024\s*\*\s*1024(?=[,;]\s*(?:const\s+)?[\w$]+\s*=\s*\[\s*["']drumSettings)/g;
  await page.route(/projectHistory\.ts|assets\/index-[^/]+\.js/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(budget, () => {
      shrunk++;
      return '=1024';
    });
    await route.fulfill({ response, body });
  });
  await gotoWorkspace(page, 'multisample');
  expect(shrunk).toBe(1);
  await importFile(page, stereoWav('first-C4.wav', 19));
  await expectMultisampleLoaded(page, 1);
  await openAdvanced(page, /Audio output and processing/);
  await page.getByRole('button', { name: 'Processing', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Processing', exact: true });
  const apply = dialog.getByRole('button', { name: 'Apply cleanup', exact: true });
  const result = page.getByRole('status', { name: 'Cleanup result' });

  await holdEnterThroughQuestion(page, apply, dialog);
  await expect(result).toBeEmpty();
  if (browserName !== 'webkit') await expectTabStaysInside(page, dialog, 'Back to cleanup');
  await dialog.getByRole('button', { name: 'Back to cleanup', exact: true }).click();
  await expect(apply).toBeFocused();
  await pressTwice(page, apply, Boolean(hasTouch));
  await expect(question(dialog)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(300);
  await expect(question(dialog)).toBeVisible();
  await expect(result).toBeEmpty();

  // Leaving the question is told once, in the region that was there all along.
  const region = page.getByRole('region', { name: 'Notifications' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(region.getByText('cleanup stopped')).toHaveCount(1);

  await page.getByRole('button', { name: 'Processing', exact: true }).click();
  await apply.click();
  await expect(question(dialog)).toBeVisible({ timeout: 60_000 });
  // Enter in a box submits its form, which here must not start anything.
  await agreement(dialog).press('Enter');
  await expect(question(dialog)).toBeDisabled();
  await dialog.getByText('Clear Undo history for this session', { exact: true }).click();
  await question(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(result).toHaveText('Cleanup applied to 1 sample. It cannot be undone.');
});

/** The page gets a smaller Undo budget, in the one place where the application defines it. */
async function shrinkUndoBudget(page: Page) {
  let shrunk = 0;
  const budget =
    /=\s*128\s*\*\s*1024\s*\*\s*1024(?=[,;]\s*(?:const\s+)?[\w$]+\s*=\s*\[\s*["']drumSettings)/g;
  await page.route(/projectHistory\.ts|assets\/index-[^/]+\.js/, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(budget, () => {
      shrunk++;
      return '=1024';
    });
    await route.fulfill({ response, body });
  });
  return () => shrunk;
}

/** The buttons and fields that are now where the button was before it opened the question. */
async function controlsWhereItWas(page: Page, button: Locator, dialog: Locator) {
  await button.scrollIntoViewIfNeeded();
  const area = (await button.boundingBox())!;
  await button.click();
  await expect(warning(dialog)).toBeFocused({ timeout: 60_000 });
  return page.evaluate(({ x, y, width, height }) => {
    const found = new Set<string>();
    for (let across = 0; across <= 8; across++)
      for (let down = 0; down <= 8; down++) {
        const control = document
          .elementFromPoint(x + (width * across) / 8, y + (height * down) / 8)
          ?.closest('button, input, select, label');
        const target = control instanceof HTMLLabelElement ? control.control : control;
        if (target && !target.matches(':disabled')) found.add(control!.textContent!.trim());
      }
    return [...found];
  }, area);
}

/** Opens the question on small, wide and large screens, and tells what came up under the press. */
async function answersUnderThePress(page: Page, dialog: Locator, button: Locator, back: string) {
  const found: Record<string, string[]> = {};
  for (const [width, height] of [
    [390, 844],
    [393, 727],
    [320, 568],
    [844, 390],
    [1280, 720],
    [1440, 1400],
    [2560, 2000],
  ]) {
    await page.setViewportSize({ width, height });
    const controls = await controlsWhereItWas(page, button, dialog);
    if (controls.length) found[`${back}, ${width} x ${height}`] = controls;
    // The answers are on the screen without scrolling.
    if (height > 500) await expect(question(dialog)).toBeInViewport({ ratio: 1 });
    await dialog.getByRole('button', { name: back, exact: true }).click();
    await expect(button).toBeFocused();
    await expect(button).toBeInViewport();
  }
  return found;
}

test('the question about Undo puts no answer where the button that opened it was', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const shrunk = await shrinkUndoBudget(page);
  await gotoWorkspace(page, 'multisample');
  expect(shrunk()).toBe(1);
  await importFile(page, stereoWav('first-C4.wav', 19));
  await expectMultisampleLoaded(page, 1);

  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles(stereoWav('second-C4.wav', 23));
  const adding = page.getByRole('dialog', { name: 'Import audio' });
  await assignImportKey(page, 'second-C4.wav', 72);
  await adding.getByLabel('Assignment for second-C4.wav').selectOption('replace');
  const add = adding.getByRole('button', { name: ADD_SOUNDS });
  const inImport = await answersUnderThePress(page, adding, add, 'Back to import');
  await adding.getByRole('button', { name: 'Cancel import' }).click();

  await openAdvanced(page, /Audio output and processing/);
  await page.getByRole('button', { name: 'Processing', exact: true }).click();
  const cleaning = page.getByRole('dialog', { name: 'Processing', exact: true });
  const apply = cleaning.getByRole('button', { name: 'Apply cleanup', exact: true });
  const inCleanup = await answersUnderThePress(page, cleaning, apply, 'Back to cleanup');
  expect({ ...inImport, ...inCleanup }).toEqual({});
});

test('nor does it in the recorder', async ({ page }) => {
  test.setTimeout(120_000);
  // A steady tone as the input, so that there is a take to add.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: Object.assign(new EventTarget(), {
        getSupportedConstraints: () => ({}),
        enumerateDevices: async () => [
          { deviceId: 'tone', groupId: 'tone', kind: 'audioinput', label: 'Tone' },
        ],
        getUserMedia: async () => {
          const context = new AudioContext();
          await context.resume();
          const output = context.createMediaStreamDestination();
          const tone = new OscillatorNode(context, { frequency: 220 });
          tone.connect(new GainNode(context, { gain: 0.3 })).connect(output);
          tone.start();
          return output.stream;
        },
      }),
    });
  });
  const shrunk = await shrinkUndoBudget(page);
  await gotoWorkspace(page, 'multisample');
  expect(shrunk()).toBe(1);
  await importFile(page, stereoWav('first-C4.wav', 19));
  await expectMultisampleLoaded(page, 1);
  await openRecordingSettings(page);
  await page.getByRole('button', { name: 'Record at this key', exact: true }).click();
  const dialog = recorder(page, 'one sound');
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await expect(dialog.locator('[data-capture-state="recording"]')).toBeVisible();
  await page.waitForTimeout(600);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(recordings(dialog)).toHaveCount(1);
  await expect(
    dialog.getByRole('group', { name: 'Recording C4, 1 of 1', exact: true }),
  ).toBeVisible();
  await dialog.getByRole('radio', { name: 'Replace', exact: true }).check();
  const add = addButton(dialog);
  expect(await answersUnderThePress(page, dialog, add, 'Back to the recordings')).toEqual({});
});
