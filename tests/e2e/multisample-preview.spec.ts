import type { Page } from '@playwright/test';
import { test, expect } from './control-audit-test';
import { applyAudioImport, assignImportKey } from './import-helpers';
import { gotoWorkspace } from './workspace-actions';

const RATE = 48_000;
/** A tone that is known by its length, and long enough not to end by itself. */
function tone(name: string, seconds: number) {
  const frames = seconds * RATE,
    data = Buffer.alloc(44 + frames * 2);
  data.write('RIFF');
  data.writeUInt32LE(data.length - 8, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++)
    data.writeInt16LE(Math.round(3000 * Math.sin(i / 20)), 44 + 2 * i);
  return { name, mimeType: 'audio/wav', buffer: data };
}

interface Probe extends Window {
  __context?: BaseAudioContext;
  __sounding: Map<AudioBufferSourceNode, number>;
  __started: number[];
  __wake?: Promise<void>;
  __wakeUp?: () => void;
}
/** The whole seconds of each sound since the last sleep, in the order in which they started. */
const started = (page: Page) => page.evaluate(() => (window as unknown as Probe).__started);
/** The whole seconds of the sounds that were started and have not ended. */
const sounding = (page: Page) =>
  page.evaluate(() => [...(window as unknown as Probe).__sounding.values()].sort());

async function twoZones(page: Page, width: number) {
  await page.addInitScript(() => {
    const probe = window as unknown as Probe;
    probe.__sounding = new Map();
    probe.__started = [];
    const { start, stop } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...args) {
      probe.__context = this.context;
      const seconds = Math.round(this.buffer!.duration);
      probe.__started.push(seconds);
      probe.__sounding.set(this, seconds);
      this.addEventListener('ended', () => probe.__sounding.delete(this));
      return start.apply(this, args);
    };
    AudioBufferSourceNode.prototype.stop = function (...args) {
      probe.__sounding.delete(this);
      return stop.apply(this, args);
    };
    // A device that takes its time to wake up. The resume itself is the real one.
    const { resume } = AudioContext.prototype;
    AudioContext.prototype.resume = async function () {
      await probe.__wake;
      return resume.call(this);
    };
  });
  await page.setViewportSize({ width, height: 1000 });
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('first-C4.wav', 8), tone('second-C5.wav', 9)]);
  await assignImportKey(page, 'first-C4.wav', 72);
  await assignImportKey(page, 'second-C5.wav', 84);
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  // Without it a sound goes on into its release, and what was ended looks like what plays.
  const release = page.locator('#multisample-loop-onrelease');
  await release.evaluate((element: HTMLElement) => element.click());
  await expect(release).toHaveAttribute('aria-checked', 'false');
  const buttons = page.getByTitle('play', { exact: true });
  await expect(buttons).toHaveCount(2);
  await buttons.nth(1).scrollIntoViewIfNeeded();
  // The first press wakes the real device, and leaves the focus on the button of the first zone.
  await buttons.first().click();
  await expect.poll(async () => (await started(page)).length).toBeGreaterThan(0);
  await expect.poll(() => sounding(page)).toEqual([]);
  return [buttons.first(), buttons.nth(1)] as const;
}
async function sleepDevice(page: Page) {
  await page.evaluate(async () => {
    const probe = window as unknown as Probe;
    probe.__wake = new Promise((resolve) => (probe.__wakeUp = resolve));
    await (probe.__context as AudioContext).suspend();
    probe.__started = [];
  });
}
const wakeDevice = (page: Page) =>
  page.evaluate(() => {
    const probe = window as unknown as Probe;
    probe.__wakeUp?.();
    probe.__wake = undefined;
  });
/** Not a TouchEvent, which Firefox has only on a device with a touch screen. */
const touch = (element: Element, type: string) =>
  void element.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));
/** Long enough for a sound to start or to be ended by an event that follows it. */
const settle = (page: Page) => page.waitForTimeout(150);

for (const width of [1440, 390])
  for (const device of ['awake', 'waking'] as const) {
    const ready = async (page: Page) => {
      const rows = await twoZones(page, width);
      if (device === 'waking') await sleepDevice(page);
      return rows;
    };
    const wake = async (page: Page) => {
      await settle(page);
      if (device === 'waking') {
        await wakeDevice(page);
        // The real device takes its own time as well: up to 1.8 s in Firefox on GitHub, whose
        // audio goes through PulseAudio. Until it runs, the application starts nothing.
        await expect.poll(async () => (await started(page)).length, { timeout: 10_000 }).toBe(1);
      }
      await settle(page);
      // And the first zone, which was let go before the device was awake, never started at all.
      if (device === 'waking') expect(await started(page)).toEqual([9]);
    };

    test(`zones at ${width}px, ${device}: the mouse on one and then on another`, async ({
      page,
    }) => {
      const [first, second] = await ready(page);
      await first.hover();
      await page.mouse.down();
      await page.mouse.up();
      await second.hover();
      await page.mouse.down();
      await wake(page);
      expect(await sounding(page)).toEqual([9]);
      await page.mouse.up();
      await expect.poll(() => sounding(page)).toEqual([]);
    });

    test(`zones at ${width}px, ${device}: a finger on one and then on another`, async ({
      page,
    }) => {
      const [first, second] = await ready(page);
      await first.focus();
      await second.evaluate(touch, 'touchstart');
      await second.focus();
      await wake(page);
      expect(await sounding(page)).toEqual([9]);
      await second.evaluate(touch, 'touchcancel');
      await expect.poll(() => sounding(page)).toEqual([]);
    });

    test(`zones at ${width}px, ${device}: Space held on one, Tab, then on another`, async ({
      page,
    }) => {
      const [first, second] = await ready(page);
      await first.focus();
      await page.keyboard.down('Space');
      await page.keyboard.press('Tab');
      await second.focus();
      await page.keyboard.down('Enter');
      await wake(page);
      expect(await sounding(page)).toEqual([9]);
      await page.keyboard.up('Enter');
      await expect.poll(() => sounding(page)).toEqual([]);
      await page.keyboard.up('Space');
    });
  }
