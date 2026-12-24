import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Locator, type Page } from './control-audit-test';
import { downloadDevicePreset, gotoWorkspace } from './workspace-actions';

/** Notes without a sound. Between sounds the input of this instrument is digitally silent. */
const SILENT = [37];
/** The length of a sound follows its note, so an exported pad tells which note is on it. */
const seconds = (note: number) => 0.15 + (note - 36) * 0.15;

/** A drum machine inside the page, which answers MIDI on its own input. */
async function installDrumMachine(page: Page) {
  await page.addInitScript((silent) => {
    let play: ((note: number) => void) | undefined;
    const sent: number[] = [];
    Object.defineProperty(window, 'machineNotes', { value: sent });
    const getUserMedia = async () => {
      const context = new AudioContext({ sampleRate: 48_000 });
      await context.resume();
      const destination = context.createMediaStreamDestination(),
        // Keeps the input running, with nothing but zeros.
        nothing = new ConstantSourceNode(context, { offset: 0 });
      nothing.connect(destination);
      nothing.start();
      play = (note) => {
        if (silent.includes(note)) return;
        const now = context.currentTime,
          end = now + 0.15 + (note - 36) * 0.15,
          level = new GainNode(context, { gain: 0 }),
          voice = new OscillatorNode(context, { frequency: 200 + (note - 36) * 40 });
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(0.5, now + 0.005);
        level.gain.setValueAtTime(0.5, end - 0.005);
        level.gain.linearRampToValueAtTime(0, end);
        voice.connect(level).connect(destination);
        voice.start();
        voice.stop(end);
      };
      const track = destination.stream.getAudioTracks()[0],
        stop = track.stop.bind(track);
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
          { deviceId: 'machine', groupId: 'machine', kind: 'audioinput', label: 'Drum machine' },
        ],
        getSupportedConstraints: () => ({}),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
      },
    });
    class Output extends EventTarget {
      id = 'machine-midi';
      name = 'Drum machine';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        const [status, note, velocity] = Array.from(data);
        if ((status & 0xf0) !== 0x90 || !velocity) return;
        sent.push(note);
        play?.(note);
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
  }, SILENT);
}
const notes = (page: Page) =>
  page.evaluate(() => [...(Reflect.get(window, 'machineNotes') as number[])]);
async function openKit(page: Page, pads: number) {
  await page
    .getByRole('navigation', { name: 'Drum workflow', exact: true })
    .getByRole('button', { name: /Add sounds$/ })
    .click();
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await dialog.getByRole('button', { name: 'Record notes automatically' }).click();
  await dialog.getByRole('button', { name: 'Enable MIDI' }).click();
  await dialog.getByLabel('MIDI output').selectOption('machine-midi');
  await dialog.getByText('Optional timing details', { exact: true }).click();
  for (const [label, value] of [
    ['Number of pads', pads],
    ['Hold duration', 0.1],
    ['Release tail', 1.5],
    ['Between-note settling', 0],
  ] as const)
    await dialog.getByLabel(label, { exact: true }).fill(String(value));
  return dialog;
}
const startButton = (dialog: Locator) =>
  dialog.getByRole('button', { name: 'Start automatic recording' });
async function record(dialog: Locator) {
  await startButton(dialog).click();
  await expect(dialog.getByText(/^Finished\./)).toBeVisible({ timeout: 60_000 });
  await expect(startButton(dialog)).toBeEnabled();
}
/** For how long a 16-bit WAV file sounds, in seconds, without the quiet around it. */
function sounding(wav: Buffer) {
  const channels = wav.readUInt16LE(22),
    data = wav.indexOf('data') + 8;
  let first = -1,
    last = 0;
  expect(wav.readUInt16LE(34)).toBe(16);
  for (let at = data, frame = 0; at + 1 < wav.length; at += 2 * channels, frame += 1)
    if (Math.abs(wav.readInt16LE(at)) > 1_000) {
      if (first < 0) first = frame;
      last = frame;
    }
  return (last - first) / wav.readUInt32LE(24);
}
/** The pads of the exported preset, and how long each of them sounds. */
async function exportedPads(page: Page, name: string) {
  const field = page.getByRole('textbox', { name: 'Instrument name', exact: true });
  await field.fill(name);
  await field.blur();
  const path = await (await downloadDevicePreset(page)).path(),
    zip = await JSZip.loadAsync(await readFile(path)),
    entry = Object.values(zip.files).find((file) => file.name.endsWith('patch.json'))!,
    patch = JSON.parse(await entry.async('string')) as {
      regions: { lokey: number; hikey: number; sample: string }[];
    },
    result: Array<[number, number]> = [];
  for (const { lokey, hikey, sample } of patch.regions) {
    expect(hikey).toBe(lokey);
    const wav = await Object.values(zip.files)
      .find((file) => file.name.endsWith(sample))!
      .async('nodebuffer');
    result.push([lokey - 52, sounding(wav)]);
  }
  return result.sort(([a], [b]) => a - b);
}

test.setTimeout(90_000);

test('a kit with an empty note is recorded, checked, added and exported on the right pads', async ({
  page,
}) => {
  await installDrumMachine(page);
  await gotoWorkspace(page, 'drum');
  const dialog = await openKit(page, 4);
  await expect(dialog.getByRole('list', { name: 'Notes and pads' }).getByRole('listitem')).toHaveText([/^Pad 1, .*36.*empty/, /^Pad 2, .*37/, /^Pad 3, .*38/, /^Pad 4, .*39/]); // prettier-ignore
  // The sound check may hit the empty note, and goes on from there.
  await dialog.getByLabel('Pad for the test note').selectOption('37');
  await dialog.getByRole('button', { name: 'Play a test note' }).click();
  await expect(dialog.getByRole('status')).toContainText(/Pad 2, .*stayed silent/, {
    timeout: 20_000,
  });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Try the next pad' }).click();
  await expect(dialog.getByRole('status')).toContainText('Sound check passed on pad 3', {
    timeout: 20_000,
  });
  await record(dialog);
  expect(await notes(page)).toEqual([37, 38, 36, 37, 38, 39]);
  await expect(dialog.getByText('Finished. 3 notes of 4 recorded, 1 stayed silent.')).toBeVisible();
  await expect(dialog.getByRole('region', { name: 'Silent notes' })).toContainText('pad 2, ');
  await expect(dialog.locator('[data-pad-take]')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: '3 takes added' })).toBeVisible();
  // The pads are taken now, so the next run asks about them.
  await expect(dialog.getByRole('radio', { name: /^Keep/ })).not.toBeChecked();
  await expect(dialog.getByRole('radio', { name: /^Replace/ })).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const pads = await exportedPads(page, 'Machine');
  expect(pads.map(([pad]) => pad)).toEqual([1, 3, 4]);
  for (const [pad, length] of pads)
    expect(Math.abs(length - seconds(35 + pad)), `pad ${pad}`).toBeLessThan(0.05);
});

test('it fits small screens and large text, and works with the keyboard', async ({ page }) => {
  await installDrumMachine(page);
  await gotoWorkspace(page, 'drum');
  const dialog = await openKit(page, 2);
  await startButton(dialog).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('button', { name: 'Stop automatic recording' })).toBeFocused();
  await expect(dialog.getByText(/^Finished\./)).toBeVisible({ timeout: 60_000 });
  await expect(startButton(dialog)).toBeFocused();
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: '1 take added' })).toBeVisible();
  await dialog.getByRole('radio', { name: /^Replace/ }).check();
  await record(dialog);
  // Both boxes that a take can have: a sound to replace, and another take for the pad.
  await record(dialog);
  await expect(dialog.locator('[data-pad-take]')).toHaveCount(2);
  await dialog
    .getByRole('checkbox', { name: /^Select take/ })
    .last()
    .check();
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(1);
  await expect(dialog.getByRole('alert')).toContainText('meant for pad 1');
  const parts = dialog.locator(
    '.studio-kit-capture, .studio-kit-check, .studio-pad-take, .studio-pad-refusal',
  );
  await expect(parts).toHaveCount(5);
  for (const [width, percent] of [
    [1280, 100],
    [390, 100],
    [320, 100],
    [390, 200],
    [320, 200],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
    for (const part of await parts.all()) {
      await part.scrollIntoViewIfNeeded();
      const layout = await part.evaluate((element) => {
        const outer = element.getBoundingClientRect(),
          size = (control: Element) => {
            const { width, height } = control.getBoundingClientRect();
            return [control.textContent || control.getAttribute('aria-label'), Math.min(width, height)] as const; // prettier-ignore
          };
        return {
          left: outer.left,
          right: outer.right,
          spills: [element, ...element.querySelectorAll('*')]
            .filter((inner) => {
              const { right } = inner.getBoundingClientRect(),
                clipped =
                  inner.scrollWidth > inner.clientWidth + 1 &&
                  !['inline', 'contents'].includes(getComputedStyle(inner).display) &&
                  !inner.matches('input, select, option');
              return right > outer.right + 1 || clipped;
            })
            .map((inner) => inner.outerHTML.slice(0, 120)),
          targets: [
            ...element.querySelectorAll('button, summary, select, input[type="number"], label:has(input:is([type="radio"], [type="checkbox"]))'), // prettier-ignore
          ].map(size),
        };
      });
      const where = `at ${width} px, ${percent}%`;
      expect(layout.left, `left ${where}`).toBeGreaterThanOrEqual(0);
      expect(layout.right, `right ${where}`).toBeLessThanOrEqual(width);
      expect(layout.spills, `text ${where}`).toEqual([]);
      for (const [name, smallest] of layout.targets)
        expect(smallest, `${name} ${where}`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('the fields next to each other are level, also below a label of two lines', async ({
  page,
}) => {
  await installDrumMachine(page);
  await gotoWorkspace(page, 'drum');
  const dialog = await openKit(page, 2);
  for (const percent of [100, 200]) {
    await page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
    for (const width of [1280, 640, 600, 420, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const slanted = await dialog.locator('.studio-guided-fields').evaluateAll((grids) =>
        grids.flatMap((grid) => {
          const fields = [...grid.children].map((label) => ({
            row: Math.round(label.getBoundingClientRect().top),
            top: label.querySelector('input, select')!.getBoundingClientRect().top,
            name: label.querySelector('input, select')!.getAttribute('aria-label'),
          }));
          return fields.filter(({ row, top }) =>
            fields.some((other) => other.row === row && other.top < top - 1),
          );
        }),
      );
      expect(slanted, `at ${width} px, ${percent}%`).toEqual([]);
    }
  }
});
