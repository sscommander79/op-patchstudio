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
  frames?: number;
};

const FRAMES = 6;

function kit({
  type,
  bits,
  values,
  littleEndian = false,
  start,
  end,
  frames = FRAMES,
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
  const comm = [...u16(values.length), ...u32(frames), ...u16(bits), ...rate];
  const chunks = [
    ...text(type ? 'AIFC' : 'AIFF'),
    ...chunk('COMM', type ? [...comm, ...text(type), 0, 0] : comm),
    ...chunk('APPL', text(`op-1${JSON.stringify({ type: 'drum', drum_version: 2, start, end })}`)),
    ...chunk('SSND', [...u32(0), ...u32(0), ...audio]),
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
        // A small count of frames makes the parser read the positions as bytes.
        frames: 1,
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
