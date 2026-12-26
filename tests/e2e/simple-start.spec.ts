import { expect, test, type Locator, type Page } from './control-audit-test';
import { installDrumMachine, installSynth } from './fake-instruments';
import { ADD_SOUNDS } from './import-helpers';
import { addButton, recorder, startButton } from './recorder-actions';
import { drumSource, instrumentSource } from './workspace-actions';

// How many clicks and choices a first result takes, from the launch page on. Listening counts, and the
// windows of the browser do not. The same ways are walked once more with the keyboard alone, where the
// focus always has to be seen and is never lost to the page.

test.skip(({ browserName }) => browserName !== 'chromium', 'The clicks are the same everywhere.');
test.describe.configure({ timeout: 240_000 });

/** A window or a page can take some seconds to open on a loaded machine. */
const OPENING = { timeout: 20_000 };
/** Whole kits and instruments are recorded in the time that they sound. */
const RECORDING = { timeout: 180_000 };

/** 16-bit mono: tones of these pitches in hertz, one after another, each a short hit. */
function wav(name: string, pitches: number[], seconds = 0.4) {
  const rate = 44_100,
    each = Math.round(rate * seconds),
    buffer = Buffer.alloc(44 + 2 * each * pitches.length);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(buffer.length - 44, 40);
  pitches.forEach((hertz, hit) => {
    for (let frame = 0; frame < each; frame += 1) {
      const time = frame / rate,
        // A few harmonics, so that the note of it can be heard.
        value = [1, 0.5, 0.25].reduce(
          (sum, level, index) => sum + level * Math.sin(2 * Math.PI * hertz * (index + 1) * time),
          0,
        );
      buffer.writeInt16LE(
        Math.round(12_000 * value * Math.exp((-6 * time) / seconds)),
        44 + 2 * (hit * each + frame),
      );
    }
  });
  return { name, mimeType: 'audio/wav', buffer };
}

/** What has the focus, whether a person can see that, and where. */
const focusNow = (page: Page) =>
  page.evaluate(() => {
    const element = document.activeElement;
    if (!element || element === document.body)
      return { what: 'the page', lost: true, seen: false, isHeading: false };
    const box = element.getBoundingClientRect(),
      // The mark can also be on the label or the card around a small control.
      marked = [element, element.parentElement!, element.nextElementSibling ?? element].some(
        (part) => {
          const { outlineStyle, outlineWidth } = getComputedStyle(part);
          return outlineStyle !== 'none' && parseFloat(outlineWidth) > 0;
        },
      );
    return {
      what: `${element.tagName} “${(element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 50)}”`,
      lost: false,
      // It is told to a screen reader, and takes no key, so it may have the focus without a mark.
      isHeading: /^H[1-6]$/.test(element.tagName),
      seen:
        marked && box.bottom > 0 && box.right > 0 && box.top < innerHeight && box.left < innerWidth,
    };
  });

/** Someone who counts every click and every choice. */
class Person {
  count = 0;
  constructor(
    readonly page: Page,
    readonly byKeyboard: boolean,
  ) {}
  /** Clicks it, or goes to it with Tab and presses a key. */
  async press(control: Locator, key: 'Enter' | 'Space' = 'Enter') {
    this.count += 1;
    await expect(control).toBeEnabled(OPENING);
    if (!this.byKeyboard) return control.click();
    if ((await control.getAttribute('type')) === 'radio') {
      // One of them takes the focus for all, and the arrows go round.
      const name = await control.getAttribute('name');
      await this.reach(this.page.locator(`input[type="radio"][name="${name}"]:checked`));
      for (let more = 5; more && !(await control.isChecked()); more -= 1) {
        await this.page.keyboard.press('ArrowDown');
        await this.sees();
      }
      return expect(control).toBeChecked();
    }
    await this.reach(control);
    await this.page.keyboard.press(key);
    await this.sees();
  }
  /** The focus is somewhere, also where the last press has led to. */
  private async sees() {
    await expect
      .poll(
        async () => {
          const { seen, isHeading, what } = await focusNow(this.page);
          return seen || isHeading ? 'seen' : what;
        },
        { message: 'the focus can be seen after the press', timeout: 10_000 },
      )
      .toBe('seen');
  }
  /** Chooses from a list. */
  async choose(list: Locator, option: string) {
    this.count += 1;
    await expect(list).toBeEnabled(OPENING);
    if (this.byKeyboard) {
      await this.reach(list);
      // The beginning of its name finds it.
      await this.page.keyboard.type(option);
    } else await list.selectOption({ label: option });
    await expect(list.locator('option:checked')).toHaveText(option);
  }
  /** Goes to a field, which is a click when the focus is not there yet, and types. */
  async type(field: Locator, text: string) {
    if (!(await field.evaluate((element) => element === document.activeElement))) {
      this.count += 1;
      if (this.byKeyboard) await this.reach(field);
      else await field.click();
    }
    await this.page.keyboard.press('ControlOrMeta+a');
    await this.page.keyboard.type(text);
    await expect(field).toHaveValue(text);
  }
  /** Presses a button that asks for files, and gives them to the browser. */
  async files(control: Locator, files: ReturnType<typeof wav>[]) {
    const asked = this.page.waitForEvent('filechooser');
    await this.press(control);
    await (await asked).setFiles(files);
  }
  private async reach(control: Locator) {
    const { page } = this;
    // What was pressed may have gone, and the app then says where the focus is.
    await expect
      .poll(async () => (await focusNow(page)).lost, 'the focus is somewhere')
      .toBe(false);
    for (let steps = 0; steps < 250; steps += 1) {
      const where = await control.evaluate((element) => {
        const focused = document.activeElement!;
        if (element === focused) return 'here';
        return element.compareDocumentPosition(focused) & Node.DOCUMENT_POSITION_FOLLOWING
          ? 'before'
          : 'after';
      });
      if (where === 'here') return;
      await page.keyboard.press(where === 'before' ? 'Shift+Tab' : 'Tab');
      await expect
        .poll(() => focusNow(page), { message: 'the focus can be seen', timeout: 2_000 })
        .toMatchObject({ lost: false, seen: true });
    }
    throw new Error(`Tab does not reach ${control}`);
  }
}

/** Nothing of “Advanced” is in the way at first, neither in a window nor in an editor. */
async function isClosed(place: Page | Locator, lines = 1) {
  const advanced = place.locator('details[data-advanced]').filter({ visible: true });
  await expect(advanced).toHaveCount(lines, OPENING);
  await expect(place.locator('details[data-advanced][open]')).toHaveCount(0);
}
async function connect(person: Person, dialog: Locator, instrument: string) {
  await expect(dialog).toBeVisible(OPENING);
  await isClosed(dialog);
  await person.press(
    dialog.locator('[data-connection]').getByRole('button', { name: 'Connect', exact: true }),
  );
  await person.choose(dialog.getByLabel('Sound comes from'), instrument);
  await person.choose(dialog.getByLabel('Notes go to (MIDI)'), instrument);
}
async function check(person: Person, dialog: Locator) {
  await person.press(dialog.getByRole('button', { name: 'Play a test note' }), 'Space');
  await person.press(dialog.getByRole('button', { name: 'Listen to it' }));
  await expect(dialog.getByRole('region', { name: '2. Check' })).toContainText(
    'You have heard it.',
    OPENING,
  );
}
async function download(person: Person) {
  const { page } = person,
    name = 'Download for OP-XY',
    dialog = page.getByRole('dialog', { name });
  await person.press(page.getByRole('button', { name, exact: true }));
  await expect(dialog).toBeVisible(OPENING);
  await isClosed(dialog);
  const saved = page.waitForEvent('download');
  await person.press(dialog.getByRole('button', { name, exact: true }));
  expect((await saved).suggestedFilename()).toMatch(/\.preset\.zip$/);
  await expect(dialog.getByRole('region', { name: 'Copy to OP-XY' })).toBeVisible();
}
const kit = (page: Page, count: number) =>
  page.getByRole('region', { name: `Drum pad instrument, ${count} of 24 loaded` });
const nameField = (page: Page) =>
  page.getByRole('textbox', { name: 'Instrument name', exact: true });
/** What the instrument that is open has: its recordings from the lowest, by name, and the key of each. */
async function hasRecordings(page: Page, recordings: [name: string, key: string][]) {
  await expect(
    page.getByRole('region', {
      name: new RegExp(`^Multisample instrument, ${recordings.length} `),
    }),
  ).toBeVisible(OPENING);
  await expect(page.getByLabel('Selected recording').locator('option')).toHaveText(
    // The list begins with the highest, and shows the ending of the file as well.
    [...recordings].reverse().map(([name, key]) => new RegExp(`^${name}\\.\\w+ · ${key}$`)),
  );
  await isClosed(page);
}
/** The notes that the app plays when nothing is changed. */
const NOTES = ['C2', 'F#2', 'C3', 'F#3', 'C4'].map((note): [string, string] => [note, note]);
const openKit = (person: Person) =>
  person.press(person.page.getByRole('button', { name: 'Open kit', exact: true }));
const chooseSource = (person: Person) =>
  person.press(person.page.getByRole('button', { name: 'Choose a source', exact: true }));

for (const width of [1280, 390])
  for (const byKeyboard of [false, true])
    test.describe(`${width} px, ${byKeyboard ? 'keyboard only' : 'clicks'}`, () => {
      let person: Person;
      test.beforeEach(({ page }) => {
        person = new Person(page, byKeyboard);
        return page.setViewportSize({ width, height: 844 });
      });
      const open = async (page: Page) => {
        await page.goto('/');
        await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeFocused();
      };

      test('eight files become a downloaded kit in 4', async ({ page }) => {
        await open(page);
        await openKit(person);
        await person.files(
          drumSource(page, 'Audio files'),
          ['kick', 'snare', 'rim', 'clap', 'hat closed', 'hat open', 'tom', 'crash'].map(
            (name, index) => wav(`${name}.wav`, [150 + 90 * index]),
          ),
        );
        await expect(kit(page, 8)).toBeVisible(OPENING);
        await isClosed(page);
        await download(person);
        expect(person.count).toBe(4);
      });

      test('a whole kit is recorded after 8, and on the screen after 9', async ({ page }) => {
        await installDrumMachine(page, [], 0.2);
        await open(page);
        await openKit(person);
        await person.press(drumSource(page, 'Record a whole kit'));
        const dialog = recorder(page, 'a whole kit');
        await connect(person, dialog, 'Drum machine');
        await check(person, dialog);
        await person.press(startButton(dialog));
        expect(person.count).toBe(8);
        await expect(addButton(dialog)).toBeEnabled(RECORDING);
        await person.press(addButton(dialog));
        await expect(dialog).toBeHidden();
        await expect(kit(page, 24)).toBeVisible(OPENING);
        await isClosed(page);
        expect(person.count).toBe(9);
      });

      test('the hits of a recording are on pads after 3', async ({ page }) => {
        await open(page);
        await openKit(person);
        await person.files(drumSource(page, 'Slice a recording'), [
          wav('hits.wav', [200, 300, 400], 0.5),
        ]);
        const dialog = page.getByRole('dialog', { name: 'slice audio' });
        await expect(dialog.getByText('Sound 1 of 3')).toBeVisible(OPENING);
        await isClosed(dialog);
        await person.press(dialog.getByRole('button', { name: 'Add sounds to kit' }));
        await expect(kit(page, 3)).toBeVisible(OPENING);
        await isClosed(page);
        expect(person.count).toBe(3);
      });

      test('four files become a downloaded instrument in 5', async ({ page }) => {
        await open(page);
        await chooseSource(person);
        await person.files(
          instrumentSource(page, 'Audio files'),
          [48, 55, 60, 67].map((note) =>
            wav(`Bass ${note}.wav`, [440 * 2 ** ((note - 69) / 12)], 1),
          ),
        );
        const dialog = page.getByRole('dialog', { name: 'Import audio' });
        await expect(dialog.getByRole('button', { name: ADD_SOUNDS })).toBeEnabled(OPENING);
        // Without an exclusion there is nothing behind such a line here.
        await isClosed(dialog, 0);
        await person.press(dialog.getByRole('button', { name: ADD_SOUNDS }));
        await expect(dialog).toBeHidden();
        await hasRecordings(page, [
          ['Bass 48', 'C2'],
          ['Bass 55', 'G2'],
          ['Bass 60', 'C3'],
          ['Bass 67', 'G3'],
        ]);
        await download(person);
        expect(person.count).toBe(5);
      });

      test('an instrument is recorded after 8, and on the screen after 9', async ({ page }) => {
        await installSynth(page);
        await open(page);
        await chooseSource(person);
        await person.press(instrumentSource(page, 'Record an instrument'));
        const dialog = recorder(page, 'an instrument');
        await connect(person, dialog, 'Synth');
        await check(person, dialog);
        await person.press(startButton(dialog));
        expect(person.count).toBe(8);
        await expect(addButton(dialog)).toBeEnabled(RECORDING);
        await person.press(addButton(dialog));
        await expect(dialog).toBeHidden();
        await hasRecordings(page, NOTES);
        expect(person.count).toBe(9);
      });

      test('two sounds are recorded in one run after 12, and one is opened from the Library with 2', async ({
        page,
      }) => {
        await installSynth(page);
        await open(page);
        await chooseSource(person);
        await person.press(instrumentSource(page, 'Record an instrument'));
        const dialog = recorder(page, 'an instrument');
        await connect(person, dialog, 'Synth');
        await person.press(dialog.locator('details[data-advanced] > summary'));
        await person.press(dialog.getByRole('radio', { name: /^Several sounds/ }));
        for (const [index, name] of ['Bass', 'Lead'].entries())
          await person.type(dialog.getByLabel(`Name of sound ${index + 1}`, { exact: true }), name);
        await check(person, dialog);
        await person.press(startButton(dialog));
        expect(person.count).toBe(12);
        const result = dialog.getByRole('region', { name: 'Result of the last recording' });
        await expect(
          result.getByRole('heading', { name: 'Both sounds are saved in the Library' }),
        ).toBeVisible(RECORDING);
        await person.press(dialog.getByRole('button', { name: 'Close', exact: true }).first());
        await expect(dialog).toBeHidden();

        await open(page);
        const before = person.count;
        await person.press(page.getByRole('button', { name: 'Library', exact: true }));
        await person.press(page.getByRole('button', { name: 'Load Bass', exact: true }));
        await hasRecordings(page, NOTES);
        await expect(nameField(page)).toHaveValue('Bass');
        expect(person.count - before).toBe(2);
      });

      test('how to copy it to the device is 1 away', async ({ page }) => {
        await open(page);
        await person.press(page.getByRole('button', { name: 'Copy to OP-XY', exact: true }));
        await expect(page.getByRole('heading', { level: 1, name: 'Copy to OP-XY' })).toBeVisible();
        await expect(page.getByText(/^Unzip the downloaded ZIP file/)).toBeVisible();
        expect(person.count).toBe(1);
      });
    });
