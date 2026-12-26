import { describe, expect, it } from 'vitest';
import { CaptureCore, type CaptureOptions } from '../../../audio/recording/captureCore';
import {
  LISTENING,
  RecentPeaks,
  fadeThreshold,
  heardThreshold,
  quietThreshold,
  type FadeRequest,
  type QuietRequest,
} from '../../../audio/recording/listening';

const RATE = 8_000,
  /** What an opened input delivers this early is not listened to. */
  START = LISTENING.inputStartSeconds;
const db = (value: number) => 10 ** (value / 20);
const fade: FadeRequest = { windowSeconds: LISTENING.fadeWindowSeconds, maxSeconds: 6 };
const quiet: QuietRequest = {
  windowSeconds: LISTENING.fadeWindowSeconds,
  maxSeconds: LISTENING.quietWaitSeconds,
};
/** Repeatable noise, so a failure can be reproduced. */
function noise(level: number) {
  let seed = 7;
  return () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return level * ((seed / 2_147_483_647) * 2 - 1);
  };
}
const tone = (frame: number) => Math.sin(frame * 0.7);

function harness(options: Partial<CaptureOptions> = {}) {
  const core = new CaptureCore({
    mode: 'manual',
    sampleRate: RATE,
    channels: 1,
    preRollSeconds: 0,
    maxSeconds: 20,
    ...options,
  });
  let frame = 0;
  return {
    core,
    seconds: () => frame / RATE,
    /** Plays `sound(seconds since this call)` until the core reports something or time runs out. */
    play(seconds: number, sound: (time: number, frame: number) => number, acknowledge = true) {
      const from = frame,
        end = frame + Math.round(seconds * RATE);
      while (frame < end) {
        const size = Math.min(128, end - frame),
          block = Float32Array.from({ length: size }, (_, index) =>
            sound((frame + index - from) / RATE, frame + index),
          ),
          result = core.process([block], frame);
        frame += size;
        if (acknowledge && result.meter) core.acknowledgeMeter();
        if (result.takes.length || result.silence || result.quiet) return result;
      }
      return undefined;
    },
  };
}
/** A held note, then the fade watch, exactly as the sampler drives the core. */
function held(request: FadeRequest = fade, level = db(-10), options?: Partial<CaptureOptions>) {
  const rig = harness(options);
  rig.core.startManual();
  rig.play(0.5, (_time, frame) => level * tone(frame));
  rig.core.finishWhenFaded(request);
  return rig;
}

describe('ending a take when the sound fades', () => {
  it('follows an exponential decay to the threshold and adds one quiet window', () => {
    // 40 dB per second from -10 dBFS crosses the -60 dBFS threshold after 1.25 s.
    const result = held().play(8, (time, frame) => db(-10 - 40 * time) * tone(frame));
    const [take] = result!.takes;
    expect(take.reason).toBe('fade');
    expect(take.frames / RATE).toBeCloseTo(0.5 + 1.25 + LISTENING.fadeWindowSeconds, 1);
  });

  it('ends one window after an instant stop, to the frame', () => {
    const [take] = held().play(8, () => 0)!.takes;
    expect(take.reason).toBe('fade');
    expect(take.frames).toBe((0.5 + LISTENING.fadeWindowSeconds) * RATE);
  });

  it('ends over a steady noise floor that is louder than the absolute threshold', () => {
    const background = noise(db(-46)),
      rig = harness();
    rig.core.awaitQuiet(quiet);
    const measured = rig.play(10, () => background())!.quiet!;
    expect(measured.settled).toBe(true);
    expect(measured.noise).toBeLessThanOrEqual(db(-46));
    rig.core.startManual();
    rig.play(0.5, (_time, frame) => db(-10) * tone(frame) + background());
    rig.core.finishWhenFaded({ ...fade, noise: measured.noise });
    const [take] = rig.play(
      8,
      (time, frame) => db(-10 - 60 * time) * tone(frame) + background(),
    )!.takes;
    expect(take.reason).toBe('fade');
    expect(take.frames / RATE).toBeLessThan(0.5 + 2);
  });

  it('does not end in the dips of a tremolo', () => {
    // Fully closed for a third of every 1.5 s cycle.
    const result = held().play(8, (time, frame) => (time % 1.5 < 1 ? db(-20) * tone(frame) : 0));
    expect(result!.takes[0].reason).toBe('tail');
  });

  it('does not end in the gap before a delay repeat', () => {
    const echo = (time: number, frame: number) =>
      time < 3 && time % 0.7 >= 0.6 ? db(-20 - 10 * time) * tone(frame) : 0;
    const [take] = held().play(8, echo)!.takes;
    expect(take.reason).toBe('fade');
    // The last repeat ends at 2.8 s; nothing before it may end the take.
    expect(take.frames / RATE).toBeCloseTo(0.5 + 2.8 + LISTENING.fadeWindowSeconds, 1);
  });

  it('records a drone up to the maximum tail and says so', () => {
    const [take] = held().play(8, (_time, frame) => db(-20) * tone(frame))!.takes;
    expect(take.reason).toBe('tail');
    expect(take.frames).toBe((0.5 + 6) * RATE);
  });

  it('is reset by a loud block that no meter message reports', () => {
    const rig = held();
    // The page never acknowledges a meter, so every later meter message is suppressed.
    const meters: number[] = [];
    const process = rig.core.process.bind(rig.core);
    rig.core.process = (channels, first) => {
      const result = process(channels, first);
      if (result.meter) meters.push(Math.max(...result.meter.peaks));
      return result;
    };
    const [take] = rig.play(
      8,
      (time, frame) => (time >= 0.6 && time < 0.616 ? db(-20) * tone(frame) : 0),
      false,
    )!.takes;
    expect(meters.every((peak) => peak === 0)).toBe(true);
    expect(take.reason).toBe('fade');
    expect(take.frames / RATE).toBeCloseTo(0.5 + 0.616 + LISTENING.fadeWindowSeconds, 2);
  });

  it('completes a take that uses the whole recorder instead of failing it for length', () => {
    const rig = held({ ...fade, maxSeconds: 19.5 });
    const [take] = rig.play(25, (_time, frame) => db(-20) * tone(frame))!.takes;
    expect(take).toMatchObject({ frames: 20 * RATE, reason: 'tail' });
  });

  it('still reports the length limit when it comes before the maximum tail', () => {
    const rig = held({ ...fade, maxSeconds: 30 });
    expect(rig.play(25, (_time, frame) => db(-20) * tone(frame))!.takes[0]).toMatchObject({
      frames: 20 * RATE,
      reason: 'length',
    });
  });

  it('completes a note that never sounded as silence', () => {
    const rig = harness();
    rig.core.startManual();
    rig.play(0.5, () => 0);
    rig.core.finishWhenFaded(fade);
    expect(rig.play(8, () => 0)).toMatchObject({ takes: [], silence: { reason: 'fade' } });
  });

  it('listens for longer when the instrument itself is quiet', () => {
    const soft = held(fade, db(-25)).play(8, (time, frame) => db(-25 - 20 * time) * tone(frame));
    // 50 dB below its own peak is -75 dBFS, reached after 2.5 s.
    expect(soft!.takes[0].frames / RATE).toBeCloseTo(0.5 + 2.5 + 0.75, 1);
  });

  it('watches every channel', () => {
    const core = new CaptureCore({ mode: 'manual', sampleRate: RATE, channels: 2, maxSeconds: 5 });
    core.startManual();
    core.process([new Float32Array(800).fill(0.3), new Float32Array(800).fill(0.3)], 0);
    core.finishWhenFaded({ windowSeconds: 0.5, maxSeconds: 1 });
    const result = core.process([new Float32Array(8_000), new Float32Array(8_000).fill(0.1)], 800);
    expect(result.takes[0].reason).toBe('tail');
  });

  it('ignores a late request once the take is already complete', () => {
    const rig = harness({ maxSeconds: 1 });
    rig.core.startManual();
    expect(rig.play(1, () => 0.5)!.takes[0].reason).toBe('length');
    expect(() => rig.core.finishWhenFaded(fade)).not.toThrow();
    expect(rig.play(2, () => 0)).toBeUndefined();
  });
});

describe('waiting for quiet before a note', () => {
  it('settles after one unbroken window of digital silence and records nothing', () => {
    const rig = harness();
    rig.core.awaitQuiet(quiet);
    const result = rig.play(5, () => 0)!;
    expect(result.quiet).toEqual({ settled: true, noise: 0, level: 0 });
    expect(rig.core.state).toBe('monitoring');
    expect(rig.seconds()).toBeCloseTo(START + LISTENING.fadeWindowSeconds, 1);
  });

  it('waits for the previous sound to die away', () => {
    const rig = harness();
    rig.core.awaitQuiet({ ...quiet, noise: 0 });
    // 10 dB per second from -20 dBFS needs 4 s to reach -60 dBFS.
    const result = rig.play(20, (time, frame) => db(-20 - 10 * time) * tone(frame))!;
    expect(result.quiet!.settled).toBe(true);
    expect(rig.seconds()).toBeCloseTo(4 + LISTENING.fadeWindowSeconds, 0);
  });

  it('gives up on a sound that never ends, at the limit', () => {
    const rig = harness();
    rig.core.awaitQuiet(quiet);
    expect(rig.play(20, (_time, frame) => db(-30) * tone(frame))!.quiet).toEqual({
      settled: false,
      level: expect.closeTo(db(-30), 4),
    });
    expect(rig.seconds()).toBeCloseTo(START + LISTENING.quietWaitSeconds, 1);
  });

  it('is reset by a single loud frame', () => {
    const rig = harness();
    rig.core.awaitQuiet(quiet);
    const loud = (START + 0.5) * RATE;
    rig.play(20, (_time, frame) => (frame === loud ? 0.2 : 0));
    expect(rig.seconds()).toBeCloseTo(START + 0.5 + LISTENING.fadeWindowSeconds, 1);
  });

  it('does not mistake a quiet but fading sound for background noise', () => {
    const rig = harness();
    rig.core.awaitQuiet({ ...quiet, noise: 0 });
    rig.play(20, (time, frame) => db(-42 - 6 * time) * tone(frame));
    expect(rig.seconds()).toBeCloseTo(3 + LISTENING.fadeWindowSeconds, 0);
  });

  it('does not mistake a slow fade of 2 or even 0.5 dB per second for background noise', () => {
    for (const rate of [2, 0.5]) {
      const rig = harness();
      rig.core.awaitQuiet(quiet);
      const result = rig.play(20, (time, frame) => db(-42 - rate * time) * tone(frame))!;
      expect(result.quiet).toMatchObject({ settled: false });
    }
  });

  it('observes a level above the quiet threshold for longer before calling it noise', () => {
    const rig = harness(),
      background = noise(db(-46));
    rig.core.awaitQuiet(quiet);
    const { settled, noise: measured } = rig.play(20, background)!.quiet!;
    expect(settled).toBe(true);
    expect(20 * Math.log10(measured!)).toBeCloseTo(-46, 0);
    expect(rig.seconds()).toBeCloseTo(START + LISTENING.noiseWindowSeconds, 1);
  });

  it('hears the background noise between clicks, and still waits for a whole quiet window', () => {
    const rig = harness(),
      background = noise(db(-46)),
      click = (time: number) => time % 1 >= 0.9;
    rig.core.awaitQuiet(quiet);
    const result = rig.play(20, (time) => (click(time) ? 0.5 : background()))!;
    expect(result.quiet!.settled).toBe(true);
    expect(20 * Math.log10(result.quiet!.noise!)).toBeCloseTo(-46, 0);
    expect(rig.seconds()).toBeLessThan(START + LISTENING.noiseWindowSeconds + 1.1);
    // The last click ended at least one quiet window ago.
    expect(rig.seconds() % 1).toBeGreaterThan(LISTENING.fadeWindowSeconds - 0.02);
    expect(rig.seconds() % 1).toBeLessThan(0.92);
  });

  it('does not mistake a slow fade with clicks in it for background noise', () => {
    const rig = harness();
    rig.core.awaitQuiet(quiet);
    const result = rig.play(20, (time, frame) =>
      time % 1 >= 0.9 ? 0.5 : db(-42 - time) * tone(frame),
    )!;
    expect(result.quiet).toMatchObject({ settled: false });
  });

  describe('a sound that is dying away, by what it is mistaken for', () => {
    const heard = (level: number, rate: number, loud: number) => {
      const rig = harness();
      rig.core.awaitQuiet(quiet);
      const { quiet: result } = rig.play(
        20,
        (time, frame) =>
          (time < loud ? db(-6) : db(level - rate * (time - loud))) * Math.sin(frame * 0.4),
      )!;
      return { ...result!, left: level - rate * (rig.seconds() - loud) };
    };

    it.each([0, 0.05, 0.2, 0.4, 0.8])('never for noise, after a loud start of %d s', (loud) => {
      for (const level of [-20, -42, -55])
        for (const rate of [0.45, 0.5, 0.7, 1, 2, 5, 10, 60]) {
          const { settled, noise: measured, left } = heard(level, rate, loud),
            name = `${level} dBFS, ${rate} dB per second`;
          // Either not known, or nothing that matters is left of it.
          expect(measured ?? 0, name).toBe(0);
          // It is not called quiet while it can still be heard.
          if (left > -60) expect(settled, name).toBe(false);
        }
    });

    it('for noise only when it fades by 0.4 dB per second or less, from under -40 dBFS', () => {
      // The known limit. At -42 dBFS such a sound needs 45 s or more to become quiet.
      for (const loud of [0, 0.8]) {
        expect(20 * Math.log10(heard(-42, 0.2, loud).noise!)).toBeCloseTo(-42, 0);
        expect(20 * Math.log10(heard(-55, 0.35, loud).noise!)).toBeCloseTo(-55, 0);
        expect(heard(-20, 0.2, loud).noise).toBeUndefined();
      }
    });
  });

  it('measures noise below the quiet threshold as well', () => {
    for (const level of [-62, -75]) {
      const rig = harness(),
        background = noise(db(level));
      rig.core.awaitQuiet(quiet);
      const { settled, noise: measured } = rig.play(20, background)!.quiet!;
      expect(settled).toBe(true);
      expect(20 * Math.log10(measured!)).toBeCloseTo(level, 0);
      expect(rig.seconds()).toBeLessThan(LISTENING.quietWaitSeconds);
    }
  });

  it('does not know the noise when clicks leave too little of it', () => {
    const rig = harness(),
      background = noise(db(-48));
    rig.core.awaitQuiet(quiet);
    const result = rig.play(20, (time) => (time % 1 >= 0.55 ? 0.5 : background()))!;
    expect(result.quiet).toEqual({ settled: false, level: 0.5 });
  });

  it('does not accept a new steady sound once the background noise is known', () => {
    const rig = harness();
    rig.core.awaitQuiet({ ...quiet, noise: db(-70) });
    expect(rig.play(20, (_time, frame) => db(-45) * tone(frame))!.quiet!.settled).toBe(false);
  });

  it('starts counting again after a gap in the input', () => {
    const rig = harness();
    rig.core.awaitQuiet(quiet);
    rig.play(START + 0.5, () => 0);
    rig.core.invalidateMonitoringTimeline();
    // An input that comes back is not trusted at once either.
    expect(rig.play(START + 0.5, () => 0)).toBeUndefined();
    expect(rig.play(0.5, () => 0)!.quiet!.settled).toBe(true);
  });

  describe('after an interruption', () => {
    const brief: QuietRequest = { windowSeconds: 0.75, maxSeconds: 0.75, noise: 0 };

    it('listens for the full time again, or fixed timing could never find quiet', () => {
      const rig = harness();
      rig.core.awaitQuiet(brief);
      rig.play(START + 0.5, () => 0);
      rig.core.invalidateMonitoringTimeline(0.003);
      const from = rig.seconds();
      expect(rig.play(5, () => 0)!.quiet!.settled).toBe(true);
      expect(rig.seconds() - from).toBeCloseTo(START + 0.75, 1);
    });

    it.each([
      ['while it listens', START + 0.4],
      ['before it can even begin to listen', START - 0.1],
    ])('gives up at the upper limit when more of them come %s', (_when, every) => {
      const rig = harness();
      rig.core.awaitQuiet(brief);
      let result: ReturnType<typeof rig.play>;
      while (!result && rig.seconds() < 60) {
        result = rig.play(every, () => 0);
        if (!result) rig.core.invalidateMonitoringTimeline(0.003);
      }
      expect(result?.quiet).toEqual({ settled: false, level: 0 });
      expect(rig.seconds()).toBeLessThan(START + 0.75 + LISTENING.listenAgainSeconds + 0.1);
      expect(rig.seconds()).toBeGreaterThan(LISTENING.listenAgainSeconds);
    });
  });

  describe('the level it reports', () => {
    const known = { ...quiet, noise: db(-48) };

    it('is that of the quiet window, without an earlier click', () => {
      const rig = harness();
      rig.core.awaitQuiet(known);
      const { quiet: result } = rig.play(20, (time, frame) =>
        time > 1 && time < 1.02 ? 0.5 : db(-43) * tone(frame),
      )!;
      expect(result!.settled).toBe(true);
      expect(20 * Math.log10(result!.level!)).toBeCloseTo(-43, 1);
      expect(result!.noise).toBeUndefined();
    });

    it('is that of the last moments when the noise is measured over clicks', () => {
      const rig = harness(),
        background = noise(db(-46));
      rig.core.awaitQuiet(quiet);
      const { quiet: result } = rig.play(20, (time) => (time % 1 >= 0.9 ? 0.5 : background()))!;
      expect(result!.settled).toBe(true);
      expect(20 * Math.log10(result!.level!)).toBeCloseTo(-46, 0);
    });

    it('is that of the last moments, too, when nothing ever became quiet', () => {
      const rig = harness();
      rig.core.awaitQuiet(known);
      const { quiet: result } = rig.play(20, (time, frame) =>
        time > 4 && time < 4.1 ? 0.5 : db(-30) * tone(frame),
      )!;
      expect(result!.settled).toBe(false);
      expect(20 * Math.log10(result!.level!)).toBeCloseTo(-30, 1);
    });
  });

  it('is only available while monitoring', () => {
    const rig = harness();
    rig.core.startManual();
    expect(() => rig.core.awaitQuiet(quiet)).toThrow(/monitoring/);
  });
});

describe('thresholds', () => {
  it('stays between the documented limits and above the noise', () => {
    const levels: Array<[number, number]> = [
      [quietThreshold(), -60],
      [quietThreshold(db(-50)), -44],
      [fadeThreshold(db(-3)), -60],
      [fadeThreshold(db(-20)), -70],
      [fadeThreshold(db(-60)), -80],
      [fadeThreshold(db(-3), db(-50)), -44],
    ];
    // Compared in decibels: as plain numbers, all of these round to zero.
    for (const [level, expected] of levels) expect(20 * Math.log10(level)).toBeCloseTo(expected, 6);
  });

  it('keeps faded below quiet, and quiet below heard, for every level', () => {
    for (let level = -120; level <= 0; level += 1)
      for (let background = -120; background <= -10; background += 1) {
        const fadeLevel = fadeThreshold(db(level), db(background)),
          quietLevel = quietThreshold(db(background)),
          heardLevel = heardThreshold(db(background));
        expect(fadeLevel).toBeLessThanOrEqual(quietLevel);
        expect(quietLevel).toBeLessThanOrEqual(heardLevel);
        // Where noise decides, the peaks of a soft note may also vary.
        if (background > -66) expect(heardLevel / quietLevel).toBeGreaterThan(db(1));
      }
  });
});

it('knows the loudest sample of each channel in the last window only', () => {
  const recent = new RecentPeaks(1, RATE),
    left = new Float32Array(3 * RATE).fill(0.001),
    right = new Float32Array(3 * RATE).fill(0.002);
  // Louder until one window before the end.
  left.fill(0.5, 0, 2 * RATE - 1);
  right[2 * RATE + 10] = -0.004;
  for (let frame = 0; frame < left.length; frame += 1) recent.push([left, right], frame);
  expect(recent.levels()).toEqual([expect.closeTo(0.001), expect.closeTo(0.004)]);
});
