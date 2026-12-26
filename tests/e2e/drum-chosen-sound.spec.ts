import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from './control-audit-test';
import { ADD_SOUNDS, applyAudioImport } from './import-helpers';
import {
  drumAdvanced,
  drumSound,
  drumSource,
  openDrumSources,
  expectDrumLoaded,
  gotoWorkspace,
  openAdvanced,
  projectAction,
} from './workspace-actions';

/** A tenth of a second or longer, as a file that a person would choose. */
function tone(name: string, seconds = 0.1) {
  const frames = Math.round(48000 * seconds),
    buffer = Buffer.alloc(44 + frames * 2);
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
    buffer.writeInt16LE(Math.round(12000 * Math.sin(frame / 20)), 44 + frame * 2);
  return { name, mimeType: 'audio/wav', buffer };
}

const editor = (page: Page) =>
  page.getByRole('region', { name: 'Focused sample editor', exact: true });
const heading = (page: Page) => editor(page).getByRole('heading', { level: 2 });
const pad = (page: Page, number: number) =>
  page
    .getByRole('group', { name: 'Drum keyboard', exact: true })
    .locator(`[data-drum-pad="${number - 1}"]`);
/** Presses a pad. A phone shows one of the two banks, so it is turned to that one first. */
async function press(page: Page, number: number) {
  const bank = page.getByRole('button', {
    name: number > 12 ? 'Upper pads 13–24' : 'Lower pads 1–12',
    exact: true,
  });
  if (await bank.isVisible()) await bank.click();
  await pad(page, number).click();
}
const undo = (page: Page) =>
  page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
const kitAction = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();
const waiting = (page: Page) =>
  page.getByRole('region', { name: 'Sounds without a pad', exact: true });

/** From now on the reading of this file waits until the test lets it go on. */
const holdFile = (page: Page, name: string) =>
  page.addInitScript((held) => {
    const read = Blob.prototype.arrayBuffer;
    let gone = false;
    Blob.prototype.arrayBuffer = async function () {
      if (this instanceof File && this.name === held && !gone)
        await new Promise<void>((resolve) =>
          Reflect.set(window, '__letGo', () => {
            gone = true;
            resolve();
          }),
        );
      return read.call(this);
    };
  }, name);
const isHeld = (page: Page) =>
  expect.poll(() => page.evaluate(() => Reflect.has(window, '__letGo'))).toBe(true);
const letGo = (page: Page) => page.evaluate(() => Reflect.get(window, '__letGo')());
/** Backs up the project, and gives the backup as a file with another name. */
async function backup(page: Page) {
  const saving = page.waitForEvent('download');
  await projectAction(page, 'Back up project');
  return {
    name: 'other.zip',
    mimeType: 'application/zip',
    buffer: await readFile(await (await saving).path()),
  };
}
async function openBackup(page: Page, file: Awaited<ReturnType<typeof backup>>) {
  const choosing = page.waitForEvent('filechooser');
  await projectAction(page, 'Open project');
  await (await choosing).setFiles(file);
}
const openedBackup = (page: Page) =>
  page.getByText('Opened project backup other.zip', { exact: true });
const zoomDialog = (page: Page) => page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
const optionsDialog = (page: Page) =>
  page.getByRole('dialog', { name: 'Sample options', exact: true });
const startFrames = (page: Page) =>
  zoomDialog(page).getByLabel('Playback start frames', { exact: true });
const range = (page: Page) => editor(page).getByText(/^\d+\.\d{3}–\d+\.\d{3} s$/);
/** The options of the first sound in the table. The button of an empty row is off. */
const openOptions = (page: Page) =>
  page.locator('.drum-sample-table button[title="settings"]:enabled').first().click();

/** The demo kit, on pads 1, 3, 5, 6, 8, 9, 11, 13, 17 and 18, with the closed line open. */
async function openDemoKit(page: Page) {
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await expectDrumLoaded(page, 10);
}
async function moveTo(page: Page, number: number) {
  await drumSound(page)
    .getByRole('combobox', { name: 'Move or swap with pad', exact: true })
    .selectOption(String(number - 1));
  await drumSound(page).getByRole('button', { name: 'Move or swap', exact: true }).click();
}
const lookAtFiles = (page: Page) =>
  page.getByRole('checkbox', { name: 'Look at files before they are added', exact: true });
/** Two sounds that wait without a pad, through the review of an import. */
async function addWaiting(page: Page, names: string[]) {
  await lookAtFiles(page).check();
  await page.getByLabel('choose drum audio files').setInputFiles(names.map((name) => tone(name)));
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
  for (const name of names)
    await review.getByLabel(`Destination for ${name}`, { exact: true }).selectOption('unassigned');
  await applyAudioImport(page);
  await lookAtFiles(page).uncheck();
  await expect(waiting(page).getByRole('listitem')).toHaveCount(names.length);
}

test.describe('the pad for the next file', () => {
  const next = (page: Page) =>
    page.getByLabel('choose drum audio files').setInputFiles(tone('next.wav'));

  test('is the one that a person pressed, without a question', async ({ page }) => {
    await openDemoKit(page);
    await press(page, 24);
    await next(page);
    await expect(heading(page)).toHaveText('next.wav');
    await expect(editor(page).getByText('Pad 24, guiro', { exact: true })).toBeVisible();
  });

  test('is still that one when its sound is removed', async ({ page }) => {
    await openDemoKit(page);
    await press(page, 13);
    await editor(page).getByRole('button', { name: 'Remove →', exact: true }).click();
    await kitAction(page, 'ok');
    await expectDrumLoaded(page, 9);
    await next(page);
    await expect(heading(page)).toHaveText('next.wav');
    await expect(editor(page).getByText('Pad 13, low tom', { exact: true })).toBeVisible();
  });

  test('is still that one when something changes elsewhere', async ({ page }) => {
    await openDemoKit(page);
    await press(page, 3);
    await editor(page).getByRole('button', { name: 'Remove →', exact: true }).click();
    await kitAction(page, 'ok');
    await press(page, 24);
    await undo(page);
    await expectDrumLoaded(page, 10);
    await next(page);
    await expect(heading(page)).toHaveText('next.wav');
    await expect(editor(page).getByText('Pad 24, guiro', { exact: true })).toBeVisible();
  });

  const endings: [string, (page: Page) => Promise<void>][] = [
    [
      'the Undo of a move',
      async (page) => {
        await press(page, 1);
        await moveTo(page, 24);
        await expect(editor(page).getByText('Pad 24, guiro', { exact: true })).toBeVisible();
        await undo(page);
        await expect(editor(page).getByText('Pad 1, kick', { exact: true })).toBeVisible();
      },
    ],
    [
      'Clear all sounds',
      async (page) => {
        await press(page, 24);
        await kitAction(page, 'Clear all sounds');
        await kitAction(page, 'ok');
        await expectDrumLoaded(page, 0);
      },
    ],
    [
      'Reset whole instrument',
      async (page) => {
        await press(page, 24);
        await kitAction(page, 'Reset whole instrument');
        await kitAction(page, 'ok');
        await expectDrumLoaded(page, 0);
      },
    ],
    [
      'the reset of a kit that is empty already',
      async (page) => {
        await undo(page);
        await expectDrumLoaded(page, 0);
        await kitAction(page, 'Open the empty kit →');
        await press(page, 24);
        await kitAction(page, 'Reset whole instrument');
        await kitAction(page, 'ok');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      },
    ],
    [
      'another project',
      async (page) => {
        const file = await backup(page);
        await press(page, 24);
        await openBackup(page, file);
        await expect(openedBackup(page)).toBeVisible();
        await expectDrumLoaded(page, 10);
      },
    ],
  ];
  for (const [name, end] of endings)
    test(`is the first free one again after ${name}`, async ({ page }) => {
      await openDemoKit(page);
      await end(page);
      await next(page);
      await expect(heading(page)).toHaveText('next.wav');
      await expect(editor(page).getByText(/^Pad (1, kick|2, kick alt)$/)).toBeVisible();
      await expect(page.getByRole('dialog', { name: 'Import audio', exact: true })).toHaveCount(0);
    });
});

test('a number that is being typed stays with its sound when another pad is pressed', async ({
  page,
}) => {
  await openDemoKit(page);
  const start = drumSound(page).getByLabel('Playback start (seconds)', { exact: true }),
    end = drumSound(page).getByLabel('Playback end (seconds)', { exact: true });
  await press(page, 1);
  const firstEnd = Number(await end.inputValue());
  await press(page, 3);
  const secondEnd = Number(await end.inputValue());
  expect(secondEnd).not.toBe(firstEnd);

  // The keyboard chooses its pad when it goes down, which is before the field loses the focus.
  await press(page, 1);
  await start.click();
  await start.press('ControlOrMeta+a');
  await page.keyboard.type('0.05');
  await press(page, 3);
  await expect(editor(page).getByText('Pad 3, snare', { exact: true })).toBeVisible();
  await expect(start).toHaveValue('0');
  await expect(end).toHaveValue(String(secondEnd));

  // Too long for either sound: it is the end of the one that it was typed for.
  await end.click();
  await end.press('ControlOrMeta+a');
  await page.keyboard.type('0.1');
  await press(page, 2);
  await expect(heading(page)).toHaveText('No sound assigned');
  await press(page, 1);
  await expect(start).toHaveValue('0.05');
  await expect(end).toHaveValue(String(firstEnd));
  await end.click();
  await end.press('ControlOrMeta+a');
  await page.keyboard.type('99');
  await press(page, 3);
  await expect(start).toHaveValue('0');
  await expect(end).toHaveValue('0.1');
  await press(page, 1);
  await expect(end).toHaveValue(String(firstEnd));
});

test('a typed number and the slider that is pressed right after it are two steps of Undo', async ({
  page,
}) => {
  await openDemoKit(page);
  const start = drumSound(page).getByLabel('Playback start (seconds)', { exact: true }),
    gain = drumSound(page).getByRole('slider', { name: 'Gain', exact: true });
  await press(page, 1);
  const before = await gain.inputValue();
  await start.click();
  await start.press('ControlOrMeta+a');
  await page.keyboard.type('0.05');
  await gain.scrollIntoViewIfNeeded();
  const box = (await gain.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.9, box.y + box.height / 2);
  await expect(gain).not.toHaveValue(before);
  await undo(page);
  await expect(gain).toHaveValue(before);
  await expect(start).toHaveValue('0.05');
  await undo(page);
  await expect(start).toHaveValue('0');
});

test.describe('a file that arrives while a window is open', () => {
  /** A file for pad 2 is chosen, and its reading waits until the test lets it go on. */
  const startSlowFile = async (page: Page) => {
    await holdFile(page, 'slow.wav');
    await openDemoKit(page);
    await press(page, 2);
    await page.getByLabel('choose drum audio files').setInputFiles(tone('slow.wav'));
    await isHeld(page);
    await press(page, 1);
  };
  const letItArrive = async (page: Page) => {
    await letGo(page);
    await expect(
      page.getByRole('region', {
        name: 'Drum pad instrument, 11 of 24 loaded',
        includeHidden: true,
      }),
    ).toHaveCount(1);
  };

  for (const view of ['Focus', 'Table'] as const)
    test(`does not get what is set in Trim, opened in ${view}`, async ({ page }) => {
      await startSlowFile(page);
      const name = (await heading(page).textContent())!;
      if (view === 'Table') await kitAction(page, 'Table');
      if (view === 'Focus')
        await editor(page).getByRole('button', { name: 'Trim', exact: true }).click();
      else
        await page
          .locator('.drum-sample-table')
          .getByRole('button', { name: 'Zoom and edit waveform', exact: true })
          .first()
          .click();
      const zoom = page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
      await zoom.getByLabel('Playback start frames', { exact: true }).fill('2205');
      const end = await zoom.getByLabel('Playback end frames', { exact: true }).inputValue();
      await letItArrive(page);
      await expect(zoom.getByLabel('Playback start frames', { exact: true })).toHaveValue('2205');
      await expect(zoom.getByLabel('Playback end frames', { exact: true })).toHaveValue(end);
      await zoom.getByRole('button', { name: 'Save markers', exact: true }).click();
      await expect(zoom).toBeHidden();
      if (view === 'Table') await kitAction(page, 'Focus');
      // Now it is its turn to be shown.
      await expect(heading(page)).toHaveText('slow.wav');
      await expect(range(page)).toHaveText('0.000–0.100 s');
      await press(page, 1);
      await expect(heading(page)).toHaveText(name);
      await expect(range(page)).toHaveText(/^0\.050–/);
    });

  test('does not get what is set in Sample options', async ({ page }) => {
    await startSlowFile(page);
    const name = (await heading(page).textContent())!,
      mode = drumSound(page).getByRole('combobox', { name: 'Play mode', exact: true });
    await kitAction(page, 'Table');
    await openOptions(page);
    const options = page.getByRole('dialog', { name: 'Sample options', exact: true });
    await options.getByRole('combobox').selectOption('gate');
    await letItArrive(page);
    await expect(options.getByRole('combobox')).toHaveValue('gate');
    await options.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(options).toBeHidden();
    await kitAction(page, 'Focus');
    await expect(heading(page)).toHaveText('slow.wav');
    await expect(mode).toHaveValue('oneshot');
    await press(page, 1);
    await expect(heading(page)).toHaveText(name);
    await expect(mode).toHaveValue('gate');
  });
});

test.describe('a file that replaces the sound of an open window', () => {
  /** The sound of pad 1 is moved to pad 2, which was free when a file was chosen for it. */
  const startFileForUsedPad = async (page: Page) => {
    await holdFile(page, 'slow.wav');
    await openDemoKit(page);
    await press(page, 2);
    await page.getByLabel('choose drum audio files').setInputFiles(tone('slow.wav'));
    await isHeld(page);
    await press(page, 1);
    const name = (await heading(page).textContent())!;
    await moveTo(page, 2);
    await expect(editor(page).getByText('Pad 2, kick alt', { exact: true })).toBeVisible();
    return name;
  };
  const replacePad2 = async (page: Page) => {
    await letGo(page);
    const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
    const destination = review.getByLabel('Destination for slow.wav', { exact: true });
    await expect(destination).toHaveValue('unassigned');
    await destination.selectOption('replace:1');
    await applyAudioImport(page);
  };
  /** The sound is with those without a pad now, and it is the only one there. */
  const showMoved = async (page: Page, name: string) => {
    await expect(heading(page)).toHaveText('slow.wav');
    await waiting(page).getByRole('button', { name, exact: true }).click();
    await expect(heading(page)).toHaveText(name);
  };

  test('leaves what is set in Sample options, and it is saved with its sound', async ({ page }) => {
    const name = await startFileForUsedPad(page);
    await kitAction(page, 'Table');
    await openOptions(page);
    const options = optionsDialog(page);
    await options.getByRole('combobox').selectOption('gate');
    await options.getByRole('button', { name: 'Zoom waveform', exact: true }).click();
    await startFrames(page).fill('2205');
    // The note about the file that is being read waits while a window is open.
    await expect(page.getByText('Adding sample to selected pad…')).toBeHidden();
    await zoomDialog(page).getByRole('button', { name: 'Save markers', exact: true }).click();
    // And one that is moved in Trim, but not saved to the options yet.
    await options.getByRole('button', { name: 'Zoom waveform', exact: true }).click();
    await startFrames(page).fill('4410');
    await replacePad2(page);
    await expect(startFrames(page)).toHaveValue('4410');
    await expect(startFrames(page)).toBeFocused();
    await zoomDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(options.getByRole('combobox')).toHaveValue('gate');
    await options.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(options).toBeHidden();
    await kitAction(page, 'Focus');
    await showMoved(page, name);
    await expect(
      drumSound(page).getByRole('combobox', { name: 'Play mode', exact: true }),
    ).toHaveValue('gate');
    await expect(range(page)).toHaveText(/^0\.050–/);
  });

  test('gives the focus to Trim, also when its Pause was held and the sound has ended', async ({
    page,
  }) => {
    await holdFile(page, 'slow.wav');
    await gotoWorkspace(page, 'drum');
    await drumAdvanced(page).click();
    await press(page, 1);
    await page.getByLabel('choose drum audio files').setInputFiles(tone('long.wav', 4));
    await expect(heading(page)).toHaveText('long.wav');
    await press(page, 2);
    await page.getByLabel('choose drum audio files').setInputFiles(tone('slow.wav'));
    await isHeld(page);
    await press(page, 1);
    await moveTo(page, 2);
    await editor(page).getByRole('button', { name: 'Trim', exact: true }).click();
    const control = (name: string) =>
      zoomDialog(page).getByRole('button', { name, exact: true, includeHidden: true });
    await control('Play').click();
    await control('Pause').focus();
    await expect(control('Pause')).toBeFocused();
    await letGo(page);
    const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
    await review.getByLabel('Destination for slow.wav', { exact: true }).selectOption('unassigned');
    await expect(control('Pause')).toBeDisabled();
    await applyAudioImport(page);
    await expect(review).toBeHidden();
    await expect(zoomDialog(page).locator(':focus')).toHaveCount(1);
  });

  test('leaves the marker that is moved in Trim', async ({ page }) => {
    const name = await startFileForUsedPad(page);
    await editor(page).getByRole('button', { name: 'Trim', exact: true }).click();
    await startFrames(page).fill('2205');
    await replacePad2(page);
    await expect(startFrames(page)).toHaveValue('2205');
    // Trim is still open, so the focus is where it was there, not behind it.
    await expect(startFrames(page)).toBeFocused();
    await zoomDialog(page).getByRole('button', { name: 'Save markers', exact: true }).click();
    await showMoved(page, name);
    await expect(range(page)).toHaveText(/^0\.050–/);
  });
});

test('Save for all in the Trim of Sample options leaves what is not saved yet', async ({
  page,
}) => {
  await openDemoKit(page);
  await press(page, 1);
  await kitAction(page, 'Table');
  await openOptions(page);
  const options = optionsDialog(page);
  await options.getByRole('combobox').selectOption('gate');
  await options.getByRole('button', { name: 'Zoom waveform', exact: true }).click();
  await startFrames(page).fill('2205');
  await zoomDialog(page).getByRole('button', { name: 'Save for all…', exact: true }).click();
  await zoomDialog(page)
    .getByRole('button', { name: 'Replace markers on 10 samples', exact: true })
    .click();
  await expect(zoomDialog(page)).toBeHidden();
  await expect(options.getByRole('combobox')).toHaveValue('gate');
  await options.getByRole('button', { name: 'Save', exact: true }).click();
  await kitAction(page, 'Focus');
  await expect(
    drumSound(page).getByRole('combobox', { name: 'Play mode', exact: true }),
  ).toHaveValue('gate');
  for (const number of [1, 3]) {
    await press(page, number);
    await expect(range(page)).toHaveText(/^0\.050–/);
  }
});

test.describe('another project that is opened closes', () => {
  /** A backup is being read, and the kit has as many sounds as the one in it. */
  const startSlowBackup = async (page: Page) => {
    await holdFile(page, 'other.zip');
    await openDemoKit(page);
    const file = await backup(page);
    await press(page, 1);
    await moveTo(page, 2);
    await openBackup(page, file);
    await isHeld(page);
  };
  const askSaveForAll = async (page: Page) => {
    await startFrames(page).fill('2205');
    await zoomDialog(page).getByRole('button', { name: 'Save for all…', exact: true }).click();
    await expect(
      zoomDialog(page).getByRole('button', { name: 'Replace markers on 10 samples', exact: true }),
    ).toBeVisible();
  };
  const windows: [string, (page: Page) => Promise<void>][] = [
    [
      'Trim and its question',
      async (page) => {
        await editor(page).getByRole('button', { name: 'Trim', exact: true }).click();
        await askSaveForAll(page);
      },
    ],
    [
      'Trim of the table and its question',
      async (page) => {
        await kitAction(page, 'Table');
        await page
          .locator('.drum-sample-table')
          .getByRole('button', { name: 'Zoom and edit waveform', exact: true })
          .first()
          .click();
        await startFrames(page).fill('2205');
        await zoomDialog(page).getByRole('button', { name: 'Save for all…', exact: true }).click();
      },
    ],
    [
      'Sample options',
      async (page) => {
        await kitAction(page, 'Table');
        await openOptions(page);
        await optionsDialog(page).getByRole('combobox').selectOption('gate');
      },
    ],
    [
      'Sample options with its Trim and the question of that',
      async (page) => {
        await kitAction(page, 'Table');
        await openOptions(page);
        await optionsDialog(page)
          .getByRole('button', { name: 'Zoom waveform', exact: true })
          .click();
        await askSaveForAll(page);
      },
    ],
  ];
  for (const [name, open] of windows)
    test(name, async ({ page }) => {
      await startSlowBackup(page);
      await open(page);
      await letGo(page);
      await expect(openedBackup(page)).toBeAttached();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(
        page.getByText('Another project was opened. Nothing from the open window was saved.', {
          exact: true,
        }),
      ).toHaveCount(1);
      if (name.startsWith('Sample options')) {
        // The next one starts without the Trim that was open on top of it.
        await openOptions(page);
        await expect(optionsDialog(page).getByRole('combobox')).toHaveValue('oneshot');
        await expect(zoomDialog(page)).toHaveCount(0);
        await optionsDialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
      }
      const focus = page.getByRole('button', { name: 'Focus', exact: true });
      if (name !== 'Trim and its question') await focus.click();
      for (const number of [1, 3, 5]) {
        await press(page, number);
        await expect(range(page)).toHaveText(/^0\.000–/);
      }
    });
});

test('another project that is opened gets no sounds that were cut for the one before', async ({
  page,
}) => {
  await holdFile(page, 'other.zip');
  await openDemoKit(page);
  await openBackup(page, await backup(page));
  await isHeld(page);
  await openDrumSources(page);
  const choosing = page.waitForEvent('filechooser');
  await drumSource(page, 'Slice a recording').click();
  const outside = tone('outside.wav');
  // Silence before it, so that a beginning is heard.
  outside.buffer.fill(0, 44, 44 + 4800);
  await (await choosing).setFiles(outside);
  const slicer = page.getByRole('dialog', { name: 'slice audio' }),
    add = slicer.getByRole('button', { name: 'Add sounds to kit', exact: true });
  await expect(add).toBeEnabled();
  await letGo(page);
  await expect(openedBackup(page)).toBeAttached();
  await add.click();
  await expect(slicer.getByRole('alert')).toHaveText(
    /^Another project was opened\. These sounds were cut for the one before, so nothing was added\./,
  );
  await page.keyboard.press('Escape');
  await expect(slicer).toHaveCount(0);
  await expectDrumLoaded(page, 10);
});

test('another project that is opened ends the sound of a key that is held', async ({ page }) => {
  await page.addInitScript(() => {
    const { start, stop } = AudioBufferSourceNode.prototype;
    Reflect.set(window, '__sounds', []);
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      Reflect.get(window, '__sounds').push('started');
      return start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args: Parameters<typeof stop>) {
      Reflect.get(window, '__sounds').push('stopped');
      return stop.apply(this, args);
    };
  });
  const sounds = () => page.evaluate(() => Reflect.get(window, '__sounds') as string[]);
  await holdFile(page, 'other.zip');
  await openDemoKit(page);
  // It lasts as long as the backup takes to open.
  const long = tone('long.wav'),
    seconds = 60;
  long.buffer = Buffer.concat([long.buffer, Buffer.alloc(96_000 * seconds)]);
  long.buffer.writeUInt32LE(long.buffer.length - 8, 4);
  long.buffer.writeUInt32LE(long.buffer.length - 44, 40);
  const file = await backup(page);
  await press(page, 2);
  await page.getByLabel('choose drum audio files').setInputFiles(long);
  await expect(heading(page)).toHaveText('long.wav');
  await openBackup(page, file);
  await isHeld(page);
  await kitAction(page, 'Table');
  await page.locator('.drum-sample-table button[title="settings"]:enabled').nth(1).click();
  await optionsDialog(page).getByRole('combobox').selectOption('gate');
  await page.keyboard.down('p');
  await expect.poll(async () => (await sounds()).at(-1)).toBe('started');
  await letGo(page);
  await expect(optionsDialog(page)).toHaveCount(0);
  await expect.poll(async () => (await sounds()).at(-1)).toBe('stopped');
  await page.keyboard.up('p');
  await openOptions(page);
  await optionsDialog(page).getByRole('combobox').selectOption('gate');
  const before = (await sounds()).filter((it) => it === 'started').length;
  await page.keyboard.down('p');
  await expect
    .poll(async () => (await sounds()).filter((it) => it === 'started').length)
    .toBe(before + 1);
  await page.keyboard.up('p');
});

test('a phone that is turned keeps the window of the table, what is set in it and its sound', async ({
  page,
}) => {
  await openDemoKit(page);
  await press(page, 1);
  const name = (await heading(page).textContent())!,
    turn = (width: number, height: number) => page.setViewportSize({ width, height });
  await turn(844, 390);
  await kitAction(page, 'Table');
  const table = page.locator('.drum-sample-table'),
    settings = table.getByRole('button', { name: 'settings', exact: true }).first(),
    zoom = table.getByRole('button', { name: 'Zoom and edit waveform', exact: true }).first();
  await settings.press('Enter');
  const mode = optionsDialog(page).getByRole('combobox');
  await mode.selectOption('gate');
  await turn(390, 844);
  // Only the upright layout asks for a tap.
  const upright = page.getByRole('button', { name: 'tap to browse for audio file' }).first();
  await expect(upright).toBeAttached();
  await expect(mode).toHaveValue('gate');
  await turn(844, 390);
  await expect(upright).toHaveCount(0);
  await expect(mode).toHaveValue('gate');
  await optionsDialog(page).getByRole('button', { name: 'Save', exact: true }).click();
  // The button that opened it went with the other layout, and this one is in its place.
  await expect(settings).toBeFocused();
  await zoom.press('Enter');
  await startFrames(page).fill('2205');
  await turn(390, 844);
  await expect(upright).toBeAttached();
  await expect(startFrames(page)).toHaveValue('2205');
  await zoomDialog(page).getByRole('button', { name: 'Save markers', exact: true }).click();
  await expect(zoom).toBeFocused();
  await settings.press('Enter');
  await turn(844, 390);
  await expect(upright).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await kitAction(page, 'Focus');
  await expect(heading(page)).toHaveText(name);
  await expect(range(page)).toHaveText(/^0\.050–/);
  await expect(
    drumSound(page).getByRole('combobox', { name: 'Play mode', exact: true }),
  ).toHaveValue('gate');
});

test.describe('a phone that is touched', () => {
  test.use({ hasTouch: true });
  for (const what of ['the button of the waveform', 'the waveform itself'])
    test(`gives the focus back to that button when ${what} opened Trim and it was turned`, async ({
      page,
    }) => {
      await openDemoKit(page);
      await page.setViewportSize({ width: 844, height: 390 });
      await kitAction(page, 'Table');
      const table = page.locator('.drum-sample-table'),
        zoom = table.getByRole('button', { name: 'Zoom and edit waveform', exact: true }).first(),
        waveform = table.locator('canvas').first();
      await waveform.scrollIntoViewIfNeeded();
      if (what === 'the waveform itself') await waveform.tap({ position: { x: 10, y: 15 } });
      else await zoom.tap();
      await expect(zoomDialog(page)).toBeVisible();
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(
        page.getByRole('button', { name: 'tap to browse for audio file' }).first(),
      ).toBeAttached();
      await page.keyboard.press('Escape');
      await expect(zoomDialog(page)).toBeHidden();
      await expect(zoom).toBeFocused();
    });
});

test('a sound that was added is chosen when its check closes, although others were refused', async ({
  page,
}) => {
  await openDemoKit(page);
  await lookAtFiles(page).check();
  await press(page, 24);
  await page
    .getByLabel('choose drum audio files')
    .setInputFiles(['a.wav', 'b.wav', 'c.wav'].map((name) => tone(name)));
  const review = page.getByRole('dialog', { name: 'Import audio', exact: true }),
    add = review.getByRole('button', { name: ADD_SOUNDS }),
    include = (name: string) =>
      review.getByRole('checkbox', { name: `Include ${name}`, exact: true }),
    destination = (name: string) => review.getByLabel(`Destination for ${name}`, { exact: true });
  await destination('a.wav').selectOption('pad:1');
  for (const name of ['b.wav', 'c.wav']) await include(name).uncheck();
  await add.click();
  await expect(include('a.wav')).toHaveCount(0);
  for (const name of ['b.wav', 'c.wav']) {
    await include(name).check();
    await destination(name).selectOption('pad:3');
  }
  await add.click();
  await expect(review.getByRole('alert')).toContainText('The target pad is occupied');
  await page.keyboard.press('Escape');
  await expect(review).toBeHidden();
  await expect(heading(page)).toHaveText('a.wav');
  await expect(editor(page).getByText('Pad 2, kick alt', { exact: true })).toBeVisible();
});

test('Next and Previous give the focus to the name of the sound at the last and the first pad', async ({
  page,
}) => {
  await openDemoKit(page);
  const step = (name: string) => drumSound(page).getByRole('button', { name, exact: true });
  for (const [from, name, to] of [
    [23, 'Next pad', 'Pad 24, guiro'],
    [2, 'Previous pad', 'Pad 1, kick'],
  ] as const) {
    await press(page, from);
    await step(name).focus();
    await page.keyboard.press('Enter');
    await expect(editor(page).getByText(to, { exact: true })).toBeVisible();
    await expect(step(name)).toBeDisabled();
    await expect(heading(page)).toBeFocused();
  }
});

test('the closed line counts normalising and its level, and neither when it is off', async ({
  page,
}) => {
  await openDemoKit(page);
  const count = async () => {
    const text = (await drumAdvanced(page).textContent())!;
    return Number(/(\d+) changed/.exec(text)?.[1] ?? 0);
  };
  const before = await count();
  const settings = await openAdvanced(page, /Audio output and processing/);
  await settings.locator('#normalize-toggle_label').click();
  await expect.poll(count).toBe(before + 1);
  await settings.locator('#normalize-level').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(count).toBe(before + 2);
  await settings.locator('#normalize-toggle_label').click();
  await expect.poll(count).toBe(before);
});

test('Remove and Move or swap give the focus to the name of the chosen sound', async ({ page }) => {
  await openDemoKit(page);
  await press(page, 1);
  const moved = (await heading(page).textContent())!;
  await moveTo(page, 24);
  await expect(heading(page)).toHaveText(moved);
  await expect(heading(page)).toBeFocused();
  await editor(page).getByRole('button', { name: 'Remove →', exact: true }).click();
  await kitAction(page, 'ok');
  await expect(heading(page)).toHaveText('No sound assigned');
  await expect(heading(page)).toBeFocused();
});

test('after a sound without a pad is removed, the next sound is chosen', async ({ page }) => {
  await openDemoKit(page);
  await addWaiting(page, ['one.wav', 'two.wav']);
  await waiting(page).getByRole('button', { name: 'one.wav', exact: true }).click();
  const remove = async () => {
    await editor(page).getByRole('button', { name: 'Remove →', exact: true }).click();
    await kitAction(page, 'ok');
  };
  await remove();
  await expect(heading(page)).toHaveText('two.wav');
  await expect(heading(page)).toBeFocused();
  await remove();
  await expect(editor(page).getByText('Pad 1, kick', { exact: true })).toBeVisible();
  await expect(heading(page)).toBeFocused();
  await expect(waiting(page)).toHaveCount(0);
});

test('the table has the sounds without a pad, and moves one to a pad', async ({ page }) => {
  await openDemoKit(page);
  await addWaiting(page, ['one.wav', 'two.wav']);
  await kitAction(page, 'Table');
  await expect(page.getByText('2 sounds have no pad yet. Look under Advanced.')).toBeVisible();
  await expect(waiting(page)).toBeVisible();
  await waiting(page).getByRole('button', { name: 'two.wav', exact: true }).click();
  await waiting(page)
    .getByRole('combobox', { name: 'Move or swap with pad', exact: true })
    .selectOption('1');
  await expect(waiting(page).getByText('Pad 2 is empty.', { exact: false })).toBeVisible();
  await waiting(page).getByRole('button', { name: 'Move or swap', exact: true }).click();
  await expectDrumLoaded(page, 11);
  await expect(waiting(page).getByRole('listitem')).toHaveCount(1);
  await expect(waiting(page).getByRole('combobox')).toHaveCount(0);
  const kit = page.getByRole('heading', { name: 'your drum kit', exact: true });
  await expect(kit).toBeFocused();
  // The button of a row goes with its sound too.
  await page.locator('.drum-sample-table').getByTitle('clear', { exact: true }).first().click();
  await kitAction(page, 'ok');
  await expectDrumLoaded(page, 10);
  await expect(kit).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the keyboard turns to the pad that the app chose, and can be turned by hand', async ({
    page,
  }) => {
    await openDemoKit(page);
    const upper = page.getByRole('button', { name: 'Upper pads 13–24', exact: true }),
      lower = page.getByRole('button', { name: 'Lower pads 1–12', exact: true });
    await press(page, 12);
    await drumSound(page).getByRole('button', { name: 'Next pad', exact: true }).click();
    await expect(upper).toHaveAttribute('aria-pressed', 'true');
    await expect(pad(page, 13)).toHaveAttribute('aria-current', 'true');
    await lower.click();
    await expect(pad(page, 1)).toBeVisible();
    await lookAtFiles(page).check();
    await page.getByLabel('choose drum audio files').setInputFiles([tone('a.wav'), tone('b.wav')]);
    const review = page.getByRole('dialog', { name: 'Import audio', exact: true });
    await review.getByLabel('Destination for a.wav', { exact: true }).selectOption('pad:22');
    await review.getByLabel('Destination for b.wav', { exact: true }).selectOption('pad:23');
    await applyAudioImport(page);
    await expect(pad(page, 23)).toHaveAttribute('aria-current', 'true');
    await expect(upper).toHaveAttribute('aria-pressed', 'true');

    // Without the check of files: the first new pad is chosen, and its bank is in view.
    await lookAtFiles(page).uncheck();
    await page
      .getByLabel('choose drum audio files')
      .setInputFiles([tone('Clave.wav'), tone('Triangle.wav')]);
    await expect(heading(page)).toHaveText('Clave.wav');
    await expect(pad(page, 10)).toHaveAttribute('aria-current', 'true');
    await expect(lower).toHaveAttribute('aria-pressed', 'true');

    // The pad is chosen already, and its bank was turned away.
    await press(page, 2);
    await upper.click();
    await page.getByLabel('choose drum audio files').setInputFiles(tone('c.wav'));
    await expect(heading(page)).toHaveText('c.wav');
    await expect(lower).toHaveAttribute('aria-pressed', 'true');
  });
});
