import { parseWavHeader } from './wavHeader';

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

/** Repair only the loaded record; original bytes outrank stale legacy metadata. */
export async function restoreFloatSource(
  source: SourceEncoding & { originalBitDepth?: number },
  bytes?: Blob | null,
): Promise<boolean> {
  if (source.isFloat === true) return true;
  if ((source.originalBitDepth === undefined || source.originalBitDepth >= 32) && bytes?.size) {
    try {
      const raw = await bytes.slice(0, 65536).arrayBuffer();
      const view = new DataView(raw);
      let header;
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
          return isFloatSource(parseWavHeader(new DataView(await bytes.arrayBuffer())));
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
      return isFloatSource(header);
    } catch {
      // Classification repair must never prevent a decoded legacy record loading.
    }
  }
  return isFloatSource(source);
}
