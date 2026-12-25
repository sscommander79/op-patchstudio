import { readFileSync } from 'node:fs';
import { openWorkspace } from './workspace-actions';
import { test, expect } from './control-audit-test';
import { gotoWorkspace } from './workspace-actions';
import { ADD_SOUNDS, applyAudioImport, assignImportKey } from './import-helpers';
function tone(name = 'audit-C4.wav') {
  const n = 4800,
    b = Buffer.alloc(44 + n * 2);
  b.write('RIFF');
  b.writeUInt32LE(b.length - 8, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(96000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++)
    b.writeInt16LE(
      Math.round(10000 * Math.sin(i / (name.startsWith('replacement') ? 25 : 20))),
      44 + 2 * i,
    );
  return { name, mimeType: 'audio/wav', buffer: b };
}
for (const width of [1440, 390])
  test(`multisample table ${width}px root editing replace clear and Undo`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await gotoWorkspace(page, 'multisample');
    await page.getByLabel('choose multisample audio files').setInputFiles(tone());
    await applyAudioImport(page);
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    const root = page.getByPlaceholder('C4 or 60').first();
    await expect(root).toBeVisible();
    await expect(root).toHaveValue('C4');
    await expect(page.getByText('midi 72', { exact: true })).toBeVisible();
    const original = await root.inputValue();
    await root.fill('64');
    await root.press('Enter');
    await expect(root).not.toHaveValue(original);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(root).toHaveValue(original);
    await root.fill('0');
    await root.press('Enter');
    await expect(root).toHaveValue('C-2');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(root).toHaveValue(original);
    await root.fill('Bb4');
    await root.press('Enter');
    await expect(root).toHaveValue('A#4');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(root).toHaveValue(original);
    await root.fill('invalid');
    await root.blur();
    await expect(root).toHaveValue(original);
    await page.getByRole('button', { name: 'Focus', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Replace sample', exact: true }).click();
    await (await chooser).setFiles(tone('replacement-C4.wav'));
    await assignImportKey(page, 'replacement-C4.wav', 72);
    await page
      .getByRole('dialog', { name: 'Import audio' })
      .getByLabel('Assignment for replacement-C4.wav')
      .selectOption('replace');
    await applyAudioImport(page);
    await expect(page.getByText('replacement-C4.wav', { exact: true }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    await page.getByTitle('clear', { exact: true }).first().click();
    await page.getByRole('button', { name: 'cancel', exact: true }).click();
    await expect(page.getByText('replacement-C4.wav', { exact: true }).first()).toBeVisible();
    await page.getByTitle('clear', { exact: true }).first().click();
    await page.getByRole('button', { name: 'ok', exact: true }).click();
    await expect(page.getByText('replacement-C4.wav', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(page.getByText('replacement-C4.wav', { exact: true }).first()).toBeVisible();
  });

for (const { width, advanceClock } of [
  { width: 1440, advanceClock: false },
  { width: 390, advanceClock: false },
  { width: 1440, advanceClock: true },
])
  test(`multisample table ${width}px supports keyboard audition${advanceClock ? ' while the audio clock advances' : ''}`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      advanceClock && browserName === 'firefox',
      'Firefox currentTime is task-stable; synchronous clock-advance injection is inapplicable. Ordinary Enter/Space cases still run.',
    );
    await page.addInitScript(() => {
      const win = window as Window & { __tableAudioStarts: number };
      win.__tableAudioStarts = 0;
      const original = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        win.__tableAudioStarts++;
        return original.apply(this, args);
      };
    });
    await page.setViewportSize({ width, height: 1000 });
    await gotoWorkspace(page, 'multisample');
    await page.getByLabel('choose multisample audio files').setInputFiles(tone());
    await applyAudioImport(page);
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    if (advanceClock)
      await page.evaluate(() => {
        const original = AudioParam.prototype.setValueAtTime;
        const createGain = BaseAudioContext.prototype.createGain;
        const contexts = new WeakMap<AudioParam, BaseAudioContext>();
        const probe = window as Window & { __tableClockAdvance: number };
        probe.__tableClockAdvance = 0;
        BaseAudioContext.prototype.createGain = function () {
          const node = createGain.call(this);
          contexts.set(node.gain, this);
          return node;
        };
        let injected = false;
        AudioParam.prototype.setValueAtTime = function (...args) {
          const context = contexts.get(this);
          if (!injected && args[0] === 0 && context) {
            injected = true;
            const before = context.currentTime;
            const until = performance.now() + 25;
            while (performance.now() < until) {
              /* force an audio render quantum to pass */
            }
            probe.__tableClockAdvance = context.currentTime - before;
          }
          return original.apply(this, args);
        };
      });
    const play = page.getByTitle('play', { exact: true }).first();
    await expect(play).toBeVisible();
    await play.scrollIntoViewIfNeeded();
    await play.focus();
    await expect(play).toBeFocused();
    await page.keyboard.down('Enter');
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { __tableAudioStarts: number }).__tableAudioStarts),
      )
      .toBe(1);
    await page.keyboard.up('Enter');
    await page.keyboard.down('Space');
    await expect
      .poll(() =>
        page.evaluate(() => (window as Window & { __tableAudioStarts: number }).__tableAudioStarts),
      )
      .toBe(2);
    await page.keyboard.up('Space');
    if (advanceClock)
      expect(
        await page.evaluate(
          () => (window as Window & { __tableClockAdvance: number }).__tableClockAdvance,
        ),
      ).toBeGreaterThan(0);
  });

// N5a: collision choices must preserve the actual instrument until a choice is committed.
test('root edit collision offers replace nearest and cancel without changing the cancelled assignment', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('first-C4.wav'), tone('second-C5.wav')]);
  await assignImportKey(page, 'first-C4.wav', 72);
  await assignImportKey(page, 'second-C5.wav', 84);
  await applyAudioImport(page);
  await page.getByRole('combobox', { name: 'Selected multisample zone' }).selectOption('0');
  await page.getByRole('button', { name: 'Change assignment', exact: true }).click();
  await page.getByRole('combobox', { name: 'Assign to key', exact: true }).selectOption('72');
  const choice = page.getByRole('dialog', { name: 'Root note already assigned' });
  await expect(choice.getByRole('button', { name: 'Replace', exact: true })).toBeVisible();
  await expect(choice.getByRole('button', { name: 'Nearest free key', exact: true })).toBeVisible();
  await choice.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByText('Assigned to C5', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Selected multisample zone' }).getByRole('option'),
  ).toHaveCount(2);
  await page.getByRole('button', { name: 'Change assignment', exact: true }).click();
  await page.getByRole('combobox', { name: 'Assign to key', exact: true }).selectOption('72');
  await choice.getByRole('button', { name: 'Nearest free key', exact: true }).click();
  await expect(page.getByText('Assigned to B3', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('combobox', { name: 'Selected multisample zone' }).getByRole('option'),
  ).toHaveCount(2);
});

test('legacy duplicate session loads flagged and blocks export until a zone is excluded', async ({
  page,
}) => {
  const fixture = JSON.parse(
    readFileSync(new URL('../fixtures/n5a/legacy-session.json', import.meta.url), 'utf8'),
  );
  const validId = 'legacy-valid-zone';
  const validAudio = Buffer.from(fixture.samples[0].data, 'base64');
  for (let frame = 0; frame < 8; frame++) validAudio.writeFloatLE(0.75, 24 + frame * 4);
  fixture.samples.push({
    ...fixture.samples[0],
    id: validId,
    name: 'valid.wav',
    data: validAudio.toString('base64'),
  });
  fixture.session.multisampleFiles.push({
    ...fixture.session.multisampleFiles[0],
    sampleId: validId,
    name: 'valid.wav',
    fileName: 'valid.wav',
    rootNote: 72,
  });
  await page.addInitScript(() => {
    const probe = window as Window & { __n5Audition: number[] };
    probe.__n5Audition = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) probe.__n5Audition.push(this.buffer.getChannelData(0)[0]);
      return start.apply(this, args);
    };
  });
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Workspace' })).toBeVisible();
  await expect(page.getByText('Checking saved work…', { exact: true })).toHaveCount(0);
  await page.evaluate(async (fixture) => {
    await new Promise<void>((resolve, reject) => {
      const seedError = (operation: string, event: Event, error: DOMException | null) =>
        new Error(
          `Legacy session seed ${operation}: event=${event.type}, error=${error?.name ?? 'none'}${error?.message ? ` (${error.message})` : ''}`,
        );
      const request = indexedDB.open('op-patchstudio-db');
      let openFailed = false;
      request.onerror = (event) => {
        openFailed = true;
        reject(seedError('open', event, request.error));
      };
      request.onblocked = (event) => {
        openFailed = true;
        reject(seedError('open blocked', event, null));
      };
      request.onupgradeneeded = (event) => {
        openFailed = true;
        request.transaction?.abort();
        reject(seedError('unexpected database upgrade', event, null));
      };
      request.onsuccess = () => {
        const db = request.result;
        if (openFailed) {
          db.close();
          return;
        }
        try {
          const tx = db.transaction(['sessions', 'samples'], 'readwrite');
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = tx.onabort = (event) => {
            const failedRequest = event.target instanceof IDBRequest ? event.target : null;
            const error = failedRequest?.error ?? tx.error;
            db.close();
            reject(seedError('write', event, error));
          };
          for (const sample of fixture.samples)
            tx.objectStore('samples').put({
              ...sample,
              // Match indexedDB.ts's binary envelope; native Blob writes abort in WebKit.
              data: {
                __opPatchBinary: 1,
                bytes: Uint8Array.from(atob(sample.data), (char) => char.charCodeAt(0)).buffer,
                mime: sample.blobType,
              },
            });
          tx.objectStore('sessions').put(fixture.session);
        } catch (error) {
          db.close();
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
    });
  }, fixture);
  await page.reload();
  await page.getByRole('button', { name: 'Restore saved work', exact: true }).click();
  await openWorkspace(page, 'multisample');
  await expect(
    page.getByRole('img', { name: 'Root-note conflict for legacy-a.wav', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Root-note conflict at MIDI 60', exact: true }),
  ).toBeVisible();
  const validKey = page.getByRole('button', { name: 'MIDI note 72, loaded', exact: true });
  const conflictKey = page.getByRole('button', {
    name: 'MIDI note 60, loaded; Root-note conflict',
    exact: true,
  });
  await validKey.focus();
  await page.keyboard.down('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as Window & { __n5Audition: number[] }).__n5Audition))
    .toEqual([0.75]);
  await page.keyboard.up('Enter');
  await conflictKey.focus();
  await page.keyboard.down('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as Window & { __n5Audition: number[] }).__n5Audition))
    .toEqual([0.75, 0.25]);
  await page.keyboard.up('Enter');
  // Both pointer routes must also remain mapped, including during a root conflict.
  await validKey.click();
  await conflictKey.click();
  await expect(page.getByRole('button', { name: /Add sounds to MIDI/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Root-note conflict for legacy-a.wav', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('img', { name: 'Root-note conflict for legacy-b.wav', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
  const preflight = page.getByRole('dialog', { name: 'Export OP-XY preset' });
  await expect(preflight.getByText(/Root-note conflict.*legacy-a.wav.*legacy-b.wav/)).toBeVisible();
  await expect(
    preflight.getByRole('button', { name: 'Download OP-XY preset', exact: true }),
  ).toBeDisabled();
  await preflight.getByRole('button', { name: 'Close export preflight', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Include this zone in device export' }).uncheck();
  await expect(
    page.getByRole('img', { name: 'Root-note conflict for legacy-a.wav', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('button', { name: 'Download OP-XY preset', exact: true }).click();
  await expect(
    preflight.getByRole('button', { name: 'Download OP-XY preset', exact: true }),
  ).toBeEnabled();
});

test('production focus file replacement route asks before replacing an occupied root', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page.getByLabel('choose multisample audio files').setInputFiles(tone('original.wav'));
  await assignImportKey(page, 'original.wav', 60);
  await applyAudioImport(page);
  await page
    .getByLabel('Choose replacement multisample', { exact: true })
    .setInputFiles(tone('replacement.wav'));
  await assignImportKey(page, 'replacement.wav', 60);
  const review = page.getByRole('dialog', { name: 'Import audio' });
  const assignment = review.getByRole('combobox', { name: 'Assignment for replacement.wav' });
  await expect(
    assignment.getByRole('option', { name: 'Nearest free key', exact: true }),
  ).toHaveCount(1);
  await expect(
    assignment.getByRole('option', { name: 'Replace recording at this note', exact: true }),
  ).toHaveCount(1);
  await expect(review.getByRole('button', { name: ADD_SOUNDS })).toBeDisabled();
  await review.getByRole('button', { name: 'Cancel import' }).click();
  await expect(page.getByRole('combobox', { name: 'Selected multisample zone' })).toContainText(
    'original.wav',
  );
  await expect(page.getByRole('combobox', { name: 'Selected multisample zone' })).not.toContainText(
    'replacement.wav',
  );
});
test('table edit collision cancels back to its root and re-inclusion asks before occupying a root', async ({
  page,
}) => {
  await gotoWorkspace(page, 'multisample');
  await page
    .getByLabel('choose multisample audio files')
    .setInputFiles([tone('low.wav'), tone('high.wav')]);
  await assignImportKey(page, 'low.wav', 60);
  await assignImportKey(page, 'high.wav', 72);
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const root = page
    .locator('[data-audio-import="multisample"][data-multisample-root="72"]')
    .getByPlaceholder('C4 or 60');
  await expect(root).toHaveValue('C4');
  await root.fill('60');
  await root.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Root note already assigned' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(root).toHaveValue('C4');
  await page.getByRole('button', { name: 'Focus', exact: true }).click();
  await page.getByRole('combobox', { name: 'Selected multisample zone' }).selectOption('0');
  await page.getByRole('checkbox', { name: 'Include this zone in device export' }).uncheck();
  await page.getByRole('button', { name: 'Change assignment', exact: true }).click();
  await page.getByRole('combobox', { name: 'Assign to key', exact: true }).selectOption('60');
  await expect(dialog).toBeHidden();
  const include = page.getByRole('checkbox', { name: 'Include this zone in device export' });
  await expect(include).not.toBeChecked();
  await include.click();
  await expect(dialog).toBeVisible();
  await expect(include).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(include).not.toBeChecked();
});
