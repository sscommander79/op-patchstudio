import { expect, test, type Page } from './audio-context-fixture';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { LOOP_JOIN_THRESHOLD, measureLoopJoin } from '../../src/utils/loopFinder';
import { applyAudioImport } from './import-helpers';
import { nativeControlKeys } from './keyboard-policy';
import { downloadDevicePreset, expectMultisampleLoaded, gotoWorkspace } from './workspace-actions';

const TAU = 2 * Math.PI;
const SOURCE_RATE = 48_000;

function wav(name: string, seconds: number, value: (time: number, channel: number) => number) {
  const frames = Math.round(seconds * SOURCE_RATE);
  const buffer = Buffer.alloc(44 + frames * 4);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(2, 22);
  buffer.writeUInt32LE(SOURCE_RATE, 24);
  buffer.writeUInt32LE(SOURCE_RATE * 4, 28);
  buffer.writeUInt16LE(4, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 4, 40);
  for (let frame = 0; frame < frames; frame += 1)
    for (let channel = 0; channel < 2; channel += 1)
      buffer.writeInt16LE(
        Math.round(value(frame / SOURCE_RATE, channel) * 32_767),
        44 + frame * 4 + channel * 2,
      );
  return { name, mimeType: 'audio/wav', buffer };
}

// Two detuned voices whose balance and phase differ between left and right.
const voices = (time: number, channel: number) =>
  0.15 *
  Math.min(1, time / 0.05) *
  [1, 2, 3].reduce(
    (sum, harmonic) =>
      sum +
      Math.sin(TAU * 220.3 * harmonic * time) / harmonic +
      ((channel ? 0.7 : 1) * Math.sin(TAU * 221.5 * harmonic * time + channel + 1)) / harmonic,
    0,
  );
const pad = (seconds: number) => wav('pad-A3.wav', seconds, voices);

async function openEditorWith(page: Page, file: ReturnType<typeof wav>, looping: boolean) {
  await gotoWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 0);
  await page.getByLabel('choose multisample audio files').setInputFiles(file);
  await applyAudioImport(page);
  await expect(page.getByText(file.name, { exact: true }).first()).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'Looping', exact: true });
  await toggle.setChecked(looping);
  await expect(toggle).toBeChecked({ checked: looping });
  return openEditor(page);
}

async function openEditor(page: Page) {
  await page.getByRole('button', { name: 'Edit section', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}
type Dialog = Awaited<ReturnType<typeof openEditor>>;

const loopFrames = async (dialog: Dialog) => [
  Number(await dialog.getByLabel('Loop start frames').inputValue()),
  Number(await dialog.getByLabel('Loop end frames').inputValue()),
];
/** Retries, because the editor fills its fields just after it appears. */
const expectLoopFrames = (dialog: Dialog, frames: number[]) =>
  expect.poll(() => loopFrames(dialog)).toEqual(frames);
/** An imported sample starts with its loop from 20% to 80% of its length. */
const defaultLoop = (seconds: number) => [
  Math.round(seconds * SOURCE_RATE * 0.2),
  Math.round(seconds * SOURCE_RATE * 0.8),
];
const status = (dialog: Dialog) =>
  dialog.getByRole('region', { name: 'Find a loop' }).getByRole('status');

/** Listens to what the app really sends to the speakers. */
async function listenToOutput(page: Page) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    const taps = new WeakMap<BaseAudioContext, AnalyserNode>();
    let latest: AnalyserNode | undefined;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        let tap = taps.get(this.context);
        if (!tap) taps.set(this.context, (tap = this.context.createAnalyser()));
        latest = tap;
        connect.call(this, tap);
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
    Object.assign(window, {
      outputLevel: () => {
        if (!latest) return 0;
        const data = new Float32Array(latest.fftSize);
        latest.getFloatTimeDomainData(data);
        return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
      },
    });
  });
  return () =>
    page.evaluate(() => (window as unknown as { outputLevel: () => number }).outputLevel());
}

test.describe('on a device that runs at another rate than the sample', () => {
  test.use({ audioSampleRate: 44_100 });

  test('finds a loop, repeats it with looping off, and saves it as one Undo step', async ({
    page,
  }) => {
    const outputLevel = await listenToOutput(page);
    let dialog = await openEditorWith(page, pad(3), false);
    const original = defaultLoop(3);
    await expectLoopFrames(dialog, original);
    await dialog.getByRole('button', { name: 'Find loop', exact: true }).click();
    await expect(status(dialog)).toHaveText(/^Found/, { timeout: 20_000 });
    await expectLoopFrames(dialog, original);

    const first = dialog.getByRole('button', { name: /^Loop 1:/ });
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed', 'true');
    const [start, end] = await loopFrames(dialog);
    expect([start, end]).not.toEqual(original);

    // Watch the playhead jump back to the start of the loop twice. Without looping the sound
    // would end at the first of those moments.
    const playhead = dialog.getByText(/^Playhead:/);
    let last = 0;
    let repeats = 0;
    await expect
      .poll(
        async () => {
          const now = Number((await playhead.textContent())?.match(/\d+/)?.[0]);
          if (now < last) repeats += 1;
          last = now;
          return repeats;
        },
        { timeout: 20_000, intervals: [40] },
      )
      .toBeGreaterThanOrEqual(2);
    expect(await outputLevel()).toBeGreaterThan(0.02);
    await dialog.getByRole('button', { name: 'Stop loop', exact: true }).click();
    await expect.poll(outputLevel).toBeLessThan(0.001);

    // Saving tells the musician why the instrument will not repeat yet.
    const save = dialog.getByRole('button', { name: 'Save markers', exact: true });
    await expect(save).toHaveAccessibleDescription(/Looping is off.*Looping switch/);
    await save.click();
    await expect(dialog).toBeHidden();
    const looping = page.getByRole('switch', { name: 'Looping', exact: true });
    await expect(looping).not.toBeChecked();

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    dialog = await openEditor(page);
    await expectLoopFrames(dialog, original);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    dialog = await openEditor(page);
    await expectLoopFrames(dialog, [start, end]);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

    // The join is still clean in the file the device receives.
    await looping.setChecked(true);
    await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Found loop');
    const download = await downloadDevicePreset(page);
    const zip = await JSZip.loadAsync(await readFile((await download.path())!));
    const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
    const region = patch.regions[0];
    expect(region['loop.enabled']).toBe(true);
    const audio = await page.evaluate(
      async ({ bytes, frames }) => {
        const decoder = new OfflineAudioContext(2, frames, 48_000);
        const header = new DataView(new Uint8Array(bytes).buffer);
        const rate = header.getUint32(24, true);
        const context = rate === 48_000 ? decoder : new OfflineAudioContext(2, frames, rate);
        const buffer = await context.decodeAudioData(new Uint8Array(bytes).buffer);
        return {
          rate: buffer.sampleRate,
          channels: Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
            Array.from(buffer.getChannelData(channel)),
          ),
        };
      },
      {
        bytes: Array.from(await zip.file(region.sample)!.async('uint8array')),
        frames: region.framecount as number,
      },
    );
    expect(audio.channels[0]).toHaveLength(region.framecount);
    const join = measureLoopJoin(
      audio.channels.map((channel) => Float32Array.from(channel)),
      audio.rate,
      { start: region['loop.start'], end: region['loop.end'] },
    );
    expect(join).toBeLessThanOrEqual(LOOP_JOIN_THRESHOLD);
  });
});

test('says so when nothing repeats cleanly, and Cancel keeps the old markers', async ({ page }) => {
  const hit = wav(
    'hit-C3.wav',
    1.5,
    (time) => 0.8 * Math.exp(-time / 0.12) * Math.sin(TAU * 130 * time),
  );
  let dialog = await openEditorWith(page, hit, true);
  const original = defaultLoop(1.5);
  await expectLoopFrames(dialog, original);
  await dialog.getByRole('button', { name: 'Find loop', exact: true }).click();
  await expect(status(dialog)).toHaveText(/^No clean loop found.*not changed\.$/, {
    timeout: 20_000,
  });
  await expect(dialog.getByRole('button', { name: /^Loop \d/ })).toHaveCount(0);
  await expectLoopFrames(dialog, original);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();

  dialog = await openEditor(page);
  await expectLoopFrames(dialog, original);
});

test('a found loop is dropped again by Cancel', async ({ page }) => {
  let dialog = await openEditorWith(page, pad(3), true);
  const original = defaultLoop(3);
  await expectLoopFrames(dialog, original);
  await dialog.getByRole('button', { name: 'Find loop', exact: true }).click();
  await dialog.getByRole('button', { name: /^Loop 1:/ }).click({ timeout: 20_000 });
  expect(await loopFrames(dialog)).not.toEqual(original);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  dialog = await openEditor(page);
  await expectLoopFrames(dialog, original);
});

test('works at phone width and by keyboard alone', async ({ page, context }) => {
  const { forward } = await nativeControlKeys(context);
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = await openEditorWith(page, pad(3), false);
  const find = dialog.getByRole('button', { name: 'Find loop', exact: true });
  await find.focus();
  await page.keyboard.press('Enter');
  await expect(status(dialog)).toHaveText(/^Found/, { timeout: 20_000 });
  await expect(find).toBeFocused();

  const region = dialog.getByRole('region', { name: 'Find a loop' });
  for (const control of await region.getByRole('button').all()) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  }
  expect(
    await dialog.evaluate((node) => {
      const panel = node.firstElementChild!;
      return panel.scrollWidth - panel.clientWidth;
    }),
  ).toBeLessThanOrEqual(0);

  await page.keyboard.press(forward);
  await expect(dialog.getByRole('button', { name: 'Play loop', exact: true })).toBeFocused();
  await page.keyboard.press(forward);
  const first = dialog.getByRole('button', { name: /^Loop 1:/ });
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'Stop loop', exact: true })).toBeVisible();
});

test('a 20 second stereo sample keeps the page responsive and can be cancelled', async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  const dialog = await openEditorWith(page, pad(20), true);
  await page.evaluate(() => {
    const beats: number[] = [];
    let last = performance.now();
    const beat = () => {
      const now = performance.now();
      beats.push(now - last);
      last = now;
      setTimeout(beat, 0);
    };
    beat();
    Object.assign(window, { beats });
  });
  const find = dialog.getByRole('button', { name: 'Find loop', exact: true });
  await find.click();
  await dialog.getByRole('button', { name: 'Cancel search', exact: true }).press('Enter');
  await expect(status(dialog)).toHaveText(/^Search cancelled/);
  await expect(find).toBeFocused();

  await page.evaluate(() => {
    (window as unknown as { beats: number[] }).beats.length = 0;
  });
  const started = Date.now();
  await find.click();
  await expect(status(dialog)).toHaveText(/^Found/, { timeout: 60_000 });
  const seconds = (Date.now() - started) / 1000;
  const beats = await page.evaluate(() =>
    (window as unknown as { beats: number[] }).beats.slice().sort((a, b) => a - b),
  );
  const typical = beats[Math.floor(beats.length / 2)];
  const longest = beats[beats.length - 1];
  testInfo.annotations.push({
    type: 'measured',
    description: `${seconds.toFixed(2)} s; page blocked for ${typical.toFixed(1)} ms (typical), ${longest.toFixed(1)} ms (longest)`,
  });
  // Generous for a shared test machine; one unbroken search would block for a second or more.
  expect(longest).toBeLessThan(500);
});
