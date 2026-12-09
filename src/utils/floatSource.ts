import { parseWavHeader } from './audio';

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
  if (source.originalBitDepth === 32 && bytes?.size) {
    const raw = await bytes.arrayBuffer();
    if (
      raw.byteLength >= 12 &&
      new DataView(raw).getUint32(0, false) === 0x52494646 &&
      new DataView(raw).getUint32(8, false) === 0x57415645
    ) {
      return isFloatSource(parseWavHeader(new DataView(raw)));
    }
  }
  return isFloatSource(source);
}
