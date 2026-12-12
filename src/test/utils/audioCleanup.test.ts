import { describe, expect, it } from 'vitest';
import { fadeAudio, removeDcOffset, trimSilence } from '../../utils/audioCleanup';

function signal(channels: number[][], sampleRate = 1000) {
  const buffer = new AudioBuffer({
    numberOfChannels: channels.length,
    length: channels[0].length,
    sampleRate,
  });
  channels.forEach((data, channel) => buffer.copyToChannel(Float32Array.from(data), channel));
  return buffer;
}
const pcm = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    Array.from(buffer.getChannelData(channel)),
  );

describe('immutable sample cleanup', () => {
  it('trims using the union of channels and the inclusive dBFS boundary, retaining pre-roll', () => {
    const input = signal([
      [0, 0, 0, 0.125, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, -0.5, 0, 0],
    ]);
    // -18.0618 dBFS is exactly amplitude 0.125; start 3 minus two pre-roll frames.
    const result = trimSilence(input, 20 * Math.log10(0.125), 2);
    expect(result.startFrame).toBe(1);
    expect(result.buffer.length).toBe(5);
    expect(pcm(result.buffer)).toEqual([
      [0, 0, 0.125, 0, 0],
      [0, 0, 0, 0, -0.5],
    ]);
    expect(trimSilence(input, -6, 0).buffer.length).toBe(8); // Entirely below threshold: retain silence/quiet audio.
    expect(trimSilence(input, -60, 100).startFrame).toBe(0);
  });

  it('uses -60 dBFS and 5 ms defaults, rounds pre-roll up and clamps it at the beginning', () => {
    const values = new Array<number>(20).fill(0);
    values[10] = 0.002;
    const input = signal([values], 1100);
    const result = trimSilence(input);
    expect(result.startFrame).toBe(4); // ceil(5 ms * 1100 Hz) = 6 frames.
    expect(result.buffer.length).toBe(7);
    expect(trimSilence(input, -40, 0).buffer.length).toBe(20);
  });

  it.each(['linear', 'equal-power'] as const)(
    'fades %s at endpoints and midpoint in milliseconds',
    (curve) => {
      const result = fadeAudio(signal([new Array<number>(10).fill(1)]), 5, 5, curve);
      const data = result.getChannelData(0);
      expect(data[0]).toBe(0);
      expect(data[4]).toBe(1);
      expect(data[5]).toBe(1);
      expect(data[9]).toBe(0);
      expect(data[2]).toBeCloseTo(curve === 'linear' ? 0.5 : Math.SQRT1_2, 7);
      expect(data[7]).toBeCloseTo(curve === 'linear' ? 0.5 : Math.SQRT1_2, 7);
    },
  );

  it('clamps overlong fades and treats a one-frame fade as silence', () => {
    expect(pcm(fadeAudio(signal([[1]]), 100, 0, 'linear'))).toEqual([[0]]);
    expect(pcm(fadeAudio(signal([[1, 1, 1]]), 100, 0, 'linear'))).toEqual([[0, 0.5, 1]]);
  });

  it('removes each channel mean independently below 1e-4 on generated signals', () => {
    const input = signal(
      [0.3, -0.2].map((offset) =>
        Array.from({ length: 1501 }, (_, frame) => offset + 0.4 * Math.sin(frame / 11)),
      ),
    );
    const output = removeDcOffset(input);
    for (let channel = 0; channel < 2; channel++) {
      const data = output.getChannelData(channel);
      expect(Math.abs(data.reduce((sum, value) => sum + value, 0) / data.length)).toBeLessThan(
        1e-4,
      );
      expect(data[1] - data[0]).toBeCloseTo(
        input.getChannelData(channel)[1] - input.getChannelData(channel)[0],
        6,
      );
    }
  });

  it.each([
    ['trim', (input: AudioBuffer) => trimSilence(input, -60, 0).buffer],
    ['fade', (input: AudioBuffer) => fadeAudio(input, 3, 3, 'linear')],
    ['DC', removeDcOffset],
    ['trim no-op', (input: AudioBuffer) => trimSilence(input, 0, 0).buffer],
    ['fade no-op', (input: AudioBuffer) => fadeAudio(input, 0, 0, 'linear')],
    ['DC no-op', (input: AudioBuffer) => removeDcOffset(input)],
  ] as const)(
    '%s returns a new buffer and preserves every input sample exactly',
    (name, operation) => {
      const input = signal(
        name === 'DC'
          ? [
              [0.1, 0.2, 0.4],
              [-0.3, -0.1, 0.2],
            ]
          : [
              [0, -0, 0.25, -0.25, 0, 0],
              [0, 0, -0.5, 0.5, 0, -0],
            ],
      );
      const before = pcm(input);
      const output = operation(input);
      expect(output).not.toBe(input);
      if (name === 'DC no-op') expect(pcm(output)).toEqual(before);
      expect(pcm(input)).toEqual(before);
    },
  );

  it('rejects invalid controls and non-finite input before changing audio', () => {
    const input = signal([[0, Number.NaN, 1]]);
    expect(() => removeDcOffset(input)).toThrow(/finite/i);
    expect(() => fadeAudio(signal([[1]]), -1, 0, 'linear')).toThrow();
    expect(() => trimSilence(signal([[1]]), Number.NaN, 0)).toThrow();
  });
});
