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

async function start(options: VirtualInstrumentOptions, listens = true) {
  const rig = await virtualInstrument(options),
    results: AutoSampleResult[] = [],
    silent: number[][] = [],
    errors: string[] = [];
  const sampler = new AutoSampler({
    ...rig,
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
