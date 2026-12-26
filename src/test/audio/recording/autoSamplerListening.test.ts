import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AutoSampler,
  notePeak,
  type AutoSampleResult,
  type AutoSampleSettings,
} from '../../../audio/recording/autoSampler';
import { LISTENING } from '../../../audio/recording/listening';
import {
  virtualInstrument,
  type PlayedNote,
  type VirtualInstrumentOptions,
} from './virtualInstrument';

const settings: AutoSampleSettings = {
  startNote: 60,
  endNote: 60,
  step: 1,
  velocity: 100,
  channel: 1,
  holdSeconds: 0.5,
  tailSeconds: 6,
  settleSeconds: 0.25,
  readinessTimeoutSeconds: 2,
  stopWhenFaded: true,
};
const db = (value: number) => 10 ** (value / 20);
const tone = (frame: number) => Math.sin(frame * 0.7);
/** Holds at `level` dBFS, then loses `rate` dB per second after note-off. Notes add up. */
const decaying =
  (rate: number, level = -10) =>
  (frame: number, notes: readonly PlayedNote[], sampleRate: number, _openedAt?: number) =>
    notes.reduce((sum, item) => {
      const released = item.off === undefined ? 0 : (frame - item.off) / sampleRate,
        amplitude = db(level - rate * released);
      return sum + (amplitude > 1e-6 ? amplitude * tone(frame) : 0);
    }, 0);

/** Repeatable noise whose loudest samples reach `level` dBFS, evenly spread or bell-shaped. */
const background = (level = -48, bell = false) => {
  let seed = 11;
  const random = () => {
    seed = (seed * 16_807) % 2_147_483_647;
    return seed / 2_147_483_647;
  };
  return () =>
    bell
      ? (db(level) / 4.3) * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random())
      : db(level) * (random() * 2 - 1);
};

async function start(
  options: VirtualInstrumentOptions,
  value: Partial<AutoSampleSettings> = {},
  extra: Partial<ConstructorParameters<typeof AutoSampler>[0]> = {},
) {
  const rig = await virtualInstrument(options),
    results: AutoSampleResult[] = [],
    errors: string[] = [],
    sampler = new AutoSampler({
      ...rig,
      onTake: (result) => results.push(result),
      onError: (message) => errors.push(message),
      ...extra,
    });
  return {
    rig,
    sampler,
    results,
    errors,
    run: () => sampler.run({ ...settings, ...value }, 'input'),
  };
}
const seconds = (result: AutoSampleResult) => result.take.frames / result.take.sampleRate;
const kinds = (result: AutoSampleResult) => result.diagnostics.map((item) => item.kind);

describe('automatic sampling that listens', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('stops each note soon after it fades and leaves no warning', async () => {
    const { rig, results, run } = await start({ sound: decaying(50) }, { endNote: 62 });
    expect(await rig.finish(run())).toMatchObject({
      status: 'completed',
      notes: [
        { kind: 'take', note: 60, selected: true, diagnostics: [] },
        { kind: 'take', note: 61, selected: true, diagnostics: [] },
        { kind: 'take', note: 62, selected: true, diagnostics: [] },
      ],
    });
    for (const result of results) {
      expect(result.take.completionReason).toBe('fade');
      expect(seconds(result)).toBeGreaterThan(0.5 + 1 + LISTENING.fadeWindowSeconds - 0.05);
      expect(seconds(result)).toBeLessThan(0.5 + 1 + LISTENING.fadeWindowSeconds + 0.2);
    }
    expect(rig.midiLog).toEqual(['on:60', 'off:60', 'on:61', 'off:61', 'on:62', 'off:62']);
  });

  describe('echoes with quiet between them', () => {
    /** Holds until note-off and comes back at these times after it. */
    const echoing =
      (times: number[], length: number, first = Infinity) =>
      (frame: number, notes: readonly PlayedNote[]) =>
        notes.slice(0, first).some(({ off }) => {
          if (off === undefined) return true;
          const since = (frame - off) / 8_000;
          return times.some((time) => since >= time && since < time + length);
        })
          ? db(-15) * tone(frame)
          : 0;

    it('are advised on when the tail runs out between two of them', async () => {
      const { rig, results, run } = await start(
        { sound: echoing([0.6, 1.2], 0.1) },
        { tailSeconds: 1 },
      );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(results[0].take.completionReason).toBe('tail');
      expect(kinds(results[0])).toEqual(['tail-cut']);
      expect(results[0]).toMatchObject({
        selected: true,
        warnings: [expect.stringMatching(/before the sound had clearly ended.*Raise Release tail/)],
      });
    });

    it.each([0, 0.25, 0.4, 0.6])(
      'are not taken for the next note with fixed timing and %d s between notes',
      async (settleSeconds) => {
        const { rig, results, run } = await start(
          { sound: echoing([0.7, 1.4, 2.1, 2.8, 3.5, 4.2], 0.08, 1) },
          { endNote: 61, holdSeconds: 0.7, tailSeconds: 1.1, settleSeconds, stopWhenFaded: false },
        );
        expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
        expect(kinds(results[1])).toContain('previous-sound');
        expect(results[1].selected).toBe(false);
      },
    );

    it('are not taken for the next note after a silence that came before the release', async () => {
      const echoes = echoing([0.3, 1, 1.7], 0.08, 1),
        { rig, results, run } = await start(
          {
            // The first note is a short attack; the second one is missed.
            sound: (frame, notes) => {
              const [first] = notes;
              if (!first) return 0;
              if (first.off === undefined)
                return frame - first.on < 800 ? db(-10) * tone(frame) : 0;
              return echoes(frame, notes);
            },
          },
          { endNote: 61, holdSeconds: 1.2, tailSeconds: 0.1, settleSeconds: 0 },
        );
      expect(await rig.finish(run())).toMatchObject({
        status: 'failed',
        notes: [
          { kind: 'take', note: 60 },
          { kind: 'silent', note: 61 },
        ],
      });
      expect(results).toHaveLength(1);
      expect((rig.notes[1].on - rig.notes[0].off!) / 8_000).toBeGreaterThan(1.78);
    });

    /** Silent from 0.1 s after note-on; after the release a sound until this time. */
    const releasing =
      (until: number) =>
      (frame: number, notes: readonly PlayedNote[]): number =>
        notes.some(({ on, off }) => frame - on < 800 || (off && frame - off < until * 8_000))
          ? db(-10) * tone(frame)
          : 0;
    it.each([
      ['0.7 s after the release', 'listens in full', 1, 0.3, 0, LISTENING.fadeWindowSeconds],
      ['0.8 s after the release', 'listens briefly', 1, 0.2, 0, LISTENING.briefWindowSeconds],
      ['also before the release', 'listens in full', 0.7, 0, 0, LISTENING.fadeWindowSeconds],
      ['before a late release too', 'listens in full', 0.7, 0, 0.5, LISTENING.fadeWindowSeconds],
      ['all through a longer tail', 'listens briefly', 0.8, 0, 0, LISTENING.briefWindowSeconds],
    ])('after quiet %s it %s', async (_when, _does, tailSeconds, until, lateBy, windowSeconds) => {
      let slept = 0;
      const { rig, run } = await start(
        { sound: releasing(until) },
        { endNote: 61, holdSeconds: 1.2, tailSeconds, stopWhenFaded: false },
        {
          // The first wait is the hold of the first note.
          sleep: (ms) =>
            new Promise((resolve) => {
              window.setTimeout(resolve, ms + (slept++ ? 0 : lateBy * 1000));
            }),
        },
      );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(rig.waits.map((wait) => wait.windowSeconds)).toEqual([
        LISTENING.fadeWindowSeconds,
        windowSeconds,
      ]);
    });

    it.each([
      ['a tail too short for the full window', { tailSeconds: 0.6 }],
      ['fixed timing', { tailSeconds: 1, stopWhenFaded: false }],
    ])('do not have every short tail advised on: %s', async (_what, value) => {
      const { rig, results, run } = await start({ sound: decaying(200) }, value);
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(kinds(results[0])).toEqual([]);
    });
  });

  it('waits for the previous sound before recording, outside the take', async () => {
    // 10 dB per second is still at -30 dBFS when a two second tail runs out.
    const { rig, results, run } = await start(
      { sound: decaying(10) },
      { endNote: 61, tailSeconds: 2 },
    );
    await rig.finish(run());
    expect(results).toHaveLength(2);
    expect(kinds(results[0])).toEqual(['tail-cut']);
    // The second take starts from quiet even though the first was cut off...
    expect(kinds(results[1])).toEqual(['tail-cut']);
    const opening = results[1].take.audioBuffer.getChannelData(0).subarray(0, 80);
    expect(Math.max(...opening.map(Math.abs))).toBeLessThan(db(-60));
    // ...and the wait of about three seconds is not part of it.
    expect(seconds(results[1])).toBeLessThan(0.5 + 2 + 0.2);
    expect(rig.notes[1].on / 8_000 - rig.notes[0].off! / 8_000).toBeGreaterThan(5);
  });

  it('records over a sound that never ends, but says so', async () => {
    const drone: VirtualInstrumentOptions['sound'] = (frame, notes) =>
      db(-25) * Math.sin(frame * 0.4) +
      (notes.some((item) => item.off === undefined) ? db(-10) * tone(frame) : 0);
    const waiting: Array<[number, boolean]> = [];
    const { rig, results, run } = await start(
      { sound: drone },
      { tailSeconds: 1 },
      { onWaiting: (note, active) => waiting.push([note, active]) },
    );
    expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
    expect(kinds(results[0])).toEqual(['previous-sound', 'tail-cut']);
    expect(results[0]).toMatchObject({ selected: true });
    expect(results[0].diagnostics.every((item) => item.severity === 'advisory')).toBe(true);
    expect(rig.notes[0].on / 8_000).toBeGreaterThan(LISTENING.quietWaitSeconds);
    expect(rig.notes[0].on / 8_000).toBeLessThan(
      LISTENING.inputStartSeconds + LISTENING.quietWaitSeconds + 0.5,
    );
    expect(waiting).toEqual([
      [60, true],
      [60, false],
    ]);
  });

  describe('over steady background noise at -48 dBFS', () => {
    it('ends each note without a warning', async () => {
      const noise = background(),
        sound = decaying(50);
      const { rig, results, run } = await start(
        { sound: (...args) => sound(...args) + noise() },
        { endNote: 62 },
      );
      await rig.finish(run());
      expect(results.map(kinds)).toEqual([[], [], []]);
      expect(results.every((result) => seconds(result) < 2.5)).toBe(true);
    });

    it('asks for a retry of a note that is nothing but the noise', async () => {
      const noise = background(),
        sound = decaying(50);
      const { rig, results, run } = await start(
        {
          sound: (frame, notes, rate) =>
            sound(
              frame,
              notes.filter(({ note }) => note !== 61),
              rate,
            ) + noise(),
        },
        { endNote: 62 },
      );
      expect(await rig.finish(run())).toMatchObject({
        status: 'completed',
        notes: [
          { note: 60, selected: true, diagnostics: [] },
          { note: 61, selected: false, diagnostics: ['silent'] },
          { note: 62, selected: true, diagnostics: [] },
        ],
      });
      expect(results[1].diagnostics[0].severity).toBe('retry');
    });

    it('accepts a real instrument that is barely louder than the noise', async () => {
      const noise = background(),
        sound = decaying(50, -44);
      const { rig, results, run } = await start(
        { sound: (...args) => sound(...args) + noise() },
        { endNote: 61 },
      );
      await rig.finish(run());
      expect(results.map((result) => result.selected)).toEqual([true, true]);
      expect(results.map(kinds)).toEqual([[], []]);
    });
  });

  it('accepts a very quiet instrument when there is no noise', async () => {
    const { rig, results, run } = await start({ sound: decaying(50, -55) });
    await rig.finish(run());
    expect(results.map(kinds)).toEqual([[]]);
  });

  it('does not take a slowly fading earlier sound for background noise', async () => {
    // Left over from before the run: -42 dBFS, losing 2 dB per second.
    const left: VirtualInstrumentOptions['sound'] = (frame, _notes, rate) =>
      db(-42 - (2 * frame) / rate) * Math.sin(frame * 0.4);
    const sound = decaying(50);
    const { rig, results, run } = await start({
      sound: (...args) => left(...args) + sound(...args),
    });
    await rig.finish(run());
    expect(rig.notes[0].on / 8_000).toBeGreaterThan(LISTENING.quietWaitSeconds);
    expect(kinds(results[0])).toContain('previous-sound');
    // The end is judged against -60 dBFS, not against the earlier sound.
    const samples = results[0].take.audioBuffer.getChannelData(0),
      late = samples.subarray(samples.length - 4_000);
    if (results[0].take.completionReason === 'fade')
      expect(Math.max(...late.map(Math.abs))).toBeLessThan(db(-59));
  });

  it('never learns the sound of an earlier note as background noise', async () => {
    // Note 60 leaves a steady -45 dBFS ring behind.
    const sound: VirtualInstrumentOptions['sound'] = (frame, notes, rate) =>
      decaying(200)(frame, notes, rate) +
      (notes[0] ? db(-45) * Math.sin(frame * 0.4) : db(-39) * Math.sin(frame * 0.4));
    const { rig, results, run } = await start({ sound }, { endNote: 61, tailSeconds: 1 });
    await rig.finish(run());
    expect(kinds(results[1])).toEqual(['previous-sound', 'tail-cut']);
  });

  it('is not misled by delayed meter messages', async () => {
    // A repeat 0.5 s after note-off, while the page is slow to answer meters.
    const sound: VirtualInstrumentOptions['sound'] = (frame, notes, rate) =>
      notes.some(
        (item) =>
          item.off === undefined ||
          (frame - item.off >= 0.5 * rate && frame - item.off < 0.516 * rate),
      )
        ? db(-12) * tone(frame)
        : 0;
    const { rig, results, run } = await start({ sound, meterAcknowledgementSeconds: 1.5 });
    await rig.finish(run());
    expect(results[0].take.completionReason).toBe('fade');
    const take = results[0].take.audioBuffer.getChannelData(0),
      lastLoud = take.reduce((last, value, index) => (Math.abs(value) > 0.05 ? index : last), 0);
    expect((take.length - lastLoud) / 8_000).toBeCloseTo(LISTENING.fadeWindowSeconds, 1);
  });

  it.each([
    ['fixed timing', false],
    ['listening', true],
  ])(
    'keeps the whole tail when the first meter message is over two seconds late, with %s',
    async (_name, stopWhenFaded) => {
      const { rig, results, run } = await start(
        { sound: decaying(1), meterDelaySeconds: 2.3 },
        { tailSeconds: 3, readinessTimeoutSeconds: 5, stopWhenFaded },
      );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      const { take } = results[0],
        released = rig.notes[0].off! - take.sourceStartFrame!;
      // Recording was already running, and the late message did not become part of the take.
      expect(rig.notes[0].on).toBeGreaterThan(take.sourceStartFrame!);
      expect((rig.notes[0].on - take.sourceStartFrame!) / 8_000).toBeLessThan(
        LISTENING.startConfirmSeconds + 0.05,
      );
      expect((take.frames - released) / 8_000).toBeGreaterThan(2.95);
    },
  );

  it('completes a take of the maximum length', async () => {
    const { rig, results, run } = await start(
      { sound: decaying(0) },
      { holdSeconds: 1, tailSeconds: 17 },
    );
    expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
    expect(kinds(results[0])).toEqual(['tail-cut']);
    expect(seconds(results[0])).toBeGreaterThan(18);
    expect(seconds(results[0])).toBeLessThanOrEqual(20);
  });

  it('keeps retry-required first when a take has both kinds of diagnostic', async () => {
    const { rig, results, run } = await start(
      { sound: () => 1 },
      { tailSeconds: 1, holdSeconds: 0.5 },
    );
    const outcome = await rig.finish(run());
    expect(kinds(results[0])).toEqual(['silent', 'clipped', 'previous-sound', 'tail-cut']);
    expect(results[0].selected).toBe(false);
    expect(results[0].warnings).toHaveLength(4);
    expect(outcome.notes[0]).toMatchObject({
      selected: false,
      diagnostics: ['silent', 'clipped', 'previous-sound', 'tail-cut'],
    });
  });

  it('reports audible, digitally silent and audible notes through core and sampler', async () => {
    const sound = decaying(200);
    const { rig, results, run } = await start(
      {
        sound: (frame, notes, rate) =>
          sound(
            frame,
            notes.filter(({ note }) => note !== 61),
            rate,
          ),
      },
      { endNote: 62 },
    );
    expect(await rig.finish(run())).toMatchObject({
      status: 'failed',
      failure: { code: 'silent', note: 61 },
      notes: [{ kind: 'take' }, { kind: 'silent', note: 61 }],
    });
    expect(results).toHaveLength(1);
  });

  describe('one measurement of the background noise per run', () => {
    it.each([
      ['an even', false],
      ['a bell-shaped', true],
    ])('stays the same for every note, over %s noise', async (_name, bell) => {
      const noise = background(-48, bell),
        sound = decaying(50);
      const { rig, results, run } = await start(
        // From the second note on the noise is 10 dB lower.
        { sound: (...args) => sound(...args) + noise() * (args[1].length > 1 ? db(-10) : 1) },
        { endNote: 63 },
      );
      await rig.finish(run());
      expect(results.map(kinds)).toEqual([[], [], [], []]);
      expect(rig.fades).toHaveLength(4);
      expect(20 * Math.log10(rig.fades[0].noise!)).toBeCloseTo(-48, 0);
      expect(new Set(rig.fades.map(({ noise: value }) => value)).size).toBe(1);
    });

    it('survives digital zeros after the input is opened again', async () => {
      const noise = background(),
        sound = decaying(50);
      const { rig, results, run } = await start(
        {
          sound: (frame, notes, rate, openedAt) =>
            frame - openedAt < 0.3 * rate
              ? 0
              : noise() +
                sound(
                  frame,
                  notes.filter(({ note }) => note !== 61),
                  rate,
                  openedAt,
                ),
        },
        { endNote: 62 },
      );
      await rig.finish(run());
      expect(results.map((result) => result.selected)).toEqual([true, false, true]);
      expect(results.map(kinds)).toEqual([[], ['silent'], []]);
    });

    it('is not taken from a sound that is dying away after a loud start', async () => {
      // Without the loud start, 0.5 dB per second was already told apart from noise.
      const left: VirtualInstrumentOptions['sound'] = (frame, _notes, rate) =>
        (frame < 0.8 * rate ? db(-6) : db(-42 - 0.5 * (frame / rate - 0.8))) *
        Math.sin(frame * 0.4);
      const { rig, results, run } = await start({
        sound: (...args) => left(...args) + decaying(50)(...args),
      });
      await rig.finish(run());
      expect(rig.fades[0].noise).toBeUndefined();
      expect(kinds(results[0])).toEqual(['previous-sound', 'tail-cut']);
    });
  });

  describe('a held note over noise at -48 dBFS', () => {
    it.each(
      [false, true].flatMap((bell) => [0, 3, 6, 10, 30].map((above) => [above, bell] as const)),
    )('%d dB above it never counts as both heard and faded (bell %s)', async (above, bell) => {
      const noise = background(-48, bell),
        sound = decaying(0, -48 + above);
      const { rig, results, run } = await start({
        sound: (...args) => sound(...args) + noise(),
      });
      await rig.finish(run());
      const [result] = results;
      if (result.selected) {
        expect(result.take.completionReason).toBe('tail');
        expect(kinds(result)).toEqual(['tail-cut']);
      } else expect(kinds(result)).toContain('silent');
      expect(result.selected).toBe(above >= 6);
    });
  });

  describe.each([
    ['listening', true],
    ['fixed timing', false],
  ])('a drone at -25 dBFS, with %s', (_name, stopWhenFaded) => {
    const drone = (frame: number) => db(-25) * Math.sin(frame * 0.4);

    it.each([
      ['steady', drone],
      [
        'pulsing',
        (frame: number) => drone(frame) * (0.55 + 0.45 * Math.cos((2 * Math.PI * frame) / 8_000)),
      ],
    ])('asks for a retry when it ignores MIDI (%s)', async (_kind, sound) => {
      const { rig, results, run } = await start({ sound }, { endNote: 61, stopWhenFaded });
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(results.map((result) => result.selected)).toEqual([false, false]);
      for (const result of results) {
        expect(kinds(result)).toEqual(['silent', 'previous-sound', 'tail-cut']);
        expect(result.warnings[0]).toMatch(/not clearly louder than what was already sounding/);
      }
    });

    it('accepts a note that rises above it', async () => {
      const { rig, results, run } = await start(
        { sound: (...args) => drone(args[0]) + decaying(50, -12)(...args) },
        { stopWhenFaded },
      );
      await rig.finish(run());
      expect(results[0].selected).toBe(true);
      expect(kinds(results[0])).toEqual(['previous-sound', 'tail-cut']);
    });
  });

  describe.each([
    ['listening', true],
    ['fixed timing', false],
  ])('the length of a take, with %s', (_name, stopWhenFaded) => {
    it.each([
      // readiness, hold, tail, how late meter messages are
      [2, 1, 17, 1.9],
      [2, 17, 1, 1.9],
      [10, 4, 6, 9.5],
      [0.1, 1, 18.9, 0.05],
      [0.1, 9, 10.9, 0.05],
      [0.1, 0.05, 0, 0.05],
      [2, 0, 6, 1.9],
    ])(
      'survives late meter messages and late timers at readiness %d, hold %d, tail %d',
      async (readinessTimeoutSeconds, holdSeconds, tailSeconds, meterDelaySeconds) => {
        const timers: number[] = [];
        const { rig, results, run } = await start(
          { sound: decaying(0), meterDelaySeconds },
          { readinessTimeoutSeconds, holdSeconds, tailSeconds, stopWhenFaded },
          {
            // Every page timer of the run fires 0.6 s late.
            sleep: (ms) => {
              timers.push(ms);
              return new Promise((resolve) => window.setTimeout(resolve, ms + 600));
            },
          },
        );
        expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
        const { take } = results[0],
          attack = rig.notes[0].on - take.sourceStartFrame!,
          tail = take.sourceEndFrame! - rig.notes[0].off!;
        expect(attack).toBeGreaterThan(0);
        expect(attack / 8_000).toBeLessThan(LISTENING.startConfirmSeconds + 0.05);
        expect((rig.notes[0].off! - rig.notes[0].on) / 8_000).toBeGreaterThan(holdSeconds - 0.02);
        expect(tail / 8_000).toBeGreaterThan(tailSeconds - 0.02);
        expect(timers.length).toBe((holdSeconds ? 1 : 0) + (tailSeconds && !stopWhenFaded ? 1 : 0));
      },
    );
  });

  it('gives up before any MIDI when no meter message arrives in time', async () => {
    const { rig, run } = await start(
      { sound: decaying(50), meterDelaySeconds: 1.5 },
      { readinessTimeoutSeconds: 0.5 },
    );
    expect(await rig.finish(run())).toMatchObject({
      status: 'failed',
      failure: { code: 'readiness' },
    });
    expect(rig.midiLog).toEqual([]);
  });

  describe('the level just before a note', () => {
    it.each([
      ['listening', true],
      ['fixed timing', false],
    ])('is what the note has to rise above, not only the noise, with %s', async (_name, on) => {
      // Noise at -48 dBFS. Later something pulses at -43 dBFS, which still counts as quiet, and
      // it happens to reach -39 dBFS during a note that the instrument ignores.
      const noise = background(),
        sound = decaying(50);
      const { rig, results, run } = await start(
        {
          sound: (frame, notes, rate) => {
            const [first, second] = notes,
              during = second && (second.off === undefined || frame - second.off < 0.2 * rate),
              pulsing = first?.off !== undefined && frame - first.off > 1.5 * rate,
              louder = during ? 9 : pulsing && (frame / rate) % 0.2 < 0.1 ? 5 : 0;
            return sound(frame, notes.slice(0, 1), rate) + noise() * db(louder);
          },
        },
        { endNote: 61, tailSeconds: 3, stopWhenFaded: on },
      );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(results.map((result) => result.selected)).toEqual([true, false]);
      expect(kinds(results[1])).toContain('silent');
      // The noise itself stays what it was measured to be before the first note.
      for (const { noise: used } of rig.fades) expect(20 * Math.log10(used!)).toBeCloseTo(-48, 0);
    });
  });

  describe('the first moments of an opened input', () => {
    /** A click of 15 ms at -6 dBFS, then a sustained -20 dBFS. */
    const plucked: VirtualInstrumentOptions['sound'] = (frame, notes, rate) => {
      const playing = notes.find((item) => item.off === undefined);
      if (!playing) return 0;
      return db(frame - playing.on < 0.015 * rate ? -6 : -20) * tone(frame);
    };
    const run = async (zeros: number, stopWhenFaded: boolean, sound = plucked) => {
      const rig = await start(
        {
          sound: (frame, notes, rate, openedAt) =>
            frame - openedAt < zeros * rate ? 0 : sound(frame, notes, rate, openedAt),
        },
        { endNote: 62, tailSeconds: 1, stopWhenFaded },
      );
      expect(await rig.rig.finish(rig.run())).toMatchObject({ status: 'completed' });
      return rig.results;
    };
    const attacks = (results: AutoSampleResult[]) =>
      results.map(({ take }) => Math.max(...take.audioBuffer.getChannelData(0)) > db(-8));
    // Measured: 0.46 s at most. The first of three notes listens for longer than the others.
    const startup = [0, 0.02, 0.1, 0.25, 0.3, 0.46, 0.6, 0.74];

    it.each(startup.flatMap((zeros) => [true, false].map((on) => [zeros, on] as const)))(
      'cost no attack when it delivers zeros for %d s (stop when faded %s)',
      async (zeros, on) => {
        expect(attacks(await run(zeros, on))).toEqual([true, true, true]);
      },
    );

    it.each([true, false])(
      'do not hide what is still sounding (stop when faded %s)',
      async (on) => {
        const results = await run(
          0.4,
          on,
          (...args) => db(-25) * Math.sin(args[0] * 0.4) + plucked(...args),
        );
        for (const result of results) expect(kinds(result)).toContain('previous-sound');
      },
    );

    it.each([true, false])(
      'are waited for again when the audio clock stopped while listening (stop when faded %s)',
      async (on) => {
        let back = Infinity;
        const { rig, results, run } = await start(
          {
            sound: (frame, notes, rate, openedAt) =>
              frame >= back && frame < back + 0.3 * rate
                ? 0
                : plucked(frame, notes, rate, openedAt),
          },
          { endNote: 61, tailSeconds: 1, stopWhenFaded: on },
        );
        const running = run(),
          listening = () => rig.toProcessor.filter((type) => type === 'await-quiet').length;
        await rig.until(() => listening() === 2);
        const from = rig.seconds();
        await rig.until(() => rig.seconds() > from + LISTENING.inputStartSeconds + 0.1);
        back = rig.seconds() * 8_000;
        rig.stopClock(0.4);
        expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
        expect(attacks(results)).toEqual([true, true]);
      },
    );

    it('are not taken for quiet between echoes', async () => {
      const { rig, results, run } = await start(
        {
          sampleRate: 48_000,
          sound: (frame, [first], rate, openedAt) => {
            if (!first || (first.off !== undefined && frame - openedAt < 0.7 * rate)) return 0;
            if (first.off === undefined) return db(-15) * tone(frame);
            // Echoes of 80 ms every 0.7 s, up to 2.8 s after the release. The next note is missed.
            const since = (frame - first.off) / rate,
              echo = Math.floor(since / 0.7);
            return echo >= 1 && echo <= 4 && since - echo * 0.7 < 0.08 ? db(-15) * tone(frame) : 0;
          },
        },
        {
          endNote: 61,
          holdSeconds: 0.7,
          tailSeconds: 1.1,
          settleSeconds: 0.4,
          stopWhenFaded: false,
        },
      );
      const outcome = await rig.finish(run());
      expect(results[0].selected).toBe(true);
      // Nothing is left of the echoes, or they are known to be there.
      if (outcome.status === 'completed') {
        expect(results[1].selected).toBe(false);
        expect(kinds(results[1])).toContain('previous-sound');
      } else expect(outcome).toMatchObject({ failure: { code: 'silent', note: 61 } });
    });

    it('cost no time where the last take ended in quiet', async () => {
      const { rig, run } = await start({ sound: decaying(50) }, { endNote: 62 });
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      for (const index of [1, 2]) {
        const between = (rig.notes[index].on - rig.notes[index - 1].off!) / 8_000,
          // 1 s until it faded, the quiet window, settling, then the shortest listening.
          least = 1 + LISTENING.fadeWindowSeconds + settings.settleSeconds + 0.5 + 0.25;
        expect(between).toBeGreaterThan(least - 0.05);
        expect(between).toBeLessThan(least + 0.1);
      }
    });

    it('is a known limit: zeros for a second cost later notes their attack', async () => {
      expect(attacks(await run(1, true))).toEqual([true, false, false]);
    });

    it('may deliver nothing at all for 0.4 s, but not for 0.6 s', async () => {
      const late = await start({ sound: plucked, audioDelaySeconds: 0.4 }, { tailSeconds: 1 });
      expect(await late.rig.finish(late.run())).toMatchObject({ status: 'completed' });
      expect(attacks(late.results)).toEqual([true]);
      const never = await start({ sound: plucked, audioDelaySeconds: 0.6 });
      expect(await never.rig.finish(never.run())).toMatchObject({
        status: 'failed',
        failure: { code: 'capture', message: expect.stringMatching(/no audio frames/) },
      });
      expect(never.rig.midiLog).toEqual([]);
    });
  });

  describe.each([
    ['listening', true],
    ['fixed timing', false],
  ])('a recorder that does not run, with %s', (_name, stopWhenFaded) => {
    const begin = async (extra: Partial<VirtualInstrumentOptions> = {}) => {
      const run = await start(
        { sound: decaying(50), ...extra },
        { holdSeconds: 1, tailSeconds: 3, stopWhenFaded },
      );
      return { ...run, running: run.run() };
    };
    type Rig = Awaited<ReturnType<typeof virtualInstrument>>;
    const started = (rig: Rig) => rig.toProcessor.includes('start'),
      playing = (rig: Rig) => rig.midiLog.includes('on:60'),
      released = (rig: Rig) => rig.midiLog.includes('off:60');

    it('is never given a note', async () => {
      const { rig, errors, results, running } = await begin();
      await rig.until(() => started(rig));
      rig.stopClock();
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        notes: [],
        failure: { code: 'readiness', message: expect.stringMatching(/recorder did not start/) },
      });
      expect(errors).toHaveLength(1);
      expect(rig.midiLog).toEqual([]);
      expect(results).toEqual([]);
    });

    it('waits for the word of the recorder, up to the limit', async () => {
      const { rig, results, running } = await begin({
        startReportDelaySeconds: 0.8,
        // A meter message could say the same, so none may come.
        meterAcknowledgementSeconds: 5,
      });
      await rig.until(() => started(rig));
      const from = rig.seconds();
      expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
      expect(rig.notes[0].on / 8_000 - from).toBeGreaterThan(0.75);
      expect(rig.notes[0].on / 8_000 - from).toBeLessThan(0.85);
      expect(rig.notes[0].on).toBeGreaterThan(results[0].take.sourceStartFrame!);
    });

    it('gives up when neither that word nor a meter message comes in time', async () => {
      const { rig, running } = await begin({
        startReportDelaySeconds: 1.2,
        meterAcknowledgementSeconds: 5,
      });
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        failure: { code: 'readiness' },
      });
      expect(rig.midiLog).toEqual([]);
    });

    it('is not held up by meter messages that wait for the page', async () => {
      const { rig, results, running } = await begin({ meterAcknowledgementSeconds: 5 });
      expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
      const lead = (rig.notes[0].on - results[0].take.sourceStartFrame!) / 8_000;
      expect(lead).toBeGreaterThan(0);
      expect(lead).toBeLessThan(0.05);
    });

    it.each([
      ['before the first recorded frame', started, 0.3, []],
      ['during the hold', playing, 0.3, []],
      ['during the hold, shortly', playing, 0.1, []],
      ['during the release', released, 0.3, []],
      ['during the hold, for good', playing, Infinity, []],
      ['during the release, for good', released, Infinity, []],
      ['for less than anyone hears', playing, 0.03, [60]],
    ])('leaves no good take when it stops %s', async (_when, reached, pause, kept) => {
      const { rig, results, errors, running } = await begin();
      await rig.until(() => reached(rig));
      rig.stopClock(pause);
      const outcome = await rig.finish(running);
      expect(results.map((result) => result.rootNote)).toEqual(kept);
      if (kept.length) expect(outcome.status).toBe('completed');
      else {
        expect(outcome).toMatchObject({
          status: 'failed',
          notes: [],
          failure: { code: 'incomplete', note: 60 },
        });
        expect(errors).toHaveLength(1);
      }
      expect(rig.midiLog).toEqual(['on:60', 'off:60']);
    });

    describe('for 0.3 s and then catches up', () => {
      it('keeps a take that was heard, and asks the user to listen for a gap', async () => {
        const { rig, results, errors, running } = await begin();
        await rig.until(() => playing(rig));
        rig.stopClock(0.3, 'sound');
        expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
        expect(errors).toEqual([]);
        expect(kinds(results[0])).toEqual(['input-paused']);
        expect(results[0]).toMatchObject({
          selected: true,
          warnings: [expect.stringMatching(/paused.*caught up.*listen for a gap/i)],
        });
        expect(results[0].take.greatestClockGapSeconds).toBeCloseTo(0.3, 1);
        expect(results[0].take.clockGapSeconds).toBeLessThan(LISTENING.clockGapSeconds);
      });

      const blip = (frame: number, notes: readonly PlayedNote[]) =>
        notes.some(({ on }) => frame - on < 1_600) ? db(-10) * tone(frame) : 0;
      it.each([
        ['digital silence', blip],
        [
          'only background noise',
          (frame: number, notes: readonly PlayedNote[]) =>
            blip(frame, notes) + db(-70) * tone(frame),
        ],
      ])('does not call the note silent when that leaves %s', async (_what, sound) => {
        const { rig, results, errors, running } = await begin({ sound });
        await rig.until(() => playing(rig));
        rig.stopClock(0.3, 'zeros');
        expect(await rig.finish(running)).toMatchObject({
          status: 'failed',
          notes: [],
          failure: {
            code: 'incomplete',
            note: 60,
            message: expect.stringMatching(/paused for about 0\.3 seconds.*may have been missed/),
          },
        });
        expect(errors).toHaveLength(1);
        expect(results).toEqual([]);
      });

      it('says nothing when that was over before the note was played', async () => {
        const { rig, results, running } = await begin({ startReportDelaySeconds: 0.6 });
        await rig.until(() => started(rig));
        rig.stopClock(0.3, 'sound');
        expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
        expect(rig.midiLog).toEqual(['on:60', 'off:60']);
        expect(kinds(results[0])).toEqual([]);
      });
    });

    // How much is missing cannot be known then, not even that nothing is.
    it.each([
      ['by a minute', 0, false, 60_000],
      ['by hardly more than the limit', 0, false, 60],
      ['after it stood still for 0.3 s', 0.3, true, 60_000],
      ['before it goes on after 0.3 s', 0.3, false, 60_000],
    ])('leaves no good take when the clock is set back %s', async (_when, pause, resumed, ms) => {
      const { rig, results, errors, running } = await begin();
      await rig.until(() => playing(rig));
      if (pause) rig.stopClock(pause);
      if (resumed) await rig.until(() => released(rig));
      vi.setSystemTime(Date.now() - ms);
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        notes: [],
        failure: {
          code: 'incomplete',
          note: 60,
          message: expect.stringMatching(/clock.*set back/),
        },
      });
      expect(errors).toHaveLength(1);
      expect(results).toEqual([]);
    });

    describe('between the word that it is quiet and the start', () => {
      /** Quiet is found after 1.5 s; the page hears of it half a second later. */
      const late = (sound: VirtualInstrumentOptions['sound']) =>
        begin({ quietReportDelaySeconds: 0.5, sound });
      it.each([
        ['the input breaks off', (rig: Rig) => rig.stopInput(0.1)],
        ['the clock stands still', (rig: Rig) => rig.stopClock(0.1)],
      ])('plays nothing when %s', async (_what, interrupt) => {
        let from = Infinity;
        const { rig, results, errors, running } = await late((frame) =>
          frame >= from ? db(-15) * tone(frame) : 0,
        );
        await rig.until(() => rig.seconds() > 1.65);
        expect(started(rig)).toBe(false);
        interrupt(rig);
        await rig.until(() => started(rig));
        // What comes back is silent at first, and then a sound that no note has caused.
        from = (rig.seconds() + 0.3) * 8_000;
        expect(await rig.finish(running)).toMatchObject({
          status: 'failed',
          notes: [],
          failure: { message: expect.stringMatching(/interrupted just before.*not played/) },
        });
        expect(rig.midiLog).toEqual([]);
        expect(results).toEqual([]);
        expect(errors).toHaveLength(1);
      });
      it('plays nothing when the clock stands still from before the start until after it', async () => {
        let from = Infinity;
        const { rig, results, errors, running } = await late((frame) =>
          frame >= from ? db(-15) * tone(frame) : 0,
        );
        await rig.until(() => rig.seconds() > 1.9);
        expect(started(rig)).toBe(false);
        rig.stopClock(0.2);
        await rig.until(() => started(rig));
        from = (rig.seconds() + 0.3) * 8_000;
        expect(await rig.finish(running)).toMatchObject({
          status: 'failed',
          notes: [],
          failure: { message: expect.stringMatching(/interrupted just before.*not played/) },
        });
        expect(rig.midiLog).toEqual([]);
        expect(results).toEqual([]);
        expect(errors).toHaveLength(1);
      });
      it.each([
        ['one block', 0.016],
        ['as much as the audio clock may lose', 0.048],
      ])('plays the note when only %s of the input is missing', async (_what, missing) => {
        const { rig, results, running } = await late(decaying(50));
        await rig.until(() => rig.seconds() > 1.65);
        expect(started(rig)).toBe(false);
        rig.stopInput(missing);
        expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
        expect(kinds(results[0])).toEqual([]);
      });
      it('plays nothing when several short gaps add up to more than that', async () => {
        const { rig, running } = await late(() => 0);
        await rig.until(() => rig.seconds() > 1.65);
        for (let gap = 0; gap < 4; gap += 1) {
          rig.stopInput(0.016);
          for (let block = 0; block < 4; block += 1) await rig.step();
        }
        expect(started(rig)).toBe(false);
        expect(await rig.finish(running)).toMatchObject({
          status: 'failed',
          failure: { message: expect.stringMatching(/interrupted just before.*not played/) },
        });
        expect(rig.midiLog).toEqual([]);
      });
      it('records by hand all the same', async () => {
        const rig = await virtualInstrument({ sound: (frame) => db(-15) * tone(frame) }),
          onError = vi.fn(),
          capture = rig.createCapture({ onStatus: vi.fn(), onTake: vi.fn(), onError });
        await rig.finish(capture.enableInput('input'));
        await rig.until(() => rig.seconds() > 1);
        rig.stopClock(0.2);
        for (let block = 0; block < 6; block += 1) await rig.step();
        capture.start();
        await rig.until(() => rig.seconds() > 2);
        await rig.finish(capture.stop());
        expect(onError).not.toHaveBeenCalled();
        expect(rig.takes).toHaveLength(1);
        expect(rig.takes[0].frames / 8_000).toBeCloseTo(1, 1);
        await capture.dispose();
      });
      it('plays the note when nothing happens', async () => {
        const { rig, results, running } = await late(decaying(50));
        expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
        expect(kinds(results[0])).toEqual([]);
      });
    });

    it('listens again after an interruption, and does not call silence a previous sound', async () => {
      const { rig, results, run } = await start(
          { sound: decaying(200) },
          { endNote: 61, tailSeconds: 1.5, stopWhenFaded },
        ),
        running = run();
      await rig.until(() => rig.waits.length === 2);
      const from = rig.seconds();
      await rig.until(() => rig.seconds() > from + LISTENING.inputStartSeconds + 0.15);
      expect(rig.notes).toHaveLength(1);
      rig.stopInput(0.016);
      expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
      expect(results.map(kinds)).toEqual([[], []]);
    });

    it('trusts the input again after the wall clock was set back before the recording', async () => {
      const { rig, results, running } = await begin();
      await rig.until(() => rig.toProcessor.includes('await-quiet'));
      await rig.until(() => rig.seconds() > 0.2);
      vi.setSystemTime(Date.now() - 60_000);
      expect(await rig.finish(running)).toMatchObject({ status: 'completed' });
      expect(kinds(results[0])).toEqual([]);
    });

    it('says how long it stood still, and keeps the earlier takes', async () => {
      const { rig, results, errors, run } = await start(
        { sound: decaying(50) },
        { endNote: 62, tailSeconds: 3, stopWhenFaded },
      );
      const running = run();
      await rig.until(() => rig.midiLog.includes('on:61'));
      rig.stopClock(0.4);
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        notes: [{ kind: 'take', note: 60 }],
        failure: { code: 'incomplete', note: 61 },
      });
      expect(errors).toEqual([expect.stringMatching(/paused for about 0\.4 seconds.*note 61/)]);
      expect(results).toHaveLength(1);
      expect(rig.midiLog).toEqual(['on:60', 'off:60', 'on:61', 'off:61']);
    });
  });

  describe.each([
    ['listening', true],
    ['fixed timing', false],
  ])('sound between the start of the recording and the note, with %s', (_name, stopWhenFaded) => {
    /** A knock 0.2 s after the recorder was told to start, 0.15 s long. */
    const knocking = async (
      extra: Partial<VirtualInstrumentOptions> = {},
      level = -10,
      instrument: VirtualInstrumentOptions['sound'] = () => 0,
    ) => {
      let from = Infinity;
      const run = await start(
        {
          startReportDelaySeconds: 0.7,
          // A meter message could report the start as well, so none may come.
          meterAcknowledgementSeconds: 5,
          sound: (frame, ...rest) =>
            (frame >= from && frame < from + 1_200 ? db(level) * tone(frame) : 0) +
            instrument(frame, ...rest),
          ...extra,
        },
        { tailSeconds: 2, stopWhenFaded },
      );
      const running = run.run();
      await run.rig.until(() => run.rig.toProcessor.includes('start'));
      from = run.rig.seconds() * 8_000 + 1_600;
      const outcome = await run.rig.finish(running);
      return { ...run, outcome, knock: { from, to: from + 1_200 } };
    };

    it('is not taken for the note of an instrument that ignores MIDI', async () => {
      const { results, rig, knock } = await knocking();
      const [{ take }] = results;
      expect(rig.notes[0].on).toBeGreaterThan(knock.to);
      expect(take.sourceStartFrame).toBeLessThan(knock.from);
      expect(take.framesBeforeNote! + take.sourceStartFrame!).toBeLessThanOrEqual(rig.notes[0].on);
      expect(results[0]).toMatchObject({ selected: false });
      expect(kinds(results[0])).toEqual(['silent', 'previous-sound']);
      expect(results[0].warnings[0]).toMatch(/not clearly louder than what was already sounding/);
      expect(notePeak(take)).toBe(0);
    });

    it('is not taken for the note when only the answer to its mark is late', async () => {
      const { results, rig, knock } = await knocking({
        startReportDelaySeconds: 0,
        markAnswerDelaySeconds: [0.4],
      });
      expect(rig.notes[0].on).toBeGreaterThan(knock.to);
      expect(rig.toProcessor.filter((type) => type === 'mark-note')).toHaveLength(2);
      expect(kinds(results[0])).toEqual(['silent', 'previous-sound']);
    });

    it('is worth knowing when the note was clearly louder, and leaves its end alone', async () => {
      const quiet = decaying(50, -20),
        { results } = await knocking({}, -35, quiet),
        [alone] = (await knocking({}, -200, quiet)).results;
      expect(kinds(alone)).toEqual([]);
      expect(kinds(results[0])).toEqual(['previous-sound']);
      expect(results[0]).toMatchObject({ selected: true });
      expect(results[0].take.frames).toBe(alone.take.frames);
    });

    it('does not end the note early when it was far louder than the note', async () => {
      const quiet = decaying(20, -45),
        [loud] = (await knocking({}, -1, quiet)).results,
        [alone] = (await knocking({}, -200, quiet)).results;
      expect(loud.take.completionReason).toBe(alone.take.completionReason);
      expect(loud.take.frames).toBe(alone.take.frames);
    });

    it('keeps an attack that comes with the first block after note-on', async () => {
      const click = (frame: number, notes: readonly PlayedNote[]) =>
          notes.some(({ on }) => frame >= on && frame < on + 64) ? db(-10) * tone(frame + 2) : 0,
        { rig, results, run } = await start(
          { sound: click },
          { endNote: 62, tailSeconds: 2, stopWhenFaded },
        );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      results.forEach((result, index) => {
        const { take } = result,
          first = take.audioBuffer.getChannelData(0).findIndex((value) => value !== 0);
        expect(first + take.sourceStartFrame!).toBeLessThan(rig.notes[index].on + 3);
        expect(first).toBeGreaterThanOrEqual(take.framesBeforeNote!);
        expect(first - take.framesBeforeNote!).toBeLessThan(400);
        expect(kinds(result)).toEqual([]);
      });
    });

    it('is not taken for the note when one answer uses up most of the start time', async () => {
      const { rig, results } = await knocking({
        startReportDelaySeconds: 0,
        markAnswerDelaySeconds: [0.6],
      });
      expect(rig.toProcessor.filter((type) => type === 'mark-note')).toHaveLength(2);
      expect(rig.midiLog).toEqual(['on:60', 'off:60']);
      expect(results[0]).toMatchObject({ selected: false });
      expect(kinds(results[0])).toEqual(['silent', 'previous-sound']);
    });

    it('plays nothing when every answer to its mark is late', async () => {
      const { rig, results, errors, run } = await start(
        { sound: decaying(50), markAnswerDelaySeconds: Array<number>(50).fill(0.15) },
        { stopWhenFaded },
      );
      expect(await rig.finish(run())).toMatchObject({
        status: 'failed',
        notes: [],
        failure: {
          code: 'readiness',
          message: expect.stringMatching(
            /did not confirm the start of the note in time.*not played/,
          ),
        },
      });
      expect(rig.midiLog).toEqual([]);
      expect(results).toEqual([]);
      expect(errors).toHaveLength(1);
    });

    it('asks for one mark when that is answered at once', async () => {
      const { rig, results, run } = await start({ sound: decaying(50) }, { stopWhenFaded });
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(rig.toProcessor.filter((type) => type === 'mark-note')).toHaveLength(1);
      expect(kinds(results[0])).toEqual([]);
    });

    it('plays nothing when the mark is never answered', async () => {
      const { rig, run } = await start(
        { sound: decaying(50), markAnswerDelaySeconds: [5] },
        { stopWhenFaded },
      );
      expect(await rig.finish(run())).toMatchObject({
        status: 'failed',
        failure: {
          code: 'readiness',
          message: expect.stringMatching(
            /did not confirm the start of the note in time.*not played/,
          ),
        },
      });
      expect(rig.midiLog).toEqual([]);
    });
  });

  it('fails an audible take at the length limit without publishing it', async () => {
    const rig = await virtualInstrument({ sound: decaying(0) }),
      onTake = vi.fn(),
      onError = vi.fn(),
      sampler = new AutoSampler({
        ...rig,
        // A recorder that gives up long before the note ends.
        createCapture: (callbacks) => rig.createCapture(callbacks, { maxSeconds: 1 }),
        onTake,
        onError,
      });
    expect(await rig.finish(sampler.run({ ...settings, holdSeconds: 1.5 }, 'input'))).toMatchObject(
      {
        status: 'failed',
        notes: [],
        failure: { code: 'incomplete', note: 60 },
      },
    );
    expect(rig.takes).toMatchObject([{ completionReason: 'length' }]);
    expect(rig.takes[0].audioBuffer.getChannelData(0).some((value) => value > 0.2)).toBe(true);
    expect(onTake).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/before its intended release tail/),
    );
    expect(rig.midiLog).toEqual(['on:60', 'off:60']);
  });

  it('stops when the input rate changes during a run, and keeps the finished takes', async () => {
    let opened = 0;
    const { rig, results, errors, run } = await start(
      { sound: decaying(200), sampleRate: () => (++opened < 3 ? 48_000 : 44_100) },
      { endNote: 63 },
    );
    expect(await rig.finish(run())).toMatchObject({
      status: 'failed',
      notes: [
        { kind: 'take', note: 60 },
        { kind: 'take', note: 61 },
      ],
      failure: { code: 'input', note: 62, message: expect.stringMatching(/48 kHz to 44\.1 kHz/) },
    });
    expect(results).toHaveLength(2);
    expect(errors).toEqual([expect.stringMatching(/What was recorded is kept/)]);
    expect(rig.midiLog).toEqual(['on:60', 'off:60', 'on:61', 'off:61']);
  });

  describe('with “Default input”', () => {
    const mine = { deviceId: 'default', groupId: 'a', label: 'Default - Interface' },
      other = { deviceId: 'default', groupId: 'b', label: 'Default - Built-in Microphone' };

    it.each([
      ['a range', undefined],
      ['a kit', [60, 61, 62, 63]],
    ])('ends %s when the browser takes another input, and keeps the takes', async (_, only) => {
      let opened = 0;
      const { rig, sampler, results, errors } = await start(
        { sound: decaying(200), tells: () => (++opened < 3 ? mine : other) },
        {},
        only && { onSilent: () => undefined },
      );
      expect(await rig.finish(sampler.run({ ...settings, endNote: 63 }, '', only))).toMatchObject({
        status: 'failed',
        notes: [
          { kind: 'take', note: 60 },
          { kind: 'take', note: 61 },
        ],
        failure: { code: 'input', note: 62, message: expect.stringMatching(/another audio input/) },
      });
      expect(results).toHaveLength(2);
      expect(errors).toEqual([expect.stringMatching(/What was recorded is kept/)]);
      expect(rig.midiLog).toEqual(['on:60', 'off:60', 'on:61', 'off:61']);
      // The rest is a run of its own, and the input may be another one there.
      expect(
        await rig.finish(sampler.run({ ...settings, endNote: 63 }, '', [62, 63])),
      ).toMatchObject({ status: 'completed' });
    });

    it('goes on when the browser only leaves something out or writes it another way', async () => {
      const ways = [
        mine,
        {},
        { deviceId: 'id-1', groupId: '', label: 'Interface' },
        { deviceId: '', groupId: 'a', label: '' },
      ];
      let opened = 0;
      const { rig, sampler, errors } = await start({
        sound: decaying(200),
        tells: () => ways[opened++],
      });
      expect(await rig.finish(sampler.run({ ...settings, endNote: 63 }, ''))).toMatchObject({
        status: 'completed',
      });
      expect(opened).toBe(4);
      expect(errors).toEqual([]);
    });
  });

  describe('with the option off', () => {
    it('keeps fixed timing and never listens for the end', async () => {
      const { rig, results, run } = await start(
        { sound: decaying(50) },
        { endNote: 61, tailSeconds: 3, stopWhenFaded: false },
      );
      await rig.finish(run());
      // It only looks at what is there before each note.
      expect(rig.toProcessor.filter((type) => !type.startsWith('ack'))).toEqual([
        'await-quiet',
        'start',
        'mark-note',
        'mark-release',
        'stop',
        'await-quiet',
        'start',
        'mark-note',
        'mark-release',
        'stop',
      ]);
      for (const result of results) {
        expect(result.take.completionReason).toBe('manual');
        expect(seconds(result)).toBeCloseTo(3.5, 0);
        expect(kinds(result)).toEqual([]);
      }
    });

    it.each([
      [0.2, []],
      [0, ['tail-cut']],
    ])('judges a %d s tail by the tail and not by the held note', async (tailSeconds, expected) => {
      const { rig, results, run } = await start(
        { sound: decaying(10_000) },
        { tailSeconds, stopWhenFaded: false },
      );
      await rig.finish(run());
      expect(kinds(results[0])).toEqual(expected);
    });

    it('hears a repeating sound before every note of an instrument that ignores MIDI', async () => {
      const { rig, results, run } = await start(
        { sound: (frame) => (frame % 5_600 < 2_000 ? db(-25) * tone(frame) : 0) },
        { endNote: 71, holdSeconds: 0.5, tailSeconds: 0.2, stopWhenFaded: false },
      );
      expect(await rig.finish(run())).toMatchObject({ status: 'completed' });
      expect(results).toHaveLength(12);
      for (const result of results) expect(kinds(result)).toContain('previous-sound');
    });

    it('listens briefly before later notes when the last take ended in quiet', async () => {
      const { rig, run } = await start(
        { sound: decaying(200) },
        { endNote: 61, tailSeconds: 1.5, settleSeconds: 0, stopWhenFaded: false },
      );
      await rig.finish(run());
      const pause = (rig.notes[1].on - rig.notes[0].off!) / 8_000 - 1.5;
      expect(pause).toBeLessThan(LISTENING.inputStartSeconds + LISTENING.briefWindowSeconds + 0.1);
    });

    it('listens briefly only when a full window of quiet was recorded after the release', async () => {
      /** Fades while it is held, so only the release tells how much of the quiet counts. */
      const plucked: VirtualInstrumentOptions['sound'] = (frame, notes) =>
          notes.some(({ on }) => frame - on < 1_600) ? db(-15) * tone(frame) : 0,
        recorded: number[] = [];
      for (let phase = 0; phase < 16; phase += 1) {
        const { rig, results, run } = await start(
          { sound: plucked },
          {
            endNote: 61,
            holdSeconds: 0.5 + phase / 1000,
            tailSeconds: LISTENING.fadeWindowSeconds,
            stopWhenFaded: false,
          },
        );
        await rig.finish(run());
        const quiet = (results[0].take.sourceEndFrame! - rig.notes[0].off!) / 8_000;
        recorded.push(quiet);
        if (quiet < LISTENING.fadeWindowSeconds)
          expect(rig.waits[1].windowSeconds, `${quiet} s`).toBe(LISTENING.fadeWindowSeconds);
        else expect(rig.waits[1].windowSeconds).toBe(LISTENING.briefWindowSeconds);
      }
      expect(Math.min(...recorded)).toBeLessThan(LISTENING.fadeWindowSeconds);
    });

    it('still says when a note was cut off or started over the previous one', async () => {
      const { rig, results, run } = await start(
        { sound: decaying(10) },
        { endNote: 61, tailSeconds: 1, stopWhenFaded: false },
      );
      await rig.finish(run());
      expect(results.map(kinds)).toEqual([['tail-cut'], ['previous-sound', 'tail-cut']]);
    });
  });

  describe('interruptions', () => {
    const drone = () => 0.1;
    it.each([
      ['the wait for quiet', drone, (rig: Rig) => rig.toProcessor.includes('await-quiet'), []],
      ['the hold', decaying(1), (rig: Rig) => rig.midiLog.includes('on:60'), ['on:60', 'off:60']],
      [
        'the fade',
        decaying(1),
        (rig: Rig) => rig.toProcessor.includes('finish-when-faded'),
        ['on:60', 'off:60'],
      ],
    ])('stops during %s without playing anything more', async (_name, sound, reached, log) => {
      const { rig, sampler, results, errors, run } = await start({ sound }, { endNote: 64 });
      const running = run();
      await rig.until(() => reached(rig));
      await sampler.cancel();
      expect(await running).toMatchObject({ status: 'stopped' });
      for (let index = 0; index < 1_000; index += 1) await rig.step();
      expect(rig.midiLog).toEqual(log);
      expect(results).toEqual([]);
      expect(errors).toEqual([]);
    });

    it('stops while settling between notes', async () => {
      const { rig, sampler, results, run } = await start(
        { sound: decaying(100) },
        { endNote: 61, settleSeconds: 4 },
      );
      const running = run();
      await rig.until(() => results.length === 1);
      await sampler.cancel();
      expect(await running).toMatchObject({ status: 'stopped', notes: [{ note: 60 }] });
      for (let index = 0; index < 1_000; index += 1) await rig.step();
      expect(rig.midiLog).toEqual(['on:60', 'off:60']);
    });

    it('does not play a note when the output disappears during the wait for quiet', async () => {
      const { rig, errors, run } = await start({ sound: drone });
      const running = run();
      await rig.until(() => rig.toProcessor.includes('await-quiet'));
      rig.disconnect();
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        failure: { code: 'midi-output' },
      });
      expect(rig.midiLog).toEqual([]);
      expect(errors).toEqual([expect.stringMatching(/disconnected/)]);
    });

    it.each([
      ['the wait for quiet', 'await-quiet', []],
      ['the fade', 'finish-when-faded', ['on:60', 'off:60']],
    ])('fails when the input stops delivering audio during %s', async (_name, message, log) => {
      const { rig, run } = await start({ sound: drone });
      const running = run();
      await rig.until(() => rig.toProcessor.includes(message));
      rig.stopInput();
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        notes: [],
        failure: { code: 'capture', message: expect.stringMatching(/input/) },
      });
      expect(rig.midiLog).toEqual(log);
    });

    it.each([
      ['the wait for quiet', 'await-quiet', 'readiness', []],
      ['the fade', 'finish-when-faded', 'incomplete', ['on:60', 'off:60']],
    ])(
      'does not hang when the audio clock freezes during %s',
      async (_name, message, code, log) => {
        const { rig, run } = await start({ sound: drone });
        const running = run();
        await rig.until(() => rig.toProcessor.includes(message));
        await vi.advanceTimersByTimeAsync(20_000);
        expect(await running).toMatchObject({ status: 'failed', failure: { code } });
        expect(rig.midiLog).toEqual(log);
      },
    );

    it('ends the run when a note-off could not be sent, before any further MIDI', async () => {
      const { rig, results, errors, run } = await start({ sound: decaying(100) }, { endNote: 61 });
      const noteOff = vi.fn(() => {
        throw new Error('port closed');
      });
      rig.midi.noteOff = noteOff;
      const outcome = await rig.finish(run());
      expect(outcome).toMatchObject({
        status: 'failed',
        notes: [],
        failure: { code: 'midi-output', note: 60, message: expect.stringMatching(/port closed/) },
      });
      expect(noteOff).toHaveBeenCalledOnce();
      expect(rig.midiLog).toEqual(['on:60']);
      expect(errors).toEqual([expect.stringMatching(/may still be sounding/)]);
      expect(results).toEqual([]);
    });

    it('attempts note-off only once when the output refuses it', async () => {
      const { rig, sampler, errors, run } = await start({ sound: decaying(1) });
      const noteOff = vi.fn(() => {
        throw new Error('port closed');
      });
      rig.midi.noteOff = noteOff;
      const running = run();
      await rig.until(() => rig.midiLog.includes('on:60'));
      await sampler.cancel();
      expect(await running).toMatchObject({ status: 'stopped' });
      expect(noteOff).toHaveBeenCalledOnce();
      expect(errors).toEqual([expect.stringMatching(/MIDI note 60 .*may still be sounding/)]);
    });

    it('says in one message that a failed capture may have left the note sounding', async () => {
      const { rig, errors, run } = await start({ sound: decaying(1) }, { holdSeconds: 3 });
      const noteOff = vi.fn(() => {
        throw new Error('port closed');
      });
      rig.midi.noteOff = noteOff;
      const running = run();
      await rig.until(() => rig.midiLog.includes('on:60'));
      rig.stopInput();
      expect(await rig.finish(running)).toMatchObject({
        status: 'failed',
        failure: { code: 'capture', message: expect.stringMatching(/input.*still be sounding/) },
      });
      expect(noteOff).toHaveBeenCalledOnce();
      expect(errors).toHaveLength(1);
    });

    it.each([
      ['allowed', 1],
      ['refused', 0],
    ])(
      'stops at once while permission is asked, and a later answer (%s) changes nothing',
      async (answer, delivered) => {
        const questions: Array<{ allow: () => void; refuse: () => void }> = [];
        const { rig, sampler, results, errors, run } = await start({
          sound: decaying(100),
          permission: () =>
            new Promise<void>((resolve, reject) => {
              questions.push({
                allow: resolve,
                refuse: () => reject(new DOMException('denied', 'NotAllowedError')),
              });
            }),
        });
        const first = run();
        await vi.waitFor(() => expect(questions).toHaveLength(1));
        await sampler.cancel();
        expect(await first).toEqual({ status: 'stopped', notes: [] });
        const second = run();
        await vi.waitFor(() => expect(questions).toHaveLength(2));
        if (answer === 'allowed') questions[0].allow();
        else questions[0].refuse();
        await vi.advanceTimersByTimeAsync(10);
        expect(rig.inputs).toHaveLength(delivered);
        for (const input of rig.inputs) expect(input.stop).toHaveBeenCalled();
        expect(rig.midiLog).toEqual([]);
        questions[1].allow();
        expect(await rig.finish(second)).toMatchObject({ status: 'completed' });
        expect(results).toHaveLength(1);
        expect(errors).toEqual([]);
      },
    );
  });

  describe('admission', () => {
    it('asks once per note with the real input rate, before anything is played', async () => {
      const asked: unknown[] = [];
      const { rig, run } = await start(
        { sound: decaying(200), sampleRate: 16_000 },
        { endNote: 61 },
        {
          admit: (request) => {
            asked.push({ ...request, played: rig.midiLog.length });
            return undefined;
          },
        },
      );
      await rig.finish(run());
      expect(asked).toEqual([
        { sampleRate: 16_000, notes: 2, played: 0 },
        { sampleRate: 16_000, notes: 1, played: 2 },
      ]);
    });

    it('refuses before the first note and reports the reason once', async () => {
      const { rig, errors, run } = await start(
        { sound: decaying(200) },
        {},
        { admit: () => 'Lower Release tail.' },
      );
      expect(await rig.finish(run())).toEqual({
        status: 'failed',
        notes: [],
        failure: { code: 'capacity', note: 60, message: 'Lower Release tail.' },
      });
      expect(errors).toEqual(['Lower Release tail.']);
      expect(rig.midiLog).toEqual([]);
      expect(rig.toProcessor).toEqual([]);
    });

    it('asks after opening the audio context when the device does not report its rate', async () => {
      const admit = vi.fn(() => 'No room.');
      const { rig, run } = await start({ sound: decaying(200), reportRate: false }, {}, { admit });
      expect(await rig.finish(run())).toMatchObject({ failure: { code: 'capacity' } });
      expect(admit).toHaveBeenCalledExactlyOnceWith({ sampleRate: 8_000, notes: 1 });
      expect(rig.midiLog).toEqual([]);
    });

    it('limits the recorder to the length the plan was made for', async () => {
      const { rig, run } = await start({ sound: decaying(200) }, { tailSeconds: 2 });
      await rig.finish(run());
      expect(rig.requests).toEqual([{ maxSeconds: 0.5 + 2 + LISTENING.takeOverheadSeconds }]);
    });
  });
});
type Rig = Awaited<ReturnType<typeof virtualInstrument>>;
