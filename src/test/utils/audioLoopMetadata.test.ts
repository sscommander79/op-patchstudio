import { describe, expect, it } from 'vitest';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { audioBufferToWav } from '../../utils/wavExport';
import { readWavMetadataFromArrayBuffer } from '../../utils/audio';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';

function chunk(
  bytes: Uint8Array,
  id: string,
  littleEndian: boolean,
): { offset: number; size: number } {
  const text = new TextDecoder();
  for (let offset = 12; offset + 8 <= bytes.length; ) {
    const name = text.decode(bytes.subarray(offset, offset + 4));
    const size = new DataView(bytes.buffer, bytes.byteOffset + offset + 4, 4).getUint32(
      0,
      littleEndian,
    );
    if (name === id) return { offset: offset + 8, size };
    offset += 8 + size + (size % 2);
  }
  throw new Error(`Missing ${id} chunk`);
}

function buffer(length: number): AudioBuffer {
  return new (AudioBuffer as unknown as new (
    channels: number,
    frames: number,
    rate: number,
  ) => AudioBuffer)(1, length, 48_000);
}

async function bytes(blob: Blob): Promise<Uint8Array> {
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  return new Uint8Array(data);
}

const exactBuffer = (value: Uint8Array): ArrayBuffer =>
  value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;

describe('loop metadata uses half-open frame boundaries', () => {
  it.each([
    { start: 0, end: 10, storedStart: 0, storedEnd: 9 },
    { start: 3, end: 10, storedStart: 3, storedEnd: 9 },
    { start: 5, end: 6, storedStart: 5, storedEnd: 5 },
  ])(
    'writes WAV smpl start unchanged and inclusive end for $start..$end',
    async ({ start, end, storedStart, storedEnd }) => {
      const output = await bytes(
        await audioBufferToWav(buffer(10), 16, { loopStart: start, loopEnd: end }),
      );
      const smpl = chunk(output, 'smpl', true);
      const view = new DataView(output.buffer, output.byteOffset + smpl.offset, smpl.size);
      expect(view.getUint32(28, true)).toBe(1);
      expect(view.getUint32(44, true)).toBe(storedStart);
      expect(view.getUint32(48, true)).toBe(storedEnd);
    },
  );

  it('does not enable a WAV loop when only a root note is supplied', async () => {
    const output = await bytes(await audioBufferToWav(buffer(10), 16, { rootNote: 64 }));
    const smpl = chunk(output, 'smpl', true);
    const view = new DataView(output.buffer, output.byteOffset + smpl.offset, smpl.size);
    expect(view.getUint32(12, true)).toBe(64);
    expect(view.getUint32(28, true)).toBe(0);
  });

  it.each([
    { start: 0, end: 10 },
    { start: 3, end: 10 },
    { start: 5, end: 6 },
  ])('writes AIFF MARK positions as exact boundaries for $start..$end', async ({ start, end }) => {
    const output = await bytes(
      await audioBufferToAiff(buffer(10), { bitDepth: 16, loopStart: start, loopEnd: end }),
    );
    const mark = chunk(output, 'MARK', false);
    const view = new DataView(output.buffer, output.byteOffset + mark.offset, mark.size);
    expect(view.getUint16(0, false)).toBe(2);
    expect(view.getUint32(4, false)).toBe(start);
    // Marker 1 occupies 12 bytes: id + position + Pascal "start" including padding.
    expect(view.getUint32(16, false)).toBe(end);
  });

  it('round trips WAV inclusive smpl ends back to half-open seconds', async () => {
    const output = await bytes(
      await audioBufferToWav(buffer(10), 16, { rootNote: 64, loopStart: 0, loopEnd: 10 }),
    );
    const metadata = await readWavMetadataFromArrayBuffer(
      exactBuffer(output),
      'tone.wav',
      output.length,
    );
    expect(metadata.hasLoopData).toBe(true);
    expect(metadata.loopStart).toBe(0);
    expect(metadata.loopEnd).toBe(10 / 48_000);
  });

  it('round trips AIFF boundary markers and leaves root-only WAV metadata loop-disabled', async () => {
    const aiff = await bytes(
      await audioBufferToAiff(buffer(10), {
        bitDepth: 16,
        rootNote: 64,
        loopStart: 0,
        loopEnd: 10,
      }),
    );
    const aiffMetadata = await readAudioMetadataFromArrayBuffer(
      exactBuffer(aiff),
      'tone.aif',
      aiff.length,
    );
    expect(aiffMetadata.hasLoopData).toBe(true);
    expect(aiffMetadata.loopEnd).toBe(10 / 48_000);

    const wav = await bytes(await audioBufferToWav(buffer(10), 16, { rootNote: 64 }));
    const wavMetadata = await readWavMetadataFromArrayBuffer(
      exactBuffer(wav),
      'tone.wav',
      wav.length,
    );
    expect(wavMetadata.hasLoopData).toBe(false);
  });
});

describe('what counts as a loop that the file brings', () => {
  type Marker = [name: string, position: number];
  const text = (value: string) => [...value].map((letter) => letter.charCodeAt(0)),
    word = (value: number) => [(value >> 8) & 255, value & 255],
    long = (value: number) => [...word(value >>> 16), ...word(value)],
    part = (id: string, data: number[]) => [...text(id), ...long(data.length), ...data];
  /** Ten frames, with markers 1, 2, … and a sustain loop from the first to the second of them. */
  function aiff(markers: Marker[], playMode?: number, instrumentFirst = false) {
    const mark = part('MARK', [
        ...word(markers.length),
        ...markers.flatMap(([name, position], index) => [
          ...word(index + 1),
          ...long(position),
          name.length,
          ...text(name),
          ...(name.length % 2 ? [] : [0]),
        ]),
      ]),
      loop = playMode === undefined ? [0, 0, 0] : [playMode, 1, 2],
      instrument = part('INST', [
        60,
        0,
        0,
        127,
        1,
        127,
        0,
        0,
        ...loop.flatMap(word),
        ...word(0),
        ...word(0),
        ...word(0),
      ]),
      body = [
        ...text('AIFF'),
        ...part('COMM', [
          ...word(1),
          ...long(10),
          ...word(16),
          0x40,
          0x0e,
          0xbb,
          0x80,
          0,
          0,
          0,
          0,
          0,
          0,
        ]),
        ...(instrumentFirst ? [...instrument, ...mark] : [...mark, ...instrument]),
        ...part('SSND', Array<number>(28).fill(0)),
      ];
    return new Uint8Array([...text('FORM'), ...long(body.length), ...body]);
  }
  const read = (file: Uint8Array, name: string) =>
    readAudioMetadataFromArrayBuffer(exactBuffer(file), name, file.length);

  it.each<[string, Marker[], number | undefined, boolean]>([
    [
      'a sustain loop',
      [
        ['start', 2],
        ['end', 8],
      ],
      1,
      true,
    ],
    [
      'one that goes to and fro, up to the last frame',
      [
        ['a', 0],
        ['b', 10],
      ],
      2,
      true,
    ],
    [
      'a sustain loop that is switched off',
      [
        ['Loop Start', 2],
        ['Loop End', 8],
      ],
      0,
      false,
    ],
    ['a sustain loop without its end', [['start', 2]], 1, false],
    [
      'a sustain loop that ends after the sound',
      [
        ['start', 2],
        ['end', 11],
      ],
      1,
      false,
    ],
    [
      'a sustain loop with its ends the wrong way round',
      [
        ['start', 8],
        ['end', 2],
      ],
      1,
      false,
    ],
    ['the marker "Start"', [['Start', 2]], undefined, false],
    ['the marker "Song start"', [['Song start', 2]], undefined, false],
    [
      'the markers "Start" and "End"',
      [
        ['Start', 0],
        ['End', 10],
      ],
      undefined,
      false,
    ],
    ['the marker "Loop start" alone', [['Loop start', 2]], undefined, false],
    [
      'the markers "Loop start" and "Loop end"',
      [
        ['Loop start', 2],
        ['Loop end', 8],
      ],
      undefined,
      true,
    ],
    ['no marker', [], undefined, false],
  ])('AIFF with %s', async (_, markers, playMode, result) => {
    expect((await read(aiff(markers, playMode), 'a.aif')).bringsLoop).toBe(result);
    expect((await read(aiff(markers, playMode, true), 'a.aif')).bringsLoop).toBe(result);
  });
  it('changes nothing about where the points of the file go', async () => {
    const one = await read(aiff([['Song start', 2]]), 'a.aif');
    expect(one).toMatchObject({ hasLoopData: true, loopStart: 2 / 48_000, loopEnd: 10 / 48_000 });
  });

  it.each([
    ['inside the sound', 2, 8, true],
    ['up to the last frame', 0, 9, true],
    ['that ends after the sound', 2, 10, false],
    ['with its ends the wrong way round', 8, 2, false],
    ['of nothing', 0, 0, false],
  ])('WAV with a loop %s', async (_, first, last, result) => {
    const file = await bytes(await audioBufferToWav(buffer(10), 16, { loopStart: 0, loopEnd: 10 })),
      view = new DataView(file.buffer, chunk(file, 'smpl', true).offset);
    view.setUint32(44, first, true);
    view.setUint32(48, last, true);
    const metadata = await read(file, 'a.wav');
    expect(metadata.bringsLoop).toBe(result);
    expect(metadata.hasLoopData).toBe(true);
  });
  it('a file from this app with a loop, and one without', async () => {
    const loop = { bitDepth: 16 as const, loopStart: 0, loopEnd: 10 };
    const looped = await bytes(await audioBufferToAiff(buffer(10), loop)),
      plain = await bytes(await audioBufferToWav(buffer(10), 16, { rootNote: 64 }));
    expect((await read(looped, 'a.aif')).bringsLoop).toBe(true);
    expect((await read(plain, 'a.wav')).bringsLoop).toBe(false);
  });
});
