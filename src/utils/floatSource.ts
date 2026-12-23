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

/** A fmt chunk past the window: walk the chunk headers, then read only its own bytes. */
async function readLateHeader(bytes: Blob): Promise<WavHeader | undefined> {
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

/** The original file's header, or nothing when these bytes cannot prove anything. */
async function readSourceHeader(bytes: Blob): Promise<WavHeader | undefined> {
  try {
    const raw = await bytes.slice(0, WINDOW_BYTES).arrayBuffer();
    const view = new DataView(raw);
    const beyond = bytes.size > raw.byteLength;
    let header: WavHeader;
    try {
      header = parseWavHeader(view);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      // A legal fmt chunk may follow a large data or JUNK chunk.
      if (beyond && message === 'Invalid WAV file: missing fmt chunk')
        return await readLateHeader(bytes);
      if (!beyond || !fmtCrossesWindow(view)) throw error;
      return parseWavHeader(new DataView(await bytes.arrayBuffer()));
    }
    if (beyond && header.format === 'Extensible' && fmtCrossesWindow(view))
      header = parseWavHeader(new DataView(await bytes.arrayBuffer()));
    return header;
  } catch {
    // Metadata repair must never prevent a decoded legacy record loading.
    return undefined;
  }
}

type StoredEncoding = SourceEncoding & { originalBitDepth?: number };

/** The valid bits, only when the header proves this is integer PCM. */
function integerDepth(header: WavHeader): number | undefined {
  return header.format === 'PCM' && header.bitDepth >= 1 && header.bitDepth <= 32
    ? header.bitDepth
    : undefined;
}

/**
 * This app has stored 16-bit PCM copies of deeper and of float sources as a sample's
 * file (OP-1 import, and library loads before the Studio rewrite). A plain 16-bit
 * header cannot be told apart from such a copy, so it neither lowers a deeper saved
 * depth nor removes a saved float class.
 */
function mayBeStoredCopy(header: WavHeader, saved: StoredEncoding): boolean {
  if (header.bitDepth !== 16 || header.containerBitDepth !== 16) return false;
  const { originalBitDepth } = saved;
  return originalBitDepth === undefined ? isFloatSource(saved) : originalBitDepth > 16;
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
  // A record that already says 32-bit (or wider) float is not read again.
  if (source.isFloat === true && (originalBitDepth ?? 0) >= 32) return saved;
  const header = bytes?.size ? await readSourceHeader(bytes) : undefined;
  if (!header) return saved;
  if (header.isFloat) return { isFloat: true, originalBitDepth: header.bitDepth };
  if (mayBeStoredCopy(header, source)) return saved;
  const depth = integerDepth(header);
  if (depth !== undefined) return { isFloat: false, originalBitDepth: depth };
  // Without proof of an integer depth, only a missing or 32-bit depth is in doubt.
  return originalBitDepth === undefined || originalBitDepth >= 32
    ? { isFloat: false, originalBitDepth }
    : saved;
}

export async function restoreFloatSource(
  source: StoredEncoding,
  bytes?: Blob | null,
): Promise<boolean> {
  return (await resolveSourceEncoding(source, bytes)).isFloat;
}
