import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { isOP1DrumPreset, parseOP1DrumPreset } from '../../utils/op1DrumPresetParser';

type Kit = {
  /** The type in the header of an AIFC file; without it the file is a plain AIFF. */
  type?: string;
  bits: number;
  channels?: number;
  /** One list of whole numbers for each channel. */
  values: number[][];
  littleEndian?: boolean;
  start: number[];
  end: number[];
  /** Chunks after the sound. */
  after?: number[];
  /** What the file says of its sound, when that is not the plain truth. */
  claim?: { frames?: number; soundBytes?: number; soundOffset?: number };
  soundless?: boolean;
  nameless?: boolean;
};

function kit({
  type,
  bits,
  values,
  littleEndian = false,
  start,
  end,
  after = [],
  claim = {},
  soundless = false,
  nameless = false,
}: Kit): ArrayBuffer {
  const text = (value: string) => Array.from(value, (letter) => letter.charCodeAt(0));
  const u32 = (value: number) => [24, 16, 8, 0].map((shift) => (value >>> shift) & 255);
  const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
  const chunk = (id: string, bytes: number[]) => [
    ...text(id),
    ...u32(bytes.length),
    ...bytes,
    ...(bytes.length % 2 ? [0] : []),
  ];
  const width = bits / 8;
  const audio = values[0].flatMap((_, frame) =>
    values.flatMap((channel) => {
      const bytes = Array.from(
        { length: width },
        (_unused, place) => (channel[frame] >> (8 * (width - 1 - place))) & 255,
      );
      return littleEndian ? bytes.reverse() : bytes;
    }),
  );
  const rate = [0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0];
  const comm = [
    ...u16(values.length),
    ...u32(claim.frames ?? values[0].length),
    ...u16(bits),
    ...rate,
  ];
  const gap = claim.soundOffset ?? 0;
  const sound = chunk('SSND', [
    ...u32(gap),
    ...u32(0),
    ...Array.from({ length: gap }, () => 99),
    ...audio,
  ]);
  if (claim.soundBytes !== undefined) sound.splice(4, 4, ...u32(claim.soundBytes + 8));
  const chunks = [
    ...text(type ? 'AIFC' : 'AIFF'),
    ...chunk('COMM', type && !nameless ? [...comm, ...text(type), 0, 0] : comm),
    ...chunk('APPL', text(`op-1${JSON.stringify({ type: 'drum', drum_version: 2, start, end })}`)),
    ...(soundless ? [] : sound),
    ...after,
  ];
  return new Uint8Array([...text('FORM'), ...u32(chunks.length), ...chunks]).buffer;
}

describe('the encodings that the OP-1 import reads', () => {
  beforeEach(() => {
    const context = {
      createBuffer: (channels: number, length: number, sampleRate: number) => {
        const data = Array.from({ length: channels }, () => new Float32Array(length));
        return {
          numberOfChannels: channels,
          length,
          sampleRate,
          duration: length / sampleRate,
          getChannelData: (channel: number) => data[channel],
        } as unknown as AudioBuffer;
      },
    } as unknown as AudioContext;
    vi.spyOn(audioContextManager, 'getAudioContext').mockResolvedValue(context);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  const sixteen = [0x1234, -0x1234, 0x7fff, -0x8000, 1, -2];
  const twentyFour = [0x123456, -0x123456, 0x7fffff, -0x800000, 1, -2];

  it.each([
    ['16-bit AIFF', undefined, 16, false],
    ['16-bit NONE', 'NONE', 16, false],
    ['16-bit twos', 'twos', 16, false],
    ['16-bit sowt', 'sowt', 16, true],
    ['24-bit AIFF', undefined, 24, false],
    ['24-bit NONE', 'NONE', 24, false],
    ['24-bit twos', 'twos', 24, false],
    ['24-bit sowt', 'sowt', 24, true],
  ])('reads %s exactly', async (_name, type, bits, littleEndian) => {
    const values = bits === 16 ? sixteen : twentyFour;
    const file = kit({ type, bits, littleEndian, values: [values], start: [0, 2], end: [2, 6] });
    expect(isOP1DrumPreset(file)).toBe(true);
    const preset = await parseOP1DrumPreset(file, 'kit.aif');
    const full = 2 ** (bits - 1);
    expect(preset.samples.map((sample) => [...sample.audioBuffer.getChannelData(0)])).toEqual([
      values.slice(0, 2).map((value) => value / full),
      values.slice(2).map((value) => value / full),
    ]);
  });

  it.each([
    [16, 1],
    [16, 2],
    [24, 1],
    [24, 2],
  ])(
    'starts on a whole frame when the positions of a %i-bit file with %i channels are bytes',
    async (bits, channels) => {
      const width = (bits / 8) * channels;
      const values = Array.from({ length: channels }, (_, channel) =>
        Array.from({ length: 40 }, (_unused, frame) => (frame + 1) * 100 + channel),
      );
      const file = kit({
        type: 'sowt',
        bits,
        littleEndian: true,
        values,
        start: [0, 10 * width - 1],
        end: [10 * width - 1, 40 * width],
      });
      const preset = await parseOP1DrumPreset(file, 'kit.aif');
      const full = 2 ** (bits - 1);
      const read = preset.samples.map((sample) =>
        values.map((_, channel) => [...sample.audioBuffer.getChannelData(channel)]),
      );
      expect(read).toEqual([
        values.map((channel) => channel.slice(0, 10).map((value) => value / full)),
        values.map((channel) => channel.slice(10).map((value) => value / full)),
      ]);
    },
  );

  /** Frames 1 to `count`, so that a cut says where it lies. */
  const counted = (count: number) => Array.from({ length: count }, (_, frame) => frame + 1);
  const cuts = async (file: ArrayBuffer) =>
    (await parseOP1DrumPreset(file, 'kit.aif')).samples.map((sample) =>
      [...sample.audioBuffer.getChannelData(0)].map((value) => Math.round(value * 2 ** 15)),
    );

  it.each([4, 40, 400])(
    'takes positions for bytes as soon as one lies past the %i frames of the sound',
    async (frames) => {
      const half = frames / 2;
      const file = kit({
        bits: 16,
        values: [counted(frames)],
        // Only the end of the last sound tells.
        start: [0, frames],
        end: [frames, 2 * frames],
      });
      expect(await cuts(file)).toEqual([
        counted(frames).slice(0, half),
        counted(frames).slice(half),
      ]);
    },
  );

  it.each([4, 40, 400])(
    'takes positions up to the %i frames of the sound for frames',
    async (n) => {
      const file = kit({ bits: 16, values: [counted(n)], start: [0, 1], end: [1, n] });
      expect(await cuts(file)).toEqual([[1], counted(n).slice(1)]);
    },
  );

  it.each([
    ['an empty slice', [0, 8], [4, 8]],
    ['a slice that is there twice', [0, 0, 8], [4, 4, 8]],
    ['a slice without an end', [0, 8], [4]],
  ])('learns the unit from %s as well', async (_name, start, end) => {
    const file = kit({ bits: 16, values: [counted(4)], start, end });
    expect(await cuts(file)).toEqual([[1, 2]]);
  });

  it.each([
    ['frames', -1, 4],
    ['frames', -6, 4],
    ['frames', 0.5, 4],
    ['bytes', -1, 8],
    ['bytes', -6, 8],
    ['bytes', 0.5, 8],
  ])('leaves out a slice in %s that starts at %d', async (_unit, start, end) => {
    const values = [counted(4)];
    const others = kit({ bits: 16, values, start: [start, 0], end: [end, end] });
    expect(await cuts(others)).toEqual([[1, 2, 3, 4]]);
    const alone = kit({ bits: 16, values, start: [start], end: [end] });
    await expect(cuts(alone)).rejects.toThrow('No sample metadata found');
  });

  it('leaves out a slice that ends between two frames', async () => {
    const file = kit({ bits: 16, values: [counted(4)], start: [0, 2], end: [1.5, 4] });
    expect(await cuts(file)).toEqual([[3, 4]]);
  });

  it('spreads the large positions of a real OP-1 over the sound', async () => {
    const unit = 4096;
    const file = kit({
      type: 'sowt',
      bits: 16,
      littleEndian: true,
      values: [counted(400)],
      start: [0, 100 * unit, 250 * unit],
      end: [100 * unit, 250 * unit, 400 * unit],
    });
    expect(await cuts(file)).toEqual([
      counted(400).slice(0, 100),
      counted(400).slice(100, 250),
      counted(400).slice(250),
    ]);
  });

  // A chunk of 40 bytes behind the sound.
  const after = [...'JUNK'].map((letter) => letter.charCodeAt(0)).concat(0, 0, 0, 32);
  after.push(...Array.from({ length: 32 }, () => 77));

  it.each([
    ['frames', 1],
    ['bytes', 2],
    ['the unit of the OP-1', 4096],
  ])('reads no chunk behind the sound, with positions in %s', async (_name, unit) => {
    const places = { start: [0, 20 * unit], end: [20 * unit, 40 * unit] };
    const file = kit({ bits: 16, values: [counted(40)], after, ...places });
    expect(await cuts(file)).toEqual([counted(40).slice(0, 20), counted(40).slice(20)]);
  });

  it('ends with the sound when the file claims more frames than it holds', async () => {
    const places = { start: [0, 20], end: [20, 50] };
    const claim = { frames: 50 };
    expect(await cuts(kit({ bits: 16, values: [counted(40)], after, claim, ...places }))).toEqual([
      counted(40).slice(0, 20),
      counted(40).slice(20),
    ]);
  });

  it.each([1, 4096])('keeps to the file when it is cut short (unit %i)', async (unit) => {
    const file = kit({
      bits: 16,
      values: [counted(40)],
      claim: { soundBytes: 4_000_000 },
      start: [0, 20 * unit],
      end: [20 * unit, 40 * unit],
    });
    expect(await cuts(file)).toEqual([counted(40).slice(0, 20), counted(40).slice(20)]);
  });

  it('begins where SSND says that the sound begins', async () => {
    const claim = { soundOffset: 6 };
    const file = kit({ bits: 16, values: [counted(8)], after, claim, start: [0, 4], end: [4, 8] });
    expect(await cuts(file)).toEqual([
      [1, 2, 3, 4],
      [5, 6, 7, 8],
    ]);
  });

  it('refuses a file without sound', async () => {
    const file = kit({ bits: 16, values: [counted(8)], soundless: true, start: [0], end: [8] });
    await expect(parseOP1DrumPreset(file, 'kit.aif')).rejects.toThrow(
      /^“kit\.aif” holds no sound data\. It may be damaged\. Nothing was changed\. Choose another file\.$/,
    );
  });

  it('refuses an AIFC file that does not name the type of its sound', async () => {
    const values = [[1, 2, 3, 4, 5, 6]];
    const file = kit({ type: 'sowt', nameless: true, bits: 16, values, start: [0], end: [6] });
    await expect(parseOP1DrumPreset(file, 'kit.aif')).rejects.toThrow(
      /^“kit\.aif” holds sound without the name of its type\. The OP-1 import only reads .* Add sounds\.$/,
    );
  });

  it.each([
    ['8-bit', undefined, 8, '8-bit'],
    ['32-bit', undefined, 32, '32-bit'],
    ['32-bit little-endian', 'sowt', 32, '32-bit'],
    ['32-bit float', 'fl32', 32, '32-bit float'],
    ['64-bit float', 'fl64', 64, '64-bit float'],
    ['µ-law', 'ulaw', 16, 'µ-law'],
    ['A-law', 'alaw', 16, 'A-law'],
    ['an unknown type', 'ima4', 16, 'ima4'],
  ])('refuses %s and says what to do instead', async (_name, type, bits, words) => {
    const file = kit({ type, bits, values: [[1, 2, 3, 4, 5, 6]], start: [0], end: [6] });
    const refusal = parseOP1DrumPreset(file, 'kit.aif');
    await expect(refusal).rejects.toThrow(words);
    await expect(refusal).rejects.toThrow(
      /^“kit\.aif” holds .* The OP-1 import only reads 16-bit and 24-bit sound without compression\. Nothing was changed\. You can add the file as ordinary audio with Add sounds\.$/,
    );
    expect(audioContextManager.getAudioContext).not.toHaveBeenCalled();
  });
});
