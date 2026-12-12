import { CheckerError } from './types';
export interface HeaderMetadata {
  frames?: number;
  rate: number;
  depth: number;
  channels: number;
  format: 'wav' | 'aiff';
  encoding: 'pcm' | 'float' | 'unknown';
}
const truncated = (): never => {
  throw new CheckerError(
    'audio-truncated',
    'Audio header or declared data extent is larger than the bytes present.',
  );
};
/** Holds one actual input chunk and fixed-size header fields; skips sample data without decoding. */
class Cursor {
  private chunk = new Uint8Array();
  private offset = 0;
  position = 0;
  private readonly source: AsyncIterator<Uint8Array>;
  constructor(source: AsyncIterator<Uint8Array>) {
    this.source = source;
  }
  async skip(length: number) {
    if (!Number.isSafeInteger(length) || length < 0) truncated();
    while (length) {
      if (this.offset === this.chunk.length) {
        const next = await this.source.next();
        if (next.done) truncated();
        this.chunk = next.value;
        this.offset = 0;
        if (!this.chunk.length) continue;
      }
      const take = Math.min(length, this.chunk.length - this.offset);
      this.offset += take;
      this.position += take;
      length -= take;
    }
  }
  async read(length: number) {
    if (length > 40 || length < 0) throw new Error('Header field exceeds fixed scanner buffer.');
    const result = new Uint8Array(length);
    for (let i = 0; i < length; i++) {
      if (this.offset === this.chunk.length) {
        const next = await this.source.next();
        if (next.done) truncated();
        this.chunk = next.value;
        this.offset = 0;
        if (!this.chunk.length) {
          i--;
          continue;
        }
      }
      result[i] = this.chunk[this.offset++];
      this.position++;
    }
    return result;
  }
}
const text = (bytes: Uint8Array, start = 0) =>
  String.fromCharCode(...bytes.subarray(start, start + 4));
function dimensions(channels: number, rate: number) {
  if (!Number.isInteger(channels) || channels < 1 || channels > 2)
    throw new CheckerError('audio-channels', 'Safety limit: audio must have one or two channels.');
  if (!Number.isFinite(rate) || rate <= 0 || rate > 192000)
    throw new CheckerError(
      'audio-rate',
      'Safety limit: sample rate must be positive and no higher than 192 kHz.',
    );
}
function extended(bytes: Uint8Array) {
  const exponent = ((bytes[0] & 0x7f) << 8) | bytes[1];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const mantissa = view.getUint32(2) * 2 ** 32 + view.getUint32(6);
  return (bytes[0] & 0x80 ? -1 : 1) * mantissa * 2 ** ((exponent || 1) - 16383 - 63);
}
export async function scanAudio(source: AsyncGenerator<Uint8Array>): Promise<HeaderMetadata> {
  const cursor = new Cursor(source);
  try {
    const initial = await cursor.read(12),
      iv = new DataView(initial.buffer);
    const wav = text(initial) === 'RIFF' && text(initial, 8) === 'WAVE';
    const form = text(initial, 8),
      aiff = text(initial) === 'FORM' && ['AIFF', 'AIFC'].includes(form);
    if (!wav && !aiff)
      throw new CheckerError('audio-header', 'Expected a WAV, AIFF or AIFC header.');
    const end = iv.getUint32(4, wav) + 8;
    if (end < 12) truncated();
    let header: HeaderMetadata | undefined,
      dataSize: number | undefined,
      blockAlign = 0,
      commFrames = 0;
    while (cursor.position < end) {
      if (end - cursor.position < 8) truncated();
      const raw = await cursor.read(8),
        view = new DataView(raw.buffer);
      const id = text(raw),
        size = view.getUint32(4, wav),
        start = cursor.position;
      if (size > end - start || size + (size & 1) > end - start) truncated();
      if (wav && id === 'fmt ' && !header) {
        if (size < 16) truncated();
        const fmt = await cursor.read(Math.min(size, 40)),
          fv = new DataView(fmt.buffer);
        let encoding = fv.getUint16(0, true);
        const channels = fv.getUint16(2, true),
          rate = fv.getUint32(4, true);
        dimensions(channels, rate);
        const container = fv.getUint16(14, true);
        let depth = container;
        if (encoding === 65534 && fmt.length >= 40 && fv.getUint16(16, true) >= 22) {
          const tail = [0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
          if (tail.every((byte, index) => fmt[index + 28] === byte)) {
            encoding = fv.getUint32(24, true);
            const valid = fv.getUint16(18, true);
            if (encoding === 1 && valid > 0 && valid <= container) depth = valid;
          }
        }
        blockAlign = fv.getUint16(12, true);
        header = {
          channels,
          rate,
          depth,
          format: 'wav',
          encoding: encoding === 1 ? 'pcm' : encoding === 3 ? 'float' : 'unknown',
        };
        if (encoding === 1 || encoding === 3) {
          if (container < 1 || container > 64 || blockAlign !== channels * Math.ceil(container / 8))
            throw new CheckerError('audio-header', 'Invalid PCM storage dimensions.');
        }
      } else if (aiff && id === 'COMM' && !header) {
        if (size < (form === 'AIFC' ? 22 : 18)) truncated();
        const comm = await cursor.read(form === 'AIFC' ? 22 : 18),
          cv = new DataView(comm.buffer);
        const channels = cv.getUint16(0),
          rate = extended(comm.subarray(8, 18)),
          depth = cv.getUint16(6);
        dimensions(channels, rate);
        commFrames = cv.getUint32(2);
        const compression = form === 'AIFC' ? text(comm, 18).toLowerCase() : 'none';
        header = {
          channels,
          rate,
          depth,
          format: 'aiff',
          encoding: ['none', 'twos', 'sowt'].includes(compression)
            ? 'pcm'
            : ['fl32', 'fl64'].includes(compression)
              ? 'float'
              : 'unknown',
        };
        if (depth < 1 || depth > 64)
          throw new CheckerError('audio-header', 'Invalid AIFF storage dimensions.');
      } else if (wav && id === 'data' && dataSize === undefined) dataSize = size;
      else if (aiff && id === 'SSND' && dataSize === undefined) {
        if (size < 8) truncated();
        const sound = await cursor.read(8),
          displacement = new DataView(sound.buffer).getUint32(0);
        if (displacement > size - 8) truncated();
        dataSize = size - 8 - displacement;
      }
      await cursor.skip(size - (cursor.position - start) + (size & 1));
    }
    if (!header || dataSize === undefined)
      throw new CheckerError('audio-header', 'Audio is missing format or sound data.');
    if (header.encoding !== 'unknown') {
      const storageBytes = wav ? blockAlign : header.channels * Math.ceil(header.depth / 8);
      if (storageBytes <= 0 || dataSize % storageBytes !== 0)
        throw new CheckerError('audio-header', 'PCM data is not a whole number of frames.');
      const frames = wav ? dataSize / storageBytes : commFrames;
      if (frames * storageBytes > dataSize) truncated();
      header.frames = frames;
    }
    return header;
  } finally {
    await source.return(undefined);
  }
}
