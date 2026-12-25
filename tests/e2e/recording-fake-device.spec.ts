import { expect, test } from './control-audit-test';
import { applyAudioImport, assignImportKey } from './import-helpers';
import { addButton, recorder, recordings } from './recorder-actions';
import {
  expectDrumLoaded,
  gotoWorkspace,
  multisampleAssignmentPicker,
  openRecordingSettings,
} from './workspace-actions';

test('Chromium real getUserMedia reads only the explicit deterministic fake audio device', async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    !process.env.PLAYWRIGHT_FAKE_AUDIO_FILE,
    'Set PLAYWRIGHT_FAKE_AUDIO_FILE to an explicit generated fixture path',
  );
  if (!baseURL) throw new Error('The fake-device gate requires its configured local origin');
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await gotoWorkspace(page, 'drum');
  const probe = await page.evaluate(async () => {
    const devices = await navigator.mediaDevices.enumerateDevices();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const settings = stream.getAudioTracks()[0]?.getSettings();
      stream.getTracks().forEach((track) => track.stop());
      return {
        devices: devices.map(({ kind, label, deviceId }) => ({ kind, label, deviceId })),
        settings,
      };
    } catch (reason) {
      const error = reason as DOMException;
      return {
        devices: devices.map(({ kind, label, deviceId }) => ({ kind, label, deviceId })),
        error: { name: error.name, message: error.message },
      };
    }
  });
  expect(probe).not.toHaveProperty('error');
  expect(
    probe.devices.some(
      (device) => device.kind === 'audioinput' && /^Fake .*Audio Input/.test(device.label),
    ),
  ).toBe(true);
  expect(probe).toHaveProperty('settings.sampleRate', 48_000);
  expect(probe).toHaveProperty('settings.channelCount', 1);
  await page
    .getByRole('navigation', { name: 'Workspace', exact: true })
    .getByRole('button', { name: 'Overview', exact: true })
    .click();
  await page.getByRole('button', { name: 'Record a sound', exact: true }).click();
  const dialog = recorder(page, 'one sound');
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.locator('[data-one-sound]').getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.locator('[data-capture-state="monitoring"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await expect
    .poll(
      async () =>
        Number(
          (await dialog.locator('[data-one-sound]').textContent())?.match(
            /([\d.]+) s of up to/,
          )?.[1] ?? 0,
        ),
      { timeout: 8_000 },
    )
    .toBeGreaterThan(0.05);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(recordings(dialog)).toHaveCount(1);
  // It is asked about before it is lost.
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await dialog.getByRole('button', { name: 'Stop and discard' }).click();
  await expect(dialog).toBeHidden();
  await expectDrumLoaded(page, 0);
});

/** A short tone, only so that there are recordings in the project to begin with. */
function tone(name: string) {
  const frames = 4800,
    bytes = Buffer.alloc(44 + frames * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(48_000, 24);
  bytes.writeUInt32LE(96_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(frames * 2, 40);
  for (let frame = 0; frame < frames; frame++)
    bytes.writeInt16LE(Math.round(9000 * Math.sin(frame / 20)), 44 + frame * 2);
  return { name, mimeType: 'audio/wav', buffer: bytes };
}

test('a recording replaces the excluded zone it was started for, on a key it shares', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.skip(
    !process.env.PLAYWRIGHT_FAKE_AUDIO_FILE,
    'Set PLAYWRIGHT_FAKE_AUDIO_FILE to an explicit generated fixture path',
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('kept.wav'), tone('old.wav')]);
  await assignImportKey(page, 'kept.wav', 60);
  await assignImportKey(page, 'old.wav', 72);
  await applyAudioImport(page);
  const picker = page.getByRole('combobox', { name: 'Selected recording' });
  const zones = async () =>
    (await picker.getByRole('option').allTextContents()).map((text) =>
      text.replace(/\s+/g, ' ').trim(),
    );
  const select = async (name: string) =>
    picker.selectOption(String((await zones()).findIndex((text) => text.includes(name))));
  await select('old.wav');
  await openRecordingSettings(page);
  await page.getByRole('checkbox', { name: 'Include this recording in the preset' }).uncheck();
  await (await multisampleAssignmentPicker(page)).selectOption('60');
  await expect
    .poll(async () => (await zones()).sort())
    .toEqual(['Not in the preset · old.wav · C3', 'kept.wav · C3']);
  const before = await zones();
  await select('old.wav');

  const record = page.getByRole('button', { name: 'Record at this key', exact: true });
  await record.click();
  const dialog = recorder(page, 'one sound');
  await dialog.locator('[data-one-sound]').getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.locator('[data-capture-state="monitoring"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await page.waitForTimeout(600);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(recordings(dialog)).toHaveCount(1);
  await expect(
    dialog.getByText(
      'Replace puts “C3” in place of “old.wav” at C3. It stays excluded from device export. Other recordings on the same key are not changed.',
    ),
  ).toBeVisible();
  await dialog.getByRole('radio', { name: 'Replace', exact: true }).check();
  await dialog.screenshot({ path: testInfo.outputPath('record-excluded-zone.png') });
  await addButton(dialog).click();
  await expect
    .poll(async () => (await zones()).map((text) => text.replace(/C3\.\S*/, 'old.wav')))
    .toEqual(before);
  expect((await zones()).join()).toContain('Not in the preset · C3');
  // Nothing is left to do, so the window has closed and the reader is at the recordings.
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Edit your recordings' })).toBeFocused();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(zones).toEqual(before);
});

test('a sound that is still being recorded is not added with the others', async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(
    !process.env.PLAYWRIGHT_FAKE_AUDIO_FILE,
    'Set PLAYWRIGHT_FAKE_AUDIO_FILE to an explicit generated fixture path',
  );
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL!).origin });
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(tone('old.wav'));
  await assignImportKey(page, 'old.wav', 60);
  await applyAudioImport(page);
  await openRecordingSettings(page);
  await page.getByRole('checkbox', { name: 'Include this recording in the preset' }).uncheck();
  await page.getByRole('button', { name: 'Record at this key', exact: true }).click();
  const dialog = recorder(page, 'one sound');
  const start = dialog.getByRole('button', { name: 'Start recording' });
  await start.click();
  await expect(dialog.locator('[data-capture-state="recording"]')).toBeVisible();
  await page.waitForTimeout(500);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  const names = dialog.locator('input[aria-label^="Name of"]');
  await expect(names).toHaveCount(1);
  await dialog.getByRole('radio', { name: 'Replace', exact: true }).check();
  await start.click();
  await expect(dialog.locator('[data-capture-state="recording"]')).toBeVisible();
  await page.waitForTimeout(500);
  await addButton(dialog).click();
  await expect(
    dialog.getByText(
      '“Recording 2” was still being recorded when you added the others. It was not added and stays here.',
    ),
  ).toBeVisible();
  await expect(names).toHaveCount(1);
  await expect(names).toHaveValue('Recording 2');
  await expect(dialog.getByRole('checkbox', { name: /^Select / })).not.toBeChecked();
  await expect(
    page.getByRole('combobox', { name: 'Selected recording' }).getByRole('option'),
  ).toHaveText([/Not in the preset.*C3.*C3/]);
});
