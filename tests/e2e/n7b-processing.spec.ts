import { test, expect } from './control-audit-test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport } from './import-helpers';
import {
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
  test(`${instrument}: keyboard Processing apply and Undo, then measured global fit Apply and Undo`, async ({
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

    await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
    const preflight = page.getByRole('dialog', { name: 'Export OP-XY preset', exact: true });
    await preflight.getByRole('button', { name: 'Find fit plan', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(preflight.getByRole('status', { name: 'Fit plan' })).toContainText('44.1 kHz');
    await expect(preflight.getByRole('status', { name: 'Fit plan' })).toContainText(
      '8,388,608 bytes',
    );
    await preflight.getByRole('button', { name: 'Apply fit plan', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(preflight.getByText(/Fit plan applied/)).toBeVisible();
    await preflight.getByRole('button', { name: 'Close', exact: true }).click();
    if (instrument === 'drum')
      await expect(page.locator('.drum-design')).toHaveAttribute('data-phase', 'prepare');
    await openAdvanced(page, /Audio output and processing/);
    await expect(page.locator('#sample-rate')).toHaveValue('44100');
    await page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    await expect(page.locator('#sample-rate')).toHaveValue('0');
  });
}
