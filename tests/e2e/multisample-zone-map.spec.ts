import { expect, test } from '@playwright/test';
import { gotoWorkspace } from './workspace-actions';
import { applyAudioImport, assignImportKey } from './import-helpers';

function tone(name: string) {
  const frames = 4800;
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(48000, 24);
  buffer.writeUInt32LE(96000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++)
    buffer.writeInt16LE(Math.round(10000 * Math.sin(frame / 20)), 44 + frame * 2);
  return { name, buffer, mimeType: 'audio/wav' };
}

test('loaded multisample shows export key ranges below the keyboard', async ({ page }) => {
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('low.wav'), tone('high.wav')]);
  await assignImportKey(page, 'low.wav', 60);
  await assignImportKey(page, 'high.wav', 72);
  await applyAudioImport(page);
  const region = page.getByRole('region', { name: 'Export key ranges', exact: true });
  await expect(region).toBeVisible();
  const rows = region.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('low.wav');
  await expect(rows.nth(0)).toContainText('C-2 (MIDI 0) – C3 (MIDI 60)');
  await expect(rows.nth(1)).toContainText('high.wav');
  await expect(rows.nth(1)).toContainText('C#3 (MIDI 61) – G8 (MIDI 127)');
});
