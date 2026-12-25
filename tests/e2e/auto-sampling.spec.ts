import { expect, test, type Locator, type Page } from './control-audit-test';
import { copyFile, readFile } from 'node:fs/promises';
import { evidenceFile } from './evidence-helpers';
import JSZip from 'jszip';
import {
  downloadDevicePreset,
  expectMultisampleLoaded,
  gotoWorkspace,
  openWorkspace,
  projectAction,
} from './workspace-actions';

declare global {
  interface Window {
    __autoSampleMidi: number[][];
    __autoSampleMidiRequests: number;
  }
}

async function openDetails(scope: Locator, name: string) {
  const details = scope.locator('details', {
    has: scope.page().locator('summary', { hasText: name }),
  });
  if (!(await details.evaluate((node) => (node as HTMLDetailsElement).open)))
    await details.locator('summary').click();
  await expect(details).toHaveJSProperty('open', true);
}

async function installSyntheticMidi(page: Page) {
  await page.addInitScript(() => {
    const messages: number[][] = [];
    class FakeOutput extends EventTarget {
      id = 'synthetic-midi-output';
      name = 'Synthetic MIDI output';
      manufacturer = 'OP Patchstudio test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        messages.push(Array.from(data));
      }
      clear() {}
      async open() {
        this.connection = 'open';
        return this;
      }
      async close() {
        this.connection = 'closed';
        return this;
      }
    }
    const access = new EventTarget() as EventTarget & {
      inputs: Map<string, never>;
      outputs: Map<string, FakeOutput>;
      sysexEnabled: boolean;
      onstatechange: null;
    };
    access.inputs = new Map();
    const output = new FakeOutput();
    access.outputs = new Map([[output.id, output]]);
    access.sysexEnabled = false;
    access.onstatechange = null;
    Object.defineProperty(window, '__autoSampleMidiRequests', { value: 0, writable: true });
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => {
        window.__autoSampleMidiRequests += 1;
        return access;
      },
    });
    Object.defineProperty(window, '__autoSampleMidi', { value: messages });
  });
}

test('production Chromium captures an exact synthetic MIDI range through only explicit fake audio and MIDI devices', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  test.skip(!process.env.PLAYWRIGHT_FAKE_AUDIO_FILE, 'An explicit fake audio file is required');
  if (!baseURL) throw new Error('Synthetic capture requires its configured local origin');
  await installSyntheticMidi(page);
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await gotoWorkspace(page, 'multisample');
  const devices = await page.evaluate(async () => navigator.mediaDevices.enumerateDevices()),
    audioInputs = devices.filter((device) => device.kind === 'audioinput');
  expect(audioInputs.length).toBeGreaterThan(0);
  expect(audioInputs.every((device) => device.label.startsWith('Fake '))).toBe(true);
  await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByLabel('Input device').selectOption({
    label:
      audioInputs.find((device) => device.label === 'Fake Audio Input 1')?.label ??
      audioInputs[0].label,
  });
  expect(await page.evaluate(() => window.__autoSampleMidiRequests)).toBe(0);
  await page.screenshot({ path: await evidenceFile('auto-sampling', 'auto-sampling-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: await evidenceFile('auto-sampling', 'auto-sampling-narrow.png') });
  await page.setViewportSize({ width: 1280, height: 720 });
  await dialog.locator('[data-connection]').getByRole('button', { name: 'Connect' }).click();
  expect(await page.evaluate(() => window.__autoSampleMidiRequests)).toBe(1);
  await dialog.getByLabel('MIDI output').selectOption('synthetic-midi-output');
  await dialog.getByRole('button', { name: 'Record first note only' }).click();
  await expect.poll(() => page.evaluate(() => window.__autoSampleMidi.length)).toBe(1);
  await dialog.getByRole('button', { name: 'Stop automatic recording' }).click();
  await expect.poll(() => page.evaluate(() => window.__autoSampleMidi.length)).toBe(2);
  await expect(dialog.getByRole('status')).toContainText('stopped');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByLabel('Input device').selectOption({
    label:
      audioInputs.find((device) => device.label === 'Fake Audio Input 1')?.label ??
      audioInputs[0].label,
  });
  await expect(dialog.getByText('MIDI: connected')).toBeVisible();
  await expect(dialog.getByLabel('MIDI output')).toHaveValue('synthetic-midi-output');
  await page.evaluate(() => {
    window.__autoSampleMidi.length = 0;
  });
  await openDetails(dialog, 'Optional timing details');
  // Long enough for each take to hold one of the input's bursts: noise alone is not a take.
  for (const [label, value] of [
    ['Start note', '60'],
    ['End note', '66'],
    ['Note step', '6'],
    ['Hold duration', '0.1'],
    ['Release tail', '1'],
    ['Between-note settling', '0'],
  ] as const)
    await dialog.getByLabel(label).fill(value);
  await dialog.getByRole('button', { name: 'Start automatic recording' }).click();
  await expect(dialog.locator('input[aria-label^="Root note for take"]')).toHaveCount(2, {
    timeout: 15_000,
  });
  expect(
    await dialog
      .locator('input[aria-label^="Root note for take"]')
      .evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value)),
  ).toEqual(['60', '66']);
  await expectMultisampleLoaded(page, 0);
  expect(await page.evaluate(() => window.__autoSampleMidi)).toEqual([
    [0x90, 60, 100],
    [0x80, 60, 0],
    [0x90, 66, 100],
    [0x80, 66, 0],
  ]);
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog).toBeHidden();
  await expectMultisampleLoaded(page, 2);
  await page
    .getByRole('textbox', { name: 'Instrument name', exact: true })
    .fill('Synthetic automatic multisample');
  const projectEvent = page.waitForEvent('download');
  await projectAction(page, 'Back up project');
  const project = await projectEvent,
    projectPath = await project.path();
  expect(await project.failure()).toBeNull();
  if (!projectPath) throw new Error('Automatic multisample project produced no file');
  await copyFile(
    projectPath,
    await evidenceFile('auto-sampling-final-evidence', 'synthetic-two-note-capture.opstudio'),
  );
  const download = await downloadDevicePreset(page),
    path = await download.path();
  expect(await download.failure()).toBeNull();
  if (!path) throw new Error('Automatic multisample export produced no file');
  await copyFile(
    path,
    await evidenceFile('auto-sampling-final-evidence', 'synthetic-two-note-opxy.zip'),
  );
  const zip = await JSZip.loadAsync(await readFile(path)),
    patchFile = zip.file('patch.json');
  expect(patchFile).not.toBeNull();
  const patch = JSON.parse(await patchFile!.async('string')) as {
    regions: Array<{ sample: string; framecount: number }>;
  };
  expect(patch.regions).toHaveLength(2);
  for (const region of patch.regions) {
    expect(region.framecount).toBeGreaterThan(0);
    expect(zip.file(region.sample)).not.toBeNull();
  }
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
  await context.setOffline(true);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const restore = page.getByRole('dialog', { name: 'Restore saved work?' });
  await expect(restore).toContainText('2 multisample files');
  await restore.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await expect(restore).toBeHidden();
  await openWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 2);
  await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  await dialog.getByLabel('Input device').selectOption({
    label:
      audioInputs.find((device) => device.label === 'Fake Audio Input 1')?.label ??
      audioInputs[0].label,
  });
  await dialog.locator('[data-connection]').getByRole('button', { name: 'Connect' }).click();
  await dialog.getByLabel('MIDI output').selectOption('synthetic-midi-output');
  await dialog.getByLabel('Start note').fill('48');
  await openDetails(dialog, 'Optional timing details');
  for (const label of ['Hold duration', 'Release tail']) await dialog.getByLabel(label).fill('0.1');
  await dialog.getByRole('button', { name: 'Record first note only' }).click();
  await expect(dialog.locator('input[aria-label^="Root note for take"]')).toHaveCount(1, {
    timeout: 15_000,
  });
  expect(await page.evaluate(() => window.__autoSampleMidi)).toEqual([
    [0x90, 48, 100],
    [0x80, 48, 0],
  ]);
  await context.setOffline(false);
});

test('ends each note when its sound fades, long before the release tail is used up', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  test.skip(!process.env.PLAYWRIGHT_FAKE_AUDIO_FILE, 'An explicit fake audio file is required');
  if (!baseURL) throw new Error('Synthetic capture requires its configured local origin');
  await installSyntheticMidi(page);
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await page.setViewportSize({ width: 390, height: 844 });
  await gotoWorkspace(page, 'multisample');
  const openRecorder = async () => {
    await page.getByRole('button', { name: 'Record takes', exact: true }).first().click();
    const recorder = page.getByRole('dialog', { name: 'Record takes' });
    await expect(recorder).toBeVisible({ timeout: 20_000 });
    await openDetails(recorder, 'Optional timing details');
    return recorder;
  };
  let dialog = await openRecorder();
  const option = () => dialog.getByRole('checkbox', { name: 'Stop when the sound fades' });
  await expect(option()).toBeChecked();
  await expect(dialog.getByLabel('Release tail')).toHaveValue('6');

  // Reachable at phone width, large enough to touch, and usable from the keyboard.
  const target = dialog.locator('label', { hasText: 'Stop when the sound fades' });
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await option().focus();
  await page.keyboard.press('Space');
  await expect(option()).not.toBeChecked();
  await page.screenshot({ path: await evidenceFile('auto-sampling', 'fade-option-narrow.png') });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openWorkspace(page, 'multisample');
  dialog = await openRecorder();
  await expect(option()).not.toBeChecked();
  await option().check();

  const label = (await dialog.getByLabel('Input device').locator('option').allTextContents()).find(
    (text) => text.startsWith('Fake Audio Input 1'),
  );
  expect(label).toBeDefined();
  await dialog.getByLabel('Input device').selectOption({ label: label! });
  await dialog.locator('[data-connection]').getByRole('button', { name: 'Connect' }).click();
  await dialog.getByLabel('MIDI output').selectOption('synthetic-midi-output');
  for (const [name, value] of [
    ['Start note', '60'],
    ['End note', '66'],
    ['Note step', '6'],
    ['Hold duration', '0.1'],
  ] as const)
    await dialog.getByLabel(name).fill(value);
  await dialog.getByRole('button', { name: 'Start automatic recording' }).click();
  await expect(dialog.locator('input[aria-label^="Root note for take"]')).toHaveCount(2, {
    timeout: 30_000,
  });
  // The fake input repeats a 0.1 s burst every second over a steady -46 dBFS floor.
  await expect(dialog.locator('[data-take-advisory]')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: /^Retry / })).toHaveCount(0);
  expect(await page.evaluate(() => window.__autoSampleMidi)).toEqual([
    [0x90, 60, 100],
    [0x80, 60, 0],
    [0x90, 66, 100],
    [0x80, 66, 0],
  ]);
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(dialog).toBeHidden();
  await expectMultisampleLoaded(page, 2);
  await page.getByRole('textbox', { name: 'Instrument name', exact: true }).fill('Faded notes');
  const path = await (await downloadDevicePreset(page)).path();
  const zip = await JSZip.loadAsync(await readFile(path)),
    patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ sample: string; framecount: number }>;
    };
  expect(patch.regions).toHaveLength(2);
  for (const region of patch.regions) {
    const wav = await zip.file(region.sample)!.async('nodebuffer'),
      seconds = region.framecount / wav.readUInt32LE(24);
    expect(seconds).toBeGreaterThan(0.1 + 0.75);
    expect(seconds).toBeLessThan(3);
  }
});
