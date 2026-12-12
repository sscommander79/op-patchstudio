import { test, expect } from './control-audit-test';
import { gotoWorkspace } from './workspace-actions';
import { applyAudioImport, assignImportKey } from './import-helpers';
function wav(name: string, value: number) {
  const b = Buffer.alloc(2044);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24);
  b.writeUInt32LE(88200, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(2000, 40);
  for (let i = 0; i < 1000; i++) b.writeInt16LE(value, 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer: b };
}
test('dropping onto an occupied mobile multisample row requires review and Cancel preserves it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles(wav('original-C4.wav', 1000));
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByPlaceholder('C4 or 60')).toHaveValue('C4');
  await expect(page.getByText('midi 72', { exact: true })).toBeVisible();
  const row = page
    .getByPlaceholder('C4 or 60')
    .locator('xpath=ancestor::div[@data-audio-import][1]');
  const file = wav('replacement.wav', 2000);
  const transfer = await page.evaluateHandle(
    (bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], 'replacement.wav', { type: 'audio/wav' }));
      return data;
    },
    [...file.buffer],
  );
  await row.dispatchEvent('dragover', { dataTransfer: transfer });
  await row.dispatchEvent('drop', { dataTransfer: transfer });
  await transfer.dispose();
  const review = page.getByRole('dialog', { name: 'Import audio' });
  await assignImportKey(page, 'replacement.wav', 72);
  await expect(review.getByLabel('Assignment for replacement.wav')).toHaveValue('unassigned');
  await review.getByRole('button', { name: 'Cancel import', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Multisample instrument, 1 of 24 loaded' }),
  ).toBeVisible();
  await expect(page.getByText('original-C4.wav', { exact: true }).first()).toBeVisible();
});
