import { test, expect, type Page } from './control-audit-test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport, lookAtFiles } from './import-helpers';
import {
  downloadAdvanced,
  drumAdvanced,
  chooseDrumPadFile,
  downloadDevicePreset,
  gotoWorkspace,
  openAdvanced,
} from './workspace-actions';

function sourceWav() {
  const frames = 4410,
    bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(44100, 24);
  bytes.writeUInt32LE(88200, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  for (let frame = 441; frame < 3969; frame++)
    bytes.writeInt16LE(Math.round(5000 + 3000 * Math.sin(frame / 19)), 44 + frame * 2);
  return { name: 'cleanup-C4.wav', mimeType: 'audio/wav', buffer: bytes };
}

for (const instrument of ['drum', 'multisample'] as const) {
  test(`${instrument}: keyboard Processing apply and Undo, then Original already fits without Apply`, async ({
    page,
  }) => {
    await gotoWorkspace(page, instrument);
    if (instrument === 'drum') {
      const chooser = await chooseDrumPadFile(page, 'KD1 drum key A');
      await chooser.setFiles(sourceWav());
    } else {
      await page.getByLabel('choose multisample audio files').setInputFiles(sourceWav());
      await applyAudioImport(page);
    }
    await expect(page.getByText('cleanup-C4.wav', { exact: true }).first()).toBeVisible();
    await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('N7b smoke');
    const output = await openAdvanced(page, /Audio output and processing/);
    await output.locator('#sample-rate').selectOption('0');
    const originalDownload = await downloadDevicePreset(page);
    const originalPath = await originalDownload.path();
    if (!originalPath) throw new Error('Missing original export');
    const originalZip = await JSZip.loadAsync(await readFile(originalPath));
    const originalAudio = await Object.values(originalZip.files)
      .find((entry) => entry.name.endsWith('.wav'))!
      .async('uint8array');

    await openAdvanced(page, /Audio output and processing/);
    const trigger = page.getByRole('button', { name: 'Processing', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const processing = page.getByRole('dialog', { name: 'Processing', exact: true });
    await expect(processing.getByRole('checkbox', { name: '1. cleanup-C4.wav' })).toBeChecked();
    await processing.getByRole('spinbutton', { name: 'Pre-roll (ms)', exact: true }).fill('0');
    await processing.getByRole('spinbutton', { name: 'Fade in (ms)', exact: true }).fill('2');
    const dc = processing.getByRole('checkbox', { name: 'Remove DC offset', exact: true });
    await dc.focus();
    await page.keyboard.press('Space');
    await expect(dc).toBeChecked();
    await processing.screenshot({ path: test.info().outputPath('processing.png') });
    await processing.getByRole('button', { name: 'Apply cleanup', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(processing).toBeHidden();
    await expect(trigger).toBeFocused();
    const processedDownload = await downloadDevicePreset(page);
    const processedPath = await processedDownload.path();
    if (!processedPath) throw new Error('Missing processed export');
    const processedZip = await JSZip.loadAsync(await readFile(processedPath));
    const processedAudio = await Object.values(processedZip.files)
      .find((entry) => entry.name.endsWith('.wav'))!
      .async('uint8array');
    expect(processedAudio.byteLength).toBeLessThan(originalAudio.byteLength);
    await page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    const restoredDownload = await downloadDevicePreset(page);
    const restoredPath = await restoredDownload.path();
    if (!restoredPath) throw new Error('Missing Undo export');
    const restoredZip = await JSZip.loadAsync(await readFile(restoredPath));
    expect(
      await Object.values(restoredZip.files)
        .find((entry) => entry.name.endsWith('.wav'))!
        .async('uint8array'),
    ).toEqual(originalAudio);

    await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
    const preflight = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true });
    await downloadAdvanced(preflight).click();
    await preflight.getByRole('button', { name: 'Find fit plan', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(preflight.getByRole('status', { name: 'Fit plan' })).toContainText(
      'Already fits.',
    );
    await expect(preflight.getByRole('status', { name: 'Fit plan' })).toContainText(
      'original sample rate (unchanged)',
    );
    await expect(preflight.getByRole('status', { name: 'Fit plan' })).toContainText(
      '8,388,608 bytes',
    );
    await expect(
      preflight.getByRole('button', { name: 'Apply fit plan', exact: true }),
    ).toHaveCount(0);
    await preflight.getByRole('button', { name: 'Close', exact: true }).click();
    if (instrument === 'drum')
      await expect(page.getByRole('region', { name: /Drum pad instrument/ })).toBeVisible();
    await openAdvanced(page, /Audio output and processing/);
    await expect(page.locator('#sample-rate')).toHaveValue('0');
  });
}

async function downloadedAudio(page: Page, preflight: ReturnType<Page['getByRole']>) {
  const event = page.waitForEvent('download');
  await preflight.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const download = await event;
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  if (!path) throw new Error('Missing downloaded preset');
  const zip = await JSZip.loadAsync(await readFile(path));
  const audio = Object.values(zip.files).filter((entry) => /\.(wav|aif|aiff)$/i.test(entry.name));
  const sizes = await Promise.all(
    audio.map(async (entry) => (await entry.async('uint8array')).byteLength),
  );
  return { bytes: sizes.reduce((sum, size) => sum + size, 0), files: audio.length };
}
function measuredBytes(text: string) {
  const match = text.match(/([\d,]+) \/ ([\d,]+) bytes/);
  if (!match) throw new Error(`No measured byte count in ${text}`);
  expect(Number(match[2].replaceAll(',', ''))).toBe(8_388_608);
  return Number(match[1].replaceAll(',', ''));
}
function longStereoWav() {
  const frames = 2_200_000,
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
  for (let frame = 0; frame < frames; frame++) {
    bytes.writeInt16LE(Math.round(12000 * Math.sin(frame / 19)), 44 + frame * 4);
    bytes.writeInt16LE(Math.round(9000 * Math.cos(frame / 23)), 46 + frame * 4);
  }
  return { name: 'over-budget-C4.wav', mimeType: 'audio/wav', buffer: bytes };
}

test('F2: an over-budget multisample fit matches the real downloaded audio byte count', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const source = longStereoWav();
  expect(source.buffer.byteLength).toBeGreaterThan(8_388_608);
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(source);
  await applyAudioImport(page);
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Measured real reduction');
  await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true });
  // Over the limit it is in view, without Advanced.
  await expect(dialog.getByText('Too large for the OP-XY.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Find fit plan', exact: true }).click();
  const status = dialog.getByRole('status', { name: 'Fit plan' });
  await expect(status).toContainText('22.05 kHz', { timeout: 60_000 });
  const measured = measuredBytes((await status.textContent())!);
  // The file brings no loop, so the WAV has no loop entry (24 bytes) either.
  expect(measured).toBe(4_400_088);
  expect(measured).toBeLessThanOrEqual(8_388_608);
  await dialog.getByRole('button', { name: 'Apply fit plan', exact: true }).click();
  await expect(dialog.getByText(/Fit plan applied/)).toBeVisible();
  // The result stays where it is, although the preset is small enough now.
  await expect(dialog.getByText('Too large for the OP-XY.')).toBeHidden();
  const actual = await downloadedAudio(page, dialog);
  expect(actual.files).toBe(1);
  expect(actual.bytes).toBe(measured);
  expect(actual.bytes).toBeLessThanOrEqual(8_388_608);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await openAdvanced(page, /Audio output and processing/);
  await expect(page.locator('#sample-rate')).toHaveValue('22050');
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(page.locator('#sample-rate')).toHaveValue('44100');
});

test('F2: a drum download with unassigned audio included matches the displayed measurement', async ({
  page,
}) => {
  await lookAtFiles(page);
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  const first = { ...sourceWav(), name: 'mapped.wav' },
    second = { ...sourceWav(), name: 'spare.wav' };
  await page.getByLabel('choose drum audio files').setInputFiles([first, second]);
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
  await review.getByLabel('Destination for mapped.wav', { exact: true }).selectOption('pad:0');
  await review.getByLabel('Destination for spare.wav', { exact: true }).selectOption('unassigned');
  await applyAudioImport(page);
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Measured unassigned audio');
  await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true });
  await downloadAdvanced(dialog).click();
  await dialog.getByRole('checkbox', { name: 'Include 1 sound without a pad' }).check();
  await dialog.getByRole('button', { name: 'Find fit plan', exact: true }).click();
  const status = dialog.getByRole('status', { name: 'Fit plan' });
  await expect(status).toContainText('Already fits.');
  const measured = measuredBytes((await status.textContent())!);
  const actual = await downloadedAudio(page, dialog);
  expect(actual.files).toBe(2);
  expect(actual.bytes).toBe(measured);
  expect(actual.bytes).toBeLessThanOrEqual(8_388_608);
});
