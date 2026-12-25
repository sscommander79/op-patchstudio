import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CaptureCore } from '../../../audio/recording/captureCore';
import { AutoSampler, type AutoSampleResult } from '../../../audio/recording/autoSampler';
import { virtualInstrument, type PlayedNote } from './virtualInstrument';

const settings = {
  startNote: 60,
  endNote: 60,
  step: 1,
  velocity: 100,
  channel: 1,
  holdSeconds: 0.2,
  tailSeconds: 0.2,
  settleSeconds: 0,
  readinessTimeoutSeconds: 2,
};
/** Every note sounds only while it is held, except the ones listed as empty. */
const gated =
  (empty: number[] = []) =>
  (frame: number, notes: readonly PlayedNote[]) =>
    notes.some((item) => !empty.includes(item.note) && item.off === undefined)
      ? 0.4 * Math.sin(frame * 0.3)
      : 0;

describe('completed silence in the capture core', () => {
  const core = () =>
    new CaptureCore({ mode: 'manual', sampleRate: 8_000, channels: 1, maxSeconds: 1 });

  it('reports a stopped all-zero capture as completed silence, never as a take', () => {
    const capture = core();
    capture.startManual();
    capture.process([new Float32Array(10)], 5);
    expect(capture.stop()).toMatchObject({
      takes: [],
      silence: { startFrame: 5, endFrame: 15, frames: 10, reason: 'manual' },
    });
  });

  it('keeps completed silence apart from a capture that received no audio at all', () => {
    const capture = core();
    capture.startManual();
    expect(capture.stop().silence).toBeUndefined();
  });

  it('says when all-zero audio ran into the maximum length instead of being stopped', () => {
    const capture = core();
    capture.startManual();
    const result = capture.process([new Float32Array(8_000)], 0);
    expect(result.takes).toEqual([]);
    expect(result.silence).toMatchObject({ frames: 8_000, reason: 'length' });
    expect(capture.stop().silence).toBeUndefined();
  });

  it('does not report silence for audible audio', () => {
    const capture = core();
    capture.startManual();
    capture.process([Float32Array.from([0, 1e-9, 0])], 0);
    const result = capture.stop();
    expect(result.takes).toHaveLength(1);
    expect(result.silence).toBeUndefined();
  });
});

describe('completed silence through core, session and sampler', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('returns a structured silent outcome while the user sees what they saw before', async () => {
    const rig = await virtualInstrument({ sound: gated([60]) });
    const errors: string[] = [],
      results: AutoSampleResult[] = [];
    const sampler = new AutoSampler({
      ...rig,
      onTake: (value) => results.push(value),
      onError: (value) => errors.push(value),
    });
    const outcome = await rig.finish(sampler.run(settings, 'input'));
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { code: 'silent', note: 60 },
      notes: [{ kind: 'silent', note: 60, sampleRate: 8_000 }],
    });
    const silent = outcome.notes[0];
    expect(silent.kind === 'silent' && silent.frames).toBeGreaterThan(0.35 * 8_000);
    expect(errors).toEqual(['MIDI note 60 did not produce a complete recording.']);
    expect(results).toEqual([]);
    expect(rig.midiLog).toEqual(['on:60', 'off:60']);
  });

  it('keeps the takes before a silent note and never plays the notes after it', async () => {
    const rig = await virtualInstrument({ sound: gated([61]) });
    const results: AutoSampleResult[] = [];
    const sampler = new AutoSampler({ ...rig, onTake: (value) => results.push(value) });
    const outcome = await rig.finish(sampler.run({ ...settings, endNote: 62 }, 'input'));
    expect(outcome.notes.map(({ kind, note }) => [kind, note])).toEqual([
      ['take', 60],
      ['silent', 61],
    ]);
    expect(results.map((value) => value.rootNote)).toEqual([60]);
    expect(rig.midiLog).toEqual(['on:60', 'off:60', 'on:61', 'off:61']);
  });

  it('reports a finished run without holding on to its audio', async () => {
    const rig = await virtualInstrument({ sound: gated() });
    const sampler = new AutoSampler(rig);
    const outcome = await rig.finish(sampler.run(settings, 'input'));
    expect(outcome).toEqual({
      status: 'completed',
      notes: [{ kind: 'take', note: 60, takeId: rig.takes[0].id, selected: true, diagnostics: [] }],
    });
  });

  it('treats silence that ran into the length limit as a capture that never finished', async () => {
    const rig = await virtualInstrument({ sound: () => 0, capture: { maxSeconds: 1 } });
    const errors: string[] = [],
      results: AutoSampleResult[] = [];
    const sampler = new AutoSampler({
      ...rig,
      createCapture: (callbacks) => rig.createCapture(callbacks),
      onTake: (value) => results.push(value),
      onError: (value) => errors.push(value),
    });
    const outcome = await rig.finish(sampler.run({ ...settings, holdSeconds: 1.5 }, 'input'));
    expect(outcome).toEqual({
      status: 'failed',
      notes: [],
      failure: {
        code: 'incomplete',
        note: 60,
        message: 'MIDI note 60 did not produce a complete recording.',
      },
    });
    expect(errors).toEqual(['MIDI note 60 did not produce a complete recording.']);
    expect(results).toEqual([]);
    expect(rig.takes).toEqual([]);
    expect(rig.midiLog).toEqual(['on:60', 'off:60']);
  });

  it('does not call an interrupted capture silent, even when only zeros had arrived', async () => {
    const rig = await virtualInstrument({ sound: () => 0 });
    const errors: string[] = [];
    const sampler = new AutoSampler({ ...rig, onError: (value) => errors.push(value) });
    const running = sampler.run(settings, 'input');
    await rig.until(() => rig.midiLog.includes('on:60'));
    await sampler.cancel();
    expect(await running).toEqual({ status: 'stopped', notes: [] });
    expect(errors).toEqual([]);
    expect(rig.midiLog).toEqual(['on:60', 'off:60']);
  });
});

describe('opening the audio input', () => {
  const refused = () =>
    Object.assign(new Error('Permission denied by the user'), { name: 'NotAllowedError' });

  it.each(['grants', 'refuses'])(
    'reports a stop, not an input failure, when the user stops first and then %s permission',
    async (answer) => {
      let grant!: () => void, refuse!: (reason: Error) => void;
      const rig = await virtualInstrument({
        sound: () => 0,
        permission: () =>
          new Promise((resolve, reject) => {
            grant = resolve;
            refuse = reject;
          }),
      });
      const errors: string[] = [];
      const sampler = new AutoSampler({ ...rig, onError: (value) => errors.push(value) });
      const running = sampler.run(settings, 'input');
      await vi.waitFor(() => expect(grant).toBeTypeOf('function'));
      await sampler.cancel();
      if (answer === 'grants') grant();
      else refuse(refused());
      expect(await running).toEqual({ status: 'stopped', notes: [] });
      expect(errors).toEqual([]);
      expect(rig.midiLog).toEqual([]);
    },
  );

  it('gives one message, the specific one, when permission is refused', async () => {
    const rig = await virtualInstrument({
      sound: () => 0,
      permission: () => Promise.reject(refused()),
    });
    const errors: string[] = [];
    const sampler = new AutoSampler({ ...rig, onError: (value) => errors.push(value) });
    const outcome = await sampler.run(settings, 'input');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('NotAllowedError');
    expect(outcome).toEqual({
      status: 'failed',
      notes: [],
      failure: { code: 'input', note: 60, message: errors[0] },
    });
    expect(rig.midiLog).toEqual([]);
  });

  it('still says something when a capture refuses without giving a reason', async () => {
    const errors: string[] = [];
    const sampler = new AutoSampler({
      createCapture: () => ({
        enableInput: async () => false,
        start: vi.fn(),
        stop: async () => {},
        dispose: async () => {},
      }),
      midi: { isConnected: () => true, noteOn: vi.fn(), noteOff: vi.fn() },
      onError: (value) => errors.push(value),
    });
    expect(await sampler.run(settings, 'input')).toMatchObject({
      status: 'failed',
      failure: { code: 'input' },
    });
    expect(errors).toHaveLength(1);
  });
});

describe('failures reported through the capture callback', () => {
  it('cannot look like a stop or a success to the caller', async () => {
    const errors: string[] = [];
    const sampler = new AutoSampler({
      createCapture: (callbacks) => ({
        enableInput: async () => true,
        start: () => callbacks.onError('Capture processor failed.'),
        stop: async () => {},
        dispose: async () => {},
      }),
      midi: { isConnected: () => true, noteOn: vi.fn(), noteOff: vi.fn() },
      onError: (value) => errors.push(value),
    });
    expect(await sampler.run(settings, 'input')).toEqual({
      status: 'failed',
      notes: [],
      failure: { code: 'capture', note: 60, message: 'Capture processor failed.' },
    });
    expect(errors).toEqual(['Capture processor failed.']);
  });

  it('answers a second run with a busy failure', async () => {
    let allowInput!: (value: boolean) => void;
    const sampler = new AutoSampler({
      createCapture: () => ({
        enableInput: () => new Promise((resolve) => (allowInput = resolve)),
        start: vi.fn(),
        stop: async () => {},
        dispose: async () => {},
      }),
      midi: { isConnected: () => true, noteOn: vi.fn(), noteOff: vi.fn() },
    });
    const first = sampler.run(settings, 'input');
    expect(await sampler.run(settings, 'input')).toMatchObject({
      status: 'failed',
      failure: { code: 'busy' },
    });
    await sampler.cancel();
    allowInput(true);
    expect(await first).toMatchObject({ status: 'stopped' });
  });
});
