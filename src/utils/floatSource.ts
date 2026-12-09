import { parseWavHeader } from './wavHeader';

export interface SourceEncoding {
  isFloat?: boolean;
  format?: string;
}

/** One classification rule after source headers have been resolved at load time. */
export function isFloatSource(source: SourceEncoding): boolean {
  return source.isFloat === true || /^(IEEE Float|fl32|fl64)$/i.test(source.format ?? '');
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
      try {
        return isFloatSource(parseWavHeader(new DataView(raw)));
      } catch (error) {
        // A legal fmt chunk can follow a large data/JUNK chunk. Only that
        // missing-chunk case warrants reading the complete retained source.
        if (
          bytes.size > raw.byteLength &&
          error instanceof Error &&
          error.message === 'Invalid WAV file: missing fmt chunk'
        ) {
          return isFloatSource(parseWavHeader(new DataView(await bytes.arrayBuffer())));
        }
        throw error;
      }
    } catch {
      // Classification repair must never prevent a decoded legacy record loading.
    }
  }
  return isFloatSource(source);
}
