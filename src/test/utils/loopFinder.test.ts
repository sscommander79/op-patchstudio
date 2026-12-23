import { describe, expect, it, vi } from 'vitest';
import {
  findLoops,
  LOOP_JOIN_THRESHOLD,
  measureLoopJoin,
  MIN_LOOP_SECONDS,
  SHORTEST_STATIC_LOOP_SECONDS,
} from '../../utils/loopFinder';
import {
  negativeSignals,
  noiseFloor,
  positiveSignals,
  quietLevelStep,
  quietReversedPhase,
  reversedSlope,
  sine,
  stereoPad,
  threeNotes,
  type LoopSignal,
} from '../fixtures/loopSignals';

const whole = (signal: LoopSignal) => ({ start: 0, end: signal.channels[0].length });
const find = (signal: LoopSignal, options?: Parameters<typeof findLoops>[3]) =>
  findLoops(signal.channels, signal.sampleRate, whole(signal), options);

describe('loop join metric', () => {
  const rate = 48_000;
  const make = (value: (frame: number) => number) =>
    Float32Array.from({ length: rate }, (_, frame) => value(frame));
  // 480 Hz is exactly 100 frames per cycle, so 24 000 frames is a perfect loop.
  const tone = make((frame) => 0.5 * Math.sin((2 * Math.PI * frame) / 100));
  const loop = { start: 12_000, end: 36_000 };

  it('is zero for a perfect repeat and grows with a phase error', () => {
    expect(measureLoopJoin([tone], rate, loop)).toBeLessThan(1e-4);
    const tenth = measureLoopJoin([tone], rate, { start: 12_000, end: 36_010 });
    // A phase error p gives a normalised difference of 2 sin(p/2).
    expect(tenth).toBeCloseTo(2 * Math.sin(Math.PI / 10), 2);
  });

  it('rejects equal values with opposite slope', () => {
    // Both markers sit on a zero crossing, but the wave travels the other way.
    expect(measureLoopJoin([tone], rate, { start: 12_000, end: 36_050 })).toBeGreaterThan(1.9);
  });

  it('rejects a level step even when the waveform is in phase', () => {
    const stepped = make((frame) => tone[frame] * (frame > 24_000 ? 0.85 : 1));
    expect(measureLoopJoin([stepped], rate, loop)).toBeGreaterThan(LOOP_JOIN_THRESHOLD);
  });

  it('catches a click that is too short to show in the wide comparison', () => {
    const clicked = Float32Array.from(tone);
    for (let frame = 0; frame < 12; frame += 1) clicked[loop.end + frame] += 0.2;
    expect(measureLoopJoin([clicked], rate, loop)).toBeGreaterThan(LOOP_JOIN_THRESHOLD);
  });

  it('uses the worst channel, in either order', () => {
    const wrong = make((frame) => 0.5 * Math.sin((2 * Math.PI * frame) / 101.3));
    const alone = measureLoopJoin([wrong], rate, loop);
    expect(alone).toBeGreaterThan(LOOP_JOIN_THRESHOLD);
    expect(measureLoopJoin([tone, wrong], rate, loop)).toBeCloseTo(alone, 6);
    expect(measureLoopJoin([wrong, tone], rate, loop)).toBeCloseTo(alone, 6);
  });

  it('does not let a constant offset hide a mismatch', () => {
    const wrong = make((frame) => 0.1 * Math.sin((2 * Math.PI * frame) / 101.3));
    const offset = make((frame) => 0.8 + wrong[frame]);
    expect(measureLoopJoin([offset], rate, loop)).toBeCloseTo(
      measureLoopJoin([wrong], rate, loop),
      2,
    );
  });

  it('does not let a loud channel hide a reversed phase in a quiet one', () => {
    const { channels } = quietReversedPhase();
    for (const start of [960, 984, 1008])
      expect(measureLoopJoin(channels, rate, { start, end: start + 14_400 })).toBeGreaterThan(
        LOOP_JOIN_THRESHOLD,
      );
  });

  it('does not let a loud channel hide a level step in a quiet one', () => {
    const { channels } = quietLevelStep();
    expect(measureLoopJoin(channels, rate, { start: 4800, end: 19_200 })).toBeGreaterThan(
      LOOP_JOIN_THRESHOLD,
    );
  });

  it('accepts ordinary noise in a channel that carries no sound', () => {
    // The tone is at -9 dBFS; this noise is 51 dB lower.
    expect(measureLoopJoin([tone, noiseFloor(rate, -60)], rate, loop)).toBeLessThan(
      LOOP_JOIN_THRESHOLD,
    );
    // Hiss that is loud enough to notice is judged like any other sound.
    expect(measureLoopJoin([tone, noiseFloor(rate, -40)], rate, loop)).toBeGreaterThan(
      LOOP_JOIN_THRESHOLD,
    );
  });

  it('rejects a slope reversed for a few frames at the join, at either marker', () => {
    const [data] = reversedSlope().channels;
    const reversed = Float32Array.from(data).reverse();
    for (let start = 960; start <= 968; start += 1) {
      expect(measureLoopJoin([data], rate, { start, end: start + 14_400 })).toBeGreaterThan(
        LOOP_JOIN_THRESHOLD,
      );
      const mirrored = data.length - start;
      expect(
        measureLoopJoin([reversed], rate, { start: mirrored - 14_400, end: mirrored }),
      ).toBeGreaterThan(LOOP_JOIN_THRESHOLD);
    }
  });

  it('rejects a few frames that jump away at the join, even with the slope unchanged', () => {
    const level = 0.5 * Math.SQRT1_2;
    const jumped = Float32Array.from(tone);
    for (let frame = loop.start - 6; frame <= loop.start + 6; frame += 1)
      jumped[frame] += 0.3 * level;
    expect(measureLoopJoin([jumped], rate, loop)).toBeGreaterThan(LOOP_JOIN_THRESHOLD);
  });

  it('does not take ordinary high-frequency content for a change of slope', () => {
    // Average over many joins, so one lucky position cannot decide.
    const average = (data: Float32Array, length: number) => {
      let sum = 0;
      for (let step = 0; step < 100; step += 1)
        sum += measureLoopJoin([data], rate, {
          start: 2000 + step * 71,
          end: 2000 + step * 71 + length,
        });
      return sum / 100;
    };
    const hiss = noiseFloor(rate, -35);
    // A low, breathy tone: the noise is steeper than the tone.
    const breathy = make((frame) => 0.5 * Math.sin((2 * Math.PI * frame) / 600) + hiss[frame]);
    expect(average(breathy, 24_000)).toBeLessThan(LOOP_JOIN_THRESHOLD);
    // A bright tone, one twentieth of a frame out of phase at 16 harmonics.
    const bright = make((frame) => {
      let sum = 0;
      for (let n = 1; n <= 16; n += 1) sum += Math.sin((2 * Math.PI * n * frame) / 100.0002) / n;
      return 0.3 * sum;
    });
    expect(average(bright, 24_000)).toBeLessThan(LOOP_JOIN_THRESHOLD);
  });

  it('never calls silence or an unmeasurable join good', () => {
    expect(measureLoopJoin([new Float32Array(rate)], rate, loop)).toBe(Infinity);
    expect(measureLoopJoin([tone], rate, { start: 0, end: 24_000 })).toBe(Infinity);
    expect(measureLoopJoin([tone], rate, { start: 12_000, end: rate })).toBe(Infinity);
    expect(measureLoopJoin([], rate, loop)).toBe(Infinity);
  });
});

describe('findLoops', () => {
  it.each(positiveSignals().map((signal) => [signal.name, signal] as const))(
    'offers one to three clean loops: %s',
    async (_name, signal) => {
      const { candidates, reason } = await find(signal);
      expect(candidates.length).toBeGreaterThanOrEqual(1);
      expect(candidates.length).toBeLessThanOrEqual(3);
      expect(reason).toBeNull();
      for (const candidate of candidates) {
        expect(Number.isInteger(candidate.start)).toBe(true);
        expect(Number.isInteger(candidate.end)).toBe(true);
        expect(candidate.start).toBeGreaterThanOrEqual(0);
        expect(candidate.end).toBeLessThanOrEqual(signal.channels[0].length);
        // Measured again from the outside, not trusted from the result.
        const join = measureLoopJoin(signal.channels, signal.sampleRate, candidate);
        expect(join).toBeLessThanOrEqual(LOOP_JOIN_THRESHOLD);
        expect(candidate.join).toBeCloseTo(join, 9);
        // Every sound longer than a second has room for a loop that does not flutter.
        if (signal.channels[0].length > signal.sampleRate)
          expect(candidate.end - candidate.start).toBeGreaterThanOrEqual(
            MIN_LOOP_SECONDS * signal.sampleRate,
          );
      }
      // The threshold sits in a wide gap: clean sounds are well below it, see the next test.
      expect(candidates[0].join).toBeLessThan(0.1);
    },
    30_000,
  );

  it.each(negativeSignals().map((signal) => [signal.name, signal] as const))(
    'offers nothing and says why: %s',
    async (_name, signal) => {
      const { candidates, reason, bestJoin } = await find(signal);
      expect(candidates).toEqual([]);
      expect(reason).not.toBeNull();
      if (bestJoin !== null) expect(bestJoin).toBeGreaterThan(0.5);
    },
    30_000,
  );

  it.each([
    ['silence', 'silent'],
    ['converter noise only', 'silent'],
    ['sine 440 Hz, 0.03 s at 48000', 'too-short'],
    ['noise burst', 'no-match'],
  ])('gives the reason for %s: %s', async (name, reason) => {
    const signal = negativeSignals().find((item) => item.name === name)!;
    expect((await find(signal)).reason).toBe(reason);
  });

  it('avoids loops short enough to buzz unless the sound is truly static', async () => {
    const [short] = (await find(sine(440, 0.3))).candidates;
    const seconds = (short.end - short.start) / 48_000;
    expect(seconds).toBeGreaterThanOrEqual(SHORTEST_STATIC_LOOP_SECONDS);
    expect(seconds).toBeLessThan(MIN_LOOP_SECONDS);
    // Same length, but the timbre moves: repeating a slice of it would buzz.
    const moving = sine(440, 0.3);
    for (let frame = 0; frame < moving.channels[0].length; frame += 1) {
      const t = frame / 48_000;
      moving.channels[0][frame] =
        0.3 * Math.sin(2 * Math.PI * 440 * t) + 0.25 * Math.sin(2 * Math.PI * 443.7 * t + 1);
    }
    expect((await find(moving)).candidates).toEqual([]);
  });

  it('leaves out the attack and the release', async () => {
    const pad = positiveSignals().find((item) => item.name.startsWith('slowly changing'))!;
    for (const { start, end } of (await find(pad)).candidates) {
      expect(start / pad.sampleRate).toBeGreaterThan(0.2);
      expect(end / pad.sampleRate).toBeLessThan(7.1);
    }
  });

  it('never loops across a gap between two notes', async () => {
    const signal = sine(440, 5);
    signal.channels[0].fill(0, 2 * 48_000, 2.3 * 48_000);
    const { candidates } = await find(signal);
    expect(candidates.length).toBeGreaterThan(0);
    for (const { start, end } of candidates)
      expect(end <= 2 * 48_000 || start >= 2.3 * 48_000).toBe(true);
  });

  it('stays inside the playback range, including the audio it compares', async () => {
    const signal = positiveSignals()[1];
    const range = { start: 60_000, end: 130_000 };
    const outside = signal.channels.map((channel) => {
      const copy = Float32Array.from(channel);
      copy.fill(Number.NaN, 0, range.start);
      copy.fill(Number.NaN, range.end);
      return copy;
    });
    const { candidates } = await findLoops(outside, signal.sampleRate, range);
    expect(candidates.length).toBeGreaterThan(0);
    for (const { start, end } of candidates) {
      expect(start).toBeGreaterThanOrEqual(range.start);
      expect(end).toBeLessThanOrEqual(range.end);
    }
  });

  it.each([quietReversedPhase(), quietLevelStep()].map((item) => [item.name, item] as const))(
    'only offers loops that also suit the quiet channel: %s',
    async (_name, signal) => {
      for (const candidate of (await find(signal)).candidates) {
        const alone = signal.channels[1].map((value) => value * 100);
        expect(measureLoopJoin([alone], signal.sampleRate, candidate)).toBeLessThanOrEqual(
          LOOP_JOIN_THRESHOLD,
        );
      }
    },
  );

  it('never starts a loop on a reversed slope', async () => {
    for (const { start } of (await find(reversedSlope())).candidates)
      expect(start).toBeGreaterThan(969);
  });

  it.each([
    // 20 ms on both sides of the join plus exactly 300 ms.
    [48_000, 500],
    [44_100, 490],
    [22_050, 490],
    [96_000, 500],
  ])('finds the only normal loop in the shortest possible sound at %d Hz', async (rate, hz) => {
    const frames = 2 * Math.round(0.02 * rate) + Math.round(MIN_LOOP_SECONDS * rate);
    const data = Float32Array.from(
      { length: frames },
      (_, frame) => 0.5 * Math.sin((2 * Math.PI * hz * frame) / rate),
    );
    const { candidates } = await findLoops([data], rate, { start: 0, end: frames });
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      start: Math.round(0.02 * rate),
      end: frames - Math.round(0.02 * rate),
    });
  });

  it('offers the best join first when nothing else differs', async () => {
    const signal = threeNotes();
    const { candidates } = await find(signal);
    const notes = candidates.map(({ start }) => 1 + Math.floor(start / (0.69 * signal.sampleRate)));
    expect(notes).toEqual([2, 3, 1]);
  });

  it('offers clearly different loops', async () => {
    const { candidates } = await find(positiveSignals()[1]);
    expect(candidates.length).toBeGreaterThan(1);
    const [first, second] = candidates;
    const length = (item: { start: number; end: number }) => item.end - item.start;
    const different =
      Math.abs(length(first) - length(second)) > 0.2 * Math.max(length(first), length(second)) ||
      Math.abs(first.start - second.start) > 0.25 * Math.min(length(first), length(second));
    expect(different).toBe(true);
  });

  it('is deterministic, however often it pauses, and leaves the audio alone', async () => {
    const signal = positiveSignals()[3];
    const before = signal.channels.map((channel) => Float32Array.from(channel));
    const first = await find(signal);
    const pause = vi.fn().mockResolvedValue(undefined);
    expect(await find(signal, { sliceMs: 0, pause })).toEqual(first);
    expect(pause.mock.calls.length).toBeGreaterThan(50);
    expect(signal.channels).toEqual(before);
  }, 30_000);

  it('refuses invalid audio and ranges instead of guessing', async () => {
    const tone = sine(440, 1).channels[0];
    const broken = Float32Array.from(tone);
    broken[20_000] = Number.NaN;
    const range = { start: 0, end: tone.length };
    expect(await findLoops([broken], 48_000, range)).toMatchObject({
      candidates: [],
      reason: 'invalid',
    });
    expect(await findLoops([], 48_000, range)).toMatchObject({ reason: 'invalid' });
    expect(await findLoops([tone], 0, range)).toMatchObject({ reason: 'invalid' });
    expect(await findLoops([tone], 48_000, { start: 100, end: 100 })).toMatchObject({
      reason: 'too-short',
    });
  });

  it('stops promptly when cancelled, before and during the search', async () => {
    const signal = stereoPad(20);
    const already = new AbortController();
    already.abort();
    await expect(find(signal, { signal: already.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    const controller = new AbortController();
    let pauses = 0;
    const pause = async () => {
      pauses += 1;
      if (pauses === 3) controller.abort();
    };
    await expect(find(signal, { signal: controller.signal, pause })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(pauses).toBe(3);
  });

  it('works in short slices on a 20 second stereo sample', async () => {
    const signal = stereoPad(20);
    let resumed = performance.now();
    const slices: number[] = [];
    const { candidates } = await find(signal, {
      pause: async () => {
        slices.push(performance.now() - resumed);
        await Promise.resolve();
        resumed = performance.now();
      },
    });
    expect(candidates.length).toBeGreaterThan(0);
    slices.sort((a, b) => a - b);
    // The median, because one garbage collection or a busy test machine is not the finder.
    expect(slices[Math.floor(slices.length / 2)]).toBeLessThan(50);
  }, 30_000);
});
