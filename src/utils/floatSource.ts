import { parseWavHeader, type WavHeader } from './wavHeader';

export interface SourceEncoding {
  isFloat?: boolean;
  format?: string;
}

/** One classification rule after source headers have been resolved at load time. */
export function isFloatSource(source: SourceEncoding): boolean {
  return source.isFloat === true || /^(IEEE Float|fl32|fl64)$/i.test(source.format ?? '');
}

/** The base fmt fields may fit while the extensible subformat GUID crosses the slice. */
function hasIncompleteExtensibleBlock(view: DataView): boolean {
  for (let offset = 12; offset + 8 <= view.byteLength; ) {
    const size = view.getUint32(offset + 4, true);
    if (view.getUint32(offset, false) === 0x666d7420)
      return size >= 40 && offset + 8 + 40 > view.byteLength;
    offset += 8 + size + (size & 1);
  }
  return false;
}

/** The original file's header, or nothing when these bytes cannot prove anything. */
async function readSourceHeader(bytes: Blob): Promise<WavHeader | undefined> {
  try {
    const raw = await bytes.slice(0, 65536).arrayBuffer();
    const view = new DataView(raw);
    let header: WavHeader;
    try {
      header = parseWavHeader(view);
    } catch (error) {
      // A legal fmt chunk may follow a large data/JUNK chunk or cross the slice.
      if (
        bytes.size > raw.byteLength &&
        error instanceof Error &&
        ['Invalid WAV file: missing fmt chunk', 'Invalid WAV file: truncated fmt chunk'].includes(
          error.message,
        )
      ) {
        return parseWavHeader(new DataView(await bytes.arrayBuffer()));
      }
      throw error;
    }
    if (
      bytes.size > raw.byteLength &&
      header.format === 'Extensible' &&
      hasIncompleteExtensibleBlock(view)
    ) {
      header = parseWavHeader(new DataView(await bytes.arrayBuffer()));
    }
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
 * Repair only the loaded record; original bytes outrank stale legacy metadata.
 * An integer file takes its depth from the header when none was saved, or when an
 * older import saved the container width instead of the fewer valid bits.
 */
export async function resolveSourceEncoding(
  source: StoredEncoding,
  bytes?: Blob | null,
): Promise<{ isFloat: boolean; originalBitDepth: number | undefined }> {
  const { originalBitDepth } = source;
  if (source.isFloat === true) return { isFloat: true, originalBitDepth };
  if ((originalBitDepth === undefined || originalBitDepth >= 32) && bytes?.size) {
    const header = await readSourceHeader(bytes);
    if (header) {
      const headerDepth = integerDepth(header);
      const headerOutranks =
        originalBitDepth === undefined || originalBitDepth === header.containerBitDepth;
      return {
        isFloat: isFloatSource(header),
        originalBitDepth:
          headerDepth !== undefined && headerOutranks ? headerDepth : originalBitDepth,
      };
    }
  }
  return { isFloat: isFloatSource(source), originalBitDepth };
}

export async function restoreFloatSource(
  source: StoredEncoding,
  bytes?: Blob | null,
): Promise<boolean> {
  return (await resolveSourceEncoding(source, bytes)).isFloat;
}
