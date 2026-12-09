// Dependency-free RIFF/WAVE header parsing, shared by imports and legacy restoration.

export interface WavHeader {
  format: string;
  isFloat?: boolean;
  sampleRate: number;
  bitDepth: number;
  containerBitDepth: number;
  channels: number;
  dataLength: number;
}

export function parseWavHeader(view: DataView): WavHeader {
  if (view.byteLength < 12 || view.getUint32(0, false) !== 0x52494646)
    throw new Error('Invalid WAV file: missing RIFF header');
  if (view.getUint32(8, false) !== 0x57415645)
    throw new Error('Invalid WAV file: missing WAVE format');

  let offset = 12,
    fmtOffset = -1,
    fmtSize = 0,
    dataLength = 0,
    foundData = false;
  while (offset + 8 <= view.byteLength) {
    const id = view.getUint32(offset, false),
      size = view.getUint32(offset + 4, true);
    if (id === 0x666d7420 && fmtOffset === -1) {
      fmtOffset = offset + 8;
      fmtSize = size;
    } else if (id === 0x64617461 && !foundData) {
      dataLength = size;
      foundData = true;
    }
    if (fmtOffset !== -1 && foundData) break;
    offset += 8 + size + (size & 1);
  }
  if (fmtOffset === -1) throw new Error('Invalid WAV file: missing fmt chunk');
  if (fmtSize < 16 || fmtOffset + 16 > view.byteLength)
    throw new Error('Invalid WAV file: truncated fmt chunk');

  let audioFormat = view.getUint16(fmtOffset, true);
  const containerDepth = view.getUint16(fmtOffset + 14, true);
  let bitDepth = containerDepth;
  if (
    audioFormat === 65534 &&
    fmtSize >= 40 &&
    fmtOffset + 40 <= view.byteLength &&
    view.getUint16(fmtOffset + 16, true) >= 22
  ) {
    const guidTail = [0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
    if (guidTail.every((byte, i) => view.getUint8(fmtOffset + 28 + i) === byte)) {
      const subformat = view.getUint32(fmtOffset + 24, true);
      if (subformat === 1 || subformat === 3) audioFormat = subformat;
      const validBits = view.getUint16(fmtOffset + 18, true);
      if (subformat === 1 && validBits >= 1 && validBits <= containerDepth) bitDepth = validBits;
    }
  }
  const names: Record<number, string> = {
    1: 'PCM',
    3: 'IEEE Float',
    6: 'A-law',
    7: 'μ-law',
    65534: 'Extensible',
  };
  return {
    format: names[audioFormat] || `Format ${audioFormat}`,
    isFloat: audioFormat === 3,
    sampleRate: view.getUint32(fmtOffset + 4, true),
    bitDepth,
    containerBitDepth: containerDepth,
    channels: view.getUint16(fmtOffset + 2, true),
    dataLength,
  };
}
