import { describe, expect, it } from 'vitest';
import {
  crossfadeLoopChannels,
  framesToSeconds,
  loopAuditionStart,
  loopFadeFrames,
  normalizeSampleAndLoop,
  previewFrameAtTime,
  secondsToFrames,
} from '../../utils/loopEditing';

describe('half-open loop editing contract', () => {
  it('keeps exact zero and final-frame boundaries through frame/second conversion', () => {
    expect(secondsToFrames(0, 48_000, 96_000)).toBe(0);
    expect(secondsToFrames(2, 48_000, 96_000)).toBe(96_000);
    expect(framesToSeconds(96_000, 48_000)).toBe(2);
  });

  it('clamps a loop to the selected sample and gives disjoint loops the nearest one-frame interval', () => {
    expect(normalizeSampleAndLoop(100, { start: 20, end: 80 }, { start: 0, end: 10 })).toEqual({
      sample: { start: 20, end: 80 },
      loop: { start: 20, end: 21 },
    });
    expect(normalizeSampleAndLoop(100, { start: 20, end: 80 }, { start: 90, end: 100 })).toEqual({
      sample: { start: 20, end: 80 },
      loop: { start: 79, end: 80 },
    });
    expect(normalizeSampleAndLoop(1, { start: 0, end: 1 }, { start: 0, end: 1 })).toEqual({
      sample: { start: 0, end: 1 },
      loop: { start: 0, end: 1 },
    });
    expect(() => normalizeSampleAndLoop(0, { start: 0, end: 0 }, { start: 0, end: 0 })).toThrow(
      'positive integer',
    );
  });

  it('derives forward and reverse playheads from the audio clock, speed, and loop boundaries', () => {
    const base = {
      startedAt: 10,
      startFrame: 20,
      sample: { start: 10, end: 90 },
      loop: { start: 30, end: 50 },
      loopEnabled: true,
      sampleRate: 100,
      playbackRate: 2,
    } as const;
    expect(previewFrameAtTime({ ...base, reverse: false }, 10.2)).toBe(40);
    expect(previewFrameAtTime({ ...base, reverse: false }, 10.3)).toBe(40);
    expect(previewFrameAtTime({ ...base, reverse: true, startFrame: 70 }, 10.2)).toBe(30);
    expect(previewFrameAtTime({ ...base, reverse: true, startFrame: 50 }, 10.3)).toBe(50);
  });

  it('starts a loop audition close enough to the join to hear it soon', () => {
    const long = { start: 1000, end: 9000 };
    expect(loopAuditionStart(long, 1000, false)).toBe(7000);
    expect(loopAuditionStart(long, 1000, true)).toBe(3000);
    const short = { start: 1000, end: 1500 };
    expect(loopAuditionStart(short, 1000, false)).toBe(1000);
    expect(loopAuditionStart(short, 1000, true)).toBe(1500);
  });
});

describe('crossfade preview', () => {
  type Range = { start: number; end: number };
  const wave = (frames: number, period: number, height: number, phase = 0) =>
    Float32Array.from({ length: frames }, (_, frame) =>
      Math.fround(height * Math.sin((2 * Math.PI * frame) / period + phase)),
    );
  const peakOf = (data: Float32Array) => data.reduce((high, x) => Math.max(high, Math.abs(x)), 0);
  const largestStep = (data: ArrayLike<number>) => {
    let largest = 0;
    for (let frame = 1; frame < data.length; frame += 1)
      largest = Math.max(largest, Math.abs(data[frame] - data[frame - 1]));
    return largest;
  };
  /** What a player sends out: from the in point three times round the loop, then to the out point. */
  const played = (data: Float32Array, sample: Range, loop: Range, reverse: boolean) => {
    const pieces = [
      data.slice(sample.start, loop.start),
      ...Array.from({ length: 3 }, () => data.slice(loop.start, loop.end)),
      data.slice(loop.end, sample.end),
    ];
    if (reverse) pieces.reverse().forEach((piece) => piece.reverse());
    return pieces.flatMap((piece) => Array.from(piece));
  };
  const fade = (data: Float32Array, sample: Range, loop: Range, frames: number, reverse = false) =>
    crossfadeLoopChannels([data], { sample, loop }, frames, reverse)[0];

  it('uses no more audio than there is, and none that is made up', () => {
    const sine = wave(48_120, 160, 0.5);
    const early = { sample: { start: 0, end: 48_120 }, loop: { start: 80, end: 48_120 } };
    expect(loopFadeFrames(early, 481, false)).toBe(80);
    const faded = fade(sine, early.sample, early.loop, 481);
    // The join itself jumps by next to nothing here, but the two parts are in opposite phase.
    expect(largestStep(faded)).toBeLessThan(largestStep(sine) + 1 / 81);

    // Nothing leads into the loop, so it plays as it is.
    const cosine = wave(48_000, 192, 0.5, Math.PI / 2);
    const first = { sample: { start: 0, end: 48_000 }, loop: { start: 0, end: 14_496 } };
    expect(loopFadeFrames(first, 4800, false)).toBe(0);
    expect(fade(cosine, first.sample, first.loop, 4800)).toEqual(cosine);
    // Backwards the audio after the loop leads into it, and that exists.
    expect(loopFadeFrames(first, 4800, true)).toBe(4800);
    expect(loopFadeFrames(first, 20_000, true)).toBe(7248);
  });

  it('stays between the source and its own steps, wherever loop, range and fade are', () => {
    // Two waves that never fit together, with a loud and a silent stretch to trim away.
    const source = wave(4000, 150, 0.6).map((x, frame) => x + 0.3 * Math.sin(frame / 7.3));
    source.fill(1, 0, 60);
    source.fill(0, 3900);
    const samples = [
      { start: 0, end: 4000 },
      { start: 60, end: 3900 },
      { start: 700, end: 3100 },
    ];
    const same = (a: Float32Array, b: Float32Array, { start, end } = samples[0]) => {
      for (let frame = start; frame < end; frame += 1) if (a[frame] !== b[frame]) return false;
      return true;
    };
    let measured = 0;
    let faded = 0;
    for (const sample of samples)
      for (const before of [0, 1, 7, 80, 500])
        for (const after of [0, 1, 7, 80, 500])
          for (const requested of [0, 1, 2, 40, 400, 1_000_000])
            for (const reverse of [false, true]) {
              const loop = { start: sample.start + before, end: sample.end - after };
              const name = JSON.stringify({ sample, loop, requested, reverse });
              const result = fade(source, sample, loop, requested, reverse);
              const frames = loopFadeFrames({ sample, loop }, requested, reverse);
              const room = reverse ? after : before;
              const rest = reverse ? before : after;
              expect(frames, name).toBe(
                Math.min(requested, room, Math.floor((loop.end - loop.start) / 2)),
              );
              measured += 1;
              if (frames === 0) {
                expect(same(result, source), name).toBe(true);
                continue;
              }
              faded += 1;
              const inside = source.slice(sample.start, sample.end);
              const peak = peakOf(inside);
              expect(peakOf(result.slice(sample.start, sample.end)), name).toBeLessThanOrEqual(
                peak,
              );
              // Each frame moves with the source, plus its share of the difference that is faded.
              const heard = played(result, sample, loop, reverse);
              const inLoop = heard.slice(0, heard.length - rest);
              const own = largestStep(inside);
              const share = (length: number) => (2 * peak) / (length + 1);
              expect(largestStep(inLoop), name).toBeLessThanOrEqual(own + share(frames) + 1e-6);
              const leaving = heard.slice(heard.length - rest - 1);
              if (rest > 0)
                expect(largestStep(leaving), `${name} leaving`).toBeLessThanOrEqual(
                  own + share(Math.min(frames, rest)) + 1e-6,
                );
              // Nothing outside the range is read or written.
              const other = source.map((x, frame) =>
                frame < sample.start || frame >= sample.end ? 0.9 : x,
              );
              const again = fade(other, sample, loop, requested, reverse);
              expect(same(again, result, sample), name).toBe(true);
              expect(same(again, other, { start: 0, end: sample.start }), name).toBe(true);
              expect(same(again, other, { start: sample.end, end: 4000 }), name).toBe(true);
            }
    expect(measured).toBe(3 * 5 * 5 * 6 * 2);
    expect(faded).toBe(3 * 4 * 5 * 5 * 2);
  });

  it.each([false, true])('spreads the step at the join over the fade (reverse=%s)', (reverse) => {
    // A slow ramp: the only step is the one at the join.
    const ramp = Float32Array.from({ length: 4000 }, (_, frame) => frame / 4000);
    const sample = { start: 0, end: 4000 };
    const loop = { start: 1000, end: 3000 };
    for (const requested of [1, 10, 100, 1000]) {
      const heard = played(fade(ramp, sample, loop, requested, reverse), sample, loop, reverse);
      expect(largestStep(heard)).toBeLessThan(1 / 4000 + 0.5 / (requested + 1) + 1e-6);
    }
  });

  it.each([false, true])('leaves a loop that already matches alone (reverse=%s)', (reverse) => {
    const source = wave(4000, 80, 0.7, 0.3).map((x, i) => x + 0.2 * Math.sin((Math.PI * i) / 4));
    const sample = { start: 0, end: 4000 };
    for (const loop of [
      { start: 800, end: 2400 },
      { start: 0, end: 1600 },
      { start: 2400, end: 4000 },
    ])
      for (const requested of [1, 10, 400, 1_000_000])
        fade(source, sample, loop, requested, reverse).forEach((x, frame) => {
          if (Math.abs(x - source[frame]) > 1e-5) throw new Error(`${frame}: ${x}`);
        });
  });

  it('changes nothing without a fade, never the source, and each channel by itself', () => {
    const source = [wave(4000, 160, 0.5), wave(4000, 90, 0.4)];
    const before = source.map((data) => Float32Array.from(data));
    const bounds = { sample: { start: 0, end: 4000 }, loop: { start: 1000, end: 2530 } };
    for (const reverse of [false, true]) {
      for (const none of [0, -5, Number.NaN]) {
        const same = crossfadeLoopChannels(source, bounds, none, reverse);
        expect(same).toEqual(before);
        expect(same[0]).not.toBe(source[0]);
      }
      const both = crossfadeLoopChannels(source, bounds, 200, reverse);
      // Only around the place where the sound leaves the loop.
      const edge = reverse ? 1000 : 2530;
      both.forEach((data, channel) => {
        expect(data).toEqual(crossfadeLoopChannels([source[channel]], bounds, 200, reverse)[0]);
        expect(data).not.toEqual(before[channel]);
        expect(data.slice(0, edge - 200)).toEqual(before[channel].slice(0, edge - 200));
        expect(data.slice(edge + 200)).toEqual(before[channel].slice(edge + 200));
      });
    }
    expect(source).toEqual(before);
  });
});
