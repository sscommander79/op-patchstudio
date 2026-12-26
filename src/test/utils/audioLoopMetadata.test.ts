import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { appReducer, initialState } from '../../context/AppContext';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { audioBufferToWav } from '../../utils/wavExport';
import { audioContextManager } from '../../utils/audioContext';
import { nativeAudioDecoder, NativeRateDecodeError } from '../../utils/nativeAudioDecoder';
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

afterEach(() => vi.restoreAllMocks());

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
    ['of one frame, whose end is in it', 0, 0, true],
    ['of the last frame', 9, 9, true],
  ])('WAV with a loop %s', async (_, first, last, result) => {
    const file = await bytes(await audioBufferToWav(buffer(10), 16, { loopStart: 0, loopEnd: 10 })),
      view = new DataView(file.buffer, chunk(file, 'smpl', true).offset);
    view.setUint32(44, first, true);
    view.setUint32(48, last, true);
    const metadata = await read(file, 'a.wav');
    expect(metadata.bringsLoop).toBe(result);
    expect(metadata.hasLoopData).toBe(true);
  });
  it('WAV with a loop of one frame, as this app writes it', async () => {
    const file = await bytes(await audioBufferToWav(buffer(10), 16, { loopStart: 5, loopEnd: 6 }));
    expect(await read(file, 'a.wav')).toMatchObject({
      bringsLoop: true,
      loopStart: 5 / 48_000,
      loopEnd: 6 / 48_000,
    });
  });
  it('WAV whose smpl chunk has no room for the loop it speaks of takes none from what follows', async () => {
    const file = await bytes(await audioBufferToWav(buffer(10), 16, { loopStart: 2, loopEnd: 8 })),
      { offset } = chunk(file, 'smpl', true),
      view = new DataView(file.buffer);
    // 36 bytes say that there is one loop. The rest becomes another part, with bytes that look like one.
    view.setUint32(offset - 4, 36, true);
    file.set(text('junk'), offset + 36);
    view.setUint32(offset + 40, 16, true);
    const none = await bytes(await audioBufferToWav(buffer(10), 16, { rootNote: 60 })),
      { loopStart, loopEnd } = await read(none, 'a.wav');
    expect(await read(file, 'a.wav')).toMatchObject({
      hasLoopData: false,
      bringsLoop: false,
      loopStart,
      loopEnd,
    });
  });
  it.each([
    ['last frame', 9, true],
    ['one after it', 10, false],
    ['one that is there when the empty bytes count', 12, false],
  ])('WAV of 24 bits in four bytes, with a loop up to the %s', async (_, last, result) => {
    const samples = 10,
      le = (value: number, size: number) =>
        Array.from({ length: size }, (_, byte) => (value >>> (8 * byte)) & 255),
      riff = (id: string, data: number[]) => [...text(id), ...le(data.length, 4), ...data],
      body = [
        ...text('WAVE'),
        // One channel, and four bytes from one frame to the next, of which three hold the sound.
        ...riff('fmt ', [
          ...le(1, 2),
          ...le(1, 2),
          ...le(48_000, 4),
          ...le(192_000, 4),
          ...le(4, 2),
          ...le(24, 2),
        ]),
        ...riff('smpl', [
          ...[0, 0, 0, 60, 0, 0, 0, 1, 0].flatMap((value) => le(value, 4)),
          ...[0, 0, 2, last, 0, 0].flatMap((value) => le(value, 4)),
        ]),
        ...riff('data', Array<number>(4 * samples).fill(0)),
      ],
      file = new Uint8Array([...text('RIFF'), ...le(body.length, 4), ...body]),
      metadata = await read(file, 'a.wav');
    expect(metadata.audioBuffer!.length).toBe(samples);
    expect(metadata.bringsLoop).toBe(result);
  });
  it('WAV whose smpl chunk ends before its loop does brings none', async () => {
    const file = await bytes(await audioBufferToWav(buffer(10), 16, { loopStart: 2, loopEnd: 8 })),
      { offset } = chunk(file, 'smpl', true),
      view = new DataView(file.buffer);
    expect((await read(file, 'a.wav')).bringsLoop).toBe(true);
    // The last eight bytes become an empty part of their own. Both ends of the loop are still there.
    view.setUint32(offset - 4, 52, true);
    file.set(text('junk'), offset + 52);
    view.setUint32(offset + 56, 0, true);
    expect((await read(file, 'a.wav')).bringsLoop).toBe(false);
  });
  /** A WAV of ten frames whose smpl chunk is the last part, and really has only so many bytes. */
  const cutSmpl = async (kept: number, said = 60) => {
    const smpl = new Uint8Array(68),
      view = new DataView(smpl.buffer),
      plain = await bytes(await audioBufferToWav(buffer(10), 16));
    smpl.set(text('smpl'));
    [said, 0, 0, 0, 64, 0, 0, 0, 1, 0, 0, 0, 2, 7].forEach((value, index) =>
      view.setUint32(4 + 4 * index, value, true),
    );
    return new Uint8Array([...plain, ...smpl.subarray(0, 8 + kept)]);
  };
  it.each([
    [60, 64, true],
    [59, 64, false],
    [31, 64, false],
    [30, 64, false],
    [29, 64, false],
    [16, 64, false],
    [15, 61, false],
    [13, 61, false],
    [0, 61, false],
  ])('WAV cut after %s bytes of its smpl chunk is read', async (kept, midiNote, loop) => {
    expect(await read(await cutSmpl(kept), 'a C#3.wav')).toMatchObject({
      midiNote,
      hasLoopData: loop,
      bringsLoop: loop,
    });
  });
  it('WAV whose smpl chunk is too short for a root note takes none from the next part', async () => {
    expect((await read(await cutSmpl(60, 12), 'a C#3.wav')).midiNote).toBe(61);
    expect((await read(await cutSmpl(60, 16), 'a C#3.wav')).midiNote).toBe(64);
  });
  it.each([
    ['fewer frames than were expected', 8, 7, true],
    ['fewer frames than were expected, and the loop ends after them', 8, 8, false],
    ['more frames than were expected, and the loop needs them', 30, 29, true],
    ['its loop the wrong way round', 30, 1, false],
  ])('a compressed WAV that gives %s', async (_, frames, last, result) => {
    // Two bytes for each frame are said, so twenty are expected.
    const file = await bytes(await audioBufferToWav(buffer(20), 16, { loopStart: 2, loopEnd: 8 })),
      view = new DataView(file.buffer);
    view.setUint16(chunk(file, 'fmt ', true).offset, 2, true);
    view.setUint32(chunk(file, 'smpl', true).offset + 48, last, true);
    vi.spyOn(nativeAudioDecoder, 'decode').mockResolvedValue({
      sampleRate: 48_000,
      channelData: [new Float32Array(frames)],
    });
    const metadata = await read(file, 'a.wav');
    expect(metadata.audioBuffer!.length).toBe(frames);
    expect(metadata).toMatchObject({
      hasLoopData: true,
      bringsLoop: result,
      loopStart: 2 / 48_000,
    });
  });
  it.each([
    [2_176, false],
    [2_177, true],
  ])(
    'a compressed WAV of 22,050 Hz that is decoded to %s frames of 48,000 Hz',
    async (frames, result) => {
      const file = await bytes(
          await audioBufferToWav(buffer(20), 16, { loopStart: 0, loopEnd: 1_000 }),
        ),
        view = new DataView(file.buffer),
        format = chunk(file, 'fmt ', true).offset;
      view.setUint16(format, 2, true);
      view.setUint32(format + 4, 22_050, true);
      view.setUint32(chunk(file, 'smpl', true).offset + 48, 999, true);
      vi.spyOn(nativeAudioDecoder, 'decode').mockRejectedValue(
        new NativeRateDecodeError(22_050, new Error('not here')),
      );
      vi.spyOn(audioContextManager, 'getAudioContext').mockResolvedValue({
        sampleRate: 48_000,
        decodeAudioData: async () => buffer(frames),
      } as unknown as AudioContext);
      const metadata = await readWavMetadataFromArrayBuffer(
        exactBuffer(file),
        'a.wav',
        file.length,
        undefined,
        true,
      );
      expect(metadata).toMatchObject({ loopEnd: 1_000 / 22_050, bringsLoop: result });
    },
  );
  it.each<[string, Marker[], number | undefined]>([
    [
      'a sustain loop',
      [
        ['a', 2],
        ['b', 8],
      ],
      1,
    ],
    [
      'a sustain loop beside other names',
      [
        ['a', 2],
        ['b', 8],
        ['Song start', 1],
        ['Song end', 9],
      ],
      1,
    ],
    [
      'the markers "Loop start" and "Loop end"',
      [
        ['Loop start', 2],
        ['Loop end', 8],
      ],
      undefined,
    ],
  ])('AIFF loops where its loop is, in both orders of its parts: %s', async (_, markers, mode) => {
    for (const instrumentFirst of [false, true])
      expect(await read(aiff(markers, mode, instrumentFirst), 'a.aif')).toMatchObject({
        hasLoopData: true,
        bringsLoop: true,
        loopStart: 2 / 48_000,
        loopEnd: 8 / 48_000,
      });
  });
  it('AIFF whose points come from another marker than its loop brings none', async () => {
    const markers: Marker[] = [
      ['Loop start', 2],
      ['Loop end', 8],
      ['Verse start', 5],
    ];
    expect(await read(aiff(markers), 'a.aif')).toMatchObject({
      bringsLoop: false,
      loopStart: 5 / 48_000,
      loopEnd: 8 / 48_000,
    });
  });
  it.each([false, true])('AIFF: the export has the frames of the file (%s)', async (first) => {
    const markers: Marker[] = [
        ['a', 2],
        ['b', 8],
      ],
      file = aiff(markers, 1, first),
      metadata = await read(file, 'a.aif'),
      state = appReducer(initialState, {
        type: 'LOAD_MULTISAMPLE_FILE',
        payload: {
          file: new File([exactBuffer(file)], 'a.aif'),
          audioBuffer: metadata.audioBuffer,
          metadata,
          rootNoteOverride: 60,
        },
      }),
      settings = { ...state.multisampleSettings, sampleRate: 0, bitDepth: 0, channels: 0 },
      zip = await JSZip.loadAsync(
        await bytes(await generateMultisamplePatch({ ...state, multisampleSettings: settings })),
      ),
      patch = JSON.parse(await zip.file('patch.json')!.async('string'));
    expect(patch.regions[0]).toMatchObject({
      'loop.enabled': true,
      'loop.start': 2,
      'loop.end': 8,
    });
  });
  it('a file from this app with a loop, and one without', async () => {
    const loop = { bitDepth: 16 as const, loopStart: 0, loopEnd: 10 };
    const looped = await bytes(await audioBufferToAiff(buffer(10), loop)),
      plain = await bytes(await audioBufferToWav(buffer(10), 16, { rootNote: 64 }));
    expect((await read(looped, 'a.aif')).bringsLoop).toBe(true);
    expect((await read(plain, 'a.wav')).bringsLoop).toBe(false);
  });
});
