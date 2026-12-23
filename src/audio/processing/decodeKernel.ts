/** The part of a parsed source header that locates and describes its samples. */
export interface PcmLayout {
  channels: number;
  frames: number;
  bitDepth: number;
  dataOffset: number;
  littleEndian: boolean;
  unsigned8: boolean;
  encoding: 'pcm' | 'float';
  blockAlign?: number;
}

export function decodePcmBytes(bytes: ArrayBuffer, header: PcmLayout): Float32Array[] {
  const { channels, frames, bitDepth, littleEndian, encoding, dataOffset } = header;
  const view = new DataView(bytes),
    width = bitDepth / 8;
  const channelData = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let ch = 0; ch < channels; ch++)
    for (let frame = 0; frame < frames; frame++) {
      const offset = dataOffset + frame * (header.blockAlign ?? channels * width) + ch * width;
      let sample: number;
      if (encoding === 'float')
        sample =
          bitDepth === 32
            ? view.getFloat32(offset, littleEndian)
            : view.getFloat64(offset, littleEndian);
      else if (bitDepth === 8)
        sample = header.unsigned8
          ? (view.getUint8(offset) - 128) / 128
          : view.getInt8(offset) / 128;
      else if (bitDepth === 16) sample = view.getInt16(offset, littleEndian) / 32768;
      else if (bitDepth === 32) sample = view.getInt32(offset, littleEndian) / 2147483648;
      else {
        const high = view.getUint8(offset + (littleEndian ? 2 : 0));
        const mid = view.getUint8(offset + 1),
          low = view.getUint8(offset + (littleEndian ? 0 : 2));
        let value = (high << 16) | (mid << 8) | low;
        if (value & 0x800000) value -= 0x1000000;
        sample = value / 8388608;
      }
      channelData[ch][frame] = sample;
    }
  return channelData;
}
