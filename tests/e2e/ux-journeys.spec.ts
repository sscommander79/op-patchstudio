import { test, expect } from '@playwright/test';
import { instrumentSource } from './workspace-actions';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
const EVIDENCE = path.resolve(process.env.OPSTUDIO_EVIDENCE_DIR || 'test-results/evidence');
import { ADD_SOUNDS, assignImportKey, importKeyPicker } from './import-helpers';
const fixture = path.resolve('tests/fixtures/task7-audio/original-44100.wav');

test('one recording uses musical import review and finishes in the editable instrument', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await expect(instrumentSource(page, 'Audio files')).toBeVisible();
  await page.getByLabel('Instrument audio files').setInputFiles(fixture);
  const review = page.getByRole('dialog', { name: 'Import audio' });
  await expect(review).toBeVisible();
  await expect(await importKeyPicker(page, 'original-44100.wav')).toHaveValue('');
  await expect(review.getByLabel('Include original-44100.wav')).toBeDisabled();
  await assignImportKey(page, 'original-44100.wav', 60);
  await expect(review.getByLabel('Include original-44100.wav')).toBeChecked();
  await review.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect(review).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Multisample editor' })).toBeAttached();
  await expect(
    page.getByRole('region', { name: 'Multisample instrument, 1 of 24 loaded' }),
  ).toBeVisible();
  await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Journey test');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(
    page.getByRole('status').filter({
      hasText: 'Saved playable instrument “Journey test” to the library in this browser.',
    }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page.getByText('Journey test', { exact: true })).toBeVisible();
});

test('source routes reach recording without claiming the browser runs the plugin', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await instrumentSource(page, 'Record an instrument').click();
  const recorder = page.getByRole('dialog', { name: 'Record an instrument', exact: true });
  await expect(recorder).toBeVisible({ timeout: 20_000 });
  await expect(recorder).toContainText(/music software/i);
  await page.keyboard.press('Escape');
  await expect(recorder).toBeHidden();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Help', exact: true });
  await help.getByRole('button', { name: 'Software synth connections', exact: true }).click();
  await expect(help).toContainText('The browser does not host the plugin.');
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await instrumentSource(page, 'Record an instrument').click();
  await expect(page.getByRole('dialog', { name: 'Record an instrument', exact: true })).toBeVisible(
    { timeout: 20_000 },
  );
});

test('source cards reflow and keyboard focus reaches optional help at narrow widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await expect(instrumentSource(page, 'Audio files')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help).toBeVisible();
  await help.getByRole('searchbox', { name: 'Search help' }).fill('zzzzmissing');
  await help.getByRole('button', { name: 'Clear search' }).click();
  await expect(help.getByRole('heading', { name: 'Playable instruments' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
});

test('the copy page has real backup actions and describes manual device copying', async ({
  page,
}) => {
  await page.goto('/#/studio/transfer');
  await expect(
    page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back up project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(4);
  await expect(
    page.getByText(/this app cannot copy to the OP-XY, and cannot check that it worked/),
  ).toBeVisible();
});

for (const width of [390, 768, 1024, 1440])
  for (const appearance of ['field', 'opxy'])
    for (const theme of ['light', 'dark']) {
      test(`populated instrument fits ${width}px ${appearance} ${theme}`, async ({ page }) => {
        await page.setViewportSize({ width, height: 1000 });
        await page.addInitScript(
          ({ appearance, theme }) => {
            localStorage.setItem('opstudio-appearance', appearance);
            localStorage.setItem('opstudio-theme', theme);
          },
          { appearance, theme },
        );
        await page.goto('/');
        await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await page.getByLabel('Instrument audio files').setInputFiles(fixture);
        await assignImportKey(page, 'original-44100.wav', 60);
        await page
          .getByRole('dialog', { name: 'Import audio' })
          .getByRole('button', { name: ADD_SOUNDS })
          .click();
        const editor = page.getByRole('region', { name: 'Chosen recording' });
        await expect(editor).toContainText('original-44100.wav');
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        );
        await expect(page.getByRole('main')).toHaveCount(1);
        const editorBox = await editor.boundingBox(),
          line = page.locator('.studio-editor-root > details[data-advanced]');
        // Everything else stands behind one closed line, below what is needed first.
        await expect(line).toHaveCount(1);
        await expect(line).toHaveJSProperty('open', false);
        await expect(line.locator('summary')).toHaveText('Advanced standard settings');
        expect((await line.boundingBox())!.y).toBeGreaterThan(editorBox!.y + editorBox!.height - 1);
        const original = page.locator('[data-multisample-root="60"]');
        await expect(original).toHaveClass(/studio-original-note/);
        await expect
          .poll(async () => {
            const k = await original.boundingBox();
            return !!k && k.x >= 0 && k.x + k.width <= width;
          })
          .toBe(true);
        const notifications = page.getByRole('button', { name: /Dismiss .* notification/ });
        for (const close of await notifications.all()) await close.click();
        await mkdir(EVIDENCE, { recursive: true });
        await page.screenshot({
          path: `${EVIDENCE}/editor-${appearance}-${theme}-${width}.png`,
        });
      });
    }

for (const width of [1280, 1024, 390])
  test(`nothing of the page lies above a window of the drum editor at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/#/studio/drum');
    await page.getByRole('button', { name: 'Record a whole kit' }).click();
    const dialog = page.getByRole('dialog', { name: 'Record a whole kit' });
    await expect(dialog).toBeVisible();
    const above = await dialog.evaluate((element) => {
      const found = new Set<string>();
      let cover = element;
      while (getComputedStyle(cover).position !== 'fixed') cover = cover.parentElement!;
      for (let x = 4; x < innerWidth; x += 12)
        for (let y = 4; y < innerHeight; y += 8) {
          const top = document.elementFromPoint(x, y);
          if (top && !cover.contains(top)) found.add(top.outerHTML.slice(0, 80));
        }
      return [...found];
    });
    expect(above).toEqual([]);
  });
