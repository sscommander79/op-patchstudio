export function sineWav(depth = 16, float = false) {
  const frames = 44100,
    width = depth / 8;
  const bytes = new ArrayBuffer(44 + frames * width),
    view = new DataView(bytes);
  const text = new TextEncoder();
  for (const [offset, id] of [
    [0, 'RIFF'],
    [8, 'WAVE'],
    [12, 'fmt '],
    [36, 'data'],
  ] as const)
    new Uint8Array(bytes, offset, 4).set(text.encode(id));
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * width, true);
  view.setUint16(32, width, true);
  view.setUint16(34, depth, true);
  view.setUint32(40, frames * width, true);
  for (let i = 0; i < frames; i++) {
    const sample = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 44100),
      offset = 44 + i * width;
    if (float) view.setFloat32(offset, sample, true);
    else if (depth === 8) view.setUint8(offset, Math.round(sample * 127) + 128);
    else if (depth === 16) view.setInt16(offset, Math.round(sample * 32767), true);
    else {
      const value = Math.round(sample * 8388607);
      view.setUint8(offset, value & 255);
      view.setUint8(offset + 1, (value >> 8) & 255);
      view.setUint8(offset + 2, (value >> 16) & 255);
    }
  }
  return bytes;
}
