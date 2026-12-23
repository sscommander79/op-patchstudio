import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AutoSampler,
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
  (frame: number, notes: readonly PlayedNote[], sampleRate: number) =>
    notes.reduce((sum, item) => {
      const released = item.off === undefined ? 0 : (frame - item.off) / sampleRate,
        amplitude = db(level - rate * released);
      return sum + (amplitude > 1e-6 ? amplitude * tone(frame) : 0);
    }, 0);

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
    expect(rig.notes[0].on / 8_000).toBeLessThan(LISTENING.quietWaitSeconds + 0.5);
    expect(waiting).toEqual([
      [60, true],
      [60, false],
    ]);
  });

  describe('over steady background noise at -48 dBFS', () => {
    const background = () => {
      let seed = 11;
      return () => {
        seed = (seed * 16_807) % 2_147_483_647;
        return db(-48) * ((seed / 2_147_483_647) * 2 - 1);
      };
    };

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
      // The lead-in really was longer than the two seconds that used to be reserved.
      expect((rig.notes[0].on - take.sourceStartFrame!) / 8_000).toBeGreaterThan(2);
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
    expect(kinds(results[0])).toEqual(['clipped', 'previous-sound', 'tail-cut']);
    expect(results[0].selected).toBe(false);
    expect(results[0].warnings).toHaveLength(3);
    expect(outcome.notes[0]).toMatchObject({
      selected: false,
      diagnostics: ['clipped', 'previous-sound', 'tail-cut'],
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

  describe('with the option off', () => {
    it('keeps fixed timing and never listens', async () => {
      const { rig, results, run } = await start(
        { sound: decaying(50) },
        { endNote: 61, tailSeconds: 3, stopWhenFaded: false },
      );
      await rig.finish(run());
      expect(rig.toProcessor).not.toContain('await-quiet');
      expect(rig.toProcessor).not.toContain('finish-when-faded');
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
      const { rig, sampler, run } = await start({ sound: decaying(1) });
      const noteOff = vi.fn(() => {
        throw new Error('port closed');
      });
      rig.midi.noteOff = noteOff;
      const running = run();
      await rig.until(() => rig.midiLog.includes('on:60'));
      await sampler.cancel();
      expect(await running).toMatchObject({ status: 'stopped' });
      expect(noteOff).toHaveBeenCalledOnce();
    });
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
      expect(rig.requests).toEqual([{ maxSeconds: 0.5 + 2 + 2 + LISTENING.lateTimerSeconds }]);
    });
  });
});
type Rig = Awaited<ReturnType<typeof virtualInstrument>>;
