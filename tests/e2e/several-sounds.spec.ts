import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Locator, type Page } from './control-audit-test';
import { downloadDevicePreset, expectMultisampleLoaded, gotoWorkspace } from './workspace-actions';

/** A page can stand still for some seconds on a loaded machine, as in `openWorkspace`. */
const OPENING = { timeout: 20_000 };
/** Counted from 1, as in the list. This program sounds an octave below each key. */
const LOW = 3;
/** What a browser tells of an input. */
interface Told {
  deviceId?: string;
  groupId?: string;
  label: string;
}
/** A synthesizer inside the page. Each program has a sound of its own, and MIDI selects it. */
async function installSynth(page: Page) {
  // WebKit loses pieces of a stream that goes to a device at another rate, several in ten seconds on
  // GitHub, also on a page without this application, and a take with several gaps gives no clear
  // note. At the rate of the device that is rare, so only there the synthesizer runs at that rate.
  // NOT proven in WebKit: an input at another rate than the device.
  const webkit = page.context().browser()?.browserType().name() === 'webkit';
  const synth = { low: LOW, rate: webkit ? undefined : 48_000 };
  await page.addInitScript(({ low, rate }) => {
    let play: ((note: number) => void) | undefined,
      release: (() => void) | undefined,
      program = 0;
    const notes: number[][] = [],
      control = { notes, storageFull: false, inputs: [] as Told[], opened: 0 };
    Object.defineProperty(window, 'synth', { value: control });
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (control.storageFull && this.name === 'presets')
        throw new DOMException('Full', 'QuotaExceededError');
      return add.apply(this, args);
    };
    const getUserMedia = async () => {
      const context = new AudioContext(rate ? { sampleRate: rate } : undefined);
      await context.resume();
      const destination = context.createMediaStreamDestination(),
        // An input is never quite silent, and always delivers audio.
        hum = new OscillatorNode(context, { frequency: 50 }),
        humLevel = new GainNode(context, { gain: 0.0003 });
      hum.connect(humLevel).connect(destination);
      hum.start();
      play = (note) => {
        const now = context.currentTime,
          key = program === low - 1 ? note - 12 : note,
          level = new GainNode(context, { gain: 0 }),
          voice = new OscillatorNode(context, { frequency: 440 * 2 ** ((key - 69) / 12) }),
          harmonics = [0, 1, 0.5, 0.3, 0.2].map((value, index) =>
            index > 1 ? value / (1 + program) : value,
          );
        voice.setPeriodicWave(
          context.createPeriodicWave(new Float32Array(5), Float32Array.from(harmonics)),
        );
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(0.25 + 0.05 * program, now + 0.01);
        voice.connect(level).connect(destination);
        voice.start();
        release = () => {
          level.gain.setTargetAtTime(0, context.currentTime, 0.03);
          voice.stop(context.currentTime + 0.4);
        };
      };
      const track = destination.stream.getAudioTracks()[0],
        stop = track.stop.bind(track),
        told = control.inputs[Math.min(control.opened, control.inputs.length - 1)];
      control.opened += 1;
      if (told) {
        const { label, ...ids } = told,
          getSettings = track.getSettings.bind(track);
        Object.defineProperty(track, 'label', { value: label });
        track.getSettings = () => ({ ...getSettings(), deviceId: '', groupId: '', ...ids });
      }
      track.stop = () => {
        stop();
        void context.close();
      };
      return destination.stream;
    };
    const events = new EventTarget();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia,
        enumerateDevices: async () => [
          { deviceId: 'synth', groupId: 'synth', kind: 'audioinput', label: 'Synth' },
        ],
        getSupportedConstraints: () => ({}),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
      },
    });
    class Output extends EventTarget {
      id = 'synth-midi';
      name = 'Synth';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        const [status, value, velocity] = Array.from(data);
        if ((status & 0xf0) === 0xc0) program = value;
        else if ((status & 0xf0) === 0x90 && velocity > 0) {
          notes.push([program + 1, value]);
          play?.(value);
        } else if ((status & 0xf0) === 0x80) release?.();
      }
      clear() {}
      async open() {
        return this;
      }
      async close() {
        return this;
      }
    }
    const output = new Output(),
      access = Object.assign(new EventTarget(), {
        inputs: new Map(),
        outputs: new Map([[output.id, output]]),
        sysexEnabled: false,
        onstatechange: null,
      });
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    });
  }, synth);
}
interface Synth {
  notes: number[][];
  storageFull: boolean;
  inputs: Told[];
  opened: number;
}
/** Program and note of everything that was played since the last time. */
const played = (page: Page) =>
  page.evaluate(() => (Reflect.get(window, 'synth') as Synth).notes.splice(0));
const fillStorage = (page: Page, full: boolean) =>
  page.evaluate((storageFull) => {
    (Reflect.get(window, 'synth') as Synth).storageFull = storageFull;
  }, full);

async function openRecorder(page: Page) {
  await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await expect(dialog).toBeVisible(OPENING);
  return dialog;
}
/**
 * With three notes: two that agree are enough to correct a sound, also when the browser lost pieces
 * of the third. With two notes, one such take takes the offer away, and rightly so.
 */
const THREE_NOTES = 6;
/** Opens the recorder with this instrument and two notes an octave apart, or more in between. */
async function connect(page: Page, step = 12) {
  const dialog = await openRecorder(page);
  await dialog.getByRole('button', { name: 'Enable MIDI' }).click();
  await dialog.getByLabel('MIDI output').selectOption('synth-midi');
  await dialog.getByText('Optional timing details', { exact: true }).click();
  for (const [label, value] of [
    ['Start note', 60],
    ['End note', 72],
    ['Note step', step],
    ['Hold duration', 0.9],
    ['Release tail', 0.5],
    ['Between-note settling', 0],
    // The audio of Firefox can stand still for some seconds on a loaded machine.
    ['Audio readiness timeout', 10],
  ] as const)
    await dialog.getByLabel(label, { exact: true }).fill(String(value));
  return dialog;
}
async function check(page: Page, dialog: Locator) {
  await dialog.getByRole('button', { name: 'Play a test note' }).click();
  await expect(dialog.getByText(/^Sound check passed/)).toBeVisible({ timeout: 20_000 });
  await played(page);
}
async function list(dialog: Locator, names: string[], byHand = false) {
  await dialog.getByRole('radio', { name: /^Several sounds/ }).check();
  for (const [index, name] of names.entries()) {
    const field = dialog.getByLabel(`Name of sound ${index + 1}`, { exact: true });
    if (!(await field.count())) await dialog.getByRole('button', { name: 'Add a sound' }).click();
    await field.fill(name);
  }
  if (byHand) await dialog.getByRole('radio', { name: /by hand$/ }).check();
  else await dialog.getByLabel('Loading time', { exact: true }).fill('0.1');
}
/** Exact, because “Download Bass” ends in the same words. */
const load = (page: Page, name: string) =>
  page.getByRole('button', { name: `Load ${name}`, exact: true });
const button = (dialog: Locator, name: string | RegExp) => dialog.getByRole('button', { name }),
  start = (dialog: Locator) => button(dialog, 'Start automatic recording').click(),
  stop = (dialog: Locator) => button(dialog, 'Stop automatic recording').click(),
  goOn = (dialog: Locator) => button(dialog, 'I have changed it, go on'),
  summary = (dialog: Locator) =>
    dialog.getByRole('region', { name: 'Result of the last recording' });
const heading = (dialog: Locator, name: string) =>
  expect(summary(dialog).getByRole('heading', { name })).toBeVisible({ timeout: 60_000 });

test.setTimeout(120_000);
// The one notice of the service worker comes over the lower buttons at any moment, also between
// finding “Record takes” and pressing it.
test.use({ serviceWorkers: 'block' });

test('three sounds become three presets, one is corrected, and it opens from the Library', async ({
  page,
}) => {
  await installSynth(page);
  await gotoWorkspace(page, 'multisample');
  const dialog = await connect(page, THREE_NOTES);
  await list(dialog, ['Bass', 'Lead', 'Low']);
  await expect(dialog.getByText(/^Records 3 sounds with 3 notes each/)).toBeVisible();
  await check(page, dialog);
  await start(dialog);
  await expect(button(dialog, 'Stop automatic recording')).toBeFocused();
  await expect(dialog.getByRole('heading', { name: /^Sound 2 of 3: “Lead”/ })).toBeVisible({
    timeout: 30_000,
  });
  await heading(dialog, 'All 3 sounds are saved in the Library');
  expect(await played(page)).toEqual(
    [1, 2, 3].flatMap((program) => [60, 66, 72].map((note) => [program, note])),
  );
  const sounds = summary(dialog).getByRole('listitem');
  await expect(sounds.nth(0)).toContainText('Saved as “Bass” with 3 notes.');
  await expect(sounds.nth(0).getByRole('button')).toHaveCount(0);
  await sounds.nth(2).getByRole('button', { name: 'Move 3 takes 1 octave lower' }).click();
  await expect(sounds.nth(2)).toContainText('3 takes were moved 1 octave lower.');
  // It is still there after the recorder was closed, and nothing came into the project.
  await button(dialog, 'Close').first().click();
  await expect(dialog).toBeHidden();
  await expectMultisampleLoaded(page, 0);
  await openRecorder(page);
  await expect(sounds).toHaveCount(3);
  await button(summary(dialog), 'Open the Library').click();
  await expect(dialog).toBeHidden();
  for (const name of ['Bass', 'Lead', 'Low']) await expect(load(page, name)).toBeVisible(OPENING);
  await load(page, 'Low').click();
  await expect(page.getByRole('region', { name: /Multisample instrument/ })).toBeVisible(OPENING);
  await expectMultisampleLoaded(page, 3);
  const path = await (await downloadDevicePreset(page)).path(),
    zip = await JSZip.loadAsync(await readFile(path)),
    entry = Object.values(zip.files).find((file) => file.name.endsWith('patch.json'))!,
    patch = JSON.parse(await entry.async('string')) as { regions: { 'pitch.keycenter': number }[] };
  expect(patch.regions.map((region) => region['pitch.keycenter']).sort((a, b) => a - b)).toEqual([
    48, 54, 60,
  ]);
});

test('by hand it waits with the focus on its question, and Stop there keeps what was saved', async ({
  page,
}) => {
  await installSynth(page);
  await gotoWorkspace(page, 'multisample');
  const dialog = await connect(page);
  await list(dialog, ['Bass', 'Lead', 'Pad'], true);
  await expect(
    dialog.getByText('Select “Bass” on your instrument before you start.'),
  ).toBeVisible();
  await check(page, dialog);
  await button(dialog, 'Start automatic recording').focus();
  await page.keyboard.press('Enter');
  await expect(goOn(dialog)).toBeFocused({ timeout: 30_000 });
  await expect(dialog.getByText('Change the sound on your instrument to “Lead”.')).toBeVisible();
  // Closing asks first, and the wait goes on.
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('alertdialog')).toContainText('already saved stay in the Library');
  await button(dialog, 'Resume recording').click();
  await expect(goOn(dialog)).toBeEnabled();
  await stop(dialog);
  await heading(dialog, '1 of 3 sounds is saved in the Library');
  await expect(summary(dialog).getByRole('heading', { level: 3 })).toBeFocused();
  expect(await played(page)).toEqual([[1, 60], [1, 72]]); // prettier-ignore
  await button(summary(dialog), /^Put 2 sounds/).click();
  await expect(dialog.getByLabel('Name of sound 1')).toHaveValue('Lead');
  await expect(dialog.getByLabel('Name of sound 1')).toBeFocused();
  // The instrument was asked to change its sound, so the earlier sound check no longer counts.
  await start(dialog);
  await expect(dialog.getByRole('alert').filter({ hasText: /^Check sound first/ })).toBeVisible();
  expect(await played(page)).toEqual([]);
  await check(page, dialog);
  await start(dialog);
  await goOn(dialog).click({ timeout: 30_000 });
  await heading(dialog, 'Both sounds are saved in the Library');
  await button(summary(dialog), 'Open the Library').click();
  for (const name of ['Bass', 'Lead', 'Pad']) await expect(load(page, name)).toBeVisible(OPENING);
});

test('a run with the default input ends when the browser takes another one, and only then', async ({
  page,
}) => {
  await installSynth(page);
  await gotoWorkspace(page, 'multisample');
  const dialog = await connect(page),
    mine = { deviceId: 'default', groupId: 'a', label: 'Default - Interface' },
    /** What is told of the inputs from the next one on. The last one stays. */
    tell = (...inputs: Told[]) =>
      page.evaluate((told) => {
        Object.assign(Reflect.get(window, 'synth') as Synth, { inputs: told, opened: 0 });
      }, inputs);
  await list(dialog, ['Bass', 'Lead']);
  await check(page, dialog);
  // One opening before each sound, and one for each of its notes.
  await tell(
    mine,
    { label: '' },
    { deviceId: 'id-1', label: 'Interface' },
    { groupId: 'a', label: 'INTERFACE (Built-in)' },
  );
  await start(dialog);
  await heading(dialog, 'Both sounds are saved in the Library');
  await check(page, dialog);
  await tell(mine, mine, mine, mine, mine, {
    ...mine,
    groupId: 'b',
    label: 'Default - Built-in Microphone',
  });
  await start(dialog);
  await heading(dialog, '1 of 2 sounds is saved in the Library');
  await expect(summary(dialog)).toContainText('The browser took another audio input');
  expect(await played(page)).toEqual([[1, 60], [1, 72], [2, 60]]); // prettier-ignore
});

test('Undo and Redo of the open project stay as they were, whatever comes of a run', async ({
  page,
}) => {
  await installSynth(page);
  await gotoWorkspace(page, 'multisample');
  let dialog = await connect(page);
  await button(dialog, 'Record first note only').click();
  await expect(dialog.getByRole('checkbox', { name: /^Select take/ })).toHaveCount(1, {
    timeout: 20_000,
  });
  await button(dialog, 'Add selected takes').click({ timeout: 20_000 });
  await expect(dialog.getByRole('status').filter({ hasText: '1 take added' })).toBeVisible();
  await button(dialog, 'Close').first().click();
  const undo = page.getByRole('button', { name: 'Undo', exact: true }),
    redo = page.getByRole('button', { name: 'Redo', exact: true }),
    back = async () => {
      await button(dialog, 'Close').first().click();
      await expect(dialog).toBeHidden();
      await expectMultisampleLoaded(page, 0);
      await expect(undo).toBeDisabled();
      await expect(redo).toBeEnabled();
      dialog = await openRecorder(page);
    };
  await expectMultisampleLoaded(page, 1);
  await undo.click();
  await expectMultisampleLoaded(page, 0);
  dialog = await openRecorder(page);
  await list(dialog, ['Bass', 'Lead']);
  await check(page, dialog);
  await start(dialog);
  await heading(dialog, 'Both sounds are saved in the Library');
  await back();

  await check(page, dialog);
  await start(dialog);
  await expect.poll(() => played(page), { timeout: 20_000 }).toEqual([[1, 60]]);
  await stop(dialog);
  await heading(dialog, 'None of 2 sounds are saved in the Library');
  await back();

  await fillStorage(page, true);
  await check(page, dialog);
  await start(dialog);
  await expect(summary(dialog)).toContainText('storage of this browser is full', {
    timeout: 30_000,
  });
  await expect(summary(dialog).getByRole('listitem').nth(1)).toContainText('Not started.');
  await fillStorage(page, false);
  await back();
  await button(dialog, 'Close').first().click();
  await redo.click();
  await expectMultisampleLoaded(page, 1);
});

test('the list, the run and the summary fit small screens and large text', async ({ page }) => {
  await installSynth(page);
  await gotoWorkspace(page, 'multisample');
  const dialog = await connect(page, THREE_NOTES),
    fits = async (selector: string, parts: number) => {
      const all = dialog.locator(selector);
      await expect(all).toHaveCount(parts);
      for (const [width, percent] of [
        [1280, 100],
        [390, 100],
        [320, 100],
        [390, 200],
        [320, 200],
      ]) {
        await page.setViewportSize({ width, height: 844 });
        await page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
        for (const part of await all.all()) {
          await part.scrollIntoViewIfNeeded();
          const layout = await part.evaluate((element) => {
            const outer = element.getBoundingClientRect();
            return {
              left: outer.left,
              right: outer.right,
              spills: [element, ...element.querySelectorAll('*')]
                .filter((inner) => {
                  if (inner.matches('.studio-sounds-told')) return false;
                  const { right } = inner.getBoundingClientRect(),
                    clipped =
                      inner.scrollWidth > inner.clientWidth + 1 &&
                      !['inline', 'contents'].includes(getComputedStyle(inner).display) &&
                      !inner.matches('input, legend');
                  return right > outer.right + 1 || clipped;
                })
                .map((inner) => inner.outerHTML.slice(0, 120)),
              targets: [
                ...element.querySelectorAll('button, input[type="text"], label:has(input:is([type="radio"], [type="checkbox"]))'), // prettier-ignore
              ].map((control) => {
                const { width, height } = control.getBoundingClientRect();
                return [control.textContent || control.getAttribute('aria-label'), Math.min(width, height)] as const; // prettier-ignore
              }),
            };
          });
          const where = `${selector} at ${width} px, ${percent}%`;
          expect(layout.left, `left ${where}`).toBeGreaterThanOrEqual(0);
          expect(layout.right, `right ${where}`).toBeLessThanOrEqual(width);
          expect(layout.spills, `text ${where}`).toEqual([]);
          for (const [name, smallest] of layout.targets)
            expect(smallest, `${name} ${where}`).toBeGreaterThanOrEqual(44);
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addStyleTag({ content: 'html{font-size:100% !important}' });
    };
  const long = 'A rather long name of a sound with Donaudampfschifffahrt';
  await list(dialog, ['Bass', long]);
  await dialog.getByRole('checkbox', { name: 'Select a bank as well' }).check();
  await dialog.getByLabel('Bank MSB of sound 1').fill('200');
  await dialog.getByLabel('Program of sound 2').fill('0');
  await fits('.studio-sounds, .studio-sounds-choice', 2);
  await dialog.getByRole('checkbox', { name: 'Select a bank as well' }).uncheck();
  await dialog.getByLabel('Program of sound 2').fill(String(LOW));
  await dialog.getByRole('radio', { name: /by hand$/ }).check();
  await check(page, dialog);
  await start(dialog);
  await expect(goOn(dialog)).toBeVisible({ timeout: 30_000 });
  await fits('.studio-sounds-run', 1);
  await stop(dialog);
  await heading(dialog, '1 of 2 sounds is saved in the Library');
  // With a sound that can be corrected, too.
  await dialog.getByRole('radio', { name: /program change$/ }).check();
  await check(page, dialog);
  await start(dialog);
  await expect(summary(dialog).getByRole('button', { name: /^Move 3/ })).toBeVisible({
    timeout: 60_000,
  });
  await fits('.studio-sounds-summary', 1);
  // What goes on with one sound asks first which sound the instrument is on.
  await dialog.getByRole('radio', { name: /^One sound/ }).check();
  await fits('.studio-sound-back', 1);
});
