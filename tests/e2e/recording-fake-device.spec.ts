import { expect, test } from './control-audit-test';
import { applyAudioImport, assignImportKey } from './import-helpers';
import { expectDrumLoaded, gotoWorkspace, multisampleAssignmentPicker } from './workspace-actions';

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
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Enable input' }).click();
  await expect(dialog.locator('[data-capture-state="monitoring"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await expect
    .poll(
      async () =>
        Number(
          (await dialog.locator('[data-studio-recording-status]').textContent())?.match(
            /([\d.]+) s of up to/,
          )?.[1] ?? 0,
        ),
      { timeout: 8_000 },
    )
    .toBeGreaterThan(0.05);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(dialog.locator('input[aria-label^="Name for take"]')).toHaveCount(1);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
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

test('a recorded take replaces the excluded zone it was started for, on a key it shares', async ({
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
  const picker = page.getByRole('combobox', { name: 'Selected multisample zone' });
  const zones = async () =>
    (await picker.getByRole('option').allTextContents()).map((text) =>
      text.replace(/\s+/g, ' ').trim(),
    );
  const select = async (name: string) =>
    picker.selectOption(String((await zones()).findIndex((text) => text.includes(name))));
  await select('old.wav');
  await page.getByRole('checkbox', { name: 'Include this zone in device export' }).uncheck();
  await (await multisampleAssignmentPicker(page)).selectOption('60');
  await expect
    .poll(async () => (await zones()).sort())
    .toEqual(['Excluded · old.wav · assigned to C3', 'kept.wav · assigned to C3']);
  const before = await zones();
  await select('old.wav');

  const record = page.getByRole('button', { name: 'Record at assigned key', exact: true });
  await record.click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await dialog.getByRole('button', { name: 'Enable input' }).click();
  await expect(dialog.locator('[data-capture-state="monitoring"]')).toBeVisible();
  await dialog.getByRole('button', { name: 'Start recording' }).click();
  await page.waitForTimeout(600);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(dialog.locator('input[aria-label^="Name for take"]')).toHaveCount(1);
  await expect(
    dialog.getByText(
      'Replace puts “Take 1” in place of “old.wav” at C3. That zone stays excluded from device export. Other recordings on the same key are not changed.',
    ),
  ).toBeVisible();
  await dialog.getByRole('radio', { name: 'Replace', exact: true }).check();
  await dialog.screenshot({ path: testInfo.outputPath('record-excluded-zone.png') });
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect
    .poll(async () => (await zones()).map((text) => text.replace(/Take 1\S*/, 'old.wav')))
    .toEqual(before);
  expect((await zones()).join()).toContain('Excluded · Take 1');
  await expect(dialog.getByRole('group', { name: /already has a sound/ })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(record).toBeFocused();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect.poll(zones).toEqual(before);
});

test('a take that is still being recorded is not added with the reviewed one', async ({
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
  await page.getByRole('checkbox', { name: 'Include this zone in device export' }).uncheck();
  await page.getByRole('button', { name: 'Record at assigned key', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  const start = dialog.getByRole('button', { name: 'Start recording' });
  await start.click();
  await expect(dialog.locator('[data-capture-state="recording"]')).toBeVisible();
  await page.waitForTimeout(500);
  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  const names = dialog.locator('input[aria-label^="Name for take"]');
  await expect(names).toHaveCount(1);
  await dialog.getByRole('radio', { name: 'Replace', exact: true }).check();
  await start.click();
  await expect(dialog.locator('[data-capture-state="recording"]')).toBeVisible();
  await page.waitForTimeout(500);
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(
    dialog.getByText(
      '“Take 2” was still being recorded when you chose Add selected takes. It was not added and stays in review.',
    ),
  ).toBeVisible();
  await expect(names).toHaveCount(1);
  await expect(names).toHaveValue('Take 2');
  await expect(dialog.getByRole('checkbox', { name: /^Select take/ })).not.toBeChecked();
  await expect(
    page.getByRole('combobox', { name: 'Selected multisample zone' }).getByRole('option'),
  ).toHaveText([/Excluded.*Take 1.*assigned to C3/]);
});
