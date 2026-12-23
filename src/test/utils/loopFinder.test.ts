import { describe, expect, it, vi } from 'vitest';
import {
  findLoops,
  LOOP_JOIN_THRESHOLD,
  measureLoopJoin,
  MIN_LOOP_SECONDS,
  SHORTEST_STATIC_LOOP_SECONDS,
} from '../../utils/loopFinder';
import {
  gaussianNoise,
  legatoNotes,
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

// Real searches, on machines that may be slow or busy.
vi.setConfig({ testTimeout: 60_000 });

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
    // A phase error p gives a normalised difference of 2 sin(p/2), and a step at the join on top.
    const difference = 2 * Math.sin(Math.PI / 10);
    expect(tenth).toBeGreaterThan(difference);
    // Without the step: the same phase error, but only from 2 ms away from the join.
    const away = Float32Array.from(tone);
    let changed = 0;
    for (let offset = -960; offset < 960; offset += 1)
      if (Math.abs(offset) > 96) {
        away[loop.end + offset] = tone[loop.end + offset + 10];
        changed += 1;
      }
    expect(measureLoopJoin([away], rate, loop)).toBeCloseTo(
      difference * Math.sqrt(changed / 1920),
      2,
    );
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

describe('clicks at the join', () => {
  const TAU = 2 * Math.PI;
  const LEVEL = 0.5 * Math.SQRT1_2;
  const refused = (score: number) => score > LOOP_JOIN_THRESHOLD;

  /** 340 ms with the only 300 ms loop in the middle, and room for exactly 20 ms on both sides. */
  const only = (rate: number) => {
    const half = Math.round(0.02 * rate);
    const start = half;
    const end = half + Math.round(0.3 * rate);
    return { frames: end + half, loop: { start, end } };
  };
  const sineAt = (rate: number, hz: number, phase = 0) =>
    Float32Array.from(
      { length: only(rate).frames },
      (_, frame) => 0.5 * Math.sin((TAU * hz * (frame - only(rate).loop.start)) / rate + phase),
    );
  /** The defect at either marker, with either sign, also reversed in time and in one channel only. */
  const everyWay = (
    clean: Float32Array,
    rate: number,
    damage: (data: Float32Array, frame: number, sign: number) => void,
  ) => {
    const { loop, frames } = only(rate);
    const scores: Array<[string, number]> = [];
    for (const marker of ['start', 'end'] as const)
      for (const sign of [1, -1]) {
        const data = Float32Array.from(clean);
        damage(data, loop[marker], sign);
        const name = `${marker} ${sign}`;
        const reversed = Float32Array.from(data).reverse();
        const mirrored = { start: frames - loop.end, end: frames - loop.start };
        scores.push(
          [name, measureLoopJoin([data], rate, loop)],
          [`${name} reversed`, measureLoopJoin([reversed], rate, mirrored)],
          [`${name} left`, measureLoopJoin([data, clean], rate, loop)],
          [`${name} right`, measureLoopJoin([clean, data], rate, loop)],
        );
      }
    return scores;
  };

  const SHAPES = {
    'raised cosine': (k: number, width: number) => 0.5 * (1 + Math.cos((Math.PI * k) / width)),
    rectangular: () => 1,
    triangular: (k: number, width: number) => 1 - Math.abs(k) / width,
    'alternating sign': (k: number) => (k % 2 === 0 ? 1 : -1),
  };
  /** Adds a pulse of `height` that is zero from `width` frames away from `center`. */
  const addPulse = (
    data: Float32Array,
    center: number,
    width: number,
    height: number,
    shape: (k: number, width: number) => number,
  ) => {
    for (let k = 1 - width; k < width; k += 1) data[center + k] += height * shape(k, width);
  };

  it.each([44_100, 48_000])('refuses the clicks that averages missed, at %d Hz', (rate) => {
    const oneFrame = everyWay(sineAt(rate, 500), rate, (data, frame, sign) => {
      data[frame] += sign * 0.15;
    });
    const smooth = everyWay(sineAt(rate, 100), rate, (data, frame, sign) =>
      addPulse(data, frame, 4, sign * 0.09, SHAPES['raised cosine']),
    );
    // The recording runs backwards for ten frames, for a wave that rises or falls there.
    const turned = [0, Math.PI].flatMap((phase) =>
      everyWay(sineAt(rate, 100, phase), rate, (data, frame) => {
        for (let k = -5; k <= 4; k += 1) data[frame + k] *= -1;
      }),
    );
    for (const [name, score] of [...oneFrame, ...smooth, ...turned])
      expect(refused(score), `${name}: ${score}`).toBe(true);
  });

  it.each([44_100, 48_000])(
    'refuses every pulse from a tenth of the level, wherever it is near the join, at %d Hz',
    (rate) => {
      const { loop } = only(rate);
      const reach = Math.round(0.001 * rate);
      const missed: string[] = [];
      let measured = 0;
      for (const hz of [100, 500])
        for (const phase of [0, 1, 2.5, 4]) {
          const clean = sineAt(rate, hz, phase);
          const data = Float32Array.from(clean);
          for (const [name, shape] of Object.entries(SHAPES))
            for (const width of [1, 2, 3, 4, 6, 8, 12, 16])
              for (const height of [0.105, 0.15, 0.25, 0.5])
                for (const position of [-1, -0.6, -0.25, -0.02, 0, 0.02, 0.25, 0.6, 1])
                  for (const marker of ['start', 'end'] as const) {
                    // The last frame within 1 ms is one before `reach`.
                    const offset = Math.min(reach - 1, Math.round(position * reach));
                    const sign = measured % 2 === 0 ? 1 : -1;
                    addPulse(data, loop[marker] + offset, width, sign * height * LEVEL, shape);
                    measured += 1;
                    if (!refused(measureLoopJoin([data], rate, loop)))
                      missed.push(`${name} ${width} frames, ${height} at ${marker} ${offset}`);
                    const from = loop[marker] - 100;
                    data.set(clean.subarray(from, from + 200), from);
                  }
        }
      expect(measured).toBe(2 * 4 * 4 * 8 * 4 * 9 * 2);
      expect(missed).toEqual([]);
    },
  );

  it.each([44_100, 48_000])(
    'draws the line at a tenth of the level for a step and half for a click, at %d Hz',
    (rate) => {
      const pulse = (width: number, height: number) =>
        everyWay(sineAt(rate, 500), rate, (data, frame, sign) =>
          addPulse(data, frame, width, sign * height * LEVEL, SHAPES['raised cosine']),
        ).map(([, score]) => refused(score));
      const jump = (height: number) =>
        everyWay(sineAt(rate, 500), rate, (data, frame, sign) => {
          // Only one side of the marker moves, so what is left is a step.
          for (let k = 0; k < Math.round(0.02 * rate); k += 1)
            data[frame + k] += sign * height * LEVEL * (1 - k / Math.round(0.02 * rate));
        }).map(([, score]) => refused(score));
      // A step just above and just below 0.1.
      expect(new Set(jump(0.105))).toEqual(new Set([true]));
      expect(new Set(jump(0.095))).toEqual(new Set([false]));
      // A smooth pulse of 0.3 ms, the hardest to find, and a single frame: half of that is enough.
      expect(new Set(pulse(16, 0.075))).toEqual(new Set([true]));
      expect(new Set(pulse(16, 0.047))).toEqual(new Set([false]));
      expect(new Set(pulse(1, 0.053))).toEqual(new Set([true]));
      expect(new Set(pulse(1, 0.047))).toEqual(new Set([false]));
    },
  );

  it('does not let a faint high partial that fades away excuse a jump of the sound', () => {
    const score = (partial: number) => {
      const data = Float32Array.from({ length: 16_320 }, (_, frame) => {
        const time = (frame - 960) / 48_000;
        const fade = Math.min(1, Math.max(0, (frame / 48_000 - 0.04) / 0.26));
        const envelope = 0.5 * (1 + Math.cos(Math.PI * fade));
        return (
          0.5 * Math.sin(TAU * 500.06 * time) - partial * envelope * Math.cos(TAU * 16_000 * time)
        );
      });
      return measureLoopJoin([data], 48_000, { start: 960, end: 15_360 });
    };
    expect(score(0)).toBeGreaterThan(0.2);
    for (const partial of [0.005, 0.01, 0.02, 0.035, 0.05])
      expect(refused(score(partial)), `${partial}: ${score(partial)}`).toBe(true);
  });

  it('hears a partial that has faded away come back at once', () => {
    const score = (partial: number) => {
      const data = Float32Array.from({ length: 16_320 }, (_, frame) => {
        const time = (frame - 960) / 48_000;
        const fade = Math.min(1, Math.max(0, (frame / 48_000 - 0.04) / 0.26));
        const envelope = 0.5 * (1 + Math.cos(Math.PI * fade));
        return 0.5 * Math.sin(TAU * 500 * time) + partial * envelope * Math.cos(TAU * 8000 * time);
      });
      return measureLoopJoin([data], 48_000, { start: 960, end: 15_360 });
    };
    expect(score(0)).toBeLessThan(0.001);
    expect(refused(score(0.07)), `${score(0.07)}`).toBe(true);
  });

  it.each([22_050, 44_100, 48_000, 96_000])(
    'refuses the same joins with a quiet partial on either side or both, at %d Hz',
    (rate) => {
      // Only the 40 ms around each marker is measured, so the recording is just those two parts.
      const half = Math.round(0.02 * rate);
      const loop = { start: half, end: half * 3 };
      const width = Math.max(2, Math.round(rate / 6000));
      /** A tone that joins with one defect, in frames and phase from the marker. */
      const DEFECTS = {
        jump: { turn: 2 * Math.asin(0.22 * LEVEL), pulse: () => 0 },
        'one frame': { turn: 0, pulse: (k: number) => (k === 0 ? 0.15 : 0) },
        smooth: {
          turn: 0,
          pulse: (k: number) => (Math.abs(k) < width ? 0.2 * SHAPES['raised cosine'](k, width) : 0),
        },
        rectangular: { turn: 0, pulse: (k: number) => (Math.abs(k) < width ? 0.2 : 0) },
      };
      const accepted: string[] = [];
      let measured = 0;
      for (const hz of [131, 500, 1318])
        for (const [name, { turn, pulse }] of Object.entries(DEFECTS)) {
          const damaged = Float32Array.from({ length: half * 4 }, (_, frame) => {
            const late = frame >= half * 2;
            const k = frame - (late ? loop.end : loop.start);
            const tone = 0.5 * Math.sin((TAU * hz * k) / rate + 0.4 + (late ? turn : 0));
            return tone + (late ? 0 : pulse(k) * LEVEL);
          });
          const without = measureLoopJoin([damaged], rate, loop);
          expect(without, `${name} at ${hz} Hz`).toBeGreaterThan(0.2);
          for (const partial of [2500, 4000, 6100, 8000, 9700, 12_000, 14_300, 16_000, 18_900])
            for (const db of [-20, -25, -30, -40])
              for (const sides of [
                [1, 0],
                [0, 1],
                [1, 1],
              ])
                for (const phase of [0, 1.1, 2.6, 4.2]) {
                  if (partial > 0.45 * rate) continue;
                  const height = 0.5 * 10 ** (db / 20);
                  const data = damaged.map((value, frame) => {
                    const late = frame >= half * 2;
                    const k = frame - (late ? loop.end : loop.start);
                    // On both sides it is out of step, or it would not differ at all.
                    const angle = (TAU * partial * k) / rate + phase * (late ? 1 : 2);
                    return value + sides[late ? 1 : 0] * height * Math.sin(angle);
                  });
                  measured += 1;
                  const score = measureLoopJoin([data], rate, loop);
                  if (!refused(score))
                    accepted.push(
                      `${name} at ${hz} Hz, ${partial} Hz at ${db} dB on ${sides}, phase ${phase}: ${score}`,
                    );
                }
        }
      expect(measured).toBe(3 * 4 * (rate === 22_050 ? 5 : 9) * 4 * 3 * 4);
      expect(accepted).toEqual([]);
    },
  );

  it('is not talked out of a click by another sharp event close to it', () => {
    const { loop } = only(48_000);
    const data = sineAt(48_000, 500);
    for (const offset of [-700, -400, 300, 600]) data[loop.start + offset] += 0.3;
    const others = measureLoopJoin([data], 48_000, loop);
    expect(refused(others)).toBe(false);
    data[loop.start] += 0.06;
    expect(refused(measureLoopJoin([data], 48_000, loop))).toBe(true);
  });

  it.each([44_100, 48_000])('accepts clean, bright and naturally sharp sounds at %d Hz', (rate) => {
    const { loop, frames } = only(rate);
    const at = (value: (time: number) => number) =>
      Float32Array.from({ length: frames }, (_, frame) => value((frame - loop.start) / rate));
    const score = (data: Float32Array) => measureLoopJoin([data], rate, loop);
    const limited = (t: number) => {
      let sum = 0;
      for (let n = 1; n * 110 < rate / 2; n += 1) sum += Math.sin(TAU * 110 * n * t) / n;
      return 0.3 * sum;
    };
    // The naive saw jumps from 1 to -1 between two frames, right at both markers.
    const naive = (t: number) => {
      const turns = 110 * t + 1e-9;
      return 0.5 * (2 * (turns - Math.floor(turns)) - 1);
    };
    expect(score(at((t) => 0.5 * Math.sin(TAU * 440 * t)))).toBeLessThan(0.001);
    expect(score(at(limited))).toBeLessThan(0.001);
    expect(at(naive)[loop.start - 1] - at(naive)[loop.start]).toBeGreaterThan(0.9);
    expect(score(at(naive))).toBeLessThan(0.001);
    // Any click that is the same at both markers belongs to the sound.
    const ticking = sineAt(rate, 500);
    ticking[loop.start] += 0.3;
    ticking[loop.end] += 0.3;
    expect(score(ticking)).toBeLessThan(0.001);
    // Two detuned voices that have drifted a little.
    expect(
      score(
        at((t) => 0.3 * Math.sin(TAU * 220 * t) + 0.3 * Math.sin(TAU * (220 + 0.05) * t + 0.4)),
      ),
    ).toBeLessThan(LOOP_JOIN_THRESHOLD);
  });

  it.each([44_100, 48_000])('does not take breath and hiss for clicks at %d Hz', (rate) => {
    const { loop, frames } = only(rate);
    const clean = sineAt(rate, 440);
    const passed = (db: number) => {
      let count = 0;
      for (let seed = 1; seed <= 400; seed += 1) {
        const hiss = gaussianNoise(frames, LEVEL * 10 ** (db / 20), seed);
        const data = clean.map((value, frame) => value + hiss[frame]);
        if (!refused(measureLoopJoin([data], rate, loop))) count += 1;
      }
      return count / 400;
    };
    expect(passed(-30)).toBeGreaterThan(0.98);
    expect(passed(-26)).toBeGreaterThan(0.96);
  });

  it('never excuses more than 0.4 of the level, however noisy the sound is', () => {
    const { loop, frames } = only(48_000);
    const clean = sineAt(48_000, 440);
    for (const db of [-40, -26, -21, -18])
      for (let seed = 1; seed <= 100; seed += 1) {
        const hiss = gaussianNoise(frames, LEVEL * 10 ** (db / 20), seed);
        const data = clean.map((value, frame) => value + hiss[frame]);
        // Slightly more than 0.4, because the noise adds a little to the level.
        data[loop.start] = data[loop.end] + 0.42 * LEVEL;
        const score = measureLoopJoin([data], 48_000, loop);
        expect(refused(score), `noise at ${db} dB, seed ${seed}: ${score}`).toBe(true);
      }
  });

  it('hears a step at the join even when both sides differ everywhere', () => {
    const { loop } = only(48_000);
    // A faint 90 Hz tone that is only there around the end of the loop.
    const drifted = (phase: number) => {
      const data = sineAt(48_000, 500);
      for (let k = -960; k < 960; k += 1)
        data[loop.end + k] += 0.14 * LEVEL * Math.sin((TAU * 90 * k) / 48_000 + phase);
      return measureLoopJoin([data], 48_000, loop);
    };
    expect(refused(drifted(0))).toBe(false);
    expect(refused(drifted(Math.PI / 2))).toBe(true);
    expect(refused(drifted(-Math.PI / 2))).toBe(true);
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
  );

  it.each(negativeSignals().map((signal) => [signal.name, signal] as const))(
    'offers nothing and says why: %s',
    async (_name, signal) => {
      const { candidates, reason, bestJoin } = await find(signal);
      expect(candidates).toEqual([]);
      expect(reason).not.toBeNull();
      if (bestJoin !== null) expect(bestJoin).toBeGreaterThan(0.5);
    },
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

  // At 22.05 kHz a gap does not divide into whole steps of 10 ms.
  it.each([22_050, 24_000])(
    'never loops across a gap from a tenth of a second on, wherever it is, at %d Hz',
    async (rate) => {
      const crossed: string[] = [];
      for (const hz of [55, 440])
        for (const seconds of [0.1, 0.11, 0.12, 0.14])
          for (const shift of [0, 0.0037])
            for (const left of [0, 0.05]) {
              const signal = sine(hz, 1.8, rate);
              const [data] = signal.channels;
              const start = Math.round((0.8 + shift) * rate);
              const end = start + Math.round(seconds * rate);
              // Silent, or with what is left of the sound 26 dB below it.
              for (let frame = start; frame < end; frame += 1) data[frame] *= left;
              const { candidates } = await find(signal);
              const name = `${hz} Hz, ${seconds} s at ${0.8 + shift} s, ${left}`;
              expect(candidates.length, name).toBeGreaterThan(0);
              if (!candidates.every((loop) => loop.end <= start + 0.01 * rate || loop.start >= end))
                crossed.push(name);
            }
      expect(crossed).toEqual([]);
    },
  );

  it('sees the gap between two notes that are much quieter than the loudest one', async () => {
    for (const seconds of [0.1, 0.12]) {
      const signal = sine(440, 3);
      const [data] = signal.channels;
      const from = 2 * 48_000;
      const to = from + Math.round(seconds * 48_000);
      // One loud second, then two notes 12 dB below it.
      for (let frame = 48_000; frame < data.length; frame += 1)
        data[frame] *= frame >= from && frame < to ? 0 : 0.25;
      const { candidates } = await find(signal);
      expect(candidates.length).toBeGreaterThan(0);
      for (const { start, end } of candidates)
        expect(end <= from + 480 || start >= to, `${seconds}: ${start} to ${end}`).toBe(true);
      // Without the loud second, so that a loop has to come from the quiet notes.
      const quiet = await findLoops(signal.channels, 48_000, { start: 40_000, end: 144_000 });
      expect(quiet.candidates.length).toBeGreaterThan(0);
      for (const { start, end } of quiet.candidates)
        expect(end <= from + 480 || start >= to, `${seconds}: ${start} to ${end}`).toBe(true);
    }
  });

  it.each([
    ['500 Hz, a quarter high', 96, 24],
    ['100 Hz, 60 percent high', 480, 288],
    ['100 Hz, 40 percent high', 480, 192],
    ['55 Hz, 10 percent high', 873, 87],
    // Constant for one, two and three whole steps of 10 ms.
    ['50 Hz, half high', 960, 480],
    ['25 Hz, half high', 1920, 960],
    ['16.67 Hz, half high', 2880, 1440],
  ])('sees silence between notes of a lopsided wave: %s', async (_name, period, high) => {
    // 340 ms with 100 ms of digital silence in the middle, right in the only normal loop.
    const data = Float32Array.from({ length: 16_320 }, (_, frame) =>
      frame >= 5760 && frame < 10_560 ? 0 : frame % period < high ? 0.5 : -0.5,
    );
    const { candidates } = await findLoops([data], 48_000, { start: 0, end: data.length });
    for (const { start, end } of candidates)
      expect(end <= 5760 + 480 || start >= 10_560, `${start} to ${end}`).toBe(true);
    expect(candidates).not.toContainEqual(expect.objectContaining({ start: 960, end: 15_360 }));
  });

  it.each([
    [50, 1],
    [25, 2],
    [16.67, 3],
  ])(
    'sees silence between notes whose wave stands still for whole steps of 10 ms: %d Hz',
    async (_hz, hopsPerHalf) => {
      const rate = 12_000;
      const hop = rate / 100;
      const crossed: string[] = [];
      // Where the gap begins between two steps, and where between two halves of the wave.
      for (const note of [12, 20, 50])
        for (const gap of [10, 15])
          for (const [shift, phase] of [
            [0, 0],
            [0, 1],
            [0.29, 0],
          ])
            for (const kind of ['mono', 'offset', 'stereo']) {
              const from = Math.round((note + shift) * hop);
              const to = from + gap * hop;
              const wave = (width: number) =>
                Float32Array.from({ length: to + note * hop }, (_, frame) => {
                  const high = Math.floor((frame / hop + phase) / width) % 2 === 0;
                  const sound = frame >= from && frame < to ? 0 : high ? 0.5 : -0.5;
                  return kind === 'offset' ? 0.3 + sound : sound;
                });
              const channels =
                kind === 'stereo' ? [wave(hopsPerHalf), wave(1)] : [wave(hopsPerHalf)];
              const { candidates } = await findLoops(channels, rate, {
                start: 0,
                end: channels[0].length,
              });
              for (const { start, end } of candidates)
                if (end > from + hop && start < to - hop)
                  crossed.push(`${kind}, ${note}+${gap}, ${shift}/${phase}: ${start} to ${end}`);
            }
      expect(crossed).toEqual([]);
    },
  );

  it('sees a soft-edged gap that is not quite silent but holds a slow rumble', async () => {
    const rate = 48_000;
    for (const hz of [30, 50])
      for (const gap of [0.1, 0.11]) {
        const from = 0.8;
        const to = from + gap;
        // 38 dB below the tone, whose fades take 65 ms.
        const rumble = 0.5 * 10 ** (-38 / 20);
        const data = Float32Array.from({ length: 1.7 * rate }, (_, frame) => {
          const time = frame / rate;
          const loudness = Math.min(1, Math.max(from - time, time - to, 0) / 0.065);
          return (
            0.5 * loudness * Math.sin(2 * Math.PI * 440 * time) +
            rumble * Math.sin(2 * Math.PI * hz * time)
          );
        });
        const { candidates } = await findLoops([data], rate, { start: 0, end: data.length });
        expect(candidates.length).toBeGreaterThan(0);
        for (const { start, end } of candidates)
          expect(
            end <= (from + 0.01) * rate || start >= (to - 0.01) * rate,
            `${hz} Hz, ${gap} s: ${start} to ${end}`,
          ).toBe(true);
      }
  });

  it('never loops across silence between notes that fade out and in, however soft the fades', async () => {
    const rate = 12_000;
    const ms = rate / 1000;
    // How loud a note is `x` of the way from silence to full level.
    const fades = {
      straight: (x: number) => x,
      cosine: (x: number) => 0.5 - 0.5 * Math.cos(Math.PI * x),
      exponential: (x: number) => 10 ** (3 * (x - 1)),
    };
    const crossed: string[] = [];
    for (const [shape, level] of Object.entries(fades))
      for (const note of [120, 200, 500])
        for (const gap of [100, 110, 200, 300])
          for (const fade of [5, 20, 35, 50, 65, 80, 100]) {
            // A note that ends in a fade, digital silence, and the same note the other way round.
            const from = note * ms;
            const to = from + gap * ms;
            const data = Float32Array.from({ length: to + note * ms }, (_, frame) => {
              const inside = frame < from ? from - frame : frame - to;
              if (inside <= 0) return 0;
              const loudness = inside < fade * ms ? level(inside / (fade * ms)) : 1;
              return 0.5 * loudness * Math.sin((2 * Math.PI * 500 * frame) / rate);
            });
            const { candidates } = await findLoops([data], rate, { start: 0, end: data.length });
            for (const { start, end } of candidates)
              if (end > from + 10 * ms && start < to - 10 * ms)
                crossed.push(
                  `${shape}, ${note} ms notes, ${gap} ms gap, ${fade} ms fade: ${start} to ${end}`,
                );
          }
    expect(crossed).toEqual([]);
  });

  it('is not misled by a constant offset, however large', async () => {
    // A sound that changes, so that no two loops are equally good.
    const plain = positiveSignals().find((item) => item.name.startsWith('slowly changing'))!;
    const moved = plain.channels.map((data) => data.map((value) => value * 0.4 + 0.5));
    const lengths = async (channels: Float32Array[]) =>
      (await findLoops(channels, plain.sampleRate, whole(plain))).candidates.map(
        ({ start, end }) => [start, end],
      );
    expect(await lengths(moved)).toEqual(
      await lengths(plain.channels.map((data) => data.map((value) => value * 0.4))),
    );
    const only = Float32Array.from({ length: 48_000 }, () => 0.7);
    expect((await findLoops([only], 48_000, { start: 0, end: 48_000 })).reason).toBe('silent');
  });

  it('does not take the dips of a deep tremolo for gaps, from 2.5 Hz on', async () => {
    for (const hz of [2.5, 3, 4, 6, 9]) {
      const signal = sine(440, 5);
      const [data] = signal.channels;
      // Down to silence once per cycle.
      for (let frame = 0; frame < data.length; frame += 1)
        data[frame] *= 0.5 - 0.5 * Math.cos((2 * Math.PI * hz * frame) / 48_000);
      const { candidates } = await find(signal);
      expect(candidates.length, `${hz} Hz`).toBeGreaterThan(0);
      // A loop has to contain whole cycles, dips included.
      const cycles = ((candidates[0].end - candidates[0].start) / 48_000) * hz;
      expect(cycles, `${hz} Hz`).toBeGreaterThan(0.9);
      expect(Math.abs(cycles - Math.round(cycles)), `${hz} Hz`).toBeLessThan(0.1);
    }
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

  it('uses the steady part of notes that are each too short for a normal loop', async () => {
    // Together there is plenty of room, but every 300 ms loop would join two different notes.
    const signal = legatoNotes(0.32);
    const { candidates, reason } = await find(signal);
    expect(reason).toBeNull();
    const change = 0.32 * signal.sampleRate;
    for (const candidate of candidates) {
      expect(candidate.end <= change || candidate.start >= change).toBe(true);
      expect(candidate.end - candidate.start).toBeLessThan(MIN_LOOP_SECONDS * signal.sampleRate);
      expect(measureLoopJoin(signal.channels, signal.sampleRate, candidate)).toBeLessThan(0.05);
    }
  });

  it('finds a short loop when the only normal one does not fit the pitch', async () => {
    // 300 ms is 112.5 periods, so the only normal loop turns the wave upside down.
    const data = Float32Array.from(
      { length: 16_320 },
      (_, frame) => 0.5 * Math.sin((2 * Math.PI * 375 * frame) / 48_000),
    );
    const search = (input: Float32Array) =>
      findLoops([input], 48_000, { start: 0, end: input.length });
    const { candidates } = await search(data);
    expect(candidates.length).toBeGreaterThan(0);
    for (const { join } of candidates) expect(join).toBeLessThan(0.01);

    // With clicks all over the sound, a short loop would repeat them as a buzz.
    for (let frame = 500; frame < data.length; frame += 1777) data[frame] += 0.15;
    expect((await search(data)).candidates).toEqual([]);
  });

  it('does not freeze a moment of a sound that keeps changing', async () => {
    // It fades by 3% in 50 ms: a short loop would join well and still flutter.
    const fading = Float32Array.from(
      { length: 96_000 },
      (_, frame) =>
        0.5 * Math.exp(-frame / 80_000) * Math.sin((2 * Math.PI * 220 * frame) / 48_000),
    );
    expect(
      (await findLoops([fading], 48_000, { start: 0, end: fading.length })).candidates,
    ).toEqual([]);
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
  });

  it('refuses invalid audio and ranges instead of guessing', async () => {
    const tone = sine(440, 1).channels[0];
    const broken = Float32Array.from(tone);
    broken[20_000] = Number.NaN;
    const range = { start: 0, end: tone.length };
    expect(await findLoops([broken], 48_000, range)).toMatchObject({
      candidates: [],
      reason: 'invalid',
    });
    // Also in the frames after the last whole step of 10 ms, in either channel.
    const uneven = { start: 0, end: 47_900 };
    for (const frame of [47_520, 47_899]) {
      const late = Float32Array.from(tone);
      late[frame] = Number.NaN;
      for (const channels of [[late], [tone, late]])
        expect(await findLoops(channels, 48_000, uneven)).toMatchObject({
          candidates: [],
          reason: 'invalid',
        });
    }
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
    // The time this process really computes. The clock on the wall also counts the time in which a
    // busy machine lets other programs go first.
    const computed = () => {
      const { user, system } = process.cpuUsage();
      return (user + system) / 1000;
    };
    let resumed = computed();
    const slices: number[] = [];
    const { candidates } = await find(signal, {
      pause: async () => {
        slices.push(computed() - resumed);
        await Promise.resolve();
        resumed = computed();
      },
    });
    expect(candidates.length).toBeGreaterThan(0);
    slices.sort((a, b) => a - b);
    // Many slices, and the median, because one garbage collection is not the finder.
    expect(slices.length).toBeGreaterThan(20);
    expect(slices[Math.floor(slices.length / 2)]).toBeLessThan(50);
  });
});
