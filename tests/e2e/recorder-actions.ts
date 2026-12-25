import { expect, type Locator, type Page } from '@playwright/test';

/** The window is loaded when it is opened first, which takes some seconds on a loaded machine. */
const OPENING = { timeout: 20_000 };
/** The recorder, under the name that it has for what is recorded with it. */
export const recorder = (page: Page, what: 'a whole kit' | 'an instrument' | 'one sound') =>
  page.getByRole('dialog', { name: `Record ${what}`, exact: true });

export async function openInstrumentRecorder(page: Page) {
  await page.getByRole('button', { name: 'Record', exact: true }).first().click();
  const dialog = recorder(page, 'an instrument');
  await expect(dialog).toBeVisible(OPENING);
  return dialog;
}
/** From the list of the ways to add sounds to a kit. */
export async function openDrumRecorder(page: Page, what: 'a whole kit' | 'one sound') {
  await page
    .getByRole('navigation', { name: 'Drum workflow', exact: true })
    .getByRole('button', { name: /Add sounds$/ })
    .click();
  await page.getByRole('button', { name: `Record ${what} record →`, exact: true }).click();
  const dialog = recorder(page, what);
  await expect(dialog).toBeVisible(OPENING);
  return dialog;
}
/** Everything that a first good result does not need is behind this one closed line. */
export async function openAdvanced(dialog: Locator) {
  const advanced = dialog.locator('details[data-advanced]');
  await expect(advanced).toHaveCount(1);
  if (!(await advanced.evaluate((node) => (node as HTMLDetailsElement).open)))
    await advanced.locator('summary').click();
  await expect(advanced).toHaveJSProperty('open', true);
  return advanced;
}
/** Asks for the sound and for MIDI, and chooses where the notes go to. */
export async function connect(dialog: Locator, output: string) {
  // MIDI stays on when the recorder is opened again, and the sound may be known already.
  const button = dialog
    .locator('[data-connection]')
    .getByRole('button', { name: 'Connect', exact: true });
  if (await button.isVisible()) await button.click();
  await dialog.getByLabel('Notes go to (MIDI)').selectOption(output);
}
/** Start before a test note was heard, and after it. */
export const startButton = (dialog: Locator) =>
  dialog.getByRole('button', { name: /Start recording$/ });
/** Plays the test note and listens to it, which opens Start. */
export async function hearTestNote(dialog: Locator, timeout = 30_000) {
  await expect(startButton(dialog)).toBeDisabled();
  await dialog.getByRole('button', { name: 'Play a test note' }).click();
  await listenToTestNote(dialog, timeout);
}
export async function listenToTestNote(dialog: Locator, timeout = 30_000) {
  const section = dialog.getByRole('region', { name: '2. Check' });
  await section.getByRole('button', { name: 'Listen to it' }).click({ timeout });
  await expect(section).toContainText('You have heard it.', { timeout });
  await expect(startButton(dialog)).toBeEnabled({ timeout });
  await expect(startButton(dialog)).toHaveText('This is the right sound. Start recording');
}
/** Recordings that wait to be added. */
export const recordings = (dialog: Locator) => dialog.locator('[data-take-row]');
/** The keys of the recordings, also of those whose fields are not shown. */
export const keysOf = (dialog: Locator) =>
  dialog
    .locator('input[aria-label^="Note number of"]')
    .evaluateAll((nodes) => nodes.map((node) => Number((node as HTMLInputElement).value)));
/** Shows the name, the section and the key of a recording. */
export const change = (dialog: Locator, index = 0) =>
  dialog
    .getByRole('button', { name: /^Change / })
    .nth(index)
    .click();
/** The main button at the end of the window, which tells how many sounds it adds. */
export const addButton = (dialog: Locator) =>
  dialog.getByRole('button', { name: /^Add (\d+ )?sounds?$/ });
