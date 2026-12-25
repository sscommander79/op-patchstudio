import { expect, test } from '@playwright/test';
import { compareWithLoop, LOOP_ERROR, loopStandstills, without } from './sound-gaps';

const RATE = 44_100;
const SOURCE_RATE = 48_000;
const STEP = SOURCE_RATE / RATE;
const LENGTH = 40_000;
/** A wave period of the sound below, in frames of the loop. */
const PERIOD = SOURCE_RATE / 220.9;

// Two detuned voices, so that every period differs a little from the next. Not a whole number of
// periods, so that the join of the loop is a jump.
const sound = (position: number, channel: number) =>
  0.1 *
  [1, 2, 3].reduce(
    (sum, harmonic) =>
      sum +
      (Math.sin((harmonic * 2 * Math.PI * 220.3 * position) / SOURCE_RATE) +
        Math.sin((harmonic * 2 * Math.PI * 221.5 * position) / SOURCE_RATE + channel + 1)) /
        harmonic,
    0,
  );
const loop = [0, 1].map((channel) =>
  Float32Array.from({ length: LENGTH }, (_, frame) => sound(frame, channel)),
);

/** The sound itself; across the join, as in WebKit, between the last frame and the first. */
const played = (position: number, channel: number) => {
  const over = (position % LENGTH) - (LENGTH - 1);
  return over > 0
    ? loop[channel][LENGTH - 1] * (1 - over) + loop[channel][0] * over
    : sound(position % LENGTH, channel);
};

const AT = 128 * 200;
/**
 * A recording of the loop with a silence, after which the loop goes on where `resume` says: it gets
 * where the loop had stopped, and how much of it would have passed beneath the silence.
 */
function record(silence: number, resume: (stopped: number, beneath: number) => number) {
  const begin = 9000;
  const stopped = begin + AT * STEP;
  const next = resume(stopped, silence * STEP);
  return [0, 1].map((channel) =>
    Array.from({ length: AT + silence + 70_000 }, (_, frame) => {
      if (frame >= AT && frame < AT + silence) return 0;
      const position = frame < AT ? begin + frame * STEP : next + (frame - AT - silence) * STEP;
      return played(position, channel);
    }),
  );
}
const found = (output: number[][]) => loopStandstills(output, loop, STEP);

test('a loop that goes on where it had stopped after a silence of a block or more stood still', () => {
  for (const silence of [128, 256, 1280])
    expect(found(record(silence, (stopped) => stopped))).toEqual([{ frame: AT, length: silence }]);
});

for (const [fault, output] of [
  ['no silence', () => record(0, (stopped) => stopped)],
  ['a silence with the sound going on beneath', () => record(128, (at, beneath) => at + beneath)],
  ['a loop that starts again', () => record(128, () => 0)],
  ['a wrong join', () => record(128, (stopped) => stopped + LENGTH / 3)],
  ['a wrong join by one wave period', () => record(128, (stopped) => stopped + PERIOD)],
  ['a silence shorter than a block', () => record(127, (stopped) => stopped)],
  [
    'a cut, with nothing after it',
    () => record(128, (stopped) => stopped).map((data) => data.fill(0, AT)),
  ],
  ...[0, 1].map((side) => [
    `a silence on the ${side ? 'left' : 'right'} side only`,
    () => {
      const output = record(128, (stopped) => stopped);
      for (let frame = AT; frame < AT + 128; frame += 1) output[side][frame] = 0.1;
      return output;
    },
  ]),
] as [string, () => number[][]][])
  test(`${fault} is no standstill of the browser`, () => {
    expect(found(output())).toEqual([]);
  });

/** Judges a recording with one standstill as the tests of the loops do, without that standstill. */
const judged = (output: number[][]) => {
  const gaps = found(output);
  expect(gaps).toEqual([{ frame: AT, length: 128 }]);
  return compareWithLoop(without(output, gaps), loop, STEP);
};

test('what is left without a standstill is the loop itself', () => {
  const { whole, click } = judged(record(128, (stopped) => stopped));
  expect(whole).toBeLessThan(LOOP_ERROR.whole);
  expect(click).toBeLessThan(LOOP_ERROR.click);
});

test('a drop of the gain after a standstill is still a fault', () => {
  const output = record(128, (stopped) => stopped).map((data) =>
    data.map((value, frame) => (frame < AT ? value : value * 0.9)),
  );
  const { whole, click } = judged(output);
  expect(whole).toBeGreaterThan(LOOP_ERROR.whole);
  expect(click).toBeGreaterThan(LOOP_ERROR.click);
});

test('a click elsewhere than a standstill is still a fault', () => {
  const output = record(128, (stopped) => stopped);
  output[0][AT + 20_000] += 0.01;
  expect(judged(output).click).toBeGreaterThan(LOOP_ERROR.click);
});

/** The loop from its frame 9000 on, without any fault. */
const whole = (frames: number) =>
  [0, 1].map((channel) =>
    Array.from({ length: frames }, (_, frame) => played(9000 + frame * STEP, channel)),
  );

test('a recording of less than two seconds is compared too', () => {
  const measured = compareWithLoop(whole(RATE), loop, STEP);
  expect(measured.joins).toBe(1);
  expect(measured.whole).toBeLessThan(LOOP_ERROR.whole);
  expect(measured.click).toBeLessThan(LOOP_ERROR.click);
});

test('a join that comes right after the last frame is not counted', () => {
  // The first frame after the third join.
  const next = Math.ceil((3 * LENGTH - 9000) / STEP);
  expect(compareWithLoop(whole(next), loop, STEP).joins).toBe(2);
  expect(compareWithLoop(whole(next + 1), loop, STEP).joins).toBe(3);
});
