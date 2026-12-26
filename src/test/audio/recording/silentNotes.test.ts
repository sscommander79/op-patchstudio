import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AutoSampler,
  type AutoSampleResult,
  type AutoSampleSettings,
} from '../../../audio/recording/autoSampler';
import {
  virtualInstrument,
  type PlayedNote,
  type VirtualInstrumentOptions,
} from './virtualInstrument';

const settings: AutoSampleSettings = {
  startNote: 36,
  endNote: 38,
  step: 1,
  velocity: 100,
  channel: 10,
  holdSeconds: 0.3,
  tailSeconds: 3,
  settleSeconds: 0.1,
  readinessTimeoutSeconds: 2,
  stopWhenFaded: true,
};
/** A kit whose hits ring for about a tenth of a second. Each key has its own level. */
const kit =
  (empty: number[], noise = 0) =>
  (frame: number, notes: readonly PlayedNote[]) =>
    notes.reduce(
      (sum, { note, on }) =>
        empty.includes(note) || frame - on > 1_600
          ? sum
          : sum + (note / 100) * 0.995 ** (frame - on) * Math.sin(frame * 0.7),
      noise * Math.sin(frame * 1.3),
    );

async function start(options: VirtualInstrumentOptions, listens = true, tellsChannels = true) {
  const rig = await virtualInstrument(options),
    results: AutoSampleResult[] = [],
    silent: number[][] = [],
    errors: string[] = [];
  const createCapture: typeof rig.createCapture = (...request) => {
    const capture = rig.createCapture(...request),
      listen = capture.awaitQuiet!.bind(capture);
    if (!tellsChannels)
      capture.awaitQuiet = async (wait) => ({ ...(await listen(wait)), levels: undefined });
    return capture;
  };
  const sampler = new AutoSampler({
    ...rig,
    createCapture,
    onTake: (result) => results.push(result),
    ...(listens ? { onSilent: (...told) => silent.push(told) } : {}),
    onError: (message) => errors.push(message),
  });
  return { rig, sampler, results, silent, errors };
}

describe('notes that stay silent in a run that expects some', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('goes on after digital silence, through core, session and sampler', async () => {
    const { rig, sampler, results, silent, errors } = await start({ sound: kit([37]) });
    expect(await rig.finish(sampler.run(settings, 'input'))).toMatchObject({
      status: 'completed',
      notes: [
        { kind: 'take', note: 36, selected: true },
        { kind: 'silent', note: 37 },
        { kind: 'take', note: 38, selected: true },
      ],
    });
    expect(results.map(({ rootNote }) => rootNote)).toEqual([36, 38]);
    expect(silent).toEqual([[37, 2, 3]]);
    expect(errors).toEqual([]);
    expect(rig.midiLog).toEqual(['on:36', 'off:36', 'on:37', 'off:37', 'on:38', 'off:38']);
    // Each take holds its own hit and nothing of another one.
    for (const { take, rootNote } of results)
      expect(Math.max(...take.audioBuffer.getChannelData(0))).toBeCloseTo(rootNote / 100, 1);
  });

  it('finds a note that is only background noise silent as well, and makes no take of it', async () => {
    const { rig, sampler, results, silent } = await start({ sound: kit([36, 38], 0.002) });
    expect(await rig.finish(sampler.run(settings, 'input'))).toMatchObject({
      status: 'completed',
      notes: [
        { kind: 'silent', note: 36 },
        { kind: 'take', note: 37 },
        { kind: 'silent', note: 38 },
      ],
    });
    expect(results).toHaveLength(1);
    expect(silent).toEqual([
      [36, 1, 3],
      [38, 3, 3],
    ]);
  });

  it.each([
    ['after digital silence', 0, 0.0008],
    ['after digital silence, near the smallest step of 16 bits', 0, 0.00004],
    ['only a little louder than the background', 0.002, 0.0045],
  ])('keeps a very quiet hit %s as a take to look at, and goes on', async (_, noise, level) => {
    const hits = kit([37], noise);
    const { rig, sampler, results, silent, errors } = await start({
      sound: (frame, notes) => {
        const at = notes.find(({ note }) => note === 37)?.on;
        return (
          hits(frame, notes) +
          (at !== undefined && frame - at < 400 ? (level - noise) * Math.sin(frame * 0.7) : 0)
        );
      },
    });
    expect(await rig.finish(sampler.run(settings, 'input'))).toMatchObject({
      status: 'completed',
      notes: [
        { kind: 'take', note: 36, selected: true },
        { kind: 'take', note: 37, selected: false },
        { kind: 'take', note: 38, selected: true },
      ],
    });
    expect(silent).toEqual([]);
    expect(errors).toEqual([]);
    expect(results[1].diagnostics).toMatchObject([{ kind: 'silent', severity: 'retry' }]);
  });

  it('does not take what is left of an earlier hit for background', async () => {
    const { rig, sampler, silent, results } = await start({
      sound: (frame, notes) => {
        const [first, second] = notes;
        if (second) return frame - second.on < 400 ? 0.0008 * Math.sin(frame * 0.7) : 0;
        // Quiet enough for the next note to begin, and gone by then.
        return first ? (frame - first.on < 1_600 ? 0.5 : 0.0009) * Math.sin(frame * 0.7) : 0;
      },
    });
    await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
    expect(silent).toEqual([]);
    expect(results).toMatchObject([
      { rootNote: 36, selected: true },
      { rootNote: 37, selected: false },
    ]);
  });

  it.each([0, 0.002])(
    'keeps a soft hit that comes after a sound which went on (noise %d)',
    async (noise) => {
      const { rig, sampler, silent, results, errors } = await start({
        sound: (frame, notes) => {
          const [first, second] = notes,
            background = noise * Math.sin(frame * 1.3);
          if (!first) return background;
          // The first hit rings until the second note is played, longer than anyone waits for it.
          if (!second) return background + 0.2 * Math.sin(frame * 0.7);
          return background + (frame - second.on < 400 ? 0.0006 * Math.sin(frame * 1.3) : 0);
        },
      });
      await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
      expect(silent).toEqual([]);
      expect(errors).toEqual([]);
      expect(results.map(({ rootNote }) => rootNote)).toEqual([36, 37]);
      expect(results[1]).toMatchObject({
        selected: false,
        diagnostics: [{ kind: 'silent' }, { kind: 'previous-sound' }],
      });
    },
  );

  it.each(['left', 'right'])(
    'keeps a soft hit on the %s beside noise on the other side',
    async (side) => {
      const hits = kit([36, 37, 38], 0.005),
        soft: VirtualInstrumentOptions['sound'] = (frame, notes) => {
          const at = notes.find(({ note }) => note === 37)?.on;
          return at !== undefined && frame - at < 400 ? 0.004 * Math.sin(frame * 0.7) : 0;
        };
      const { rig, sampler, silent, results, errors } = await start({
        channels: 2,
        ...(side === 'left'
          ? { sound: soft, secondChannel: hits }
          : { sound: hits, secondChannel: soft }),
      });
      await rig.finish(sampler.run(settings, 'input'));
      expect(errors).toEqual([]);
      expect(silent.map(([note]) => note)).toEqual([36, 38]);
      expect(results).toMatchObject([
        { rootNote: 37, selected: false, diagnostics: [{ kind: 'silent' }] },
      ]);
    },
  );

  it.each([1, 2])(
    'keeps a soft hit after noise that has stopped (%d channels)',
    async (channels) => {
      const { rig, sampler, silent, results, errors } = await start({
        channels,
        sound: (frame, notes) => {
          const [first, second] = notes;
          if (second) return frame - second.on < 400 ? 0.0015 * Math.sin(frame * 0.7) : 0;
          return first?.off === undefined ? 0.002 * Math.sin(frame * 1.3) : 0;
        },
      });
      await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
      expect(errors).toEqual([]);
      expect(silent.map(([note]) => note)).toEqual([36]);
      expect(results).toMatchObject([{ rootNote: 37, selected: false }]);
    },
  );

  it('keeps noise that came after the first note, which may be a sound', async () => {
    const { rig, sampler, silent, results } = await start({
      sound: (frame, [first, second]) =>
        (second ? 0.0008 : first ? 0.0008 : 0.0002) * Math.sin(frame * 1.3),
    });
    await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
    expect(silent).toEqual([]);
    expect(results).toMatchObject([
      { rootNote: 36, selected: false },
      { rootNote: 37, selected: false },
    ]);
  });

  it('keeps a take when the background of one channel is not known', async () => {
    const { rig, sampler, silent, results } = await start(
      { channels: 2, sound: (frame) => 0.002 * Math.sin(frame * 1.3) },
      true,
      false,
    );
    await rig.finish(sampler.run({ ...settings, endNote: 36 }, 'input'));
    expect(silent).toEqual([]);
    expect(results).toMatchObject([{ rootNote: 36, selected: false }]);
  });

  it('finds what is smaller than one step of 16 bits silent, after digital silence too', async () => {
    const { rig, sampler, silent } = await start({
      sound: (frame, [first]) => (first ? 0.00002 * Math.sin(frame * 0.7) : 0),
    });
    await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
    expect(silent.map(([note]) => note)).toEqual([36, 37]);
  });

  it('finds digital silence silent, also after a sound that went on', async () => {
    const { rig, sampler, silent, results } = await start({
      sound: (frame, [first, second]) => (first && !second ? 0.2 * Math.sin(frame * 0.7) : 0),
    });
    await rig.finish(sampler.run({ ...settings, endNote: 37 }, 'input'));
    expect(silent.map(([note]) => note)).toEqual([37]);
    expect(results.map(({ rootNote }) => rootNote)).toEqual([36]);
  });

  it('finds the smallest steps of a converter silent as well', async () => {
    const hits = kit([36, 38]);
    const { rig, sampler, silent } = await start({
      sound: (frame, notes) => hits(frame, notes) + ((frame * 7) % 5 === 0 ? 0.00003 : 0),
    });
    await rig.finish(sampler.run(settings, 'input'));
    expect(silent.map(([note]) => note)).toEqual([36, 38]);
  });

  it('finds noise silent that is not the same from one moment to the next', async () => {
    let seed = 1;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647,
      hits = kit([36, 38]);
    // Close to the noise of a converter: many small steps, now and then a larger one.
    const { rig, sampler, silent } = await start({
      sound: (frame, notes) =>
        hits(frame, notes) +
        0.0004 * Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random()),
    });
    await rig.finish(sampler.run(settings, 'input'));
    expect(silent.map(([note]) => note)).toEqual([36, 38]);
  });

  it('keeps what cannot be told from an earlier sound as a take to retry', async () => {
    // The sound goes on whatever is played, so nobody knows whether the note made one.
    const { rig, sampler, results, silent } = await start({
      sound: (frame) => 0.2 * Math.sin(frame * 0.7),
    });
    await rig.finish(sampler.run({ ...settings, endNote: 36 }, 'input'));
    expect(silent).toEqual([]);
    expect(results).toMatchObject([{ rootNote: 36, selected: false }]);
  });

  it('still stops at a silent note when nobody expects one', async () => {
    const { rig, sampler, errors } = await start({ sound: kit([37]) }, false);
    expect(await rig.finish(sampler.run(settings, 'input'))).toMatchObject({
      status: 'failed',
      failure: { code: 'silent', note: 37 },
    });
    expect(errors).toHaveLength(1);
  });

  it('plays exactly the listed notes, and refuses an impossible one before any of them', async () => {
    const { rig, sampler, results } = await start({ sound: kit([]) });
    await rig.finish(sampler.run(settings, 'input', [36, 40, 41]));
    expect(results.map(({ rootNote }) => rootNote)).toEqual([36, 40, 41]);
    rig.midiLog.length = 0;
    await expect(sampler.run(settings, 'input', [127, 128])).rejects.toThrow(/0 to 127/);
    await expect(sampler.run(settings, 'input', [])).rejects.toThrow();
    await expect(
      sampler.run(
        settings,
        'input',
        Array.from({ length: 25 }, (_, index) => index),
      ),
    ).rejects.toThrow(/24 notes/);
    expect(rig.midiLog).toEqual([]);
  });
});
