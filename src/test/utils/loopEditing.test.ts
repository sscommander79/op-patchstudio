import { describe, expect, it } from 'vitest';
import {
  crossfadeLoopChannels,
  framesToSeconds,
  loopAuditionStart,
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
  const RATE = 8000;
  const FRAMES = 4000;
  const wave = (hz: number, phase = 0, frames = FRAMES) =>
    Float32Array.from({ length: frames }, (_, frame) =>
      Math.sin((2 * Math.PI * hz * frame) / RATE + phase),
    );
  const largestStep = (data: ArrayLike<number>) => {
    let largest = 0;
    for (let frame = 1; frame < data.length; frame += 1)
      largest = Math.max(largest, Math.abs(data[frame] - data[frame - 1]));
    return largest;
  };
  /** The frames a player sends out: into the loop, `repeats` times round it, then on to the end. */
  const played = (
    data: Float32Array,
    { start, end }: { start: number; end: number },
    reverse: boolean,
    repeats = 4,
  ) => {
    const frames = Array.from(data);
    const loop = frames.slice(start, end);
    const parts = [frames.slice(0, start), ...Array(repeats).fill(loop), frames.slice(end)];
    return parts.flat().map((value, frame, all) => (reverse ? all[all.length - 1 - frame] : value));
  };
  const LOOPS: Array<[string, { start: number; end: number }]> = [
    ['in the middle', { start: 1000, end: 2530 }],
    ['close to the start of the file', { start: 7, end: 1537 }],
    ['at the start of the file', { start: 0, end: 1530 }],
    ['close to the end of the file', { start: 2463, end: 3993 }],
    ['at the end of the file', { start: 2470, end: 4000 }],
    ['over the whole file', { start: 0, end: 4000 }],
  ];
  const DIRECTIONS = [
    ['forward', false],
    ['reverse', true],
  ] as const;
  const eachLoop = LOOPS.flatMap(([place, loop]) =>
    DIRECTIONS.map(([name, reverse]) => [name, place, loop, reverse] as const),
  );

  it.each(eachLoop)('plays without a jump, %s, with a loop %s', (_name, _place, loop, reverse) => {
    // 50 Hz moves by 0.04 per frame at most; these loops jump by much more than that.
    const channels = [wave(50, 0.3), wave(50, 1.9)];
    const longest = Math.floor((loop.end - loop.start) / 2);
    for (const fade of [100, 500, longest, 1_000_000]) {
      const preview = crossfadeLoopChannels(channels, loop, fade, reverse);
      expect(preview).toHaveLength(2);
      preview.forEach((data, channel) => {
        expect(data).toHaveLength(FRAMES);
        const heard = played(data, loop, reverse);
        const after = reverse ? loop.start : FRAMES - loop.end;
        const inLoop = heard.slice(0, heard.length - after);
        const leaving = heard.slice(heard.length - after - 1);
        // The wave itself, plus the share of the fade in every frame. The sound that is left after
        // the loop may be shorter than the fade.
        const allowed = (frames: number) => 0.0394 + 2.1 / (Math.min(fade, longest, frames) + 1);
        const name = `fade ${fade}, channel ${channel}`;
        expect(largestStep(inLoop), name).toBeLessThan(allowed(Infinity));
        expect(largestStep(leaving), `${name}, leaving`).toBeLessThan(allowed(after));
      });
    }
  });

  it.each(eachLoop)(
    'halves the jump with a fade of one frame, %s, with a loop %s',
    (_name, _place, loop, reverse) => {
      const source = wave(50, 0.3);
      const [preview] = crossfadeLoopChannels([source], loop, 1, reverse);
      const before = largestStep(played(source, loop, reverse));
      if (before < 0.1) return;
      // The wave itself moves too, by up to 0.0394 per frame, in the jump and in both new steps.
      expect(largestStep(played(preview, loop, reverse))).toBeLessThan(before / 2 + 1.5 * 0.0394);
    },
  );

  it.each(DIRECTIONS)('leaves a loop that already matches alone, %s', (_name, reverse) => {
    // 100 and 1000 Hz both repeat every 80 frames.
    const low = wave(100, 0.3);
    const source = low.map((value, frame) => 0.7 * value + 0.3 * wave(1000)[frame]);
    for (const loop of [
      { start: 800, end: 2400 },
      { start: 0, end: 1600 },
      { start: 2400, end: 4000 },
      { start: 0, end: 4000 },
    ])
      for (const fade of [1, 10, 400, 800, 1_000_000]) {
        const [preview] = crossfadeLoopChannels([source], loop, fade, reverse);
        const change = Math.max(...preview.map((value, frame) => Math.abs(value - source[frame])));
        // Without a frame on the far side of the join, the jump there can only be estimated.
        const estimated = loop.start === 0 && loop.end === FRAMES;
        expect(change, `${loop.start} to ${loop.end}, fade ${fade}`).toBeLessThan(
          estimated ? 0.1 : 1e-5,
        );
      }
  });

  it('changes nothing with a fade of zero, and never the source', () => {
    const source = [wave(50, 0.3), wave(70)];
    const before = source.map((data) => Float32Array.from(data));
    const loop = { start: 1000, end: 2530 };
    for (const reverse of [false, true]) {
      for (const none of [0, -5, Number.NaN]) {
        const same = crossfadeLoopChannels(source, loop, none, reverse);
        expect(same).toEqual(before);
        expect(same[0]).not.toBe(source[0]);
      }
      expect(crossfadeLoopChannels(source, loop, 400, reverse)).not.toEqual(before);
      // Too short to fade at all.
      expect(crossfadeLoopChannels(source, { start: 9, end: 10 }, 400, reverse)).toEqual(before);
    }
    expect(source).toEqual(before);
  });

  it('fades every channel by itself, only around the end of the loop', () => {
    const loop = { start: 1000, end: 2530 };
    const source = [wave(50, 0.3), wave(100, 1)];
    const both = crossfadeLoopChannels(source, loop, 200);
    source.forEach((data, channel) => {
      expect(both[channel]).toEqual(crossfadeLoopChannels([data], loop, 200)[0]);
      expect(both[channel].slice(0, 2330)).toEqual(data.slice(0, 2330));
      expect(both[channel].slice(2730)).toEqual(data.slice(2730));
      expect(both[channel][2529]).toBeCloseTo(data[999], 1);
    });
    // Backwards the sound leaves the loop at its start, so that is where it fades.
    const [reversed] = crossfadeLoopChannels(source, loop, 200, true);
    expect(reversed.slice(0, 800)).toEqual(source[0].slice(0, 800));
    expect(reversed.slice(1200)).toEqual(source[0].slice(1200));
    expect(reversed[1000]).toBeCloseTo(source[0][2530], 1);
  });
});
