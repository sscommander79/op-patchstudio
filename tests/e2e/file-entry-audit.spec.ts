import { sineWav } from '../../src/test/fixtures/nativeRateAudio';
import { readCurrentSession } from './indexeddb-helpers';
import { chooseDrumPadFile, openWorkspace } from './workspace-actions';
import { test, expect } from './control-audit-test';
import { gotoWorkspace, openAdvanced, multisampleAssignmentPicker } from './workspace-actions';
import {
  ADD_SOUNDS,
  applyAudioImport,
  assignImportKey,
  lookAtFiles,
  setDirectoryFiles,
} from './import-helpers';
import JSZip from 'jszip';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
// N5(c) CI prerequisite: this spec is in quality.yml's five-profile functional list.
// A browser that cannot create the required context must fail, never skip.
test('native sample rate prerequisite creates 48000 Hz playback and 44100 Hz offline contexts', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const rates = await page.evaluate(async () => {
    const context = new AudioContext({ sampleRate: 48000 });
    try {
      const offline = new OfflineAudioContext(1, 44100, 44100);
      return { context: context.sampleRate, offline: offline.sampleRate };
    } finally {
      await context.close();
    }
  });
  expect(rates.context).toBe(48000);
  expect(rates.offline).toBe(44100);
});

function tone(name = 'entry.wav', phase = 0) {
  const n = 4800,
    b = Buffer.alloc(44 + n * 2);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(96000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    b.writeInt16LE(Math.round(12000 * Math.sin(i / (20 + phase))), 44 + i * 2);
  return { name, mimeType: 'audio/wav', buffer: b };
}
for (const workspace of ['drum', 'multisample'] as const)
  test(`${workspace} Add a folder reviews files and Cancel keeps the empty instrument`, async ({
    page,
  }, testInfo) => {
    const folder = await mkdtemp(path.join(tmpdir(), 'opstudio-folder-test-'));
    try {
      for (const [index, name] of ['first-C4.wav', 'second-D4.wav'].entries())
        await writeFile(path.join(folder, name), tone(name, index).buffer);
      await lookAtFiles(page);
      await gotoWorkspace(page, workspace);
      if (workspace === 'drum')
        await page.getByText('Advanced settings +', { exact: true }).click();
      const choosing = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Add a folder', exact: true }).click();
      const chooser = await choosing;
      await setDirectoryFiles(chooser, folder, ['first-C4.wav', 'second-D4.wav'], testInfo);
      const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
      await expect(review).toContainText('2 audio files ready.');
      for (const name of ['first-C4.wav', 'second-D4.wav'])
        await expect(review.getByText(name, { exact: true })).toBeVisible();
      await review.getByRole('button', { name: 'Cancel import', exact: true }).click();
      await expect(review).toBeHidden();
      await expect(
        page.getByRole('region', {
          name:
            workspace === 'drum'
              ? 'Drum pad instrument, 0 of 24 loaded'
              : 'Multisample instrument, 0 of 24 loaded',
          exact: true,
        }),
      ).toBeVisible();
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
test('multisample patch settings chooser imports atomically and supports Undo', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  const settings = await openAdvanced(page, /Preset and performance settings/);
  await settings.getByRole('heading', { name: 'advanced', exact: true }).click();
  const slider = settings.locator('#multisample-transpose');
  const before = await slider.getAttribute('aria-valuenow');
  const choosing = page.waitForEvent('filechooser');
  await settings.getByRole('button', { name: /import patch\.json/ }).click();
  await (
    await choosing
  ).setFiles({
    name: 'patch.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ type: 'multisampler', engine: { playmode: 'mono', transpose: 9 } }),
    ),
  });
  await expect(
    page.getByText('successfully imported multisample preset settings', { exact: true }),
  ).toBeVisible();
  await expect(slider).toHaveAttribute('aria-valuenow', '9');
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(slider).toHaveAttribute('aria-valuenow', before!);
});
/** An OP-1 kit of two sounds in an AIFC file. */
function op1Kit(name: string, type: 'sowt' | 'fl32', bits: 24 | 32) {
  const frames = 4410,
    width = bits / 8;
  const chunk = (id: string, data: Buffer) => {
    const head = Buffer.alloc(8);
    head.write(id, 'latin1');
    head.writeUInt32BE(data.length, 4);
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)]);
  };
  const comm = Buffer.alloc(24);
  comm.writeUInt16BE(1, 0);
  comm.writeUInt32BE(frames, 2);
  comm.writeUInt16BE(bits, 6);
  Buffer.from([0x40, 0x0e, 0xac, 0x44]).copy(comm, 8);
  comm.write(type, 18, 'latin1');
  const audio = Buffer.alloc(8 + frames * width);
  for (let i = 0; i < frames; i++) {
    const value = 0.5 * Math.sin(i / 20);
    if (type === 'fl32') audio.writeFloatBE(value, 8 + i * width);
    else audio.writeIntLE(Math.round(value * 0x7fffff), 8 + i * width, 3);
  }
  const places = { type: 'drum', drum_version: 2, start: [0, 2205], end: [2205, 4410] };
  const body = Buffer.concat([
    Buffer.from('AIFC'),
    chunk('COMM', comm),
    chunk('APPL', Buffer.from(`op-1${JSON.stringify(places)}`)),
    chunk('SSND', audio),
  ]);
  return { name, mimeType: 'audio/aiff', buffer: chunk('FORM', body) };
}
test('an OP-1 kit is read, refused with a way out, or dropped when the tool is left', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Holds the reading of one file until the test lets it go on.
    const read = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = async function () {
      if (this instanceof File && this.name === 'slow.aif')
        await new Promise<void>((resolve) => Reflect.set(window, '__letGo', resolve));
      return read.call(this);
    };
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorkspace(page, 'drum');
  const input = page.getByLabel('choose OP-1 preset');
  const savedName = async () => (await readCurrentSession(page))?.drumSettings?.presetName;
  await input.setInputFiles(op1Kit('float.aif', 'fl32', 32));
  const refusal = page.getByText(/“float\.aif” holds 32-bit float sound\./);
  await expect(refusal).toBeVisible();
  await expect(refusal).toContainText('You can add the file as ordinary audio with Add sounds.');
  // It slides in from the right.
  await expect
    .poll(async () => {
      const box = (await refusal.boundingBox())!;
      return box.x >= 0 && box.x + box.width <= 390;
    })
    .toBe(true);

  await input.setInputFiles(op1Kit('slow.aif', 'sowt', 24));
  await expect.poll(() => page.evaluate(() => Reflect.has(window, '__letGo'))).toBe(true);
  await openWorkspace(page, 'multisample');
  await expect(page.getByText(/You left the drum tool while “slow\.aif”/)).toBeVisible();
  await page.evaluate(() => Reflect.get(window, '__letGo')());
  await openWorkspace(page, 'drum');
  await expect(page.getByText('OP-1 preset imported', { exact: true })).toHaveCount(0);
  expect(await savedName()).not.toBe('slow');

  await input.setInputFiles(op1Kit('kit.aif', 'sowt', 24));
  await expect(page.getByText('"kit" loaded with 2 samples', { exact: true })).toBeVisible();
  await expect.poll(savedName).toBe('kit');
});
test('drum import rejects malformed OP-1 files, auditions unassigned audio, and opens setup help', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    Object.defineProperty(window, '__fileEntryPlays', { value: 0, writable: true });
    AudioBufferSourceNode.prototype.start = function (
      ...args: Parameters<AudioBufferSourceNode['start']>
    ) {
      Reflect.set(window, '__fileEntryPlays', Reflect.get(window, '__fileEntryPlays') + 1);
      return start.apply(this, args);
    };
  });
  await lookAtFiles(page);
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  let choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'import OP-1 preset', exact: true }).click();
  await (
    await choosing
  ).setFiles({ name: 'invalid.aiff', mimeType: 'audio/aiff', buffer: Buffer.from('invalid') });
  await expect(page.getByText(/does not appear to be a valid OP-1 drum preset/)).toBeVisible();
  choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add sounds', exact: true }).click();
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await choosing).setFiles([tone(), tone('spare.wav', 1)]);
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
  await review.getByLabel('Destination for entry.wav', { exact: true }).selectOption('unassigned');
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Organize →', exact: true }).click();
  const tray = page.getByRole('region', { name: 'Unassigned sounds', exact: true });
  await expect(tray.getByRole('button', { name: 'entry.wav', exact: true })).toBeVisible();
  await tray.getByRole('button', { name: 'Play entry.wav', exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, '__fileEntryPlays')))
    .toBeGreaterThan(0);
  const guide = page.locator('details[aria-label="Kit setup guide"]');
  await guide.locator('summary').click();
  await guide.getByRole('button', { name: 'Setup help', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Help', exact: true })).toBeVisible();
});
test('mobile empty drum table browse loads the chosen pad', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const choosing = page.waitForEvent('filechooser');
  await page
    .getByRole('button', { name: 'tap to browse for audio file', exact: true })
    .first()
    .click();
  await (await choosing).setFiles(tone());
  await expect(
    page.getByRole('region', { name: 'Drum pad instrument, 1 of 24 loaded', exact: true }),
  ).toBeVisible();
  await expect(page.getByText('entry.wav', { exact: true }).first()).toBeVisible();
});

test('multisample import inclusion and root edits commit together and Undo', async ({ page }) => {
  await gotoWorkspace(page, 'multisample');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add samples', exact: true }).click();
  await (await choosing).setFiles([tone('chosen.wav'), tone('excluded.wav', 2)]);
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
  // A file that has a key is left out in its row.
  await assignImportKey(page, 'excluded.wav', 40);
  await expect(review.getByLabel('Include excluded.wav', { exact: true })).toBeChecked();
  await review.getByLabel('Include excluded.wav', { exact: true }).uncheck();
  await assignImportKey(page, 'chosen.wav', 65);
  await review.getByLabel('Include chosen.wav', { exact: true }).check();
  await expect(review.getByLabel('Include excluded.wav', { exact: true })).not.toBeChecked();
  await review.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect(review.getByLabel('Include chosen.wav', { exact: true })).toHaveCount(0);
  await expect(review.getByLabel('Include excluded.wav', { exact: true })).toBeVisible();
  await expect(review).toContainText('1 added; 1 not added');
  await review.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Multisample instrument, 1 of 24 loaded', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByPlaceholder('C4 or 60').first()).toHaveValue('F3');
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(
    page.getByRole('region', { name: 'Multisample instrument, 0 of 24 loaded', exact: true }),
  ).toBeVisible();
});

test('export preflight edits name and includes unassigned sound only when requested', async ({
  page,
  context,
}) => {
  await context.route(/^https:\/\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: 'Isolated guide' }),
  );
  await lookAtFiles(page);
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add sounds', exact: true }).click();
  await page.getByRole('button', { name: 'Choose files', exact: true }).click();
  await (await choosing).setFiles([tone('kick.wav'), tone('spare.wav', 2)]);
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
  await review.getByLabel('Destination for kick.wav', { exact: true }).selectOption('pad:0');
  await review.getByLabel('Destination for spare.wav', { exact: true }).selectOption('unassigned');
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export OP-XY preset', exact: true });
  await dialog.getByLabel('Instrument name', { exact: true }).fill('Audited export');
  await dialog.getByText('File naming and format', { exact: true }).click();
  await expect(dialog.getByRole('combobox', { name: 'Audio format', exact: true })).toBeVisible();
  const option = dialog.getByRole('checkbox', { name: /Include 1 unassigned sample/ });
  await expect(option).not.toBeChecked();
  for (const include of [false, true]) {
    await option.setChecked(include);
    const pending = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
    const download = await pending;
    expect(await download.failure()).toBeNull();
    const zip = await JSZip.loadAsync(await readFile((await download.path())!));
    const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
    expect(patch.regions).toHaveLength(1);
    expect(Object.keys(zip.files).filter((name) => /\.wav$/i.test(name))).toHaveLength(
      include ? 2 : 1,
    );
    for (const region of patch.regions) expect(zip.file(region.sample)).not.toBeNull();
  }
  const link = dialog.getByRole('link', { name: 'Open the current OP-XY transfer guide' }),
    href = await link.getAttribute('href');
  const opening = page.waitForEvent('popup');
  await link.click();
  const popup = await opening;
  await expect(popup).toHaveURL(href!);
  await popup.close();
  await dialog.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: 'Instrument name', exact: true })).toHaveValue(
    'Audited export',
  );
});

test('multisample zone selection and note naming do not change roots', async ({ page }) => {
  await gotoWorkspace(page, 'multisample');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Add samples', exact: true }).click();
  await (await choosing).setFiles([tone('first-C4.wav'), tone('second-D4.wav', 2)]);
  await applyAudioImport(page);
  const editor = page.getByRole('region', { name: 'Focused multisample editor' });
  await editor.getByRole('combobox', { name: 'Selected multisample zone' }).selectOption('1');
  await expect(editor.getByRole('heading', { level: 3 })).toHaveText('first-C4.wav');
  const root = await (await multisampleAssignmentPicker(page)).inputValue();
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  const naming = page.getByRole('switch', { name: 'c4=60', exact: true });
  const before = await naming.getAttribute('aria-checked');
  await naming.focus();
  await naming.press('Space');
  await expect(naming).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  await expect(await multisampleAssignmentPicker(page)).toHaveValue(root);
  await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
  await naming.press('Enter');
  await expect(naming).toHaveAttribute('aria-checked', before!);
});

for (const width of [1440, 390])
  test(`multisample empty table ${width}px browse and waveform draft cancellation`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await gotoWorkspace(page, 'multisample');
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    const choosing = page.waitForEvent('filechooser');
    await page.getByText('No recordings added yet', { exact: true }).click();
    await (await choosing).setFiles(tone('table-C4.wav'));
    await applyAudioImport(page);
    await expect(
      page.getByRole('region', { name: 'Multisample instrument, 1 of 24 loaded' }),
    ).toBeVisible();
    await page.getByTitle('Zoom and edit waveform', { exact: true }).first().click();
    const zoom = page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
    await zoom.getByLabel('Playback start frames').fill('200');
    await zoom.getByRole('button', { name: 'Save markers', exact: true }).click();
    await page.getByTitle('Zoom and edit waveform', { exact: true }).first().click();
    await expect(zoom.getByLabel('Playback start frames')).toHaveValue('200');
    await zoom.getByLabel('Playback start frames').fill('400');
    await zoom.press('Escape');
    await page.getByTitle('Zoom and edit waveform', { exact: true }).first().click();
    await expect(zoom.getByLabel('Playback start frames')).toHaveValue('200');
    await zoom.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    await page.getByTitle('Zoom and edit waveform', { exact: true }).first().click();
    await expect(zoom.getByLabel('Playback start frames')).toHaveValue('0');
  });

test('organize row drops choose the intended empty pads', async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Organize', exact: true }).click();
  for (const [row, pad] of [
    ['lower', 0],
    ['upper', 1],
  ] as const) {
    const zone = page.getByRole('region', { name: new RegExp(`Drop zone for ${row} row`) });
    const file = tone(`${row}.wav`, pad);
    const transfer = await page.evaluateHandle(
      ({ name, bytes }) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(bytes)], name, { type: 'audio/wav' }));
        return data;
      },
      { name: file.name, bytes: [...file.buffer] },
    );
    await zone.dispatchEvent('dragover', { dataTransfer: transfer });
    await zone.dispatchEvent('dragleave', { dataTransfer: transfer });
    await zone.dispatchEvent('drop', { dataTransfer: transfer });
    await transfer.dispose();
    // WebKit cannot read the entry of a file that a test made, so a damaged item opens the check.
    if (browserName === 'webkit') await applyAudioImport(page);
    await expect(
      page.getByRole('region', { name: `Drum pad instrument, ${pad + 1} of 24 loaded` }),
    ).toBeVisible();
    await page.locator(`[data-drum-pad="${pad}"]`).click();
    await expect(page.getByRole('region', { name: 'Focused sample editor' })).toContainText(
      file.name,
    );
  }
});

test('wide drum MIDI audition channel persists with an isolated MIDI stub', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () =>
        Object.assign(new EventTarget(), {
          inputs: new Map(),
          outputs: new Map(),
          sysexEnabled: false,
          onstatechange: null,
        }),
    });
  });
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'MIDI', exact: true }).click();
  await page.getByRole('button', { name: /connect midi devices/ }).click();
  const channel = page.getByRole('combobox', { name: 'MIDI audition channel', exact: true });
  await channel.selectOption('16');
  await expect(channel).toHaveValue('16');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('midi-channel'))).toBe('16');
});

for (const target of [60, 73])
  test(
    target === 60
      ? 'an empty multisample key selects the root for the nearby Add sounds chooser'
      : 'an empty multisample key 73 selects the root for the nearby Add sounds chooser',
    async ({ page }) => {
      await gotoWorkspace(page, 'multisample');
      const keyboard = page.getByRole('region', { name: 'Multisample instrument, 0 of 24 loaded' });
      await keyboard.locator(`[data-multisample-root="${target}"]`).click();
      const choosing = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: `Add sounds to MIDI ${target}`, exact: true }).click();
      await (await choosing).setFiles(tone('target.wav'));
      await expect(
        page
          .getByRole('dialog', { name: 'Import audio', exact: true })
          .getByText(`Assigned to ${target === 60 ? 'C3' : 'C#4'}`, { exact: true }),
      ).toBeVisible();
      await applyAudioImport(page);
      const editor = page.getByRole('region', { name: 'Focused multisample editor' });
      await expect(await multisampleAssignmentPicker(page)).toHaveValue(String(target));
      await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(editor.getByRole('heading', { level: 3 })).toHaveText('target.wav');
    },
  );

test('sample settings waveform drag is saved once and Undo restores markers', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByTitle('settings', { exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Sample options', exact: true });
  const canvas = dialog.locator('canvas').first(),
    box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + 1, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width * 0.2, box!.y + box!.height / 2, { steps: 3 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await page.getByRole('button', { name: 'Trim', exact: true }).click();
  const zoom = page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
  const marker = zoom.getByLabel('Playback start frames', { exact: true });
  await expect.poll(async () => Number(await marker.inputValue())).toBeGreaterThan(0);
  await zoom.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await page.getByRole('button', { name: 'Trim', exact: true }).click();
  await expect(marker).toHaveValue('0');
});

test('filename note suggestion is accepted without replacing it with the helper default', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page.getByRole('switch', { name: 'c4=60', exact: true }).check();
  const file = tone('piano-D4.wav');
  file.buffer.fill(0, 44);
  await page.getByLabel('choose multisample audio files').setInputFiles(file);
  await expect(
    page
      .getByRole('dialog', { name: 'Import audio', exact: true })
      .getByRole('button', { name: 'Yes, assign to D4', exact: true }),
  ).toBeVisible();
  await applyAudioImport(page);
  await expect(await multisampleAssignmentPicker(page)).toHaveValue('62');
});

for (const mode of ['native', 'fallback'] as const) {
  test(`N5c ${mode} import preserves rate, duration, pitch and persistence with a 48 kHz device`, async ({
    page,
  }) => {
    await page.addInitScript((fallback) => {
      const DeviceContext = window.AudioContext;
      window.AudioContext = class extends DeviceContext {
        constructor(options?: AudioContextOptions) {
          super({ ...options, sampleRate: 48000 });
        }
      };
      if (fallback) {
        const SourceBuffer = window.AudioBuffer;
        window.AudioBuffer = class extends SourceBuffer {
          constructor(options: AudioBufferOptions) {
            if (options.sampleRate === 44100 && options.length === 44100)
              throw new DOMException(
                'Injected native buffer allocation failure',
                'NotSupportedError',
              );
            super(options);
          }
        };
      }
    }, mode === 'fallback');
    await gotoWorkspace(page, 'drum');
    const deviceRate = await page.evaluate(async () => {
      const context = new AudioContext();
      try {
        return context.sampleRate;
      } finally {
        await context.close();
      }
    });
    expect(deviceRate).toBe(48000);
    const source = Buffer.from(sineWav());
    const chooser = await chooseDrumPadFile(page, 'KD1 drum key A');
    await (
      await chooser
    ).setFiles({ name: 'native-sine.wav', mimeType: 'audio/wav', buffer: source });
    if (mode === 'fallback') {
      const consent = page.getByRole('dialog', {
        name: 'Native sample rate unavailable',
        exact: true,
      });
      await expect(consent).toContainText('Native-rate import at 44100 Hz is unavailable');
      await expect(
        page.getByRole('region', { name: 'Drum pad instrument, 0 of 24 loaded', exact: true }),
      ).toBeVisible();
      await consent.getByRole('button', { name: 'Import resampled', exact: true }).click();
      await applyAudioImport(page);
    }
    const focus = page.getByRole('region', { name: 'Focused sample editor', exact: true });
    await expect(focus).toContainText('native-sine.wav');
    const notice = /Resampled import: original 44100 Hz; decoded 48000 Hz/;
    if (mode === 'fallback') await expect(focus.getByText(notice)).toBeVisible();
    const settings = await openAdvanced(page, /Audio output and processing/);
    await settings.locator('#bit-depth').selectOption('0');
    const rate = settings.locator('#sample-rate');
    if (mode === 'fallback') {
      await expect(rate.locator('option[value="0"]')).toBeDisabled();
      await expect(settings.getByText(/Keep original is disabled.*Re-import/)).toBeVisible();
      await rate.selectOption('44100');
    } else await rate.selectOption('0');
    await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill(`N5c ${mode}`);
    if (mode === 'fallback') {
      await expect
        .poll(async () => (await readCurrentSession(page))?.drumSettings?.presetName)
        .toBe('N5c fallback');
      await page.reload();
      const restore = page.getByRole('dialog', { name: 'Restore saved work?', exact: true });
      await restore.getByRole('button', { name: 'Restore saved work', exact: true }).click();
      await expect(restore).toBeHidden();
      await openWorkspace(page, 'drum');
      await expect(focus.getByText(notice)).toBeVisible();
      await openAdvanced(page, /Audio output and processing/);
      await expect(page.locator('#sample-rate option[value="0"]')).toBeDisabled();
      await page.getByRole('button', { name: 'Table', exact: true }).click();
      await expect(
        page.locator('.sample-rate-notice').filter({ hasText: notice }).first(),
      ).toBeVisible();
    }
    await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
    const preflight = page.getByRole('dialog', { name: 'Export OP-XY preset', exact: true });
    if (mode === 'fallback') await expect(preflight.getByText(notice)).toBeVisible();
    const downloadEvent = page.waitForEvent('download');
    await preflight.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
    const download = await downloadEvent;
    expect(await download.failure()).toBeNull();
    const zip = await JSZip.loadAsync(await readFile((await download.path())!));
    const wav = Buffer.from(
      await Object.values(zip.files)
        .find((file) => file.name.endsWith('.wav'))!
        .async('uint8array'),
    );
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.readUInt32LE(24)).toBe(44100);
    let offset = 12;
    while (wav.toString('ascii', offset, offset + 4) !== 'data') {
      const size = wav.readUInt32LE(offset + 4);
      offset += 8 + size + (size & 1);
    }
    const frames = wav.readUInt32LE(offset + 4) / 2;
    expect(frames).toBe(44100);
    expect(frames / wav.readUInt32LE(24)).toBe(1);
    let crossings = 0,
      maxError = 0;
    for (let i = 0; i < frames; i++) {
      const value = wav.readInt16LE(offset + 8 + i * 2);
      maxError = Math.max(maxError, Math.abs(value - source.readInt16LE(44 + i * 2)));
      if (i > 0 && wav.readInt16LE(offset + 8 + (i - 1) * 2) <= 0 && value > 0) crossings++;
    }
    expect(Math.abs(crossings / 440 - 1)).toBeLessThanOrEqual(0.005);
    if (mode === 'native') expect(maxError).toBeLessThanOrEqual(1);
    if (mode === 'fallback') await expect(preflight.getByText(notice)).toBeVisible();
  });
}
