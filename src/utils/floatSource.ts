import { parseWavHeader, type WavHeader } from './wavHeader';

export interface SourceEncoding {
  isFloat?: boolean;
  format?: string;
}

/** One classification rule after source headers have been resolved at load time. */
export function isFloatSource(source: SourceEncoding): boolean {
  return source.isFloat === true || /^(IEEE Float|fl32|fl64)$/i.test(source.format ?? '');
}

const WINDOW_BYTES = 65536;
/** Far more chunks than any real file puts before its fmt chunk. */
const MAX_CHUNKS = 1024;
const FMT_ID = 0x666d7420;
/** The longest part of a fmt chunk the parser reads. */
const FMT_BYTES = 40;

/** The fmt chunk starts inside the window and runs out of it. */
function fmtCrossesWindow(view: DataView): boolean {
  for (let offset = 12; offset + 8 <= view.byteLength; ) {
    const size = view.getUint32(offset + 4, true);
    if (view.getUint32(offset, false) === FMT_ID)
      return offset + 8 + Math.min(size, FMT_BYTES) > view.byteLength;
    offset += 8 + size + (size & 1);
  }
  return false;
}

/** A fmt chunk the window does not hold whole: chunk headers, then only its own bytes. */
async function readHeaderByChunks(bytes: Blob): Promise<WavHeader | undefined> {
  for (let offset = 12, chunk = 0; chunk < MAX_CHUNKS && offset + 8 <= bytes.size; chunk++) {
    const head = new DataView(await bytes.slice(offset, offset + 8).arrayBuffer());
    const size = head.getUint32(4, true);
    if (head.getUint32(0, false) === FMT_ID) {
      const fmt = bytes.slice(offset, offset + 8 + Math.min(size, FMT_BYTES));
      const small = new Blob([bytes.slice(0, 12), fmt]);
      return parseWavHeader(new DataView(await small.arrayBuffer()));
    }
    offset += 8 + size + (size & 1);
  }
  return undefined;
}

/** Nothing when these bytes are no usable WAV header, or cannot be read. */
async function readSourceHeader(bytes: Blob): Promise<WavHeader | undefined> {
  try {
    const raw = await bytes.slice(0, WINDOW_BYTES).arrayBuffer();
    const view = new DataView(raw);
    const beyond = bytes.size > raw.byteLength;
    let header: WavHeader;
    try {
      header = parseWavHeader(view);
    } catch (error) {
      // A legal fmt chunk may follow a large data or JUNK chunk, or run past the window.
      const message = error instanceof Error ? error.message : '';
      if (beyond && /(missing|truncated) fmt chunk$/.test(message))
        return await readHeaderByChunks(bytes);
      throw error;
    }
    if (beyond && header.format === 'Extensible' && fmtCrossesWindow(view))
      return await readHeaderByChunks(bytes);
    return header;
  } catch {
    // Metadata repair must never prevent a decoded legacy record loading.
    return undefined;
  }
}

const headers = new WeakMap<Blob, Promise<WavHeader | undefined>>();

/**
 * One read for each stored file, failures included: a library export restores a preset
 * to check it and again to build it, and both must get the same answer. Every new export
 * fetches the preset again, so it has new Blobs and reads again.
 */
function sourceHeader(bytes: Blob): Promise<WavHeader | undefined> {
  let header = headers.get(bytes);
  if (!header) {
    header = readSourceHeader(bytes);
    headers.set(bytes, header);
  }
  return header;
}

type StoredEncoding = SourceEncoding & { originalBitDepth?: number };

/** The valid bits, only when the header proves this is integer PCM. */
function integerDepth(header: WavHeader): number | undefined {
  return header.format === 'PCM' && header.bitDepth >= 1 && header.bitDepth <= 64
    ? header.bitDepth
    : undefined;
}

/**
 * This app has stored 16-bit PCM copies of deeper and of float sources as a sample's
 * file (OP-1 import, and library loads before the Studio rewrite). A plain 16-bit
 * header cannot be told apart from such a copy, so it neither lowers a deeper saved
 * depth nor removes a saved float class, whatever depth was saved with it.
 */
function mayBeStoredCopy(header: WavHeader, saved: StoredEncoding): boolean {
  if (header.bitDepth !== 16 || header.containerBitDepth !== 16) return false;
  return isFloatSource(saved) || (saved.originalBitDepth ?? 0) > 16;
}

/**
 * Repair only the loaded record; original bytes outrank stale legacy metadata.
 * A header that proves integer PCM or IEEE float decides the class and the depth.
 */
export async function resolveSourceEncoding(
  source: StoredEncoding,
  bytes?: Blob | null,
): Promise<{ isFloat: boolean; originalBitDepth: number | undefined }> {
  const { originalBitDepth } = source;
  const saved = { isFloat: isFloatSource(source), originalBitDepth };
  const header = bytes?.size ? await sourceHeader(bytes) : undefined;
  if (!header) return saved;
  // Where the header proves no depth, the saved depth stands. An explicit float flag
  // stands too; otherwise the header's class settles a record with a missing or 32-bit depth.
  const doubtful =
    source.isFloat !== true && (originalBitDepth === undefined || originalBitDepth >= 32);
  const unproven = doubtful ? { isFloat: header.isFloat === true, originalBitDepth } : saved;
  // Float samples are 32 or 64 bits wide; any other depth means a damaged header.
  if (header.isFloat)
    return header.bitDepth === 32 || header.bitDepth === 64
      ? { isFloat: true, originalBitDepth: header.bitDepth }
      : unproven;
  if (mayBeStoredCopy(header, source)) return saved;
  const depth = integerDepth(header);
  return depth !== undefined ? { isFloat: false, originalBitDepth: depth } : unproven;
}
