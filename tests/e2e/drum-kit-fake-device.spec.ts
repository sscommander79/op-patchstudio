import { readFile } from 'node:fs/promises';
import JSZip from 'jszip';
import { expect, test, type Page } from './control-audit-test';
import { downloadDevicePreset, gotoWorkspace } from './workspace-actions';

async function installMidiOutput(page: Page) {
  await page.addInitScript(() => {
    const messages: number[][] = [];
    class Output extends EventTarget {
      id = 'kit-midi-output';
      name = 'Kit MIDI output';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      send(data: Uint8Array | number[]) {
        messages.push(Array.from(data));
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
    Object.defineProperty(window, 'kitMidi', { value: messages });
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    });
  });
}

test('a kit is recorded from a real browser input, and its takes stay with their pads', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(120_000);
  test.skip(!process.env.PLAYWRIGHT_FAKE_AUDIO_FILE, 'An explicit fake audio file is required');
  if (!baseURL) throw new Error('Synthetic capture requires its configured local origin');
  await installMidiOutput(page);
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await gotoWorkspace(page, 'drum');
  const inputs = await page.evaluate(async () =>
    (await navigator.mediaDevices.enumerateDevices())
      .filter(({ kind }) => kind === 'audioinput')
      .map(({ label }) => label),
  );
  expect(inputs.length).toBeGreaterThan(0);
  expect(inputs.every((label) => label.startsWith('Fake '))).toBe(true);
  await page
    .getByRole('navigation', { name: 'Drum workflow', exact: true })
    .getByRole('button', { name: /Add sounds$/ })
    .click();
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Record takes' });
  await dialog.getByLabel('Input device').selectOption({
    label: inputs.find((label) => label === 'Fake Audio Input 1') ?? inputs[0],
  });
  await dialog.getByRole('button', { name: 'Record notes automatically' }).click();
  await dialog.getByRole('button', { name: 'Enable MIDI' }).click();
  await dialog.getByLabel('MIDI output').selectOption('kit-midi-output');
  await dialog.getByRole('radio', { name: /^In order/ }).check();
  await dialog.getByText('Optional timing details', { exact: true }).click();
  // The input does not answer MIDI. Its bursts come once a second, with a longer break after four.
  for (const [label, value] of [
    ['First note', '40'],
    ['Number of pads', '6'],
    ['First pad', '3'],
    ['Hold duration', '0.1'],
    ['Release tail', '1'],
    ['Between-note settling', '0'],
  ] as const)
    await dialog.getByLabel(label, { exact: true }).fill(value);
  await dialog.getByRole('button', { name: 'Start automatic recording' }).click();
  await expect(dialog.getByText(/^Finished\./)).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByRole('alert').filter({ hasText: 'input' })).toHaveCount(0);
  const on = await page.evaluate(() =>
    (Reflect.get(window, 'kitMidi') as number[][]).filter(([status]) => status === 0x90),
  );
  expect(on.map(([, note]) => note)).toEqual([40, 41, 42, 43, 44, 45]);
  // Which notes meet a burst is up to the clock. Each one is in review or named as silent.
  const takes = dialog.locator('[data-pad-take]'),
    recorded = (
      await takes.evaluateAll((all) =>
        all.map((take) => [Number((take as HTMLElement).dataset.padTake), take.textContent]),
      )
    ).map(([pad, text]) => [pad as number, Number(/MIDI (\d+)/.exec(text as string)![1])]),
    silentRegion = dialog.getByRole('region', { name: 'Silent notes' }),
    silent = (await silentRegion.count())
      ? [...(await silentRegion.innerText()).matchAll(/pad (\d+), [^;]*?MIDI (\d+)/g)].map(
          ([, pad, note]) => [Number(pad), Number(note)],
        )
      : [];
  expect(recorded.length).toBeGreaterThan(1);
  expect([...recorded, ...silent].sort(([a], [b]) => a - b)).toEqual(
    on.map(([, note], index) => [index + 3, note]),
  );
  for (const box of await dialog.getByRole('checkbox', { name: /^Select take/ }).all())
    await box.check();
  await dialog.getByRole('button', { name: 'Add selected takes' }).click();
  await expect(takes).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const name = page.getByRole('textbox', { name: 'Instrument name', exact: true });
  await name.fill('Fake kit');
  await name.blur();
  const path = await (await downloadDevicePreset(page)).path(),
    zip = await JSZip.loadAsync(await readFile(path)),
    entry = Object.values(zip.files).find((file) => file.name.endsWith('patch.json'))!,
    patch = JSON.parse(await entry.async('string')) as { regions: { lokey: number }[] };
  expect(patch.regions.map(({ lokey }) => lokey - 52).sort((a, b) => a - b)).toEqual(
    recorded.map(([pad]) => pad),
  );
});
