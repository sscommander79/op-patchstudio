import { expect, test } from './control-audit-test';
import {
  addButton,
  connect,
  hearTestNote,
  keysOf,
  openAdvanced,
  recorder as recorderOf,
  recordings,
  startButton,
} from './recorder-actions';
import { expectMultisampleLoaded, gotoWorkspace, openWorkspace } from './workspace-actions';

// Run only with the isolated fake-device configuration; never touches physical devices.
test('guided hardware flow keeps the finished recording, reports the missing note and asks for a new test note', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(90_000);
  test.skip(!process.env.PLAYWRIGHT_FAKE_AUDIO_FILE, 'Requires explicitly configured fake audio');
  if (!baseURL) throw new Error('A local test origin is required');
  await page.addInitScript(() => {
    const messages: number[][] = [],
      rejected: number[][] = [];
    class FakeOutput extends EventTarget {
      id = 'guided-test-output';
      name = 'Guided test MIDI';
      manufacturer = 'Test';
      type = 'output';
      state = 'connected';
      connection = 'open';
      onstatechange = null;
      // Note-on 54 always fails, so the range stops after the first finished note.
      send(data: Uint8Array | number[]) {
        const message = Array.from(data);
        if ((message[0] & 0xf0) === 0x90 && message[1] === 54 && message[2] > 0) {
          rejected.push(message);
          throw new Error('Synthetic MIDI failure on note 54');
        }
        messages.push(message);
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
    const output = new FakeOutput();
    const access = Object.assign(new EventTarget(), {
      inputs: new Map(),
      outputs: new Map([[output.id, output]]),
      sysexEnabled: false,
      onstatechange: null,
    });
    let requests = 0;
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => {
        requests++;
        return access;
      },
    });
    Object.defineProperty(window, 'guidedTestEvidence', {
      get: () => ({ requests, messages, rejected }),
    });
  });
  await context.grantPermissions(['microphone'], { origin: new URL(baseURL).origin });
  await gotoWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 0);
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview', exact: true })
    .click();
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await page.getByRole('button', { name: /A hardware instrument/ }).click();
  await page.getByRole('button', { name: 'Connect and check sound', exact: true }).click();
  const recorder = recorderOf(page, 'an instrument');
  const heading = (name: string) => recorder.getByRole('heading', { name, exact: true });
  const unfinished = recorder.getByRole('region', { name: 'Unfinished notes' });
  const recordMissing54 = unfinished.getByRole('button', { name: /^Record missing .*\b54\)?$/ });
  const evidence = () =>
    page.evaluate(
      () =>
        Reflect.get(window, 'guidedTestEvidence') as {
          requests: number;
          messages: number[][];
          rejected: number[][];
        },
    );
  const sent = [
    [0x90, 48, 100],
    [0x80, 48, 0],
    [0x90, 48, 100],
    [0x80, 48, 0],
  ];
  await expect(heading('1. Connect')).toBeVisible({ timeout: 20_000 });
  expect((await evidence()).requests).toBe(0);
  const devices = await page.evaluate(() => navigator.mediaDevices.enumerateDevices());
  const inputs = devices.filter((device) => device.kind === 'audioinput');
  expect(inputs.length).toBeGreaterThan(0);
  expect(inputs.every((device) => device.label.startsWith('Fake '))).toBe(true);
  await recorder
    .getByLabel('Sound comes from')
    .selectOption(
      inputs.find((device) => device.label === 'Fake Audio Input 1')?.deviceId ??
        inputs[0].deviceId,
    );
  await connect(recorder, 'guided-test-output');
  await hearTestNote(recorder);
  expect((await evidence()).messages).toEqual(sent.slice(0, 2));
  await recorder.getByLabel('Highest note', { exact: true }).fill('54');
  await startButton(recorder).click();

  // The run ends itself on the rejected note-on: 48 waits to be added, 54 is reported missing.
  await expect(heading('What was recorded')).toBeVisible({ timeout: 20_000 });
  await expect(recordings(recorder)).toHaveCount(1);
  expect(await keysOf(recorder)).toEqual([48]);
  await expect(
    recorder.getByRole('alert').filter({ hasText: 'Synthetic MIDI failure on note 54' }),
  ).toBeVisible();
  await expect(heading('Finish the missing notes')).toBeVisible();
  await expect(recordMissing54).toBeEnabled();
  await expect(unfinished.getByRole('button')).toHaveCount(1);
  // A failed send does not take back the test note that was heard.
  await expect(startButton(recorder)).toBeEnabled();
  expect(await evidence()).toMatchObject({
    requests: 1,
    messages: sent,
    rejected: [[0x90, 54, 100]],
  });

  await addButton(recorder).click();
  // The window stays, because a note is missing. It names that note, and the added recording is gone.
  await expect(recorder.getByRole('group', { name: 'What is left' })).toContainText(
    /1 sound added\..*Still to be recorded: .*MIDI 54\)\./,
  );
  await expect(recorder.getByRole('button', { name: 'Leave', exact: true })).toBeEnabled();
  await expect(recordings(recorder)).toHaveCount(0);
  await expect(heading('What was recorded')).toBeHidden();
  await expect(heading('Finish the missing notes')).toBeVisible();
  await expect(recordMissing54).toBeEnabled();

  // The test note was played with the hold duration, so another one asks for a new test note.
  await openAdvanced(recorder);
  await recorder.getByLabel('Hold duration', { exact: true }).fill('1.5');
  // A typed number counts when its field is left.
  await recorder.getByLabel('Hold duration', { exact: true }).press('Tab');
  await expect(recorder.locator('[data-starts-after]')).toHaveText(
    'Play the test note first, then listen to it.',
  );
  await expect(startButton(recorder)).toBeDisabled();
  await expect(startButton(recorder)).toHaveText('Start recording');
  await expect(recorder.getByRole('button', { name: 'Listen to it' })).toHaveCount(0);
  // The missing note is remembered, but it cannot be played before that either.
  await expect(unfinished.getByRole('button')).toHaveCount(1);
  await expect(recordMissing54).toBeDisabled();
  expect(await evidence()).toMatchObject({
    requests: 1,
    messages: sent,
    rejected: [[0x90, 54, 100]],
  });

  // Nothing waits to be added, so closing needs no discard confirmation; only root 48 reached the project.
  await recorder.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(recorder).toBeHidden();
  await openWorkspace(page, 'multisample');
  await expectMultisampleLoaded(page, 1);
});
