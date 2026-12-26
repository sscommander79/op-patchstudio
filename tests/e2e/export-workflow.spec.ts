import { test, expect, type Page } from './control-audit-test';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { applyAudioImport } from './import-helpers';
import { readCurrentSession, setCurrentSessionTimestamp } from './indexeddb-helpers';
import {
  chooseDrumPadFile,
  downloadAdvanced,
  downloadDevicePreset,
  drumAdvanced,
  expectDrumLoaded,
  gotoWorkspace,
  openAdvanced,
  openWorkspace,
  projectAction,
  saveToLibrary,
} from './workspace-actions';

// Hand-built PCM fixtures avoid exercising the application's encoder to
// generate its own expected input. Distinct polarity catches file collisions.
function wavFixture(name: string, polarity = 1) {
  const frames = 4410;
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(44100, 24);
  buffer.writeUInt32LE(88200, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++) buffer.writeInt16LE(polarity * 8192, 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer };
}

async function loadPad(page: Page, label: string, file: ReturnType<typeof wavFixture>) {
  const chooser = await chooseDrumPadFile(page, label);
  await (await chooser).setFiles(file);
  await expect(page.getByRole('region', { name: 'Focused sample editor' })).toContainText(
    file.name,
  );
  await expect(page.getByRole('button', { name: 'Download for OP-XY', exact: true })).toBeVisible();
}

async function downloadPatch(page: Page, rename = true) {
  if (rename)
    await page
      .getByRole('textbox', { name: 'Instrument name', exact: true })
      .fill('Browser integrity');
  const download = await downloadDevicePreset(page);
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  if (!path) throw new Error('Download did not produce a file');
  const zip = await JSZip.loadAsync(await readFile(path));
  const manifest = zip.file('patch.json');
  if (!manifest) throw new Error('Preset has no patch.json');
  const patch = JSON.parse(await manifest.async('string')) as {
    regions: { lokey: number; hikey: number; sample: string; framecount: number }[];
    octave: number;
    engine: Record<string, unknown>;
    envelope: Record<string, unknown>;
    fx: Record<string, unknown>;
  };
  for (const region of patch.regions) {
    const member = zip.file(region.sample);
    expect(member, `Missing audio: ${region.sample}`).not.toBeNull();
    expect((await member!.async('uint8array')).length).toBeGreaterThan(44);
  }
  return { zip, patch };
}

test('a kit with empty pads exports the same pad assignments', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'KD1 drum key A', wavFixture('kick.wav'));
  await loadPad(page, 'CLP drum key R', wavFixture('clap.wav'));
  await expectDrumLoaded(page, 2);
  const { patch } = await downloadPatch(page);
  expect(patch.regions.map((region) => [region.lokey, region.hikey])).toEqual([
    [53, 53],
    [58, 58],
  ]);
});

test('same-name samples remain distinct audio files in the downloaded kit', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'KD1 drum key A', wavFixture('hit.wav', 1));
  await loadPad(page, 'KD2 drum key W', wavFixture('hit.wav', -1));
  await expectDrumLoaded(page, 2);
  const { zip, patch } = await downloadPatch(page);
  expect(new Set(patch.regions.map((region) => region.sample)).size).toBe(2);
  const first = await zip.file(patch.regions[0].sample)!.async('uint8array');
  const second = await zip.file(patch.regions[1].sample)!.async('uint8array');
  expect(first).not.toEqual(second);
});

test('imported multisample settings survive the real upload and export flow', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await openWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(wavFixture('tone-C4.wav'));
  await applyAudioImport(page);
  await expect(page.getByText('tone-C4.wav', { exact: true }).first()).toBeVisible();
  await openAdvanced(page, /Preset and performance settings/);
  const imported = {
    type: 'multisampler',
    octave: 3,
    engine: { transpose: 12, playmode: 'mono', customHardwareField: 42 },
    envelope: { amp: { attack: 123, decay: 456, sustain: 789, release: 1000 } },
  };
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /import patch\.json/ }).click();
  await (
    await chooser
  ).setFiles({
    name: 'patch.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await expect(
    page.getByText('successfully imported multisample preset settings', { exact: true }),
  ).toBeVisible();
  const { patch } = await downloadPatch(page);
  expect.soft(patch.octave).toBe(3);
  expect.soft(patch.engine.transpose).toBe(12);
  expect.soft(patch.engine.playmode).toBe('mono');
  expect.soft(patch.engine.customHardwareField).toBe(42);
  expect.soft(patch.envelope.amp).toEqual(imported.envelope.amp);
});

test('an older saved session can be restored after reload with its pad assignments', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('recover-me.wav'));
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Keep this session');
  await expect
    .poll(async () => (await readCurrentSession(page))?.drumSettings?.presetName)
    .toBe('Keep this session');
  // Simulate returning two days later without a real clock delay. The saved
  // audio and musical state came from the actual file chooser and autosave.
  await setCurrentSessionTimestamp(page, Date.now() - 2 * 24 * 60 * 60 * 1000);
  await page.reload();
  const dialog = page.getByRole('dialog', { name: 'Restore saved work?', exact: true });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await openWorkspace(page, 'drum');
  await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
    'Keep this session',
  );
  const { patch } = await downloadPatch(page);
  expect(patch.regions.map((region) => [region.lokey, region.hikey])).toEqual([[58, 58]]);
});

test('a failed autosave offers a retry that saves the current work', async ({ page }) => {
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.put;
    // Keep the injected outage active through subsequent edits. A one-shot
    // failure let autosave recover before Playwright could click Retry save.
    let storageAvailable = false;
    document.addEventListener(
      'click',
      (event) => {
        if ((event.target as Element).closest('button')?.textContent?.trim() === 'Retry save')
          storageAvailable = true;
      },
      { capture: true },
    );
    IDBObjectStore.prototype.put = function (...args) {
      const value = args[0] as { drumSamples?: unknown[] };
      if (this.name === 'sessions' && value.drumSamples?.length && !storageAvailable) {
        throw new DOMException('Simulated storage failure', 'QuotaExceededError');
      }
      return original.apply(this, args);
    };
  });
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('retry-me.wav'));
  await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Retry this save');
  const retry = page.getByRole('button', { name: /retry.*save|save.*retry/i });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect
    .poll(async () => (await readCurrentSession(page))?.drumSettings?.presetName)
    .toBe('Retry this save');
  await expect(retry).not.toBeVisible();
});

test('library reload restores saved multisample settings and keeps the drum kit', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('keep-drum.wav'));
  await openWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles(wavFixture('library-C4.wav'));
  await applyAudioImport(page);
  await expect(page.getByText('library-C4.wav', { exact: true }).first()).toBeVisible();
  await openAdvanced(page, /Preset and performance settings/);
  const original = {
    type: 'multisampler',
    name: 'Library complete',
    octave: 2,
    engine: { transpose: 12, playmode: 'legato', volume: 12345 },
    envelope: { amp: { attack: 123, decay: 456, sustain: 789, release: 1000 } },
    fx: { active: true, vendorSetting: 72 },
  };
  const importSettings = async (preset: Record<string, unknown>) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: /import patch\.json/ }).click();
    await (
      await chooser
    ).setFiles({
      name: 'patch.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(preset)),
    });
    await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
      String(preset.name),
    );
  };
  await importSettings(original);
  await saveToLibrary(page);
  await expect(
    page.getByText('Saved playable instrument “Library complete” to the library in this browser.', {
      exact: true,
    }),
  ).toBeVisible();
  await importSettings({
    type: 'multisampler',
    name: 'Temporary setting',
    octave: -1,
    engine: { transpose: -12, playmode: 'poly', volume: 32767 },
    fx: { active: false },
  });
  await openWorkspace(page, 'library');
  await page.getByRole('button', { name: 'Load Library complete', exact: true }).click();
  await page.getByRole('button', { name: 'ok', exact: true }).click();
  await expect(page.locator('.studio-shell-location strong')).toHaveText('Multisample editor');
  await expect(page).toHaveURL(/#\/studio\/multisample$/);
  await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
    'Library complete',
  );
  const { patch } = await downloadPatch(page);
  expect.soft(patch.octave).toBe(2);
  expect.soft(patch.engine.transpose).toBe(12);
  expect.soft(patch.engine.playmode).toBe('legato');
  expect.soft(patch.engine.volume).toBe(12345);
  expect.soft(patch.envelope.amp).toEqual(original.envelope.amp);
  expect.soft(patch.fx.vendorSetting).toBe(72);
  await openWorkspace(page, 'drum');
  const drum = await downloadPatch(page);
  expect(drum.patch.regions.map((region) => region.lokey)).toEqual([58]);
});

test('portable project restores sparse audio and its import can be undone', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('project-clap.wav'));
  await expectDrumLoaded(page, 1);
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Portable project');
  const backupEvent = page.waitForEvent('download');
  await projectAction(page, 'Back up project');
  const backup = await backupEvent;
  expect(backup.suggestedFilename()).toMatch(/\.opstudio$/);
  const backupPath = await backup.path();
  if (!backupPath) throw new Error('Project backup did not produce a file');
  await loadPad(page, 'KD1 drum key A', wavFixture('added-kick.wav'));
  await expectDrumLoaded(page, 2);
  const chooserEvent = page.waitForEvent('filechooser');
  await projectAction(page, 'Open project');
  await (
    await chooserEvent
  ).setFiles({
    name: backup.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: await readFile(backupPath),
  });
  await expectDrumLoaded(page, 1);
  let exported = await downloadPatch(page, false);
  expect(exported.patch.regions.map((region) => region.lokey)).toEqual([58]);
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expectDrumLoaded(page, 2);
  exported = await downloadPatch(page, false);
  expect(exported.patch.regions.map((region) => region.lokey)).toEqual([53, 58]);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expectDrumLoaded(page, 1);
  exported = await downloadPatch(page, false);
  expect(exported.patch.regions.map((region) => region.lokey)).toEqual([58]);
});

test('settings-only work is offered for recovery after reload', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Settings before samples');
  await expect
    .poll(async () => (await readCurrentSession(page))?.drumSettings?.presetName)
    .toBe('Settings before samples');
  await page.reload();
  const dialog = page.getByRole('dialog', { name: 'Restore saved work?', exact: true });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await openWorkspace(page, 'drum');
  await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
    'Settings before samples',
  );
});

test('keyboard undo and redo restore whole audio loads without changing pad banks', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('undo-clap.wav'));
  await loadPad(page, 'KD1 drum key A', wavFixture('undo-kick.wav'));
  await expectDrumLoaded(page, 2);
  await page.keyboard.press('Control+z');
  await expectDrumLoaded(page, 1);
  const desktopClap = page.getByRole('button', { name: 'CLP drum key R', exact: true });
  if (await desktopClap.count()) {
    await expect(desktopClap).toBeVisible();
  } else {
    await expect(
      page.getByRole('button', { name: 'Lower pads 1–12', exact: true }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      page.getByRole('button', { name: 'Pad 6, CLP, undo-clap.wav', exact: true }),
    ).toBeVisible();
  }
  await page.keyboard.press('Control+Shift+z');
  await expectDrumLoaded(page, 2);
  const { patch } = await downloadPatch(page);
  expect(patch.regions.map((region) => region.lokey)).toEqual([53, 58]);
});

test('preset import undoes atomically and confirmation keeps project shortcuts blocked', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await openAdvanced(page, /Preset and performance settings/);
  const imported = {
    type: 'drum',
    engine: {
      playmode: 'legato',
      transpose: 9,
      'velocity.sensitivity': 16384,
      volume: 24576,
      width: 8192,
    },
  };
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /import patch\.json/ }).click();
  await (
    await chooser
  ).setFiles({
    name: 'patch.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(imported)),
  });
  await expect(
    page.getByText('successfully imported drum preset settings', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('transpose: 9', { exact: true })).toBeVisible();
  await expect(page.getByText('velocity: 50%', { exact: true })).toBeVisible();
  await expect(page.getByText('volume: 75%', { exact: true })).toBeVisible();
  await expect(page.getByText('width: 25%', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: /reset settings$/ }).click();
  const dialog = page.getByRole('dialog', { name: 'confirm action' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'ok', exact: true }).focus();
  await page.keyboard.press('Control+z');
  await expect(dialog).toBeVisible();
  await expect(page.getByText('transpose: 9', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'cancel', exact: true }).click();

  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(page.getByText('transpose: 0', { exact: true })).toBeVisible();
  await expect(page.getByText('velocity: 20%', { exact: true })).toBeVisible();
  await expect(page.getByText('volume: 69%', { exact: true })).toBeVisible();
  await expect(page.getByText('width: 0%', { exact: true })).toBeVisible();
});

test('malformed project backup leaves the current sparse project untouched', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'CLP drum key R', wavFixture('keep-after-invalid-project.wav'));
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Keep current work');

  const chooser = page.waitForEvent('filechooser');
  await projectAction(page, 'Open project');
  await (
    await chooser
  ).setFiles({
    name: 'broken.opstudio',
    mimeType: 'application/zip',
    buffer: Buffer.from('not a zip archive'),
  });

  const backupError = page
    .getByRole('region', { name: 'Instrument project controls' })
    .getByRole('alert');
  await expect(backupError).toContainText('Could not open project');
  await expect(backupError).toContainText('current project was kept');
  await expectDrumLoaded(page, 1);
  await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
    'Keep current work',
  );
  const { patch } = await downloadPatch(page);
  expect(patch.regions.map((region) => region.lokey)).toEqual([58]);
});

test('float32 Original export produces PCM24 and keeps its preflight warning on repeated downloads', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const frames = 4410;
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(3, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(44100, 24);
  buffer.writeUInt32LE(44100 * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(32, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 4, 40);
  const source = [1, -1, 1.5, 2 ** -24 + 2 ** -47, 2 ** -24 + 2 ** -46];
  source.forEach((value, i) => buffer.writeFloatLE(value, 44 + i * 4));
  await loadPad(page, 'KD1 drum key A', { name: 'float.wav', mimeType: 'audio/wav', buffer });
  const settings = await openAdvanced(page, /Audio output and processing/);
  await settings.locator('#bit-depth').selectOption('0');
  await settings.locator('#sample-rate').selectOption('0');
  await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Float export');
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Download for OP-XY' });
    const warning = dialog.getByText(/1 sound is 32-bit float and is changed to 24-bit/);
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(
      'Too loud in places, which can distort: float.wav (1 value).',
    );
    const event = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
    const download = await event;
    expect(await download.failure()).toBeNull();
    const path = await download.path();
    expect(path).not.toBeNull();
    const zip = await JSZip.loadAsync(await readFile(path!));
    const audio = Object.values(zip.files).find((file) => file.name.endsWith('.wav'))!;
    const wav = Buffer.from(await audio.async('uint8array'));
    expect(wav.readUInt16LE(20)).toBe(1);
    expect(wav.readUInt16LE(34)).toBe(24);
    let offset = 12;
    while (wav.toString('ascii', offset, offset + 4) !== 'data') {
      const size = wav.readUInt32LE(offset + 4);
      offset += 8 + size + (size & 1);
    }
    expect(source.map((_, i) => wav.readIntLE(offset + 8 + i * 3, 3))).toEqual([
      8388607, -8388608, 8388607, 0, 1,
    ]);
    await expect(warning).toBeVisible();
    await expect(dialog.getByRole('status', { name: 'Preset download status' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  }
});

for (const processing of ['normalise Infinity', 'resample NaN'] as const) {
  test(`decoded non-finite audio stays audible through real browser processing: ${processing}`, async ({
    page,
  }) => {
    // Inject at the decoder boundary because browsers differ in whether the decoder
    // preserves non-finite file samples. The exporter and OfflineAudioContext are real.
    await page.addInitScript((mode) => {
      // Native PCM decoding now writes planar channels into a header-rate AudioBuffer.
      // Inject at that boundary; conversion, rendering and export remain real browser code.
      const original = AudioBuffer.prototype.copyToChannel;
      AudioBuffer.prototype.copyToChannel = function (
        data: Float32Array,
        channel: number,
        offset = 0,
      ) {
        if (this.sampleRate === 44100 && this.length === 4410 && channel === 0) {
          const controlled = new Float32Array(data.length);
          for (let i = 0; i < controlled.length; i++)
            controlled[i] = mode === 'normalise Infinity' ? (i < 2205 ? 2 : 1) : 0.5;
          controlled[64] = mode === 'normalise Infinity' ? Infinity : NaN;
          return original.call(this, controlled, channel, offset);
        }
        return original.call(this, data, channel, offset);
      };
    }, processing);
    await gotoWorkspace(page, 'drum');
    // Use float32 source metadata so the UI can legitimately offer PCM24.
    const frames = 4410;
    const source = Buffer.alloc(44 + frames * 4);
    source.write('RIFF', 0);
    source.writeUInt32LE(source.length - 8, 4);
    source.write('WAVEfmt ', 8);
    source.writeUInt32LE(16, 16);
    source.writeUInt16LE(3, 20);
    source.writeUInt16LE(1, 22);
    source.writeUInt32LE(44100, 24);
    source.writeUInt32LE(44100 * 4, 28);
    source.writeUInt16LE(4, 32);
    source.writeUInt16LE(32, 34);
    source.write('data', 36);
    source.writeUInt32LE(frames * 4, 40);
    for (let i = 0; i < frames; i++) source.writeFloatLE(0.5, 44 + i * 4);
    await loadPad(page, 'KD1 drum key A', {
      name: 'hazard.wav',
      mimeType: 'audio/wav',
      buffer: source,
    });
    const settings = await openAdvanced(page, /Audio output and processing/);
    await settings.locator('#bit-depth').selectOption('24');
    await settings
      .locator('#sample-rate')
      .selectOption(processing === 'resample NaN' ? '22050' : '44100');
    if (processing === 'normalise Infinity')
      await settings.locator('#normalize-toggle_label').click();
    const { zip, patch } = await downloadPatch(page);
    const wav = Buffer.from(await zip.file(patch.regions[0].sample)!.async('uint8array'));
    expect(wav.readUInt16LE(34)).toBe(24);
    expect(wav.readUInt32LE(24)).toBe(processing === 'resample NaN' ? 22050 : 44100);
    let offset = 12;
    while (wav.toString('ascii', offset, offset + 4) !== 'data') {
      const size = wav.readUInt32LE(offset + 4);
      offset += 8 + size + (size & 1);
    }
    const value = (frame: number) => wav.readIntLE(offset + 8 + frame * 3, 3) / 8388607;
    if (processing === 'normalise Infinity') {
      expect(value(64)).toBe(0);
      expect(value(1024)).toBeCloseTo(1, 5);
      expect(value(3300)).toBeCloseTo(0.5, 5);
    } else {
      // Every early window retains audio, including the resampler's first render
      // quantum containing the NaN; a NaN burst cannot become silent PCM here.
      for (let start = 0; start < 1024; start += 64) {
        const window = Array.from({ length: 64 }, (_, i) => Math.abs(value(start + i)));
        expect(Math.max(...window)).toBeGreaterThan(0.45);
        expect(window.reduce((sum, v) => sum + v, 0) / 64).toBeGreaterThan(0.4);
      }
      expect(value(1500)).toBeCloseTo(0.5, 4);
    }
  });
}

test('a kit without a name is two clicks from its file, under one name that is free', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await loadPad(page, 'KD1 drum key A', wavFixture('boom.wav'));
  const toolbar = page.getByRole('region', { name: 'Instrument project controls', exact: true }),
    projectName = toolbar.getByRole('textbox', { name: 'Instrument name', exact: true }),
    undo = toolbar.getByRole('button', { name: 'Undo', exact: true }),
    opener = toolbar.getByRole('button', { name: 'Download for OP-XY', exact: true }),
    dialog = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true }),
    name = dialog.getByLabel('Name', { exact: true });
  await projectName.fill('Drum kit');
  await saveToLibrary(page);
  await expect(page.getByText('Saved drum kit “Drum kit” to the library')).toBeVisible();
  await undo.click();
  await expect(projectName).toHaveValue('');

  // Opened and closed, nothing is written.
  await opener.click();
  await expect(name).toHaveValue('Drum kit 2');
  await downloadAdvanced(dialog).click();
  await dialog.getByRole('checkbox', { name: 'Rename the sound files after the preset' }).check();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(projectName).toHaveValue('');

  await opener.click();
  await expect(name).toHaveValue('Drum kit 2');
  const event = page.waitForEvent('download');
  // By keyboard, because Safari gives no focus to a button that is clicked.
  await dialog.getByRole('button', { name: 'Download for OP-XY', exact: true }).press('Enter');
  const download = await event;
  expect(download.suggestedFilename()).toBe('Drum kit 2.preset.zip');
  const zip = await JSZip.loadAsync(await readFile((await download.path())!));
  expect(Object.keys(zip.files).sort()).toEqual(['Drum kit 2 KD1.wav', 'patch.json']);
  const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
  expect(patch.name).toBe('Drum kit 2');
  expect(patch.regions[0].sample).toBe('Drum kit 2 KD1.wav');
  await expect(projectName).toHaveValue('Drum kit 2');
  const steps = dialog.getByRole('region', { name: 'Copy to OP-XY', exact: true });
  await expect(steps.getByRole('listitem')).toHaveCount(4);
  await expect(steps).toContainText('a folder named Drum kit 2.preset');
  await expect(
    dialog.getByRole('button', { name: 'Download for OP-XY', exact: true }),
  ).toBeFocused();
});

test('the download window of the demo kit says it in few words', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await expectDrumLoaded(page, 10);
  await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Download for OP-XY', exact: true });
  await expect(dialog).toContainText('10 sounds are 32-bit float and are changed to 16-bit.');
  const words = await dialog.evaluate((element) => {
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let count = 0;
    while (texts.nextNode()) {
      const parent = texts.currentNode.parentElement!;
      if (!parent.closest('details:not([open])') || parent.closest('summary'))
        count += texts.currentNode.textContent!.match(/[\p{L}\p{N}]\S*/gu)?.length ?? 0;
    }
    return count;
  });
  test.info().annotations.push({ type: 'words', description: String(words) });
  expect(words).toBeGreaterThan(30);
  expect(words).toBeLessThanOrEqual(70);
});
