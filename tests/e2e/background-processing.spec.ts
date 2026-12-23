import { test, expect, type BrowserContext, type Locator, type Page } from './control-audit-test';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport } from './import-helpers';
import {
  expectMultisampleLoaded,
  gotoWorkspace,
  openAdvanced,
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
  await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export OP-XY preset', exact: true });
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
  await dialog.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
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
    context.route(/pcmWorker/, (route) => route.abort('failed')),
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
  // Longer than the moment in which the question accepts no press at all.
  await repeat(40);
  await page.keyboard.up('Enter');
  await expect(warning(dialog)).toBeFocused();
}
async function moveTo(page: Page, button: Locator) {
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}
/** Two real presses in the same place, as fast as a person makes them. */
async function pressTwice(page: Page, button: Locator, touch: boolean) {
  await button.scrollIntoViewIfNeeded();
  const box = (await button.boundingBox())!;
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
  await page.keyboard.press('Tab');
  await expect(question(dialog)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: backLabel, exact: true })).toBeFocused();
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Tab');
    expect(await focused()).toBe(true);
  }
}

test('replacing a zone too large for Undo asks first, on a phone-sized screen', async ({
  page,
  browserName,
  hasTouch,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  // 48 MiB of 16-bit audio is 96 MiB once decoded; Undo keeps at most 128 MiB.
  const big = Buffer.alloc(48 * 1024 * 1024);
  const { buffer } = stereoWav('header', 19);
  buffer.copy(big);
  big.writeUInt32LE(big.length - 8, 4);
  big.writeUInt32LE(big.length - 44, 40);
  const path = testInfo.outputPath('large-C4.wav');
  await writeFile(path, big);

  await gotoWorkspace(page, 'multisample');
  const input = page.getByLabel('choose multisample audio files');
  await input.setInputFiles(path);
  await applyAudioImport(page);
  await expectMultisampleLoaded(page, 1);
  await expect(page.getByText('large-C4.wav', { exact: true }).first()).toBeVisible();

  await input.setInputFiles(stereoWav('small-C4.wav', 23));
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await dialog.getByRole('button', { name: /^Yes, assign to / }).click();
  await dialog.getByLabel('Assignment for small-C4.wav').selectOption('replace');
  const add = dialog.getByRole('button', { name: 'Add selected sounds' });
  const back = dialog.getByRole('button', { name: 'Back to import', exact: true });
  const confirm = question(dialog);
  await holdEnterThroughQuestion(page, add, dialog);
  await expect(confirm).toHaveAccessibleDescription(/too large to keep in Undo/);
  for (const name of ['Apply without Undo', 'Back to import']) {
    const box = (await dialog.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  // Both answers are on the screen without scrolling.
  await expect(confirm).toBeInViewport({ ratio: 1 });
  await expect(back).toBeInViewport({ ratio: 1 });
  await dialog.screenshot({ path: testInfo.outputPath('undo-loss.png') });
  // Safari's own setting decides whether Tab stops at buttons, so its order is not ours to check.
  if (browserName !== 'webkit') await expectTabStaysInside(page, dialog, 'Back to import');

  await back.click();
  await expect(add).toBeFocused();
  await pressTwice(page, add, Boolean(hasTouch));
  await expect(warning(dialog)).toBeVisible();
  // Even if the second press of the pair lands on the button itself.
  await moveTo(page, confirm);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.up({ clickCount: 2 });
  await page.waitForTimeout(700);
  await expect(confirm).toBeVisible();

  // A press that begins while the button is not accepting yet, and ends when it does.
  await page.evaluate(() => {
    document.addEventListener(
      'pointerdown',
      ({ target }) => {
        const button = (target as Element).closest('button');
        document.body.dataset.pressedEarly = String(
          button?.textContent === 'Apply without Undo' &&
            button.getAttribute('aria-disabled') === 'true',
        );
      },
      true,
    );
  });
  await expect(async () => {
    await back.click();
    await add.press('Enter');
    await moveTo(page, confirm);
    await page.mouse.down();
    const early = await page.evaluate(() => document.body.dataset.pressedEarly);
    if (early !== 'true') {
      // Too slow this time: let go somewhere else and ask again.
      await page.mouse.move(1, 1);
      await page.mouse.up();
    }
    expect(early).toBe('true');
  }).toPass({ timeout: 30_000 });
  await expect(confirm).not.toHaveAttribute('aria-disabled');
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(confirm).toBeVisible();

  await confirm.focus();
  await expect(confirm).not.toHaveAttribute('aria-disabled');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByText('small-C4.wav', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('large-C4.wav', { exact: true })).toHaveCount(0);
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
  await page.waitForTimeout(700);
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
  await question(dialog).click();
  await expect(dialog).toBeHidden();
  await expect(result).toHaveText('Cleanup applied to 1 sample. It cannot be undone.');
});
