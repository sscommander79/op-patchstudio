import { ADD_SOUNDS, lookAtFiles } from './import-helpers';
import type { Locator, Page } from '@playwright/test';
import { expect, test, type Download } from './audio-context-fixture';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import {
  drumAdvanced,
  drumSource,
  expectDrumLoaded,
  expectMultisampleLoaded,
  gotoWorkspace,
  openAdvanced,
  openDrumAdvanced,
  openDrumSources,
  openWorkspace,
  projectAction,
} from './workspace-actions';

/** One second of a plain tone, in which the app hears a clear pitch. */
function sine(hertz: number) {
  const rate = 48_000,
    bytes = Buffer.alloc(44 + rate * 2);
  bytes.write('RIFF', 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36);
  bytes.writeUInt32LE(rate * 2, 40);
  for (let frame = 0; frame < rate; frame++)
    bytes.writeInt16LE(
      Math.round(12_000 * Math.sin((2 * Math.PI * hertz * frame) / rate)),
      44 + frame * 2,
    );
  return bytes;
}
const fixture = (name: string) => path.join(process.cwd(), 'tests/fixtures/task7-audio', name);
async function downloadedBytes(download: Download) {
  expect(await download.failure()).toBeNull();
  const saved = await download.path();
  if (!saved) throw new Error('Project download produced no file');
  return readFile(saved);
}
async function inspectProject(bytes: Buffer) {
  const zip = await JSZip.loadAsync(bytes),
    entry = zip.file('manifest.json');
  if (!entry) throw new Error('Project backup has no manifest');
  return {
    zip,
    manifest: JSON.parse(await entry.async('string')) as {
      samples: Array<{
        name: string;
        sourcePath?: string;
        metadata: Record<string, unknown>;
        audio: { frames: number; sampleRate: number; channels: number };
      }>;
    },
  };
}

test('actual codec files stay truthful through chooser review, one Apply, and Undo', async ({
  page,
}) => {
  await lookAtFiles(page);
  await gotoWorkspace(page, 'drum');
  const decodedRate = await page.evaluate(async () => {
    const context = new AudioContext();
    try {
      return context.sampleRate;
    } finally {
      await context.close();
    }
  });
  const names = [
    'original.wav',
    'original-44100.wav',
    'sample.aiff',
    'sample.mp3',
    'sample-44100.mp3',
    'sample.flac',
    'sample.m4a',
    'sample.ogg',
    'sample-vorbis.ogg',
  ];
  await page.getByLabel('choose drum audio files').setInputFiles(names.map(fixture));
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog).toBeVisible();
  const expectedPrepared = 9;
  await expect(dialog.getByLabel(/^Include /)).toHaveCount(expectedPrepared);
  await expect(dialog.getByLabel('Include sample.m4a')).toBeVisible();
  const compressed = dialog.getByLabel('Include sample-44100.mp3').locator('xpath=ancestor::li');
  await expect(compressed).toContainText('source bit depth unknown');
  await expect(compressed).toContainText('source rate unknown');
  await expect(compressed).toContainText(`decoded ${decodedRate} Hz`);
  const wave = dialog.getByLabel('Include original-44100.wav').locator('xpath=ancestor::li');
  await expect(wave).toContainText('source rate 44100 Hz');
  await dialog.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect(dialog).not.toBeVisible();
  await expectDrumLoaded(page, expectedPrepared);

  const backupEvent = page.waitForEvent('download');
  await projectAction(page, 'Back up project');
  const backup = await backupEvent,
    backupBytes = await downloadedBytes(backup);
  const saved = await inspectProject(backupBytes),
    mp3 = saved.manifest.samples.find((sample) => sample.name === 'sample-44100.mp3');
  expect(mp3?.sourcePath).toBeTruthy();
  expect(mp3?.metadata).not.toHaveProperty('bitDepth');
  expect(mp3?.metadata).not.toHaveProperty('sampleRate');
  expect(mp3?.metadata).not.toHaveProperty('channels');
  expect(mp3?.audio.sampleRate).toBe(decodedRate);
  expect(mp3?.audio.frames).toBeGreaterThan(8_000);
  expect(Buffer.from(await saved.zip.file(mp3!.sourcePath!)!.async('uint8array'))).toEqual(
    await readFile(fixture('sample-44100.mp3')),
  );
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expectDrumLoaded(page, 0);
  // A kit with any sound at all, also one without a pad, is shown in place of its sources.
  await expect(page.getByRole('heading', { name: 'where are your drum sounds?' })).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await projectAction(page, 'Open project');
  await (
    await chooser
  ).setFiles({
    name: backup.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: backupBytes,
  });
  await expectDrumLoaded(page, expectedPrepared);
  const restoredEvent = page.waitForEvent('download');
  await projectAction(page, 'Back up project');
  const restored = await inspectProject(await downloadedBytes(await restoredEvent));
  const restoredMp3 = restored.manifest.samples.find(
    (sample) => sample.name === 'sample-44100.mp3',
  );
  expect(restoredMp3?.metadata).not.toHaveProperty('sampleRate');
  expect(
    Buffer.from(await restored.zip.file(restoredMp3!.sourcePath!)!.async('uint8array')),
  ).toEqual(await readFile(fixture('sample-44100.mp3')));
});

test('desktop row multi-chooser is one reviewed batch with collision-free explicit pads', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('Mobile'), 'desktop row chooser acceptance');
  await lookAtFiles(page);
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await page.getByLabel('choose drum row 1 audio files').setInputFiles([
    { name: 'texture.wav', mimeType: 'audio/wav', buffer: await readFile(fixture('original.wav')) },
    { name: 'kick.wav', mimeType: 'audio/wav', buffer: await readFile(fixture('original.wav')) },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel(/^Include /)).toHaveCount(2);
  await expect(dialog.getByLabel('Destination for texture.wav')).toHaveValue('pad:0');
  await expect(dialog.getByLabel('Destination for kick.wav')).toHaveValue('pad:1');
  await dialog.getByRole('button', { name: ADD_SOUNDS }).click();
  await expectDrumLoaded(page, 2);
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expectDrumLoaded(page, 0);
});

test('one sound added after selecting SD2 loads into SD2 rather than the first matching snare pad', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await page.getByRole('button', { name: /^(SD2 drum key|Pad 4, SD2,)/ }).click();
  await page.getByLabel('choose drum audio files').setInputFiles({
    name: 'snare.wav',
    mimeType: 'audio/wav',
    buffer: await readFile(fixture('original.wav')),
  });
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByRole('heading', { name: 'snare.wav', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByText('Pad 4, snare alt', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Import audio' })).not.toBeVisible();
  await page.getByRole('button', { name: /^(SD1 drum key|Pad 3, SD1,)/ }).click();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByRole('heading', { name: 'No sound assigned', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByText('Pad 3, snare', { exact: true }),
  ).toBeVisible();
});

test('Replace on a loaded pad proposes that pad and applies the replacement', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await page.getByRole('button', { name: /^(SD1 drum key|Pad 3, SD1,)/ }).click();
  await page.getByLabel('Choose audio for pad 3').setInputFiles({
    name: 'old-snare.wav',
    mimeType: 'audio/wav',
    buffer: await readFile(fixture('original.wav')),
  });
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByRole('heading', { name: 'old-snare.wav', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByText('Pad 3, snare', { exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByLabel('Choose audio for pad 3').setInputFiles({
    name: 'new-snare.wav',
    mimeType: 'audio/wav',
    buffer: await readFile(fixture('original.wav')),
  });
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel('Destination for new-snare.wav')).toHaveValue('replace:2');
  await dialog.getByRole('button', { name: ADD_SOUNDS }).click();
  await expect(dialog).not.toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByRole('heading', { name: 'new-snare.wav', exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByText('Pad 3, snare', { exact: true }),
  ).toBeVisible();
});

test('actual chooser sends unknown-extension, empty, and unsupported files to shared review classification', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles([
    { name: 'C4.weird', mimeType: '', buffer: await readFile(fixture('original.wav')) },
    { name: 'empty.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(0) },
    { name: 'unsupported.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text') },
  ]);
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel('Include C4.weird')).toBeVisible();
  await expect(dialog).toContainText(/empty\.wav:.*empty/i);
  await expect(dialog).toContainText(/unsupported\.txt:.*(unsupported|signature|audio)/i);
  await dialog.getByRole('button', { name: 'Cancel import' }).click();
  await expectMultisampleLoaded(page, 0);
});

test('malformed patch settings are rejected in both modes without changing settings', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const invalid = Buffer.from(JSON.stringify({ type: 'drum', engine: { playmode: ['mono'] } }));
  await page
    .getByLabel('choose drum patch settings')
    .setInputFiles({ name: 'patch.json', mimeType: 'application/json', buffer: invalid });
  await expect(
    page.getByRole('button', { name: 'Dismiss import failed notification' }).last(),
  ).toBeVisible();
  await expect(page.locator('#preset-playmode')).toHaveValue('poly');
  await openWorkspace(page, 'multisample');
  const invalidMulti = Buffer.from(
    JSON.stringify({ type: 'multisampler', engine: { playmode: ['mono'] } }),
  );
  await page
    .getByLabel('choose multisample patch settings')
    .setInputFiles({ name: 'patch.json', mimeType: 'application/json', buffer: invalidMulti });
  await expect(
    page.getByRole('button', { name: 'Dismiss import failed notification' }).last(),
  ).toBeVisible();
  await expect(page.locator('#playmode')).toHaveValue('poly');
});

test('a captured nested drop keeps a valid sibling and reports the blocked child', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const wav = Array.from(await readFile(fixture('original.wav')));
  await page.evaluate((bytes) => {
    const good = new File([new Uint8Array(bytes)], 'good.wav', { type: 'audio/wav' });
    let batch = 0;
    const blocked = {
      name: 'blocked.wav',
      isFile: true,
      isDirectory: false,
      file: (_ok: unknown, fail: (error: Error) => void) =>
        queueMicrotask(() => fail(new Error('permission denied'))),
    };
    const valid = {
      name: 'good.wav',
      isFile: true,
      isDirectory: false,
      file: (ok: (file: File) => void) => queueMicrotask(() => ok(good)),
    };
    const directory = {
      name: 'kit',
      isFile: false,
      isDirectory: true,
      createReader: () => ({
        readEntries: (ok: (entries: unknown[]) => void) =>
          queueMicrotask(() => ok(batch++ === 0 ? [blocked, valid] : [])),
      }),
    };
    const transfer = {
      types: ['Files'],
      files: [],
      items: [{ kind: 'file', type: '', getAsFile: () => null, webkitGetAsEntry: () => directory }],
    };
    const event = new DragEvent('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    document.querySelector<HTMLElement>('[data-audio-import="drum"]')!.dispatchEvent(event);
  }, wav);
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel('Include good.wav')).toBeVisible();
  await expect(dialog).toContainText('permission denied');
  await dialog.getByRole('button', { name: 'Cancel import' }).click();
  await expectDrumLoaded(page, 0);
});

/** Drops files on the element, as a person does from a folder. */
async function dropFiles(target: Locator, names: string[]) {
  const bytes = Array.from(await readFile(fixture('original.wav')));
  await target.evaluate(
    (element, { names, bytes }) => {
      const data = new DataTransfer();
      for (const name of names)
        data.items.add(new File([new Uint8Array(bytes)], name, { type: 'audio/wav' }));
      for (const type of ['dragover', 'drop'])
        element.dispatchEvent(
          new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: data }),
        );
    },
    { names, bytes },
  );
}
const undo = (page: Page) =>
  page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true });

test('files with nothing to decide go to an empty kit without a click, and Undo takes all back', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const buffer = await readFile(fixture('original.wav'));
  await page.getByLabel('choose drum audio files').setInputFiles(
    ['Loop A', 'Kick', 'Snare', 'Kick 2', 'Low Tom Alt'].map((name) => ({
      name: `${name}.wav`,
      mimeType: 'audio/wav',
      buffer,
    })),
  );
  await expectDrumLoaded(page, 5);
  await expect(
    page.getByText('5 sounds are on pads. 2 by order only: Loop A, Kick 2.', { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Import audio' })).toHaveCount(0);
  await undo(page).click();
  await expectDrumLoaded(page, 0);
  await expect(undo(page)).toBeDisabled();
});

test('Look at files before they are added is off at first, opens the check, and is remembered', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const setting = page.getByRole('checkbox', { name: 'Look at files before they are added' });
  await openDrumAdvanced(page);
  await expect(setting).not.toBeChecked();
  await expect(drumAdvanced(page)).toContainText('standard settings');
  await setting.check();
  await expect(drumAdvanced(page)).toContainText('1 changed');
  await page.reload();
  await openWorkspace(page, 'drum');
  await openDrumAdvanced(page);
  await expect(setting).toBeChecked();
  const buffer = await readFile(fixture('original.wav'));
  await page
    .getByLabel('choose drum audio files')
    .setInputFiles(
      ['Kick', 'Loop'].map((name) => ({ name: `${name}.wav`, mimeType: 'audio/wav', buffer })),
    );
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel('Destination for Kick.wav')).toHaveValue('pad:0');
  await dialog.getByLabel('Include Loop.wav').uncheck();
  await dialog.getByRole('button', { name: 'Add 1 sound', exact: true }).click();
  await dialog.getByRole('button', { name: 'Done', exact: true }).click();
  await expectDrumLoaded(page, 1);
});

test('the check does not run off the side of a narrow window with a long file name', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorkspace(page, 'drum');
  const buffer = await readFile(fixture('original.wav'));
  const kick = {
    name: 'Kick from the long tape with a very long name.wav',
    mimeType: 'audio/wav',
    buffer,
  };
  await page.getByLabel('choose drum audio files').setInputFiles([kick]);
  await expectDrumLoaded(page, 1);
  await page.getByLabel('choose drum audio files').setInputFiles([kick]);
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByLabel(`Destination for ${kick.name}`)).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
});

for (const way of ['chosen', 'dropped'] as const)
  test(`15 files ${way} for the lower keyboard row are asked about, and none goes to the upper row`, async ({
    page,
  }, testInfo) => {
    test.skip(
      way === 'dropped' && testInfo.project.name.startsWith('Mobile'),
      'nothing is dropped on a phone',
    );
    await gotoWorkspace(page, 'drum');
    await openAdvanced(page, /Load by keyboard row/);
    const input = page.getByLabel('choose sounds for the lower row'),
      names = Array.from({ length: 15 }, (_, index) => `Take ${index + 1}.wav`),
      buffer = await readFile(fixture('original.wav'));
    if (way === 'chosen')
      await input.setInputFiles(names.map((name) => ({ name, mimeType: 'audio/wav', buffer })));
    else await dropFiles(page.locator('label[data-drum-pads]', { has: input }), names);
    const dialog = page.getByRole('dialog', { name: 'Import audio' });
    await expect(dialog.getByText(/There are more files than places/)).toBeVisible();
    await expect(dialog.getByLabel('Destination for Take 14.wav')).toHaveValue('pad:23');
    await expect(dialog.getByLabel('Destination for Take 15.wav')).toHaveValue('unassigned');
    await expectDrumLoaded(page, 0);
    await dialog.getByLabel('Include Take 15.wav').uncheck();
    await dialog.getByRole('button', { name: 'Add 14 sounds', exact: true }).click();
    await dialog.getByRole('button', { name: 'Done', exact: true }).click();
    await expectDrumLoaded(page, 14);
    await expect(page.locator('.studio-pad-row--upper [data-pad-state="loaded"]')).toHaveCount(0);
  });

test('files for a keyboard row that has room are on its pads without a question', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await openAdvanced(page, /Load by keyboard row/);
  const buffer = await readFile(fixture('original.wav')),
    heading = page
      .getByRole('region', { name: 'Focused sample editor' })
      .getByRole('heading', { level: 2 });
  // Their names mean other pads, but the row was chosen.
  await page.getByLabel('choose sounds for the upper row').setInputFiles(
    ['Kick', 'Snare', 'Rim'].map((name) => ({
      name: `${name}.wav`,
      mimeType: 'audio/wav',
      buffer,
    })),
  );
  await expectDrumLoaded(page, 3);
  await expect(page.getByRole('dialog', { name: 'Import audio' })).toHaveCount(0);
  await expect(heading).toHaveText('Kick.wav');
  await expect(page.getByText('Pad 2, kick alt', { exact: true })).toBeVisible();
  await expect(page.getByText('3 sounds are on pads.', { exact: true })).toBeVisible();
});

/** Presses a source in the list, and gives it its files. */
async function chooseFrom(page: Page, source: Parameters<typeof drumSource>[1], files: File[]) {
  const choosing = page.waitForEvent('filechooser');
  await drumSource(page, source).click();
  await (await choosing).setFiles(files);
}
type File = { name: string; mimeType: string; buffer: Buffer };

test('eight files are a downloaded kit after four clicks, and more files need no form', async ({
  page,
}) => {
  const buffer = await readFile(fixture('original.wav')),
    waves = (names: string[]) =>
      names.map((name) => ({ name: `${name}.wav`, mimeType: 'audio/wav', buffer })),
    dialog = page.getByRole('dialog', { name: 'Import audio' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Open kit', exact: true }).click(); // 1
  const eight = ['Kick', 'Snare', 'Rim', 'Clap', 'Closed Hat', 'Open Hat', 'Loop A', 'Take 7'];
  await chooseFrom(page, 'Audio files', waves(eight)); // 2
  await expectDrumLoaded(page, 8);
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByText('8 sounds are on pads. 2 by order only: Loop A, Take 7.', { exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click(); // 3
  const window = page.getByRole('dialog', { name: 'Export OP-XY preset' });
  await window.getByLabel('Instrument name', { exact: true }).fill('Eight');
  const download = page.waitForEvent('download');
  await window.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click(); // 4
  await download;
  await window.getByRole('button', { name: 'Close', exact: true }).click();

  await openDrumSources(page);
  await chooseFrom(page, 'Audio files', waves(['Loop B']));
  await expectDrumLoaded(page, 9);
  await expect(dialog).toHaveCount(0);
  // The button that opened the window is gone, so the focus is on what the files came to.
  await expect(page.getByRole('heading', { name: 'your drum kit', exact: true })).toBeFocused();
});

test('four files with a clear pitch become an instrument with one click', async ({ page }) => {
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(
    [130.81, 261.63, 523.25, 1046.5].map((hertz, index) => ({
      name: `Part ${index + 1}.wav`,
      mimeType: 'audio/wav',
      buffer: sine(hertz),
    })),
  );
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await dialog
    .getByRole('button', { name: 'Add 4 sounds', exact: true })
    .click({ timeout: 30_000 });
  await expect(dialog).toBeHidden();
  await expectMultisampleLoaded(page, 4);
  await expect(page.getByRole('heading', { name: 'Edit your recordings' })).toBeFocused();
});

test('a slider that is let go somewhere else is one step of Undo, and the next change another', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('Mobile'), 'the slider is held with a mouse');
  await gotoWorkspace(page, 'drum');
  await page.getByLabel('choose drum audio files').setInputFiles({
    name: 'Kick.wav',
    mimeType: 'audio/wav',
    buffer: await readFile(fixture('original.wav')),
  });
  await expectDrumLoaded(page, 1);
  await openDrumAdvanced(page);
  const slider = page.getByRole('slider', { name: 'Pan', exact: true });
  await slider.scrollIntoViewIfNeeded();
  const before = await slider.inputValue(),
    box = (await slider.boundingBox())!,
    y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.8, y, { steps: 6 });
  await page.mouse.move(box.x + box.width * 0.7, box.y - 60, { steps: 3 });
  await page.mouse.up();
  const dragged = await slider.inputValue();
  expect(dragged).not.toBe(before);
  await slider.press('ArrowRight');
  await expect(slider).not.toHaveValue(dragged);
  await undo(page).click();
  await expect(slider).toHaveValue(dragged);
  await undo(page).click();
  await expect(slider).toHaveValue(before);
  await expectDrumLoaded(page, 1);
});

test('files that arrive while a slider is held are a step of Undo by themselves', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name.startsWith('Mobile'), 'the slider is held with a mouse');
  await gotoWorkspace(page, 'drum');
  const files = page.getByLabel('choose drum audio files'),
    wave = async (name: string) => ({
      name,
      mimeType: 'audio/wav',
      buffer: await readFile(fixture('original.wav')),
    });
  await files.setInputFiles([await wave('Kick.wav')]);
  await expectDrumLoaded(page, 1);
  await openAdvanced(page, /Preset and performance settings/);
  // A click beside the slider chooses its place, so it need not be held exactly on its handle.
  const volume = page.getByText(/^volume: \d+%$/),
    slider = page.locator('#preset-volume').locator('xpath=ancestor::*[@role="presentation"][1]');
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!,
    moveTo = (part: number) =>
      page.mouse.move(box.x + box.width * part, box.y + box.height / 2, { steps: 3 }),
    before = await volume.innerText();
  await moveTo(0.2);
  await page.mouse.down();
  await moveTo(0.3);
  await expect(volume).not.toHaveText(before);
  const held = await volume.innerText();
  await files.setInputFiles([await wave('Snare.wav')]);
  await expectDrumLoaded(page, 2);
  // The window of the import took the focus, but the mouse never let go.
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height / 2, { steps: 12 });
  await expect(volume).not.toHaveText(held);
  await page.mouse.up();
  await undo(page).click();
  await expect(volume).toHaveText(held);
  await expectDrumLoaded(page, 2);
  await undo(page).click();
  await expectDrumLoaded(page, 1);
  await expect(volume).toHaveText(held);
  await undo(page).click();
  await expectDrumLoaded(page, 1);
  await expect(volume).toHaveText(before);
});

test('no notice covers an open window, and it shows itself afterwards', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  const files = page.getByLabel('choose drum audio files'),
    buffer = await readFile(fixture('original.wav')),
    kick = { name: 'Kick.wav', mimeType: 'audio/wav', buffer },
    notices = page.getByRole('region', { name: 'Notifications' });
  await files.setInputFiles([kick]);
  await expect(notices.getByText('1 sound is on a pad.', { exact: true })).toBeVisible();
  await expect(notices).toHaveCSS('opacity', '1');
  await files.setInputFiles([kick]);
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByRole('heading', { name: 'Add sounds to your kit' })).toBeVisible();
  await expect(notices).toHaveCSS('opacity', '0');
  await expect(notices).toHaveCSS('pointer-events', 'none');
  // Longer than the notice lasts: it waits, and still has its time afterwards.
  await page.waitForTimeout(5_500);
  await dialog.getByRole('button', { name: 'Cancel import' }).click();
  await expect(notices).toHaveCSS('opacity', '1');
  await expect(notices.getByText('1 sound is on a pad.', { exact: true })).toBeVisible();
  // And nobody is told what they just did.
  await expect(notices.getByText('import stopped')).toHaveCount(0);
});
