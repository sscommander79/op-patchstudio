import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDeflateRaw, deflateRawSync } from 'node:zlib';
import { readZip, entryChunks } from '../../../utils/presetChecker/zip';
// The acceptance bound is independent of the production constant.
const ACCEPTANCE_BYTE_LIMIT = 268_435_456;
import { zipFixture } from './fixtures';

const blob = (bytes: Uint8Array) => new Blob([Uint8Array.from(bytes).buffer]);
async function drain(bytes: Uint8Array, method: number) {
  const budget = { bytes: 0 };
  for await (const _chunk of entryChunks(blob(bytes), 0, bytes.length, method, budget)) {
    /* count in reader */
  }
  return budget.bytes;
}
async function compressedZeros(size: number) {
  const compressor = createDeflateRaw(),
    output: Buffer[] = [];
  compressor.on('data', (chunk: Buffer) => output.push(chunk));
  const ended = new Promise<Buffer>((resolve, reject) => {
    compressor.on('end', () => resolve(Buffer.concat(output)));
    compressor.on('error', reject);
  });
  const chunk = Buffer.alloc(65536);
  for (let remaining = size; remaining > 0; remaining -= chunk.length) {
    const part = chunk.subarray(0, Math.min(remaining, chunk.length));
    if (!compressor.write(part))
      await new Promise<void>((resolve) => compressor.once('drain', resolve));
  }
  compressor.end();
  return ended;
}
afterEach(() => vi.restoreAllMocks());
describe('bounded ZIP input', () => {
  it('enumerates stored and deflated records without collapsing raw names or attributes', async () => {
    const entries = await readZip(
      blob(zipFixture([{ name: 'x', data: new Uint8Array([1]), external: 123 }])),
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: 'x', external: 123, method: 0 });
    expect(Array.from(entries[0].rawName)).toEqual([120]);
  });
  it('stops at record 513 even when EOCD claims 1, directories included', async () => {
    const bytes = zipFixture(
      Array.from({ length: 513 }, (_, i) => ({ name: `d${i}/` })),
      1,
    );
    await expect(readZip(blob(bytes))).rejects.toMatchObject({ code: 'entry-limit' });
  });
  it('accepts exactly 512 entries', async () => {
    await expect(
      readZip(blob(zipFixture(Array.from({ length: 512 }, (_, i) => ({ name: `d${i}/` }))))),
    ).resolves.toHaveLength(512);
  });
  it.each([
    ['encrypted flag', { flags: 1 }, 'zip-unsupported'],
    ['unsupported method', { method: 9 }, 'zip-unsupported'],
    ['inconsistent local name', { localName: 'y' }, 'zip-invalid'],
    ['inconsistent local method', { localMethod: 8 }, 'zip-invalid'],
    ['inconsistent local flags', { localFlags: 0 }, 'zip-invalid'],
  ] as const)('rejects %s', async (_name, changes, code) => {
    await expect(readZip(blob(zipFixture([{ name: 'x', ...changes }])))).rejects.toMatchObject({
      code,
    });
  });
  it.each([
    'truncated EOCD',
    'truncated local header',
    'overlapping CD',
    'ZIP64 markers',
    'multi-disk',
    'data after CD',
    'CD extends past file',
    'metadata length past CD',
  ] as const)('rejects %s', async (name) => {
    let bytes = zipFixture([{ name: 'x' }]);
    const v = new DataView(bytes.buffer),
      end = bytes.length - 22;
    const cd = v.getUint32(end + 16, true);
    if (name === 'truncated EOCD') bytes = bytes.slice(0, -5);
    if (name === 'truncated local header') v.setUint32(cd + 42, cd - 10, true);
    if (name === 'overlapping CD') v.setUint32(18, cd, true);
    if (name === 'ZIP64 markers') v.setUint16(end + 10, 65535, true);
    if (name === 'multi-disk') v.setUint16(end + 4, 1, true);
    if (name === 'data after CD') v.setUint32(end + 12, v.getUint32(end + 12, true) - 1, true);
    if (name === 'CD extends past file') v.setUint32(end + 12, 0xffffffff - 1, true);
    if (name === 'metadata length past CD') v.setUint16(cd + 30, 65535, true);
    await expect(readZip(blob(bytes))).rejects.toMatchObject({
      code: name === 'ZIP64 markers' || name === 'multi-disk' ? 'zip-unsupported' : 'zip-invalid',
    });
  });
  it('counts actual output despite an understated declared size', async () => {
    const data = new Uint8Array(100000),
      compressed = deflateRawSync(data);
    const entries = await readZip(
      blob(zipFixture([{ name: 'x', compressed, method: 8, declaredSize: 1 }])),
    );
    const budget = { bytes: 0 };
    for await (const _chunk of entries[0].chunks(budget)) {
      /* drain */
    }
    expect(budget.bytes).toBe(100000);
  });
  it('counts stored bytes and rejects an actual shared byte budget overflow', async () => {
    const budget = { bytes: ACCEPTANCE_BYTE_LIMIT - 1 };
    await expect(
      (async () => {
        for await (const _chunk of entryChunks(blob(new Uint8Array(2)), 0, 2, 0, budget)) {
          /* drain */
        }
      })(),
    ).rejects.toMatchObject({ code: 'byte-limit' });
    expect(budget.bytes).toBe(ACCEPTANCE_BYTE_LIMIT + 1);
    expect(await drain(new Uint8Array([1, 2]), 0)).toBe(2);
  });
  it('cancels the real raw-deflate reader and aborts the writer above 256 MiB, then stops input', async () => {
    const compressed = await compressedZeros(ACCEPTANCE_BYTE_LIMIT + 8 * 1024 * 1024);
    const cancel = vi.spyOn(ReadableStreamDefaultReader.prototype, 'cancel');
    const abort = vi.spyOn(WritableStreamDefaultWriter.prototype, 'abort');
    const budget = { bytes: 0 },
      input = blob(compressed),
      slices = vi.spyOn(input, 'slice');
    await expect(
      (async () => {
        for await (const _chunk of entryChunks(input, 0, input.size, 8, budget)) {
          /* drain */
        }
      })(),
    ).rejects.toMatchObject({ code: 'byte-limit' });
    expect(budget.bytes).toBeGreaterThan(ACCEPTANCE_BYTE_LIMIT);
    expect(budget.bytes).toBeLessThan(ACCEPTANCE_BYTE_LIMIT + 8 * 1024 * 1024);
    expect(cancel).toHaveBeenCalled();
    expect(abort).toHaveBeenCalled();
    const reader = cancel.mock.contexts[0] as ReadableStreamDefaultReader<Uint8Array>;
    await expect(reader.read()).resolves.toMatchObject({ done: true });
    const reads = slices.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(slices).toHaveBeenCalledTimes(reads);
    expect(slices.mock.calls.every(([start, end]) => Number(end) - Number(start) <= 65536)).toBe(
      true,
    );
  }, 15000);
  it('rejects input larger than 256 MiB before slicing', async () => {
    const input = blob(new Uint8Array());
    Object.defineProperty(input, 'size', { value: ACCEPTANCE_BYTE_LIMIT + 1 });
    const slices = vi.spyOn(input, 'slice');
    await expect(readZip(input)).rejects.toMatchObject({ code: 'input-limit' });
    expect(slices).not.toHaveBeenCalled();
  });
  it('returns a folder alternative when raw deflate is unavailable', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      await expect(readZip(blob(zipFixture([])))).rejects.toMatchObject({
        code: 'zip-unavailable',
        message: "This browser can't check ZIP files; choose the preset folder instead",
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('accepts exactly 268435456 actual raw-deflate output bytes', async () => {
  const compressed = await compressedZeros(268_435_456);
  expect(await drain(compressed, 8)).toBe(268_435_456);
}, 15000);

it('rejects 268435457 actual raw-deflate output bytes', async () => {
  const compressed = await compressedZeros(268_435_457);
  await expect(drain(compressed, 8)).rejects.toMatchObject({ code: 'byte-limit' });
}, 15000);
