import { test, expect } from './control-audit-test';
import { createDeflateRaw, deflateRawSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import { zipFixture, wavFixture } from '../../src/test/utils/presetChecker/fixtures';
import { baseDrumJson } from '../../src/components/drum/baseDrumJson';
import { baseMultisampleJson } from '../../src/components/multisample/baseMultisampleJson';
import { gotoWorkspace, openAdvanced } from './workspace-actions';

const encoder = new TextEncoder();
async function compressedZeros(size: number) {
  const compressor = createDeflateRaw(),
    output: Buffer[] = [];
  compressor.on('data', (chunk: Buffer) => output.push(chunk));
  const ended = new Promise<Buffer>((resolve, reject) => {
    compressor.on('end', () => resolve(Buffer.concat(output)));
    compressor.on('error', reject);
  });
  const chunk = Buffer.alloc(65536);
  for (let remaining = size; remaining > 0; remaining -= chunk.length)
    if (!compressor.write(chunk.subarray(0, Math.min(remaining, chunk.length))))
      await new Promise<void>((resolve) => compressor.once('drain', resolve));
  compressor.end();
  return ended;
}
for (const instrument of ['drum', 'multisample'] as const) {
  test(`${instrument}: existing-preset checker accepts valid ZIP, reports corruption and preserves dialog focus`, async ({
    page,
  }, info) => {
    await gotoWorkspace(page, instrument);
    await openAdvanced(page, /Preset and performance settings/);
    const trigger = page.getByRole('button', { name: 'Check existing preset', exact: true });
    await trigger.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Check existing preset', exact: true });
    const support = await page.evaluate(() => {
      try {
        new DecompressionStream('deflate-raw');
        return true;
      } catch {
        return false;
      }
    });
    await info.attach('raw-deflate-support', {
      body: JSON.stringify({ project: info.project.name, supported: support }),
      contentType: 'application/json',
    });
    if (info.project.name === 'chromium') expect(support).toBe(true);
    const patch = {
      ...(instrument === 'drum' ? baseDrumJson : baseMultisampleJson),
      regions: [
        {
          sample: 'Kick.wav',
          lokey: 0,
          hikey: 127,
          framecount: 4,
          'sample.start': 0,
          'sample.end': 4,
        },
      ],
    };
    const patchBytes = encoder.encode(JSON.stringify(patch)),
      audio = wavFixture();
    const zip = zipFixture([
      { name: 'patch.json', data: patchBytes, compressed: deflateRawSync(patchBytes), method: 8 },
      { name: 'Kick.wav', data: audio, compressed: deflateRawSync(audio), method: 8 },
    ]);
    const picker = dialog.getByLabel('Choose preset ZIP', { exact: true });
    await picker.focus();
    await picker.setInputFiles({
      name: 'valid.zip',
      mimeType: 'application/zip',
      buffer: Buffer.from(zip),
    });
    if (support) {
      await expect(dialog.getByRole('status')).toContainText('0 problems');
      await expect(dialog.locator('[data-code]')).toHaveCount(0);
      const corrupt = zipFixture([{ name: 'patch.json', data: encoder.encode('{') }]);
      await picker.setInputFiles({
        name: 'corrupt.zip',
        mimeType: 'application/zip',
        buffer: Buffer.from(corrupt),
      });
      await expect(dialog.locator('[data-code="invalid-json"]')).toBeVisible();
    } else
      await expect(dialog).toContainText(
        "This browser can't check ZIP files; choose the preset folder instead",
      );
    const folder = info.outputPath('Preset');
    await mkdir(folder, { recursive: true });
    await writeFile(`${folder}/patch.json`, patchBytes);
    await writeFile(`${folder}/Kick.wav`, audio);
    await dialog.getByLabel('Choose preset folder', { exact: true }).setInputFiles(folder);
    await expect(dialog.getByRole('status')).toContainText('0 problems');
    await expect(
      dialog.getByRole('heading', { name: 'Warnings: unverified on device' }),
    ).toBeVisible();
    await expect(dialog).toContainText('browser’s filesystem boundary');
    expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await dialog.getByRole('button', { name: 'Close', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(picker).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}
test('raw-deflate checker cancels above 256 MiB, stops processing and never starts the later entry', async ({
  page,
}, info) => {
  const compressed = await compressedZeros(268435456 + 8388608);
  await page.addInitScript(() => {
    const state = {
      cancels: 0,
      aborts: 0,
      writes: 0,
      largestWrite: 0,
      readers: [] as ReadableStreamDefaultReader<Uint8Array>[],
    };
    Object.assign(window, { __presetStreamProbe: state });
    const cancel = ReadableStreamDefaultReader.prototype.cancel;
    ReadableStreamDefaultReader.prototype.cancel = function (reason?: unknown) {
      state.cancels++;
      state.readers.push(this);
      return cancel.call(this, reason);
    };
    const abort = WritableStreamDefaultWriter.prototype.abort;
    WritableStreamDefaultWriter.prototype.abort = function (reason?: unknown) {
      state.aborts++;
      return abort.call(this, reason);
    };
    const write = WritableStreamDefaultWriter.prototype.write;
    WritableStreamDefaultWriter.prototype.write = function (chunk: Uint8Array) {
      state.writes++;
      state.largestWrite = Math.max(state.largestWrite, chunk.byteLength);
      return write.call(this, chunk);
    };
  });
  await gotoWorkspace(page, 'drum');
  const support = await page.evaluate(() => {
    try {
      new DecompressionStream('deflate-raw');
      return true;
    } catch {
      return false;
    }
  });
  if (!support) {
    expect(info.project.name).not.toBe('chromium');
    return;
  }
  await openAdvanced(page, /Preset and performance settings/);
  await page.getByRole('button', { name: 'Check existing preset', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Check existing preset', exact: true });
  const zip = zipFixture([
    { name: 'patch.json', data: encoder.encode(JSON.stringify({ type: 'unknown' })) },
    { name: 'bomb.bin', method: 8, compressed, declaredSize: 1 },
    {
      name: 'later.bin',
      method: 8,
      compressed: deflateRawSync(encoder.encode('later')),
      declaredSize: 5,
    },
  ]);
  await dialog
    .getByLabel('Choose preset ZIP', { exact: true })
    .setInputFiles({ name: 'bomb.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
  await expect(dialog.locator('[data-code="byte-limit"]')).toContainText('bomb.bin');
  await expect(dialog.getByRole('progressbar')).toHaveCount(0);
  const stopped = await page.evaluate(async () => {
    const state = (
      window as Window & {
        __presetStreamProbe: {
          cancels: number;
          aborts: number;
          writes: number;
          largestWrite: number;
          readers: ReadableStreamDefaultReader<Uint8Array>[];
        };
      }
    ).__presetStreamProbe;
    const writes = state.writes;
    await new Promise((resolve) => setTimeout(resolve, 30));
    const done = (await state.readers.at(-1)!.read()).done;
    return {
      cancels: state.cancels,
      aborts: state.aborts,
      stable: writes === state.writes,
      largestWrite: state.largestWrite,
      done,
    };
  });
  expect(stopped.cancels).toBe(1);
  expect(stopped.aborts).toBe(1);
  expect(stopped.stable).toBe(true);
  expect(stopped.done).toBe(true);
  expect(stopped.largestWrite).toBeLessThanOrEqual(65536);
  await expect(dialog.locator('[data-code="zip-size"]')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
});
