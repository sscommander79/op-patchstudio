import { CHUNK_BYTES, MAX_BYTES, MAX_ENTRIES, CheckerError, countBytes } from './types';
import type { ByteBudget, CheckerEntry } from './types';

const invalid = (message: string): never => {
  throw new CheckerError('zip-invalid', message);
};
const unsupported = (message: string): never => {
  throw new CheckerError('zip-unsupported', message);
};
function extent(offset: number, size: number, end: number) {
  if (
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(size) ||
    offset < 0 ||
    size < 0 ||
    offset > end - size
  )
    invalid('ZIP offset or length extends beyond its container.');
}
async function readAt(blob: Blob, offset: number, size: number) {
  extent(offset, size, blob.size);
  const bytes = new Uint8Array(await blob.slice(offset, offset + size).arrayBuffer());
  if (bytes.length !== size) invalid('Truncated ZIP data.');
  return bytes;
}
function validateExtra(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let offset = 0; offset < bytes.length; ) {
    extent(offset, 4, bytes.length);
    const id = view.getUint16(offset, true),
      size = view.getUint16(offset + 2, true);
    if (id === 1) unsupported('ZIP64 is not supported.');
    extent(offset + 4, size, bytes.length);
    offset += 4 + size;
  }
}
export function rawDeflateAvailable() {
  try {
    new DecompressionStream('deflate-raw');
    return true;
  } catch {
    return false;
  }
}

/** Parses records before constructing a namespace; never hands hostile input to JSZip. */
export async function readZip(blob: Blob): Promise<CheckerEntry[]> {
  if (blob.size > MAX_BYTES) throw new CheckerError('input-limit', 'ZIP input exceeds 256 MiB.');
  if (!rawDeflateAvailable())
    throw new CheckerError(
      'zip-unavailable',
      "This browser can't check ZIP files; choose the preset folder instead",
    );
  const tailStart = Math.max(0, blob.size - 65557),
    tail = await readAt(blob, tailStart, blob.size - tailStart);
  const tv = new DataView(tail.buffer);
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--)
    if (
      tv.getUint32(i, true) === 0x06054b50 &&
      i + 22 + tv.getUint16(i + 20, true) === tail.length
    ) {
      end = i;
      break;
    }
  if (end < 0) invalid('Missing or truncated ZIP end-of-directory record.');
  const eocd = tailStart + end;
  const disk = tv.getUint16(end + 4, true),
    cdDisk = tv.getUint16(end + 6, true);
  const onDisk = tv.getUint16(end + 8, true),
    declared = tv.getUint16(end + 10, true);
  const size = tv.getUint32(end + 12, true),
    start = tv.getUint32(end + 16, true);
  if (disk || cdDisk || onDisk !== declared) unsupported('Multi-disk ZIPs are not supported.');
  if (declared === 0xffff || size === 0xffffffff || start === 0xffffffff)
    unsupported('ZIP64 is not supported.');
  extent(start, size, eocd);
  if (start + size !== eocd)
    invalid('Unexpected data between the central directory and its end record.');
  const entries: CheckerEntry[] = [],
    localExtents: [number, number][] = [];
  let position = start;
  while (position < eocd) {
    if (entries.length === MAX_ENTRIES)
      throw new CheckerError('entry-limit', 'Preset exceeds 512 entries (including directories).');
    extent(position, 46, eocd);
    const raw = await readAt(blob, position, 46),
      view = new DataView(raw.buffer);
    if (view.getUint32(0, true) !== 0x02014b50) invalid('Malformed central-directory record.');
    const flags = view.getUint16(8, true),
      method = view.getUint16(10, true);
    if (flags & ~0x080e || flags & 1 || ![0, 8].includes(method))
      unsupported('Encrypted ZIPs or this ZIP compression/flag combination are not supported.');
    if (view.getUint16(34, true)) unsupported('Multi-disk ZIP entries are not supported.');
    const compressed = view.getUint32(20, true),
      declaredSize = view.getUint32(24, true),
      offset = view.getUint32(42, true);
    if ([compressed, declaredSize, offset].includes(0xffffffff))
      unsupported('ZIP64 is not supported.');
    const nameLength = view.getUint16(28, true),
      extraLength = view.getUint16(30, true),
      commentLength = view.getUint16(32, true);
    extent(position + 46, nameLength + extraLength + commentLength, eocd);
    const rawName = await readAt(blob, position + 46, nameLength);
    const extra = await readAt(blob, position + 46 + nameLength, extraLength);
    const comment = await readAt(blob, position + 46 + nameLength + extraLength, commentLength);
    validateExtra(extra);
    let name: string;
    try {
      // Legacy ASCII is unambiguous; unsupported legacy encodings are not guessed.
      if (!(flags & 0x800) && rawName.some((byte) => byte > 127))
        unsupported('ZIP filenames must be ASCII or marked UTF-8.');
      name = new TextDecoder('utf-8', { fatal: true }).decode(rawName);
    } catch (error) {
      if (error instanceof CheckerError) throw error;
      invalid('Invalid UTF-8 ZIP filename.');
    }
    extent(offset, 30, start);
    const localHeader = await readAt(blob, offset, 30),
      local = new DataView(localHeader.buffer);
    if (
      local.getUint32(0, true) !== 0x04034b50 ||
      local.getUint16(6, true) !== flags ||
      local.getUint16(8, true) !== method
    )
      invalid('Local header disagrees with its central-directory record.');
    const localNameLength = local.getUint16(26, true),
      localExtraLength = local.getUint16(28, true);
    extent(offset + 30, localNameLength + localExtraLength, start);
    const localName = await readAt(blob, offset + 30, localNameLength);
    if (localName.length !== rawName.length || !localName.every((byte, i) => byte === rawName[i]))
      invalid('Local filename disagrees with the central directory.');
    const localExtra = await readAt(blob, offset + 30 + localNameLength, localExtraLength);
    validateExtra(localExtra);
    const localCompressed = local.getUint32(18, true),
      localSize = local.getUint32(22, true);
    if ([localCompressed, localSize].includes(0xffffffff)) unsupported('ZIP64 is not supported.');
    if (
      !(flags & 8) &&
      (localCompressed !== compressed ||
        localSize !== declaredSize ||
        local.getUint32(14, true) !== view.getUint32(16, true))
    )
      invalid('Local entry sizes/checksum disagree with the central directory.');
    const dataStart = offset + 30 + localNameLength + localExtraLength;
    extent(dataStart, compressed, start);
    localExtents.push([offset, dataStart + compressed]);
    const external = view.getUint32(38, true),
      host = view.getUint16(4, true) >>> 8;
    entries.push({
      name: name!,
      rawName,
      external,
      host,
      method,
      flags,
      declaredSize,
      directory: name!.endsWith('/') || Boolean(external & 0x10),
      // Preserve raw fields/attributes, even when they are irrelevant to preset rules.
      centralHeader: raw,
      extra,
      comment,
      localHeader,
      localExtra,
      chunks: (budget) => entryChunks(blob, dataStart, compressed, method, budget),
    });
    position += 46 + nameLength + extraLength + commentLength;
  }
  localExtents.sort((a, b) => a[0] - b[0]);
  if (localExtents.some((range, i) => i > 0 && range[0] < localExtents[i - 1][1]))
    invalid('ZIP local entries overlap.');
  if (entries.length !== declared)
    invalid('Central-directory count disagrees with actual records.');
  return entries;
}

/** One output chunk can cross the budget. Cancel both ends before accepting more bytes. */
export async function* entryChunks(
  blob: Blob,
  offset: number,
  length: number,
  method: number,
  budget: ByteBudget,
): AsyncGenerator<Uint8Array> {
  extent(offset, length, blob.size);
  budget.signal?.throwIfAborted();
  if (method === 0) {
    for (let position = offset; position < offset + length; position += CHUNK_BYTES) {
      budget.signal?.throwIfAborted();
      const chunk = await readAt(blob, position, Math.min(CHUNK_BYTES, offset + length - position));
      countBytes(budget, chunk.length);
      yield chunk;
    }
    return;
  }
  const stream = new DecompressionStream('deflate-raw');
  const reader = stream.readable.getReader(),
    writer = stream.writable.getWriter();
  let stopped = false;
  const stop = async () => {
    stopped = true;
    await Promise.allSettled([reader.cancel(), writer.abort()]);
  };
  const aborted = () => {
    void stop();
  };
  budget.signal?.addEventListener('abort', aborted, { once: true });
  const feeding = (async () => {
    try {
      for (let position = offset; position < offset + length && !stopped; position += CHUNK_BYTES) {
        budget.signal?.throwIfAborted();
        const chunk = await readAt(
          blob,
          position,
          Math.min(CHUNK_BYTES, offset + length - position),
        );
        if (stopped) return;
        await writer.write(chunk);
      }
      if (!stopped) await writer.close();
    } catch (error) {
      if (!stopped) await writer.abort(error).catch(() => {});
    }
  })();
  try {
    while (true) {
      const result = await reader.read();
      budget.signal?.throwIfAborted();
      if (result.done) break;
      countBytes(budget, result.value.length);
      yield result.value;
    }
    await feeding;
  } finally {
    budget.signal?.removeEventListener('abort', aborted);
    await stop();
    await feeding;
  }
}
