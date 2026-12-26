import { expect, test, type Page } from './control-audit-test';
import { ADD_SOUNDS, applyAudioImport, assignImportKey } from './import-helpers';
import { readCurrentSession } from './indexeddb-helpers';
import {
  gotoWorkspace,
  multisampleAssignmentPicker,
  openWorkspace,
  instrumentSource,
  openRecordingSettings,
} from './workspace-actions';

function tone(name: string, period: number) {
  const frames = 22_050,
    bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(44100 * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++)
    bytes.writeInt16LE(Math.round(9000 * Math.sin(frame / period)), 44 + frame * 2);
  return { name, mimeType: 'audio/wav', buffer: bytes };
}
const zonePicker = (page: Page) => page.getByRole('combobox', { name: 'Selected recording' });
const zoneList = async (page: Page) =>
  (await zonePicker(page).getByRole('option').allTextContents()).map((text) =>
    text.replace(/\s+/g, ' ').trim(),
  );
const editorHeading = (page: Page) => page.getByRole('heading', { name: 'Edit your recordings' });
async function selectZone(page: Page, name: string) {
  const index = (await zoneList(page)).findIndex((text) => text.includes(name));
  await zonePicker(page).selectOption(String(index));
}

test('a file replaces the excluded zone that was chosen, on a key it shares, on a phone-sized screen', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('kept.wav', 19), tone('old.wav', 23)]);
  await assignImportKey(page, 'kept.wav', 60);
  await assignImportKey(page, 'old.wav', 72);
  await applyAudioImport(page);
  await selectZone(page, 'old.wav');
  await openRecordingSettings(page);
  await page.getByRole('checkbox', { name: 'Include this recording in the preset' }).uncheck();
  await (await multisampleAssignmentPicker(page)).selectOption('60');
  await expect
    .poll(async () => (await zoneList(page)).sort())
    .toEqual(['Not in the preset · old.wav · C3', 'kept.wav · C3']);
  const before = await zoneList(page);

  await selectZone(page, 'old.wav');
  const replace = page.getByRole('button', { name: 'Replace', exact: true });
  const chooser = page.waitForEvent('filechooser');
  // By keyboard, which leaves the focus on the button. Safari gives it none for a click.
  await replace.press('Enter');
  await (await chooser).setFiles(tone('new.wav', 31));
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(
    dialog.getByText(
      'This replaces “old.wav” at C3. It stays excluded from device export. Other recordings on the same key are not changed.',
    ),
  ).toBeVisible();
  const destination = dialog.getByRole('combobox', { name: 'Destination for new.wav' });
  await destination.scrollIntoViewIfNeeded();
  const area = (await destination.boundingBox())!;
  expect(area.height).toBeGreaterThanOrEqual(44);
  expect(area.x).toBeGreaterThanOrEqual(0);
  expect(area.x + area.width).toBeLessThanOrEqual(390);
  await dialog.screenshot({ path: testInfo.outputPath('replace-excluded-zone.png') });
  await dialog.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect(dialog).toBeHidden();
  await expect(editorHeading(page)).toBeFocused();
  const after = before.map((text) => text.replace('old.wav', 'new.wav'));
  await expect.poll(() => zoneList(page)).toEqual(after);
  expect(after.find((text) => text.includes('new.wav'))).toMatch(/^Not in the preset · /);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(() => zoneList(page)).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect.poll(() => zoneList(page)).toEqual(after);

  await expect
    .poll(async () => JSON.stringify((await readCurrentSession(page)) ?? {}))
    .toContain('new.wav');
  await page.reload();
  const recovery = page.getByRole('dialog', { name: 'Restore saved work?', exact: true });
  await recovery.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await expect(recovery).toBeHidden();
  await openWorkspace(page, 'multisample');
  await expect.poll(() => zoneList(page)).toEqual(after);

  // The same route works again on the zone as it came back from the saved session.
  await selectZone(page, 'new.wav');
  const again = page.waitForEvent('filechooser');
  await replace.click();
  await (await again).setFiles(tone('newer.wav', 37));
  await expect(dialog.getByText(/^This replaces “new\.wav” at C3/)).toBeVisible();
  await dialog.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect
    .poll(() => zoneList(page))
    .toEqual(after.map((text) => text.replace('new.wav', 'newer.wav')));
});

for (const [end, heading] of [
  [ADD_SOUNDS, 'editor'],
  ['Cancel import', 'page'],
] as const)
  test(`keyboard focus moves to the ${heading} heading after “${end}” on the page with the sources`, async ({
    page,
  }) => {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
    const start = instrumentSource(page, 'Audio files');
    // Opening the page moves the focus to its heading, a frame later.
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await start.focus();
    const chooser = page.waitForEvent('filechooser');
    await page.keyboard.press('Enter');
    await (await chooser).setFiles(tone('first.wav', 19));
    const dialog = page.getByRole('dialog', { name: 'Import audio' });
    await assignImportKey(page, 'first.wav', 60);
    await dialog.getByRole('button', { name: end }).press('Enter');
    await expect(dialog).toBeHidden();
    await expect(
      heading === 'editor' ? editorHeading(page) : page.getByRole('heading', { level: 1 }),
    ).toBeFocused();
  });

test('keyboard focus moves to the editor heading after a replacement on the page with the sources', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(tone('old.wav', 19));
  await assignImportKey(page, 'old.wav', 60);
  await applyAudioImport(page);
  await expect.poll(() => zoneList(page)).toEqual(['old.wav · C3']);
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview', exact: true })
    .click();
  // The tile opens an instrument with recordings; its sources keep an address of their own.
  await page.evaluate(() => {
    window.location.hash = '#/studio/source';
  });
  const start = instrumentSource(page, 'Audio files');
  // Opening the page moves the focus to its heading, a frame later.
  await expect(
    page.getByRole('heading', { name: 'Where will your sound come from?' }),
  ).toBeFocused();
  await start.focus();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(tone('new.wav', 31));
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await assignImportKey(page, 'new.wav', 60);
  await dialog.getByRole('combobox', { name: 'Assignment for new.wav' }).selectOption('replace');
  await dialog.getByRole('button', { name: ADD_SOUNDS }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(editorHeading(page)).toBeFocused();
  await expect.poll(() => zoneList(page)).toEqual(['new.wav · C3']);
});
