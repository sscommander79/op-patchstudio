/** Small independent containers: sample integers are written without an audio encoder. */
export function reviewWav(
  values: number[],
  depth = 16,
  channels = 1,
  format = 1,
  rate = 44100,
  extensible = false,
) {
  const fmtSize = extensible ? 40 : 16;
  const data = 12 + 8 + fmtSize + 8;
  const bytes = new ArrayBuffer(data + values.length * (depth / 8));
  const v = new DataView(bytes);
  const tag = (p: number, s: string) =>
    new Uint8Array(bytes, p, 4).set(new TextEncoder().encode(s));
  tag(0, 'RIFF');
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  tag(data - 8, 'data');
  v.setUint32(4, bytes.byteLength - 8, true);
  v.setUint32(16, fmtSize, true);
  v.setUint16(20, extensible ? 65534 : format, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, (rate * channels * depth) / 8, true);
  v.setUint16(32, (channels * depth) / 8, true);
  v.setUint16(34, depth, true);
  if (extensible) {
    v.setUint16(36, 22, true);
    v.setUint16(38, depth, true);
    v.setUint32(44, format, true);
    new Uint8Array(bytes, 48, 12).set([0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113]);
  }
  v.setUint32(data - 4, (values.length * depth) / 8, true);
  values.forEach((value, i) => {
    const p = data + (i * depth) / 8;
    if (format === 3) v.setFloat32(p, value, true);
    else if (depth === 8) v.setUint8(p, value);
    else for (let b = 0; b < depth / 8; b++) v.setUint8(p + b, value >> (8 * b));
  });
  return bytes;
}
export function reviewAiff(values: number[], depth = 16, compression?: string, rate = 44100) {
  const comm = compression ? 24 : 18;
  const data = 12 + 8 + comm + 16;
  const size = (values.length * depth) / 8;
  const bytes = new ArrayBuffer(data + size + (size & 1));
  const v = new DataView(bytes);
  const tag = (p: number, s: string) =>
    new Uint8Array(bytes, p, 4).set(new TextEncoder().encode(s));
  tag(0, 'FORM');
  tag(8, compression ? 'AIFC' : 'AIFF');
  tag(12, 'COMM');
  tag(data - 16, 'SSND');
  v.setUint32(4, bytes.byteLength - 8);
  v.setUint32(16, comm);
  v.setUint16(20, 1);
  v.setUint32(22, values.length);
  v.setUint16(26, depth);
  const exponent = Math.floor(Math.log2(rate));
  const mantissa = (rate / 2 ** exponent) * 2 ** 31;
  v.setUint16(28, exponent + 16383);
  v.setUint32(30, Math.floor(mantissa));
  v.setUint32(34, Math.round((mantissa % 1) * 2 ** 32));
  if (compression) tag(38, compression);
  v.setUint32(data - 12, size + 8);
  values.forEach((value, i) => {
    for (let b = 0; b < depth / 8; b++)
      v.setUint8(
        data + (i * depth) / 8 + (compression === 'sowt' ? b : depth / 8 - 1 - b),
        value >> (8 * b),
      );
  });
  return bytes;
}
