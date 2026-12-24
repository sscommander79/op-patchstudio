import { describe, expect, it } from 'vitest';
import { measureLoopJoin } from '../../utils/loopFinder';
import { normalizeSecondRanges } from '../../utils/loopEditing';
import { exportedRanges } from '../../utils/loopRounding';

const SOURCE_RATE = 48000;
const SECONDS = 2;

/** A steady tone with three partials, the same sound at any rate. */
function tone(rate: number, frequency: number, channels = 1): AudioBuffer {
  const audio = new (AudioBuffer as unknown as new (
    channels: number,
    length: number,
    sampleRate: number,
  ) => AudioBuffer)(channels, rate * SECONDS, rate);
  for (let channel = 0; channel < channels; channel += 1) {
    const data = audio.getChannelData(channel);
    for (let frame = 0; frame < data.length; frame += 1) {
      for (const partial of [1, 2, 3]) {
        if (partial * frequency < rate / 2)
          data[frame] +=
            (0.4 / partial) * Math.sin((2 * Math.PI * partial * frequency * frame) / rate);
      }
    }
  }
  return audio;
}

/** A loop of whole periods, at frames of the source, as the loop finder gives. */
function wholePeriods(frequency: number, from: number, periods: number) {
  const start = Math.round(from * SOURCE_RATE);
  const end = start + Math.round((periods * SOURCE_RATE) / frequency);
  return { start: start / SOURCE_RATE, end: end / SOURCE_RATE };
}

const joinOf = (audio: AudioBuffer, loop: { start: number; end: number }) =>
  measureLoopJoin(
    Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index)),
    audio.sampleRate,
    loop,
  );

const everything = { start: 0, end: SECONDS };

describe('loop points at another sample rate', () => {
  it.each([44100, 22050, 11025])('takes the best join around both points at %i Hz', (rate) => {
    let better = 0;
    let worstBefore = 0;
    let sumBefore = 0;
    let sumAfter = 0;
    for (const frequency of [130.8, 440, 1046.5, 1975.5]) {
      const source = tone(SOURCE_RATE, frequency);
      const exported = tone(rate, frequency);
      for (let step = 0; step < 12; step += 1) {
        const loop = wholePeriods(frequency, 0.3 + step * 0.0137, Math.round(frequency * 0.7));
        const rounded = normalizeSecondRanges(exported.length, rate, everything, loop).loop;
        const result = exportedRanges(source, exported, everything, loop).loop;
        const before = joinOf(exported, rounded);
        const after = joinOf(exported, result);

        expect(after).toBeLessThanOrEqual(before);
        expect(Math.abs(result.start - loop.start * rate)).toBeLessThan(1);
        expect(Math.abs(result.end - loop.end * rate)).toBeLessThan(1);
        if (after < before) better += 1;
        worstBefore = Math.max(worstBefore, before);
        sumBefore += before;
        sumAfter += after;
      }
    }
    expect(better).toBeGreaterThan(5);
    expect(worstBefore).toBeGreaterThan(0.15);
    expect(sumAfter).toBeLessThan(sumBefore);
  });

  it('leaves the points alone when the sample rate stays the same', () => {
    const audio = tone(SOURCE_RATE, 1000);
    const loop = { start: 0.50001, end: 1.20013 };
    expect(exportedRanges(audio, audio, everything, loop)).toEqual(
      normalizeSecondRanges(audio.length, SOURCE_RATE, everything, loop),
    );
  });

  it('keeps the loop between the in and out point', () => {
    const rate = 11025;
    const source = tone(SOURCE_RATE, 1046.5);
    const exported = tone(rate, 1046.5);
    for (let step = 0; step < 40; step += 1) {
      const loop = wholePeriods(1046.5, 0.3 + step * 0.0137, 700);
      const { sample, loop: result } = exportedRanges(source, exported, loop, loop);
      expect(result.start).toBeGreaterThanOrEqual(sample.start);
      expect(result.end).toBeLessThanOrEqual(sample.end);
    }
  });

  it('keeps the rounded points where the join cannot be measured', () => {
    const rate = 22050;
    const source = tone(SOURCE_RATE, 440, 2);
    const exported = tone(rate, 440, 2);
    // The loop runs to the last frame, so nothing follows its end.
    const loop = { start: 0.000033, end: SECONDS };
    expect(exportedRanges(source, exported, everything, loop)).toEqual(
      normalizeSecondRanges(exported.length, rate, everything, loop),
    );
  });
});
