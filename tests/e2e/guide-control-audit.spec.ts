import { test, expect } from './control-audit-test';
import {
  instrumentSource,
  openDrumSources,
  drumSource,
  expectDrumLoaded,
  expectMultisampleLoaded,
} from './workspace-actions';

for (const [source, recorder] of [
  ['Record an instrument', 'Record an instrument'],
  ['Record one sound', 'Record one sound'],
] as const)
  test(`“${source}” goes straight to its recorder, and the Help before it has the instrument topic`, async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    const help = page.getByRole('dialog', { name: 'Help', exact: true });
    await expect(
      help.getByRole('heading', { level: 3, name: 'Playable instruments' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Close Help', exact: true }).click();
    await instrumentSource(page, source).click();
    await expect(page.getByRole('dialog', { name: recorder, exact: true })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
test('“Audio files” opens the file chooser with one click', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  const chooser = page.waitForEvent('filechooser');
  await instrumentSource(page, 'Audio files').click();
  expect((await chooser).isMultiple()).toBe(true);
});
test('the hardware and software connection help are both in Help', async ({ page }) => {
  await page.goto('/#/studio/source');
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Help', exact: true });
  for (const title of ['Hardware synth connections', 'Software synth connections']) {
    await help.getByRole('button', { name: title, exact: true }).click();
    await expect(help.getByRole('heading', { level: 3, name: title })).toBeVisible();
    await expect(help.getByRole('article').getByRole('img')).toBeVisible();
  }
});
test('help and the sources of audio files are at the empty drum kit', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open kit', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/drum$/);
  await expect(page.getByRole('region', { name: 'add to your kit', exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await openDrumSources(page);
  await expect(drumSource(page, 'Audio files')).toBeVisible();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close Help', exact: true }).click();
  await expectDrumLoaded(page, 0);
});
test('Library and Overview are one click from the copy page', async ({ page }) => {
  await page.goto('/#/studio/transfer');
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/library$/);
  await page.getByRole('button', { name: 'Copy to OP-XY', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/transfer$/);
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Open kit', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/drum$/);
});
test('the sources lead to the empty editor or back to Overview without opening a recorder', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/overview$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await page.getByRole('button', { name: 'Open the empty instrument →' }).click();
  await expectMultisampleLoaded(page, 0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
