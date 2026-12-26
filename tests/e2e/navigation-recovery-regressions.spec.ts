import path from 'node:path';
import { test, expect, type Page } from './control-audit-test';
import { ADD_SOUNDS, applyAudioImport, importKeyPicker } from './import-helpers';
import { openAdvanced } from './recorder-actions';
import {
  drumAdvanced,
  drumSound,
  openDrumAdvanced,
  expectDrumLoaded,
  expectMultisampleLoaded,
  gotoWorkspace,
  openWorkspace,
  instrumentSource,
  recordDrumSound,
} from './workspace-actions';

const fixture = path.resolve('tests/fixtures/task7-audio/original-44100.wav');
const GUARD_NOTICE =
  'Finish or close the open dialog before changing workspaces. Your work remains here.';

// The notice sits behind the modal backdrop, so it is matched by structure rather than by accessible role.
const guardNotice = (page: Page) =>
  page.locator('.studio-shell-content p.studio-message-warning[role="alert"]');
const location = (page: Page) => page.locator('.studio-shell-location strong');
const footerLink = (page: Page, name: 'Feedback' | 'Support the project') =>
  page
    .getByRole('navigation', { name: 'Project information' })
    .getByRole('link', { name, exact: true });
const sourceHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'Where will your sound come from?', exact: true });
const overviewHeading = (page: Page) =>
  page.getByRole('heading', { level: 1, name: 'What are you working on?', exact: true });
// A real address-bar or link hash change; the footer links are covered by the modal backdrop.
const changeHash = (page: Page, hash: string) =>
  page.evaluate((next) => {
    window.location.hash = next;
  }, hash);

async function openDrumRecorder(page: Page) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await recordDrumSound(page);
  const recorder = page.getByRole('dialog', { name: 'Record one sound', exact: true });
  await expect(recorder).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/#\/studio\/drum$/);
  return recorder;
}

test('the source address survives a reload, and the addresses of pages that are gone open Overview', async ({
  page,
}) => {
  await page.goto('/#/studio/source');
  await expect(sourceHeading(page)).toBeVisible();
  await expect(location(page)).toHaveText('Choose source');
  await page.reload();
  await expect(sourceHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/source$/);

  for (const gone of ['setup', 'create', 'create/', 'setup?from=drum']) {
    await page.goto('about:blank');
    await page.goto(`/#/studio/${gone}`);
    await expect(overviewHeading(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/studio\/overview$/);
    await page.reload();
    await expect(overviewHeading(page)).toBeVisible();
  }

  // Also as a link within the open page, and Back goes to where it was followed.
  await changeHash(page, '#/studio/transfer');
  const copy = page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true });
  await expect(copy).toBeVisible();
  await expect(location(page)).toHaveText('Copy to OP-XY');
  await changeHash(page, '#/studio/create');
  await expect(overviewHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/overview$/);
  await page.goBack();
  await expect(copy).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/transfer$/);
});

test('the sources stay below Help, and the recorder tells both ways to connect', async ({
  page,
}) => {
  await page.goto('/#/studio/source');
  await expect(instrumentSource(page, 'Record an instrument')).toBeVisible();
  await page.getByRole('button', { name: 'Help', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Help', exact: true });
  await expect(help).toBeVisible();
  await help.getByRole('button', { name: 'Close Help', exact: true }).click();
  await expect(help).toBeHidden();
  await expect(sourceHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/source$/);

  await instrumentSource(page, 'Record an instrument').click();
  const recorder = page.getByRole('dialog', { name: 'Record an instrument', exact: true }),
    both =
      'Choose the sound on your instrument, or open it in your music software. Then play a test note.';
  await expect(recorder).toBeVisible({ timeout: 20_000 });
  await expect(page).toHaveURL(/#\/studio\/multisample$/);
  await expect(recorder).toContainText(both);

  await recorder.getByRole('button', { name: 'Recording help', exact: true }).click();
  await expect(help).toBeVisible();
  await help.getByRole('button', { name: 'Close Help', exact: true }).click();
  await expect(help).toBeHidden();
  await expect(recorder).toBeVisible();
  await expect(recorder).toContainText(both);
});

test('Back and Forward close Help, and the heading of the page they lead to gets the focus', async ({
  page,
}) => {
  await page.goto('/#/studio/overview');
  await page.getByRole('button', { name: 'Copy to OP-XY', exact: true }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  for (const [go, heading] of [
    [() => page.goBack(), 'What are you working on?'],
    [() => page.goForward(), 'Copy to OP-XY'],
  ] as const) {
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await expect(help.getByRole('button', { name: 'Close Help', exact: true })).toBeFocused();
    await go();
    await expect(help).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused();
  }
});

test('Back with Recording help over the recorder closes only Help', async ({ page }) => {
  const recorder = await openDrumRecorder(page);
  const opensHelp = recorder.getByRole('button', { name: 'Recording help', exact: true });
  await opensHelp.click();
  const help = page.getByRole('dialog', { name: 'Help', exact: true });
  await expect(help.getByRole('button', { name: 'Close Help', exact: true })).toBeFocused();
  await page.goBack();
  await expect(help).toBeHidden();
  await expect(recorder).toBeVisible();
  await expect(opensHelp).toBeFocused();
  await expect(page).toHaveURL(/#\/studio\/drum$/);
  await expect(guardNotice(page)).toHaveCount(0);
  // The next one is held back by the recorder, as ever.
  await page.goBack();
  await expect(recorder).toBeVisible();
  await expect(guardNotice(page)).toHaveText(GUARD_NOTICE);
});

test('Back with Help open gives the heading the focus, also of Feedback and Support, and of the same view', async ({
  page,
}) => {
  const openHelp = async () => {
    await page.getByRole('button', { name: 'Help', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Close Help', exact: true })).toBeFocused();
  };
  for (const [hash, name] of [
    ['#/feedback', 'Feedback'],
    ['#/donate', 'Support the project'],
  ] as const) {
    await page.goto('about:blank');
    await page.goto(`/${hash}`);
    await page.getByRole('link', { name: '← Back to the studio', exact: true }).click();
    await expect(overviewHeading(page)).toBeFocused();
    await openHelp();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeFocused();
  }

  await page.goto('about:blank');
  await page.goto('/');
  await changeHash(page, '#/studio/overview');
  for (const [go, address] of [
    [() => page.goBack(), /\/$/],
    [() => page.goForward(), /#\/studio\/overview$/],
  ] as const) {
    await openHelp();
    await go();
    await expect(page).toHaveURL(address);
    await expect(page.getByRole('dialog', { name: 'Help', exact: true })).toBeHidden();
    await expect(overviewHeading(page)).toBeFocused();
  }
});

test('footer Feedback and Support pages are reachable and returning preserves both instruments and edits', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await page.getByLabel('Instrument audio files').setInputFiles(fixture);
  await applyAudioImport(page);
  await expectMultisampleLoaded(page, 1);

  await openWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await expectDrumLoaded(page, 10);
  const editor = page.getByRole('region', { name: 'Focused sample editor' });
  const selected = await editor.getByRole('heading', { level: 2 }).textContent();
  const gain = drumSound(page).getByRole('slider', { name: /^Gain/ });
  const edited = String(Number(await gain.inputValue()) + 1);
  await gain.focus();
  await page.keyboard.press('ArrowRight');
  await gain.blur();
  await expect(gain).toHaveValue(edited);

  await footerLink(page, 'Feedback').click();
  await expect(page).toHaveURL(/#\/feedback$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Feedback', exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: '← Back to the studio', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'What are you working on?', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('10 / 24 pads loaded', { exact: true })).toBeVisible();
  await expect(page.getByText('1 / 24 recordings', { exact: true })).toBeVisible();

  await footerLink(page, 'Support the project').click();
  await expect(page).toHaveURL(/#\/donate$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Support the project', exact: true }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole('heading', { level: 1, name: 'What are you working on?', exact: true }),
  ).toBeVisible();

  await openWorkspace(page, 'drum');
  await expectDrumLoaded(page, 10);
  await expect(editor.getByRole('heading', { level: 2 })).toHaveText(selected || '');
  await openDrumAdvanced(page);
  await expect(gain).toHaveValue(edited);
  await openWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 1);
});

test('a feedback or support hash cannot bypass an open recorder or lose its pending settings', async ({
  page,
}) => {
  const recorder = await openDrumRecorder(page);
  const starts = recorder.getByRole('combobox', { name: 'Recording starts', exact: true });
  await openAdvanced(recorder);
  await starts.selectOption('sound');
  const length = recorder.getByLabel('Longest recording', { exact: true });
  await length.fill('7');
  await length.blur();
  await expect(length).toHaveValue('7');

  for (const hash of ['#/feedback', '#/donate']) {
    await changeHash(page, hash);
    await expect(page).toHaveURL(/#\/studio\/drum$/);
    await expect(guardNotice(page)).toHaveText(GUARD_NOTICE);
    await expect(recorder).toBeVisible();
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: hash === '#/feedback' ? 'Feedback' : 'Support the project',
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(starts).toHaveValue('sound');
    await expect(length).toHaveValue('7');
  }

  await recorder.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(recorder).toBeHidden();
  await expect(guardNotice(page)).toHaveCount(0);
  await footerLink(page, 'Feedback').click();
  await expect(page).toHaveURL(/#\/feedback$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Feedback', exact: true }),
  ).toBeVisible();
});

test('a support hash cannot bypass a pending audio import review', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await page.getByLabel('Instrument audio files').setInputFiles(fixture);
  const review = page.getByRole('dialog', { name: 'Import audio' });
  await expect(review).toBeVisible();
  const note = await importKeyPicker(page, 'original-44100.wav');
  await note.selectOption('64');
  await expect(review.getByLabel('Include original-44100.wav')).toBeChecked();
  await expect(page).toHaveURL(/#\/studio\/multisample$/);

  await changeHash(page, '#/donate');
  await expect(page).toHaveURL(/#\/studio\/multisample$/);
  await expect(guardNotice(page)).toHaveText(GUARD_NOTICE);
  await expect(review).toBeVisible();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Support the project', exact: true }),
  ).toHaveCount(0);
  await expect(review.getByRole('status').filter({ hasText: /^Assigned to E3$/ })).toBeVisible();
  await expect(review.getByLabel('Include original-44100.wav')).toBeChecked();
  await expect(review.getByRole('button', { name: ADD_SOUNDS })).toBeEnabled();

  await review.getByRole('button', { name: 'Cancel import', exact: true }).click();
  await expect(review).toBeHidden();
  await expect(guardNotice(page)).toHaveCount(0);
  await expectMultisampleLoaded(page, 0);
  await footerLink(page, 'Support the project').click();
  await expect(page).toHaveURL(/#\/donate$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Support the project', exact: true }),
  ).toBeVisible();
});

test('the workspace guard notice clears when the blocking dialog is dismissed', async ({
  page,
}) => {
  const recorder = await openDrumRecorder(page);
  await expect(guardNotice(page)).toHaveCount(0);

  await changeHash(page, '#/studio/library');
  await expect(page).toHaveURL(/#\/studio\/drum$/);
  await expect(guardNotice(page)).toHaveText(GUARD_NOTICE);
  await expect(recorder).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Library collections' })).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(recorder).toBeHidden();
  await expect(guardNotice(page)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'add to your kit', exact: true })).toBeVisible();

  await openWorkspace(page, 'library');
  await expect(page).toHaveURL(/#\/studio\/library$/);
  await expect(guardNotice(page)).toHaveCount(0);
});

test('a blanked drum Focus playback end restores the last valid trim on blur and a real edit stays undoable', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Focused sample editor' });
  await expect(editor.getByRole('button', { name: 'Listen', exact: true })).toBeVisible();
  const start = drumSound(page).getByLabel('Playback start (seconds)', { exact: true }),
    end = drumSound(page).getByLabel('Playback end (seconds)', { exact: true });
  const originalStart = await start.inputValue(),
    originalEnd = await end.inputValue();
  expect(Number(originalEnd)).toBeGreaterThan(Number(originalStart));

  await end.fill('');
  await expect(end).toHaveValue('');
  await end.blur();
  await expect(end).toHaveValue(originalEnd);
  await expect(start).toHaveValue(originalStart);
  expect(Number(await end.inputValue())).toBeGreaterThan(0);

  const changed = String(Number(originalEnd) / 2);
  await end.fill(changed);
  await end.blur();
  await expect(end).toHaveValue(changed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(end).toHaveValue(originalEnd);
  await expect(start).toHaveValue(originalStart);
});
