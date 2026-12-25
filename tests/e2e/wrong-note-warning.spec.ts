import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Locator, type Page } from './control-audit-test';
import { heardNotes, tapInputs } from './sound-gaps';
import { downloadDevicePreset, expectMultisampleLoaded, gotoWorkspace } from './workspace-actions';

/**
 * An instrument inside the page: it answers MIDI on its own input, an octave below each key.
 *
 * WebKit loses pieces of most streams between two audio contexts on a busy machine. There the
 * instrument plays inside the context that listens, in place of its stream, so nothing can be lost.
 */
async function installLowInstrument(page: Page) {
  const isWebkit = page.context().browser()?.browserType().name() === 'webkit';
  await page.addInitScript((playsInside) => {
    let play: ((note: number) => void) | undefined, release: (() => void) | undefined;
    const sent: number[] = [];
    Object.defineProperty(window, 'instrumentNotes', { value: sent });
    const instrument = (context: BaseAudioContext) => {
      const sound = new GainNode(context),
        // An input is never quite silent, and always delivers audio.
        hum = new OscillatorNode(context, { frequency: 50 }),
        humLevel = new GainNode(context, { gain: 0.0003 });
      hum.connect(humLevel).connect(sound);
      hum.start();
      play = (note) => {
        const now = context.currentTime,
          level = new GainNode(context, { gain: 0 }),
          wave = context.createPeriodicWave(
            new Float32Array(5),
            Float32Array.from([0, 1, 0.5, 0.3, 0.2]),
          ),
          voice = new OscillatorNode(context, {
            frequency: 440 * 2 ** ((note - 12 - 69) / 12),
          });
        voice.setPeriodicWave(wave);
        level.gain.setValueAtTime(0, now);
        level.gain.linearRampToValueAtTime(0.4, now + 0.01);
        voice.connect(level).connect(sound);
        voice.start();
        release = () => {
          level.gain.setTargetAtTime(0, context.currentTime, 0.03);
          voice.stop(context.currentTime + 0.4);
        };
      };
      return sound;
    };
    if (playsInside)
      AudioContext.prototype.createMediaStreamSource = function () {
        return instrument(this) as unknown as MediaStreamAudioSourceNode;
      };
    const getUserMedia = async () => {
      const context = new AudioContext({ sampleRate: 48_000 });
      await context.resume();
      const destination = context.createMediaStreamDestination();
      if (!playsInside) instrument(context).connect(destination);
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
          {
            deviceId: 'low-instrument',
            groupId: 'low',
            kind: 'audioinput',
            label: 'Low instrument',
          },
        ],
        getSupportedConstraints: () => ({}),
        addEventListener: events.addEventListener.bind(events),
        removeEventListener: events.removeEventListener.bind(events),
      },
    });
    class Output extends EventTarget {
      id = 'low-instrument-midi';
      name = 'Low instrument';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        const [status, note, velocity] = Array.from(data);
        if ((status & 0xf0) === 0x90 && velocity > 0) {
          sent.push(note);
          play?.(note);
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
  }, isWebkit);
}
/** Records the range and waits for the end of the run, whatever came of it. */
async function runRange(page: Page, start: number, end: number, hold = 0.9) {
  await gotoWorkspace(page, 'multisample');
  await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await dialog.getByRole('button', { name: 'Enable MIDI' }).click();
  await dialog.getByLabel('MIDI output').selectOption('low-instrument-midi');
  await dialog.getByText('Optional timing details', { exact: true }).click();
  for (const [label, value] of [
    ['Start note', start],
    ['End note', end],
    ['Note step', 12],
    ['Hold duration', hold],
    ['Release tail', 0.5],
    ['Between-note settling', 0],
  ] as const)
    await dialog.getByLabel(label, { exact: true }).fill(String(value));
  await dialog.getByRole('button', { name: 'Start automatic recording' }).click();
  const stop = dialog.getByRole('button', { name: 'Stop automatic recording' });
  await expect(stop).toBeEnabled();
  await expect(stop).toBeDisabled({ timeout: 60_000 });
  return dialog;
}
const expectTakes = (dialog: Locator, count: number) =>
  expect(dialog.locator('input[aria-label^="Root note for take"]')).toHaveCount(count);
async function recordRange(page: Page, start: number, end: number, hold?: number) {
  const dialog = await runRange(page, start, end, hold);
  await expectTakes(dialog, (end - start) / 12 + 1);
  return dialog;
}
const keys = (dialog: Locator) =>
  dialog
    .locator('input[aria-label^="Root note for take"]')
    .evaluateAll((nodes) => nodes.map((node) => Number((node as HTMLInputElement).value)));

/** What this instrument plays for a key. */
const frequencyOf = (key: number) => 440 * 2 ** ((key - 12 - 69) / 12);

/**
 * Records C2 to C4, and again if the browser damaged the sound on its way in, three times at most.
 * Whether it did is measured on the input itself, and does not depend on what the application
 * answered: a run that failed with a whole sound is not repeated.
 */
async function recordWholeSound(page: Page) {
  const taps = await tapInputs(page),
    held = 0.9;
  for (let times = 1; ; times += 1) {
    const dialog = await runRange(page, 48, 72, held),
      { notes, stoodStill } = heardNotes(await taps(), [48, 60, 72].map(frequencyOf), held),
      isDamaged = stoodStill > 0.05 || notes.some(({ gaps }) => gaps);
    test.info().annotations.push({
      type: 'measured',
      description: `recording ${times}: ${notes.map(({ worst, gaps }) => `${gaps} gaps (${worst.toFixed(3)})`).join(', ')}, stood still ${stoodStill.toFixed(3)} s`,
    });
    if (isDamaged && times < 3) continue;
    await expectTakes(dialog, 3);
    return dialog;
  }
}

test.setTimeout(120_000);

test('a run that sounds an octave low is told, corrected together, and exported on the right keys', async ({
  page,
}) => {
  await installLowInstrument(page);
  const dialog = await recordWholeSound(page),
    warnings = dialog.locator('[data-wrong-note]'),
    all = dialog.getByRole('group', { name: 'Notes that differ' });
  await expect(warnings).toHaveCount(3, { timeout: 30_000 });
  await expect(warnings.first()).toContainText(
    'C2 was sent, but this take sounds like C1, 1 octave lower.',
  );
  await expect(all).toContainText('octave or transpose setting');
  expect(await keys(dialog)).toEqual([48, 60, 72]);
  await all.getByRole('button', { name: 'Move 3 takes 1 octave lower' }).focus();
  await page.keyboard.press('Enter');
  await expect(warnings).toHaveCount(0);
  await expect.poll(() => keys(dialog)).toEqual([36, 48, 60]);
  await expect(dialog.getByRole('heading', { name: 'Review tray' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog.getByRole('status').filter({ hasText: '3 takes added' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expectMultisampleLoaded(page, 3);
  const name = page.getByRole('textbox', { name: 'Instrument name', exact: true });
  await name.fill('Low instrument');
  await name.blur();
  const path = await (await downloadDevicePreset(page)).path(),
    zip = await JSZip.loadAsync(await readFile(path)),
    entry = Object.values(zip.files).find(({ name }) => name.endsWith('patch.json'))!,
    patch = JSON.parse(await entry.async('string')) as {
      regions: { 'pitch.keycenter': number; lokey: number; hikey: number }[];
    };
  expect(patch.regions.map((r) => [r['pitch.keycenter'], r.lokey, r.hikey])).toEqual([
    [36, 0, 36],
    [48, 37, 48],
    [60, 49, 127],
  ]);
  expect(await page.evaluate(() => Reflect.get(window, 'instrumentNotes'))).toEqual([48, 60, 72]);
});

test('the warning fits small screens and large text, and one take is corrected alone', async ({
  page,
}) => {
  await installLowInstrument(page);
  const dialog = await recordRange(page, 60, 72),
    boxes = dialog.locator('.studio-heard-notes, .studio-heard-note');
  await expect(boxes).toHaveCount(3, { timeout: 30_000 });
  // The key of the first take is free only after the second one has left it: this is refused.
  await dialog.getByRole('button', { name: 'Move to C3', exact: true }).click();
  await expect(boxes.getByRole('alert')).toContainText('Nothing was changed.');
  expect(await keys(dialog)).toEqual([60, 72]);
  // A second run has its own line and button in the same box.
  await dialog.getByLabel('End note', { exact: true }).fill('96');
  await dialog.getByLabel('Start note', { exact: true }).fill('84');
  await dialog.getByRole('button', { name: 'Start automatic recording' }).click();
  await expect(boxes).toHaveCount(5, { timeout: 60_000 });
  for (const notes of ['C3 and C4', 'C5 and C6'])
    await expect(
      dialog.getByRole('button', { name: `Move 2 takes for ${notes} 1 octave lower` }),
    ).toBeVisible();
  for (const [width, percent] of [
    [390, 100],
    [320, 100],
    [390, 200],
  ]) {
    await page.setViewportSize({ width, height: 844 });
    await page.addStyleTag({ content: `html{font-size:${percent}% !important}` });
    for (const box of await boxes.all()) {
      await box.scrollIntoViewIfNeeded();
      const layout = await box.evaluate((element) => {
        const outer = element.getBoundingClientRect();
        return {
          left: outer.left,
          right: outer.right,
          spills: [element, ...element.querySelectorAll('*')].some((part) => {
            const inner = part.getBoundingClientRect();
            return (
              part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== 'inline'
            ) || inner.right > outer.right + 1; // prettier-ignore
          }),
          buttons: [...element.querySelectorAll('button')].map((button) => {
            const { width, height } = button.getBoundingClientRect();
            return Math.min(width, height);
          }),
        };
      });
      expect(layout.left, `left at ${width} px, ${percent}%`).toBeGreaterThanOrEqual(0);
      expect(layout.right, `right at ${width} px, ${percent}%`).toBeLessThanOrEqual(width);
      expect(layout.spills, `text at ${width} px, ${percent}%`).toBe(false);
      for (const size of layout.buttons) expect(size).toBeGreaterThanOrEqual(44);
    }
  }
  await dialog.getByRole('button', { name: 'Move to C2', exact: true }).click();
  await expect.poll(() => keys(dialog)).toEqual([48, 72, 84, 96]);
  // The reason has gone, and so has the message.
  await expect(boxes.getByRole('alert')).toHaveCount(0);
  await expect(dialog.locator('[data-corrected-take]')).toBeFocused();
});

/** Processor time in ms of the longest task on the page's main thread, and of all together. */
async function mainThread(page: Page, work: () => Promise<void>) {
  const browser = page.context().browser()!;
  await browser.startTracing(page, { categories: ['toplevel', 'disabled-by-default-devtools.timeline', '__metadata'] }); // prettier-ignore
  await work();
  const { traceEvents } = JSON.parse(String(await browser.stopTracing())) as {
      traceEvents: { name: string; ph: string; pid: number; tid: number; tdur?: number; args?: { name?: string } }[]; // prettier-ignore
    },
    pages = new Set(
      traceEvents
        .filter(({ name, args }) => name === 'thread_name' && args?.name === 'CrRendererMain')
        .map(({ pid, tid }) => `${pid}:${tid}`),
    ),
    tasks = traceEvents
      .filter(({ name, pid, tid }) => name.endsWith('RunTask') && pages.has(`${pid}:${tid}`))
      .flatMap(({ tdur }) => (tdur ? tdur / 1000 : []));
  return { longest: Math.max(0, ...tasks), tasks: tasks.length };
}

test('listening to a long stereo take leaves the page free to answer', async ({
  page,
  browserName,
}, testInfo) => {
  test.skip(browserName !== 'chromium', 'Only Chromium tells how long each task took.');
  await installLowInstrument(page);
  await page.addInitScript(() => {
    const read = AudioBuffer.prototype.getChannelData;
    AudioBuffer.prototype.getChannelData = function (channel) {
      Object.assign(window, { lastRead: [this.numberOfChannels, Math.floor(this.duration)] });
      return read.call(this, channel);
    };
  });
  const dialog = await recordRange(page, 60, 60, 12);
  await expect(dialog.locator('[data-wrong-note]')).toHaveCount(1, { timeout: 30_000 });
  // The measurement sees one long task.
  const blocked = await mainThread(page, () =>
    page.evaluate(() => {
      for (const end = performance.now() + 200; performance.now() < end; );
    }),
  );
  expect(blocked.longest).toBeGreaterThan(50);
  // Another section is listened to again, now with nothing else going on.
  const runs: { longest: number; tasks: number }[] = [];
  for (const start of [0.1, 0.2, 0.3]) {
    await dialog.getByRole('button', { name: /^Choose a section of take/ }).click();
    await page.getByLabel('Playback start seconds').fill(String(start));
    const use = page.getByRole('button', { name: 'Use this section' });
    runs.push(
      await mainThread(page, async () => {
        await use.click();
        await expect(dialog.getByRole('button', { name: 'Yes, assign to C2' })).toBeVisible({
          timeout: 30_000,
        });
      }),
    );
  }
  expect(await page.evaluate(() => Reflect.get(window, 'lastRead'))).toEqual([2, 12]);
  testInfo.annotations.push({ type: 'main thread', description: JSON.stringify(runs) });
  // Processor time, so a busy machine does not fail this. Without pauses, or with one long stretch,
  // a run is too long. An empty trace proves nothing: listening alone takes more than 30 tasks.
  for (const { longest, tasks } of runs) {
    expect(tasks).toBeGreaterThan(30);
    expect(longest).toBeLessThan(50);
  }
});
