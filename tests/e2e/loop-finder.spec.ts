import type { TestInfo } from '@playwright/test';
import { expect, test, type Page } from './audio-context-fixture';
import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { LOOP_JOIN_THRESHOLD, measureLoopJoin } from '../../src/utils/loopFinder';
import { applyAudioImport } from './import-helpers';
import { nativeControlKeys } from './keyboard-policy';
import {
  between,
  compareWithLoop,
  LOOP_ERROR,
  loopStandstills,
  standstills,
  without,
  type Gap,
} from './sound-gaps';
import {
  downloadDevicePreset,
  expectMultisampleLoaded,
  gotoWorkspace,
  openAdvanced,
} from './workspace-actions';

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
  await page.getByRole('button', { name: 'Trim', exact: true }).click();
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

/** A recording without the blocks that the browser left out, which the report tells. */
function heard(testInfo: TestInfo, output: number[][], gaps: Gap[]) {
  if (gaps.length)
    testInfo.annotations.push({
      type: 'gap',
      description: `the source stood still, taken out: ${JSON.stringify(gaps)}`,
    });
  return without(output, gaps);
}
/** The same for a tone of 100 Hz. */
const heardTone = (testInfo: TestInfo, output: number[][]) =>
  heard(testInfo, output, standstills(output, 100, 44_100));

/** Records the samples that reach the speakers, without gaps, from the audio thread itself. */
async function recordOutput(page: Page) {
  await page.addInitScript(() => {
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    const recorders = new WeakMap<BaseAudioContext, Promise<AudioWorkletNode>>();
    const blocks: Float32Array[][] = [];
    let recording = false;
    const module = `registerProcessor('output-recorder', class extends AudioWorkletProcessor {
      process([input]) {
        this.port.postMessage(input.map((channel) => channel.slice()));
        return true;
      }
    })`;
    const recorderFor = (context: AudioContext) => {
      let recorder = recorders.get(context);
      if (!recorder) {
        const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
        recorder = context.audioWorklet.addModule(url).then(() => {
          const node = new AudioWorkletNode(context, 'output-recorder', {
            numberOfOutputs: 1,
            channelCount: 2,
            channelCountMode: 'explicit',
          });
          node.port.onmessage = ({ data }) => {
            if (recording) blocks.push(data);
          };
          // The recorder itself is silent; connected, so that every browser keeps it running.
          connect.call(node, context.destination);
          return node;
        });
        recorders.set(context, recorder);
      }
      return recorder;
    };
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof AudioDestinationNode && this.context instanceof AudioContext)
        void recorderFor(this.context).then((node) => connect.call(this, node));
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
    Object.assign(window, {
      startRecording: () => {
        blocks.length = 0;
        recording = true;
      },
      recordedFrames: () => blocks.reduce((sum, block) => sum + (block[0]?.length ?? 0), 0),
      stopRecording: () => {
        recording = false;
        return [0, 1].map((channel) =>
          blocks.flatMap((block) => Array.from(block[channel] ?? block[0] ?? [])),
        );
      },
    });
  });
  type Recorder = {
    startRecording: () => void;
    recordedFrames: () => number;
    stopRecording: () => number[][];
  };
  /** Records for some seconds, and then on until `after` is done. */
  return async (seconds: number, rate: number, after?: () => Promise<void>) => {
    // The recording may begin while the note still fades in, which takes 5 ms. That is left out.
    const fadeIn = Math.round(0.05 * rate);
    await page.evaluate(() => (window as unknown as Recorder).startRecording());
    await expect
      .poll(() => page.evaluate(() => (window as unknown as Recorder).recordedFrames()), {
        timeout: 60_000,
      })
      .toBeGreaterThanOrEqual(seconds * rate + fadeIn);
    await after?.();
    const output = await page.evaluate(() => (window as unknown as Recorder).stopRecording());
    return output.map((channel) => channel.slice(fadeIn));
  };
}

/**
 * Watches the one voice that plays: the values that the app sets on its gain, where it cuts it, and
 * whether it starts another source meanwhile.
 */
async function watchVoice(page: Page) {
  type Told = (number | 'cut' | 'start')[];
  type Watch = { watchVoice: () => number; voiceTold: () => Told };
  await page.addInitScript(() => {
    const gains = new WeakMap<AudioNode, AudioParam>();
    const playing = new Set<AudioBufferSourceNode>();
    let watched: AudioBufferSourceNode | undefined;
    let gain: AudioParam | undefined;
    let told: Told = [];
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      if (args[0] instanceof GainNode) gains.set(this, args[0].gain);
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
    const value = Object.getOwnPropertyDescriptor(AudioParam.prototype, 'value')!;
    Object.defineProperty(AudioParam.prototype, 'value', {
      ...value,
      set(this: AudioParam, next: number) {
        if (gain === this) told.push(next);
        value.set!.call(this, next);
      },
    });
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (watched) told.push('start');
      playing.add(this);
      this.addEventListener('ended', () => playing.delete(this));
      return start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      if (this === watched) told.push('cut');
      playing.delete(this);
      return stop.apply(this, args);
    };
    Object.assign(window, {
      watchVoice: () => {
        [watched] = playing;
        // This one until the end, also if the source is connected to another one later.
        gain = watched && gains.get(watched);
        told = [];
        return playing.size;
      },
      voiceTold: () => {
        watched = gain = undefined;
        return told;
      },
    });
  });
  return {
    watch: async () =>
      expect(await page.evaluate(() => (window as unknown as Watch).watchVoice())).toBe(1),
    told: () => page.evaluate(() => (window as unknown as Watch).voiceTold()),
  };
}

/** What is left of the gain after this many of the 20 steps in which Firefox lets a voice go. */
const fadeLeft = (step: number) => (Math.exp((-3 * step) / 20) - Math.exp(-3)) / (1 - Math.exp(-3));
/** All that the app asks of a voice that is let go there at this gain: the steps, then the cut. */
const firefoxFade = (from: number) => [
  ...Array.from({ length: 20 }, (_, n) => expect.closeTo(from * fadeLeft(n + 1), 3)),
  'cut',
];

/** Highest `joinSteps` that passes for a clean join. */
const CLEAN_JOIN = 0.2;

/** The largest change from one value to the next. */
const largestStep = (data: ArrayLike<number>) => {
  let largest = 0;
  for (let frame = 1; frame < data.length; frame += 1)
    largest = Math.max(largest, Math.abs(data[frame] - data[frame - 1]));
  return largest;
};

test.describe('on a device that runs at another rate than the sample', () => {
  test.use({ audioSampleRate: 44_100 });
  const step = SOURCE_RATE / 44_100;

  test('sends the loop itself to the speakers, again and again, while looping is off', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const record = await recordOutput(page);
    const seconds = 3;
    const dialog = await openEditorWith(page, pad(seconds), false);
    await dialog.getByRole('button', { name: 'Find loop', exact: true }).click();
    await dialog.getByRole('button', { name: /^Loop 1:/ }).click({ timeout: 20_000 });
    await expect(dialog.getByRole('button', { name: 'Stop loop', exact: true })).toBeVisible();
    const [start, end] = await loopFrames(dialog);

    // Long enough for two joins wherever the recording begins, and longer than the whole sample.
    const loopSeconds = (end - start) / SOURCE_RATE;
    const recorded = await record(Math.max(seconds, 3 * loopSeconds) + 0.5, 44_100);
    await dialog.getByRole('button', { name: 'Stop loop', exact: true }).click();

    // What the loop should sound like: the frames of the source file from start to end, repeated.
    const length = end - start;
    const loop = [0, 1].map((channel) =>
      Float32Array.from({ length }, (_, frame) => voices((start + frame) / SOURCE_RATE, channel)),
    );
    const output = heard(testInfo, recorded, loopStandstills(recorded, loop, step));
    const frames = output[0].length;
    const { joins, whole, click, joinSteps } = compareWithLoop(output, loop, step);
    expect(joins).toBeGreaterThanOrEqual(2);
    expect(frames / 44_100).toBeGreaterThan(seconds);
    testInfo.annotations.push({
      type: 'measured',
      description: `${joins} joins in ${(frames / 44_100).toFixed(2)} s; error ${whole.toFixed(4)} on average, ${click.toFixed(4)} for the worst sample; joins ${joinSteps.map((value) => value.toFixed(3)).join(' and ')}`,
    });
    expect(whole).toBeLessThan(LOOP_ERROR.whole);
    expect(click).toBeLessThan(LOOP_ERROR.click);
    for (const value of joinSteps) expect(value).toBeLessThan(CLEAN_JOIN);

    // Independent of the source file: the body comes back unchanged after exactly one loop length.
    const period = length / step;
    let difference = 0;
    let energy = 0;
    for (let frame = 0; frame + 2 * period + 1 < frames; frame += 1)
      for (const channel of output)
        for (const later of [period, 2 * period]) {
          difference += (between(channel, frame + later) - channel[frame]) ** 2;
          energy += channel[frame] ** 2;
        }
    expect(Math.sqrt(difference / energy)).toBeLessThan(0.05);
  });

  test('fades a loop that does not match, so that no join is heard as a jump', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const record = await recordOutput(page);
    const seconds = 3;
    const dialog = await openEditorWith(page, pad(seconds), false);
    const [start, end] = defaultLoop(seconds);
    await expectLoopFrames(dialog, [start, end]);
    await dialog.getByLabel('Loop crossfade percent').fill('10');
    await dialog.getByRole('button', { name: 'Play loop', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Stop loop', exact: true })).toBeVisible();
    const recorded = await record((3 * (end - start)) / SOURCE_RATE + 0.5, 44_100);
    await dialog.getByRole('button', { name: 'Stop loop', exact: true }).click();

    const source = [0, 1].map((channel) =>
      Float32Array.from({ length: seconds * SOURCE_RATE }, (_, frame) =>
        voices(frame / SOURCE_RATE, channel),
      ),
    );
    // The last tenth of the recording's length before the end turns into what leads into the start.
    const fade = Math.round(0.1 * seconds * SOURCE_RATE);
    const loop = source.map((data) =>
      Float32Array.from({ length: end - start }, (_, frame) => {
        const weight = Math.max(0, (frame - (end - start) + fade + 1) / (fade + 1));
        const own = data[start + frame];
        return weight > 0 ? own + (data[2 * start - end + frame] - own) * weight : own;
      }),
    );
    // Without the fade this loop would jump on at least one side.
    const ordinary = source.map((data) => largestStep(data.subarray(start, end)));
    const jump = source.map((data, side) => Math.abs(data[start] - data[end - 1]) / ordinary[side]);
    expect(Math.max(...jump)).toBeGreaterThan(3);

    const output = heard(testInfo, recorded, loopStandstills(recorded, loop, step));
    const { joins, whole, click, gain, joinSteps } = compareWithLoop(output, loop, step);
    const steps = output.map((data, side) => largestStep(data) / gain / (ordinary[side] * step));
    testInfo.annotations.push({
      type: 'measured',
      description: `${joins} joins, unfaded jump ${Math.max(...jump).toFixed(1)}; error ${whole.toFixed(4)} on average, ${click.toFixed(4)} for the worst sample; gain ${gain.toFixed(4)}; largest step ${Math.max(...steps).toFixed(3)} of an ordinary one; joins ${joinSteps.map((value) => value.toFixed(3)).join(' and ')}`,
    });
    expect(joins).toBeGreaterThanOrEqual(2);
    expect(whole).toBeLessThan(LOOP_ERROR.whole);
    expect(click).toBeLessThan(LOOP_ERROR.click);
    // Full velocity, full sustain and no gain: as loud as the file itself, not only the same shape.
    expect(Math.abs(gain - 1)).toBeLessThan(0.01);
    // Independent of the model: nothing in the output moves faster than the sound itself.
    expect(Math.max(...steps)).toBeLessThan(1.1);
    for (const value of joinSteps) expect(value).toBeLessThan(CLEAN_JOIN);
  });

  for (const loopsOn of [false, true])
    test(`lets go of a low note without a jump, and says when it is over, ${loopsOn ? 'the loop goes on' : 'the loop is left'}`, async ({
      page,
      browserName,
    }, testInfo) => {
      test.setTimeout(120_000);
      const record = await recordOutput(page);
      const voice = await watchVoice(page);
      // A steady 100 Hz tone: the loop has whole periods, so only the release can make a step. The
      // sides are a quarter period apart, so that one of them is far from zero whenever it does.
      const level = 0.5;
      const tone = wav(
        'low-G2.wav',
        3,
        (time, channel) => level * Math.sin(TAU * (100 * time + channel / 4)),
      );
      let dialog = await openEditorWith(page, tone, false);
      if (!loopsOn) {
        await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
        const settings = await openAdvanced(page, /Preset and performance settings/);
        const basic = settings.getByRole('button', { name: 'Basic settings', exact: true });
        if ((await basic.getAttribute('aria-expanded')) !== 'true') await basic.press('Enter');
        const toggle = settings.locator('#multisample-loop-onrelease');
        await expect(toggle).toHaveAttribute('aria-checked', 'true');
        await settings.locator('#multisample-loop-onrelease_label').click();
        await expect(toggle).toHaveAttribute('aria-checked', 'false');
        dialog = await openEditor(page);
      }
      await expectLoopFrames(dialog, defaultLoop(3));
      const ordinary = level * 2 * Math.sin((Math.PI * 100) / 44_100);
      let told: Awaited<ReturnType<typeof voice.told>> = [];
      const letGo = async () => {
        await dialog.getByRole('button', { name: 'Play loop', exact: true }).click();
        await expect(dialog.getByRole('button', { name: 'Stop loop', exact: true })).toBeVisible();
        const recorded = await record(0.5, 44_100, async () => {
          await voice.watch();
          await dialog.getByRole('button', { name: 'Release', exact: true }).click();
          // The playhead goes back to the start once the voice is gone.
          await expect(dialog.getByText('Playhead: 0 frames', { exact: true })).toBeVisible();
          await expect(
            dialog.getByRole('button', { name: 'Play loop', exact: true }),
          ).toBeVisible();
          await page.waitForTimeout(200);
          told = await voice.told();
        });
        return heardTone(testInfo, recorded).map((channel) => {
          const last = channel.findLastIndex((value) => value !== 0);
          // The voice is cut at the end, which is a step to silence.
          const note = [...channel.slice(0, last + 1), 0];
          expect(Math.max(...note.slice(0, 4410))).toBeCloseTo(level, 1);
          const largest = largestStep(note) / ordinary;
          return { largest, end: largestStep(note.slice(-442)) / ordinary };
        });
      };
      const worst = (sides: Awaited<ReturnType<typeof letGo>>) =>
        Math.max(...sides.map(({ largest }) => largest));
      // Firefox may get its own curve too late and start it part-way, which is a step too, but not
      // every time. That is known, so only there it may try again; a fault of the curve itself is
      // there in every try. Everywhere else the first recording has to be right.
      const most = browserName === 'firefox' && !loopsOn ? 5 : 1;
      const tries = [await letGo()];
      while (worst(tries.at(-1)!) >= 1.1 && tries.length < most) tries.push(await letGo());
      testInfo.annotations.push({
        type: 'measured',
        description:
          tries.map((sides) => worst(sides).toFixed(3)).join(' and ') +
          ' of an ordinary step; ' +
          tries
            .map(
              ([{ largest, end }]) =>
                `largest step ${largest.toFixed(3)}, at the end ${end.toFixed(3)}`,
            )
            .join('; '),
      });
      if (!(loopsOn && browserName === 'firefox')) {
        expect(Math.min(...tries.map(worst))).toBeLessThan(1.1);
        return;
      }
      // Firefox fades a loop that goes on with a timer, in 20 steps that can be heard. Only the last
      // ones are small, and a slow machine lets two to four of them arrive together, which is a
      // jump of up to 3 ordinary steps. So what comes out says how fast the machine is, and here
      // only what the application asks of the voice that plays is judged: always quieter, down to
      // nothing in a last step that is no jump, along the curve that is meant, and cut right then,
      // with no other voice in its place. NOT proven in Firefox: that the end of this fade is
      // heard without a jump.
      const cut = told.indexOf('cut');
      const fade = told.slice(0, cut) as number[];
      expect(fade).toEqual([...new Set(fade)].sort((a, b) => b - a));
      expect(fade.at(-1)).toBe(0);
      expect((fade.at(-2)! * level) / ordinary).toBeLessThan(1.1);
      expect(told).toEqual(firefoxFade(1));
    });

  test('a note that is let go while it still fades in only gets quieter', async ({
    page,
    browserName,
  }, testInfo) => {
    test.setTimeout(120_000);
    const record = await recordOutput(page);
    const voice = await watchVoice(page);
    const level = 0.5;
    // The sides are a quarter period apart, so together they show the gain at every moment.
    const tone = wav(
      'low-G2.wav',
      3,
      (time, channel) => level * Math.sin(TAU * (100 * time + channel / 4)),
    );
    let dialog = await openEditorWith(page, tone, true);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    const settings = await openAdvanced(page, /Preset and performance settings/);
    // An attack of three seconds, and a release of a third of a second.
    for (const [name, percent] of [
      ['attack', 32],
      ['release', 10],
    ] as const) {
      const knob = settings.getByRole('slider', { name, exact: true });
      await knob.press('Home');
      for (let left: number = percent; left > 0; left -= left >= 10 ? 10 : 1)
        await knob.press(left >= 10 ? 'PageUp' : 'ArrowRight');
      await expect(knob).toHaveAttribute('aria-valuenow', String(percent));
    }
    dialog = await openEditor(page);
    // Once before, so that the recorder is ready when the note begins.
    await dialog.getByRole('button', { name: 'Play', exact: true }).click();
    await record(0, 44_100);
    await dialog.getByRole('button', { name: 'Stop', exact: true }).click();
    await dialog.getByRole('button', { name: 'Play', exact: true }).click();
    let told: Awaited<ReturnType<typeof voice.told>> = [];
    const recorded = await record(0.1, 44_100, async () => {
      await voice.watch();
      await dialog.getByRole('button', { name: 'Release', exact: true }).click();
      await expect(dialog.getByText('Playhead: 0 frames', { exact: true })).toBeVisible({
        timeout: 60_000,
      });
      await page.waitForTimeout(200);
      told = await voice.told();
    });
    const [left, right] = heardTone(testInfo, recorded);
    const gain = left.map((value, frame) => Math.hypot(value, right[frame]) / level);
    const last = gain.findLastIndex((value) => value > 0);
    const peak = gain.reduce((best, value, frame) => (value > gain[best] ? frame : best), 0);
    let lowest = gain[peak];
    let rise = 0;
    for (const value of gain.slice(peak, last + 1)) {
      rise = Math.max(rise, value - lowest);
      lowest = Math.min(lowest, value);
    }
    testInfo.annotations.push({
      type: 'measured',
      description: `let go at a gain of ${gain[peak].toFixed(3)}; rises by ${rise.toFixed(4)} after that, and is cut at ${gain[last].toFixed(4)}`,
    });
    // It really was still fading in.
    expect(gain[peak]).toBeGreaterThan(0.05);
    expect(gain[peak]).toBeLessThan(0.95);
    // WebKit can fall back to the last point of the attack for a moment, which is 0.04 at most.
    expect(rise).toBeLessThan(0.05);
    expect(gain[last]).toBeLessThan(0.05);
    // A cut that comes after a few steps could sound the same, so Firefox tells all of them.
    if (browserName === 'firefox') {
      const first = told[0] as number;
      expect(first / gain[peak]).toBeGreaterThan(0.7);
      expect(told).toEqual(firefoxFade(first / fadeLeft(1)));
    }
  });

  test('can tell a bad join in the recording, on both channels', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const record = await recordOutput(page);
    const dialog = await openEditorWith(page, pad(3), false);
    const [start, end] = defaultLoop(3);
    await expectLoopFrames(dialog, [start, end]);
    // No crossfade and no search: this loop jumps, and the player repeats it faithfully.
    await dialog.getByRole('button', { name: 'Play loop', exact: true }).click();
    await expect(dialog.getByRole('button', { name: 'Stop loop', exact: true })).toBeVisible();
    const recorded = await record((3 * (end - start)) / SOURCE_RATE + 0.5, 44_100);
    await dialog.getByRole('button', { name: 'Stop loop', exact: true }).click();
    const loop = [0, 1].map((channel) =>
      Float32Array.from({ length: end - start }, (_, frame) =>
        voices((start + frame) / SOURCE_RATE, channel),
      ),
    );
    const output = heard(testInfo, recorded, loopStandstills(recorded, loop, step));
    const { joins, whole, click, joinSteps } = compareWithLoop(output, loop, step);
    testInfo.annotations.push({
      type: 'measured',
      description: `${joins} joins; error ${whole.toFixed(4)} on average, ${click.toFixed(4)} for the worst sample; joins ${joinSteps.map((value) => value.toFixed(1)).join(' and ')}`,
    });
    expect(joins).toBeGreaterThanOrEqual(2);
    // Equal to the source, so only the join itself gives it away.
    expect(whole).toBeLessThan(LOOP_ERROR.whole);
    for (const value of joinSteps) expect(value).toBeGreaterThan(CLEAN_JOIN);
  });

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
