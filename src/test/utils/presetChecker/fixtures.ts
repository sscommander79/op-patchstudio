// Test-only ZIP writer: intentionally independent of the checker and JSZip.
export interface ZipFixtureEntry {
  name: string;
  data?: Uint8Array;
  compressed?: Uint8Array;
  declaredSize?: number;
  method?: number;
  flags?: number;
  host?: number;
  external?: number;
  localName?: string;
  localMethod?: number;
  localFlags?: number;
}
export function zipFixture(entries: ZipFixtureEntry[], declaredCount = entries.length) {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [],
    records: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = enc.encode(entry.name),
      localName = enc.encode(entry.localName ?? entry.name);
    const data = entry.compressed ?? entry.data ?? new Uint8Array();
    let crc = 0xffffffff;
    for (const byte of entry.data ?? []) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    crc = (crc ^ 0xffffffff) >>> 0;
    const size = entry.declaredSize ?? entry.data?.length ?? data.length;
    const local = new Uint8Array(30 + localName.length),
      lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, entry.localFlags ?? entry.flags ?? 0x800, true);
    lv.setUint16(8, entry.localMethod ?? entry.method ?? 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, localName.length, true);
    local.set(localName, 30);
    const central = new Uint8Array(46 + name.length),
      cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, ((entry.host ?? 3) << 8) | 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, entry.flags ?? 0x800, true);
    cv.setUint16(10, entry.method ?? 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(38, entry.external ?? 0, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local, data);
    records.push(central);
    offset += local.length + data.length;
  }
  const cdSize = records.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22),
    ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, declaredCount, true);
  ev.setUint16(10, declaredCount, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const bytes = new Uint8Array(offset + cdSize + end.length);
  let position = 0;
  for (const part of [...locals, ...records, end]) {
    bytes.set(part, position);
    position += part.length;
  }
  return bytes;
}
export function wavFixture(
  options: {
    channels?: number;
    rate?: number;
    depth?: number;
    dataSize?: number;
    frames?: number;
  } = {},
) {
  const channels = options.channels ?? 1,
    depth = options.depth ?? 16,
    frames = options.frames ?? 4;
  const bytes = new Uint8Array(44 + frames * channels * Math.ceil(depth / 8));
  const view = new DataView(bytes.buffer),
    enc = new TextEncoder();
  bytes.set(enc.encode('RIFF'));
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(enc.encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, options.rate ?? 44100, true);
  view.setUint32(28, (options.rate ?? 44100) * channels * Math.ceil(depth / 8), true);
  view.setUint16(32, channels * Math.ceil(depth / 8), true);
  view.setUint16(34, depth, true);
  bytes.set(enc.encode('data'), 36);
  view.setUint32(40, options.dataSize ?? bytes.length - 44, true);
  return bytes;
}
