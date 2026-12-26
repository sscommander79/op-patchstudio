import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AutoSampler,
  type AutoCapture,
  type AutoCaptureCallbacks,
  type AutoCaptureRequest,
} from '../../../audio/recording/autoSampler';
import { CAPTURE_ENDED, type SessionTake } from '../../../audio/recording/captureSession';
import { recorderText } from '../../../audio/recording/soundRunMessages';
import {
  startMultiSoundRun,
  type MultiSoundRunOptions,
  type SoundRunProgress,
} from '../../../audio/recording/multiSoundRun';
import * as likeness from '../../../audio/recording/soundLikeness';
import type { OpenedInput } from '../../../audio/recording/openedInput';
import type { SoundPlan } from '../../../audio/recording/soundPlan';
import { RecordingLeaseRegistry } from '../../../audio/recording/recordingLease';
import { RouteLeaseRegistry } from '../../../midi/routeLease';
import { collectGarbage } from '../../fixtures/garbage';
import { midiNoteToString } from '../../../utils/audio';
import { sharedDifferences, wrongKey } from '../../../utils/heardNoteCorrection';
import type { SoundPresetRequest, SoundSaveOutcome } from '../../../utils/soundPreset';

const settings = {
  startNote: 48,
  endNote: 60,
  step: 12,
  velocity: 100,
  channel: 2,
  holdSeconds: 1,
  tailSeconds: 1,
  settleSeconds: 0.25,
  readinessTimeoutSeconds: 2,
};
const programs = (...list: number[]): SoundPlan => ({
  changeBy: 'program',
  loadingSeconds: 2,
  sounds: list.map((program) => ({ name: `Sound ${program}`, program })),
});
const byHand: SoundPlan = { changeBy: 'hand', sounds: [{ name: 'One' }, { name: 'Two' }] };

/** What a note of a program sounds like: a level, digital silence, or a take with other samples. */
type Sound = number | 'silence' | number[];
interface Rig {
  /** Everything that happened outside the run, in order. */
  log: string[];
  options: MultiSoundRunOptions;
  saves: SoundPresetRequest[];
  progress: SoundRunProgress[];
  /** Capture callbacks, the latest last. */
  callbacks: AutoCaptureCallbacks[];
  requests: Array<Parameters<MultiSoundRunOptions['createCapture']>[1]>;
  routes: RouteLeaseRegistry;
  recordings: RecordingLeaseRegistry;
  /** What the browser tells of the input that is opened as this one, counted from 1. */
  tells: (input: (opening: number) => OpenedInput) => void;
  /** Takes the MIDI output away. */
  unplug: () => void;
  /** How many want to know when it goes away. */
  watching: () => number;
  /** Runs `action` the first time that this line is logged. */
  at: (line: string, action: () => void) => void;
  /** Lets the run wait here until the returned function is called. */
  hold: (line: string) => () => void;
}
/**
 * An instrument that changes its sound with the program, with everything around the run faked.
 * `sound` tells what a program plays on a note.
 */
function rig(
  plan: SoundPlan = programs(1, 2, 3),
  sound: (program: number, note: number) => Sound = (program) => ((program % 9) + 1) / 10,
): Rig {
  const log: string[] = [],
    actions = new Map<string, () => void>(),
    holds = new Map<string, Promise<void>>(),
    callbacks: AutoCaptureCallbacks[] = [],
    requests: Rig['requests'] = [],
    saves: SoundPresetRequest[] = [],
    progress: SoundRunProgress[] = [],
    routes = new RouteLeaseRegistry(),
    recordings = new RecordingLeaseRegistry(),
    unplugged = new Set<() => void>();
  let program = 0,
    note = 0,
    captures = 0,
    tells: ((opening: number) => OpenedInput) | undefined,
    connected = true;
  const did = async (line: string) => {
    log.push(line);
    const action = actions.get(line);
    actions.delete(line);
    // As in a browser, nothing else runs inside a call. It runs right after it.
    if (action) queueMicrotask(action);
    await holds.get(line);
  };
  const createCapture: MultiSoundRunOptions['createCapture'] = (
    cb: AutoCaptureCallbacks,
    request: AutoCaptureRequest & { held: { count: number; bytes: number } },
  ): AutoCapture => {
    const id = (captures += 1);
    callbacks.push(cb);
    requests.push(request);
    return {
      enableInput: async (_device, admit) => {
        await did(`open ${id}`);
        return admit?.(8_000, tells?.(id)) !== false;
      },
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: async () => {
        const played = sound(program, note);
        if (played === 'silence')
          cb.onSilence?.({
            startFrame: 0,
            endFrame: 4,
            frames: 4,
            reason: 'manual',
            sampleRate: 8_000,
          });
        else {
          const samples = typeof played === 'number' ? Array<number>(4).fill(played) : played,
            // Not from an AudioContext, whose stand-in for tests keeps everything it made.
            audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 8_000 });
          audioBuffer.getChannelData(0).set(samples);
          const take: SessionTake = {
            id: `${program}:${note}`,
            audioBuffer,
            frames: 4,
            sampleRate: 8_000,
            channels: 1,
            actualPreRollFrames: 0,
            completionReason: 'manual',
          };
          cb.onTake(take);
        }
      },
      dispose: async () => did(`close ${id}`),
    };
  };
  const options: MultiSoundRunOptions = {
    plan,
    settings,
    audioDeviceId: 'audio',
    outputId: 'synth',
    midi: {
      isConnected: () => connected,
      onDisconnect: (listener) => {
        unplugged.add(listener);
        return () => unplugged.delete(listener);
      },
      send: (message) => {
        if (message[0] >> 4 === 0xc) program = message[1] + 1;
        if (message[0] >> 4 === 0x9) note = message[1];
        void did(message.join(' '));
      },
    },
    createCapture,
    midiNoteMapping: 'C3',
    routes,
    recordings,
    sleep: async (ms) => did(`wait ${ms}`),
    onProgress: (value) => progress.push(value),
    compare: async (_audio, heardNote) => ({ kind: 'same', heardNote, cents: 0 }),
    saveSound: async (request) => {
      saves.push(request);
      await did(`save ${request.name}`);
      return request.signal?.aborted
        ? { status: 'stopped' }
        : {
            status: 'saved',
            presetId: `id ${request.name}`,
            name: request.name,
            revision: 'first',
          };
    },
  };
  return {
    log,
    options,
    saves,
    progress,
    callbacks,
    requests,
    routes,
    recordings,
    tells: (input) => {
      tells = input;
    },
    unplug: () => {
      connected = false;
      unplugged.forEach((listener) => listener());
    },
    watching: () => unplugged.size,
    at: (line, action) => void actions.set(line, action),
    hold: (line) => {
      let release!: () => void;
      holds.set(
        line,
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return release;
    },
  };
}
const messages = ({ log }: Rig) => log.filter((line) => /^\d/.test(line));
const notes = (r: Rig, kind: 'on' | 'off') =>
  messages(r).filter((line) => line.startsWith(kind === 'on' ? '145 ' : '129 '));
const statuses = ({ sounds }: { sounds: Array<{ status: string }> }) =>
  sounds.map(({ status }) => status);

afterEach(() => vi.restoreAllMocks());

describe('recording several sounds', () => {
  it('changes the program, waits, plays the range, and saves before it goes on', async () => {
    const r = rig(programs(1, 128)),
      told = vi.fn(),
      outcome = await startMultiSoundRun({ ...r.options, onSound: told }).done;
    const range = (first: number) => [
      'wait 2000',
      `close ${first}`,
      ...[48, 60].flatMap((note, index) => [
        `open ${first + 1 + index}`,
        `145 ${note} 100`,
        'wait 1000',
        `129 ${note} 0`,
        'wait 1000',
        `close ${first + 1 + index}`,
        ...(index ? [] : ['wait 250']),
      ]),
    ];
    expect(r.log).toEqual([
      'open 1',
      '193 0',
      ...range(1),
      'save Sound 1',
      'open 4',
      '193 127',
      ...range(4),
      'save Sound 128',
    ]);
    expect(outcome).toEqual({
      status: 'completed',
      sounds: [1, 128].map((program) => ({
        status: 'saved',
        name: `Sound ${program}`,
        savedName: `Sound ${program}`,
        presetId: `id Sound ${program}`,
        notes: [48, 60].map((note) => ({
          note,
          takeId: `${program}:${note}`,
          diagnostics: [],
          messages: [],
        })),
        omitted: [],
        correctable: {
          presetId: `id Sound ${program}`,
          name: `Sound ${program}`,
          revision: 'first',
          midiNoteMapping: 'C3',
          takes: [48, 60].map((note) => ({
            id: `${program}:${note}`,
            name: midiNoteToString(note, 'C3'),
            nameGiven: 'app',
            rootNote: note,
            sentNote: note,
            run: program === 1 ? 0 : 1,
            comparison: { kind: 'same', heardNote: note, cents: 0 },
          })),
        },
      })),
    });
    // At once when it is saved, and again with what the notes sound like.
    expect(told.mock.calls.map(([index]) => index)).toEqual([0, 0, 1, 1]);
    expect([told.mock.calls[1][1], told.mock.calls[3][1]]).toEqual(outcome.sounds);
    expect(told.mock.calls[0][1].correctable.takes[0]).not.toHaveProperty('comparison');
  });

  it('saves the audio of the intended sound on the notes that were sent', async () => {
    const r = rig(programs(3, 1), (program, note) => program / 10 + note / 1000),
      levels: unknown[] = [];
    const { saveSound } = r.options;
    r.options.saveSound = (request) => {
      levels.push([
        request.name,
        ...request.takes.map(({ rootNote, audioBuffer }) => [
          rootNote,
          Number(audioBuffer.getChannelData(0)[0].toFixed(3)),
        ]),
      ]);
      return saveSound!(request);
    };
    await startMultiSoundRun(r.options).done;
    expect(levels).toEqual([
      ['Sound 3', [48, 0.348], [60, 0.36]],
      ['Sound 1', [48, 0.148], [60, 0.16]],
    ]);
    expect(r.saves.map(({ otherNames, midiNoteMapping }) => [otherNames, midiNoteMapping])).toEqual(
      [
        [['Sound 1'], 'C3'],
        [['Sound 3'], 'C3'],
      ],
    );
  });

  it('sends bank and program on the channel of the notes, and keeps to the loading time', async () => {
    const r = rig({
      changeBy: 'program',
      loadingSeconds: 7.5,
      sounds: [
        { name: 'A', program: 5, bankMsb: 1, bankLsb: 2 },
        { name: 'B', program: 5, bankMsb: 1, bankLsb: 3 },
      ],
    });
    r.options.settings = { ...settings, channel: 16 };
    await startMultiSoundRun(r.options).done;
    expect(r.log.slice(0, 6)).toEqual([
      'open 1',
      '191 0 1',
      '191 32 2',
      '207 4',
      'wait 7500',
      'close 1',
    ]);
    expect(messages(r).filter((line) => line.startsWith('191 32'))).toEqual([
      '191 32 2',
      '191 32 3',
    ]);
  });

  /** What is remarked on each sound when its notes last. `ringing`: over an earlier sound. */
  const remarks = async (
    plan: SoundPlan,
    level: (program: number, note: number) => number,
    ringing = false,
  ) => {
    const r = rig(plan),
      { createCapture, midi } = r.options;
    let program = 0,
      note = 0;
    r.options.midi = {
      ...midi,
      send: (message) => {
        if (message[0] >> 4 === 0xc) program = message[1] + 1;
        if (message[0] >> 4 === 0x9) note = message[1];
        midi.send(message);
      },
    };
    r.options.createCapture = (callbacks, request) =>
      createCapture(
        {
          ...callbacks,
          onTake: (take) => {
            const frames = 12_000,
              framesBeforeNote = ringing ? 400 : 0,
              audioBuffer = new AudioBuffer({
                numberOfChannels: 1,
                length: frames,
                sampleRate: 8_000,
              });
            audioBuffer
              .getChannelData(0)
              .set(
                Array.from(
                  { length: frames },
                  (_, frame) =>
                    level(program, note) *
                    (frame < framesBeforeNote ? 0.05 : 1) *
                    Math.sin((frame * note) / 100),
                ),
              );
            callbacks.onTake({ ...take, audioBuffer, frames, framesBeforeNote });
          },
        },
        request,
      );
    const { sounds } = await startMultiSoundRun(r.options).done;
    return sounds.map((sound) => (sound.status === 'saved' ? sound.remark : sound.status));
  };

  it('says so when the instrument went on with the sound before', async () => {
    // Program 2 is loaded too late for its first note, and program 4 is ignored.
    expect(
      await remarks(programs(1, 2, 3, 4), (program, note) =>
        program === 1 || (program === 2 && note === 48) ? 0.5 : 0.3,
      ),
    ).toEqual([
      undefined,
      expect.stringMatching(/^The first note of “Sound 2” sounds like “Sound 1”.*sounds after it/),
      // Only its last note is alike, which says nothing about loading.
      undefined,
      expect.stringMatching(/^“Sound 4” sounds the same as “Sound 3”.*channel 2/),
    ]);
  });

  it('names no sounds after the last one', async () => {
    const late = (program: number, note: number) => (program === 1 || note === 48 ? 0.5 : 0.3),
      [, remark] = await remarks(programs(1, 2), late);
    expect(remark).toMatch(/^The first note of “Sound 2” sounds like “Sound 1”/);
    expect(remark).not.toMatch(/after it/);
  });

  it('blames nothing on the instrument when an earlier sound was still ringing', async () => {
    expect(await remarks(programs(1, 2), () => 0.5)).toEqual([undefined, expect.any(String)]);
    expect(await remarks(programs(1, 2), () => 0.5, true)).toEqual([undefined, undefined]);
  });

  it('keeps to the plan and settings that it started with, whatever becomes of them', async () => {
    const usual = rig(programs(1, 2)),
      r = rig(programs(1, 2)),
      plan = r.options.plan as Extract<SoundPlan, { changeBy: 'program' }>,
      own = { ...settings };
    r.options.settings = own;
    const expected = await startMultiSoundRun(usual.options).done,
      change = () => {
        Object.assign(own, { channel: 9, startNote: 0, step: 1, holdSeconds: 0, velocity: 1 });
        Object.assign(plan, { changeBy: 'hand', loadingSeconds: 0 });
        Object.assign(plan.sounds[1], { name: 'Other', program: 77 });
        (plan.sounds as unknown[]).push({ name: 'Third', program: 3 });
      };
    // While a note sounds, so that its note-off could go to another channel.
    r.at('145 48 100', change);
    expect(await startMultiSoundRun(r.options).done).toEqual(expected);
    expect(r.log).toEqual(usual.log);
    // And before anything was done, but after the checks.
    const early = rig(programs(1, 2)),
      run = startMultiSoundRun(early.options);
    (early.options.plan.sounds as unknown[]).length = 0;
    expect(await run.done).toEqual(expected);
  });

  it('gives each sound its clean name, and keeps the others free for theirs', async () => {
    const r = rig({
        changeBy: 'hand',
        sounds: [{ name: ' Warm\u00a0Pad ' }, { name: `Warm${' '.repeat(80)}Lead` }],
      }),
      run = startMultiSoundRun(r.options);
    await vi.waitFor(() => expect(r.progress.at(-1)?.step).toBe('change-by-hand'));
    run.soundChanged();
    const { sounds } = await run.done;
    expect(sounds.map(({ name }) => name)).toEqual(['Warm Pad', 'Warm Lead']);
    expect(r.saves.map(({ name, otherNames }) => [name, otherNames])).toEqual([
      ['Warm Pad', ['Warm Lead']],
      ['Warm Lead', ['Warm Pad']],
    ]);
  });

  it.each([
    ['program', programs(1, 2)],
    ['hand', byHand],
  ])('has the output and recording for itself until everything is over: %s', async (_, plan) => {
    const r = rig(plan),
      seen = new Set<string>(),
      { midi, saveSound, sleep, createCapture, compare } = r.options,
      look = (where: string) => {
        seen.add(where);
        expect([r.routes.current('synth'), r.recordings.current()], where).toEqual([
          'autosampling',
          'several-sounds',
        ]);
      };
    r.options = {
      ...r.options,
      midi: { ...midi, send: (message) => (look('send'), midi.send(message)) },
      saveSound: (request) => (look('save'), saveSound!(request)),
      compare: (...args) => (look('check'), compare!(...args)),
      sleep: (ms) => (look('sleep'), sleep!(ms)),
      createCapture: (...args) => {
        look('open');
        const capture = createCapture(...args),
          { dispose } = capture;
        capture.dispose = async () => {
          await dispose();
          look('closed');
        };
        return capture;
      },
      onSound: () => look('told'),
      onProgress: ({ step }) => {
        look(step);
        if (step === 'change-by-hand')
          setTimeout(() => {
            look('by hand');
            run.soundChanged();
          });
      },
    };
    const run = startMultiSoundRun(r.options);
    look('started');
    expect((await run.done).status).toBe('completed');
    expect(seen).toContain(plan.changeBy === 'program' ? 'loading' : 'by hand');
    expect([r.routes.current('synth'), r.recordings.current()]).toEqual([undefined, undefined]);
  });

  it('goes on after a sound whose notes are all silent, and lists what it left out', async () => {
    const clipped = [1, 1, -1, -1],
      r = rig(programs(1, 2, 3, 4), (program, note) => {
        if (program === 1) return 'silence';
        if (program === 2) return note === 48 ? clipped : 0.4;
        return program === 3 ? 0.00001 : 0.3;
      }),
      outcome = await startMultiSoundRun(r.options).done;
    expect(outcome.status).toBe('completed');
    const silent = (note: number) => ({
      note,
      diagnostics: ['silent'],
      messages: ['No sound was heard.'],
    });
    expect(outcome.sounds).toEqual([
      { status: 'skipped', name: 'Sound 1', omitted: [silent(48), silent(60)] },
      expect.objectContaining({
        status: 'saved',
        notes: [expect.objectContaining({ note: 60 })],
        omitted: [{ note: 48, diagnostics: ['clipped'], messages: ['Capture appears clipped.'] }],
      }),
      { status: 'skipped', name: 'Sound 3', omitted: [silent(48), silent(60)] },
      expect.objectContaining({ status: 'saved', omitted: [] }),
    ]);
    expect(r.saves.map(({ name, takes }) => [name, takes.map(({ rootNote }) => rootNote)])).toEqual(
      [
        ['Sound 2', [60]],
        ['Sound 4', [48, 60]],
      ],
    );
  });

  it('keeps takes that are only worth a remark, and tells the remark', async () => {
    const r = rig(programs(1, 2)),
      { createCapture } = r.options;
    r.options.createCapture = (cb, request) =>
      createCapture(
        { ...cb, onTake: (take) => cb.onTake({ ...take, greatestClockGapSeconds: 1 }) },
        request,
      );
    const outcome = await startMultiSoundRun(r.options).done;
    expect(outcome.sounds[0]).toMatchObject({
      status: 'saved',
      notes: [48, 60].map((note) => ({
        note,
        diagnostics: ['input-paused'],
        messages: [expect.stringMatching(/paused for a moment/)],
      })),
      omitted: [],
    });
  });

  it('tells where it is', async () => {
    const r = rig(programs(1, 2));
    await startMultiSoundRun(r.options).done;
    expect(r.progress.filter(({ sound }) => sound === 1)).toEqual([
      { step: 'opening-input', sound: 1 },
      { step: 'loading', sound: 1 },
      { step: 'recording', sound: 1, playedNotes: 0, totalNotes: 2 },
      { step: 'recording', sound: 1, playedNotes: 1, totalNotes: 2 },
      { step: 'recording', sound: 1, playedNotes: 2, totalNotes: 2 },
      { step: 'saving', sound: 1 },
      { step: 'checking-notes', sound: 1 },
    ]);
  });
});

describe('what the notes of a saved sound are', () => {
  const lower = (heardNote: number) =>
    ({ kind: 'different', heardNote, semitones: -12, cents: 0 }) as const;

  it('is told so that all of a sound can be corrected at once, sound by sound', async () => {
    const r = rig(programs(1, 2));
    r.options.compare = async (_audio, note) => {
      r.log.push(`listen ${note}`);
      if (r.saves.length > 1) throw new Error('Nothing to be heard.');
      return lower(note - 12);
    };
    const { status, sounds } = await startMultiSoundRun(r.options).done,
      saved = sounds.map((sound) => (sound.status === 'saved' ? sound.correctable : undefined)!);
    expect(status).toBe('completed');
    expect(sharedDifferences(saved[0].takes)).toEqual([
      expect.objectContaining({ run: 0, semitones: -12, moving: ['1:48', '1:60'] }),
    ]);
    // It is saved already, so listening can fail without any harm.
    expect(saved[1].takes.map(({ comparison }) => comparison)).toEqual([
      { kind: 'unclear' },
      { kind: 'unclear' },
    ]);
    // The next sound waits, because the audio of this one is still held.
    const at = r.log.indexOf('save Sound 1');
    expect(r.log.slice(at, at + 4)).toEqual(['save Sound 1', 'listen 48', 'listen 60', 'open 4']);
  });

  it('is not known when an earlier sound was still ringing, which may be what is heard', async () => {
    // The last note of the sound before still rings when the first note of each sound starts.
    const ringing = (r: Rig, which: string[]) => {
      const { createCapture } = r.options;
      r.options.createCapture = (cb, request) =>
        createCapture(
          {
            ...cb,
            onTake: (take) =>
              cb.onTake(which.includes(take.id) ? { ...take, framesBeforeNote: 1 } : take),
          },
          request,
        );
    };
    const r = rig(programs(1, 2), () => [0.02, 0.5, 0.5, 0.5]),
      listened: string[] = [],
      told = vi.fn();
    ringing(r, ['1:48', '2:48', '2:60']);
    r.options.settings = { ...settings, endNote: 72 };
    r.options.onSound = told;
    r.options.compare = async (_audio, note) => {
      listened.push(`${r.saves.length}:${note}`);
      return lower(note - 12);
    };
    const { sounds } = await startMultiSoundRun(r.options).done,
      [first, second] = sounds.map(
        (sound) => (sound.status === 'saved' ? sound.correctable.takes : undefined)!,
      );
    expect(sounds[0]).toMatchObject({ notes: [{ diagnostics: ['previous-sound'] }, {}, {}] });
    expect(first.map(({ comparison }) => comparison)).toEqual([
      { kind: 'unclear' },
      lower(48),
      lower(60),
    ]);
    // Neither is a correction offered for the take itself, nor does it count for the common one.
    expect(wrongKey(first[0])).toBeUndefined();
    expect(sharedDifferences(first)).toMatchObject([{ semitones: -12, sure: 2, unanswered: 1 }]);
    // One sure answer is not enough for a common correction, whatever the doubtful ones sound like.
    expect(sharedDifferences(second)).toEqual([]);
    expect(second.filter(wrongKey).map(({ id }) => id)).toEqual(['2:72']);
    // It is certain from the start, so there is no time in which something else is offered.
    expect(told.mock.calls[0][1].correctable.takes[0].comparison).toEqual({ kind: 'unclear' });
    expect(listened).toEqual(['1:60', '1:72', '2:72']);
  });

  it('stays open for what a stop left no time for, and the sound is saved all the same', async () => {
    const r = rig(programs(1, 2)),
      run = startMultiSoundRun({
        ...r.options,
        compare: async (_audio, note, { signal } = {}) => {
          if (note === 60) {
            void run.stop();
            signal!.throwIfAborted();
          }
          return lower(note - 12);
        },
      }),
      { status, sounds } = await run.done;
    expect(status).toBe('stopped');
    expect(statuses({ sounds })).toEqual(['saved', 'not-started']);
    const [saved] = sounds;
    if (saved.status !== 'saved') throw new Error('Not saved');
    expect(saved.correctable.takes.map(({ comparison }) => comparison)).toEqual([
      lower(36),
      undefined,
    ]);
    // Nothing is offered for a sound that is only half known.
    expect(sharedDifferences(saved.correctable.takes)).toEqual([]);
    expect(messages(r).filter((line) => line.startsWith('193'))).toEqual(['193 0']);
  });
});

describe('changing the sound by hand', () => {
  it('waits between sounds, with the input and the output still taken, and sends no program', async () => {
    const r = rig(byHand),
      run = startMultiSoundRun(r.options);
    // Too early: there is nothing to continue yet.
    run.soundChanged();
    await vi.waitFor(() => expect(r.progress.at(-1)).toEqual({ step: 'change-by-hand', sound: 1 }));
    const before = r.log.length;
    expect(r.log.slice(-3)).toEqual(['close 3', 'save One', 'open 4']);
    expect(r.routes.current('synth')).toBe('autosampling');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(r.log).toHaveLength(before);
    run.soundChanged();
    run.soundChanged();
    expect((await run.done).status).toBe('completed');
    expect(r.saves.map(({ name }) => name)).toEqual(['One', 'Two']);
    expect(messages(r).every((line) => /^(145|129) /.test(line))).toBe(true);
  });

  it('notices while it waits that the input went away', async () => {
    const r = rig(byHand),
      run = startMultiSoundRun(r.options);
    await vi.waitFor(() => expect(r.progress.at(-1)?.step).toBe('change-by-hand'));
    const sent = messages(r).length;
    r.callbacks.at(-1)!.onError('The selected input disconnected.');
    run.soundChanged();
    expect(await run.done).toMatchObject({
      status: 'failed',
      failure: { code: 'capture', sound: 1, message: 'The selected input disconnected.' },
      sounds: [{ status: 'saved' }, { status: 'unfinished', playedNotes: 0, totalNotes: 2 }],
    });
    expect(messages(r)).toHaveLength(sent);
    expect(r.routes.current('synth')).toBeUndefined();
  });
});

describe('what is refused', () => {
  const refusals: Record<string, (r: Rig) => void> = {
    name: (r) => (r.options.plan = { changeBy: 'hand', sounds: [{ name: 'A' }, { name: ' a' }] }),
    program: (r) => (r.options.plan = programs(1, 129)),
    range: (r) => (r.options.settings = { ...settings, startNote: 127 }),
    // Known before the input is open: the tray is full.
    space: (r) => (r.options.inMemory = () => ({ retained: { count: 32, bytes: 0 } })),
    output: (r) => (r.options.midi.isConnected = () => false),
  };
  it.each(Object.keys(refusals))('is refused without touching anything: %s', async (field) => {
    const r = rig();
    refusals[field](r);
    const outcome = await startMultiSoundRun(r.options).done;
    expect(outcome).toMatchObject({ status: 'refused', problems: [{ field }] });
    expect(new Set(statuses(outcome))).toEqual(new Set(['not-started']));
    expect(r.log).toEqual([]);
    expect(r.routes.current('synth')).toBeUndefined();
  });

  it('is refused when something else has the output, which keeps it', async () => {
    const r = rig();
    r.routes.acquire('synth', 'stem-capture');
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'refused',
      problems: [{ field: 'output' }],
    });
    expect(r.log).toEqual([]);
    expect(r.routes.current('synth')).toBe('stem-capture');
  });

  it.each([
    ['several-sounds', /several sounds .*already/i],
    ['recorder', /recorder .*input/i],
  ] as const)('is refused while something else records: %s', async (owner, message) => {
    const r = rig();
    r.recordings.acquire(owner);
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'refused',
      problems: [{ field: 'input', message: expect.stringMatching(message) }],
    });
    expect(r.log).toEqual([]);
    expect(r.recordings.current()).toBe(owner);
    // The output is free for something else.
    expect(r.routes.current('synth')).toBeUndefined();
  });

  it('is refused next to a run with another output, also between its sounds', async () => {
    const first = rig(byHand),
      second = rig(),
      run = startMultiSoundRun(first.options),
      other = () =>
        startMultiSoundRun({
          ...second.options,
          outputId: 'another synth',
          recordings: first.recordings,
        }).done;
    expect(await other()).toMatchObject({ status: 'refused', problems: [{ field: 'input' }] });
    await vi.waitFor(() => expect(first.progress.at(-1)?.step).toBe('change-by-hand'));
    expect(await other()).toMatchObject({ status: 'refused', problems: [{ field: 'input' }] });
    expect(second.log).toEqual([]);
    run.soundChanged();
    expect((await run.done).status).toBe('completed');
    expect((await other()).status).toBe('completed');
  });

  it('frees recording again when the output is refused', async () => {
    const r = rig();
    r.routes.acquire('synth', 'devices');
    await startMultiSoundRun(r.options).done;
    expect(r.recordings.current()).toBeUndefined();
  });

  it('is refused at the real input rate before the first message', async () => {
    const r = rig(),
      { createCapture } = r.options;
    r.options.settings = { ...settings, startNote: 40, endNote: 63, step: 1, tailSeconds: 6 };
    r.options.createCapture = (...args) => {
      const capture = createCapture(...args),
        { enableInput } = capture;
      capture.enableInput = async (device, admit) => {
        await enableInput(device);
        return admit!(96_000);
      };
      return capture;
    };
    expect(await startMultiSoundRun(r.options).done).toEqual({
      status: 'refused',
      problems: [{ field: 'space', message: expect.stringMatching(/96 kHz/) }],
      sounds: [1, 2, 3].map((program) => ({ status: 'not-started', name: `Sound ${program}` })),
    });
    expect(r.log).toEqual(['open 1', 'close 1']);
  });

  it('sends nothing when the input cannot be opened', async () => {
    const r = rig(),
      { createCapture } = r.options;
    r.options.createCapture = (cb, request) => ({
      ...createCapture(cb, request),
      enableInput: async () => {
        cb.onError('Microphone permission was denied.');
        return false;
      },
    });
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'failed',
      failure: { code: 'input', sound: 0, message: 'Microphone permission was denied.' },
    });
    expect(messages(r)).toEqual([]);
  });
});

describe('that the instrument may be on another sound', () => {
  /** What the run says and what it sends, in one order. */
  function told(r: Rig) {
    r.options.onSoundChange = () => r.log.push('changes');
    return () => r.log.filter((line) => line === 'changes' || line.startsWith('193 '));
  }

  it('is told before each program is sent, also when it is refused', async () => {
    const r = rig(programs(1, 2)),
      seen = told(r);
    await startMultiSoundRun(r.options).done;
    expect(seen()).toEqual(['changes', '193 0', 'changes', '193 1']);
    const refused = rig(programs(1, 2)),
      then = told(refused);
    refused.options.midi.send = () => {
      throw new Error('busy');
    };
    expect((await startMultiSoundRun(refused.options).done).status).toBe('failed');
    expect(then()).toEqual(['changes']);
  });

  it('is told when the user is asked to change it, not for the sound that was there', async () => {
    const r = rig(byHand),
      seen = told(r),
      run = startMultiSoundRun(r.options);
    await vi.waitFor(() => expect(r.progress.at(-1)?.step).toBe('change-by-hand'));
    expect(seen()).toEqual(['changes']);
    expect(r.log.slice(-3)).toEqual(['save One', 'open 4', 'changes']);
    await run.stop();
  });

  it('is not told when nothing was sent', async () => {
    const r = rig(),
      seen = told(r);
    r.at('open 1', () => void run.stop());
    const run = startMultiSoundRun(r.options);
    await run.done;
    expect(messages(r)).toEqual([]);
    expect(seen()).toEqual([]);
  });
});

describe('when the start itself fails', () => {
  const broken = () => {
    throw new Error('Broken.');
  };
  const free = (r: Rig) => {
    expect(r.routes.current('synth')).toBeUndefined();
    expect(r.recordings.current()).toBeUndefined();
    expect(r.watching()).toBe(0);
  };

  it.each<[string, (r: Rig) => void]>([
    ['what is in memory', (r) => (r.options.inMemory = broken)],
    ['whether the output is there', (r) => (r.options.midi.isConnected = broken)],
    ['the reservation of recording', (r) => (r.recordings.acquire = broken)],
    ['the reservation of the output', (r) => (r.routes.acquire = broken)],
    ['the watch on the output', (r) => (r.options.midi.onDisconnect = broken)],
    [
      'listening to the page',
      () => vi.spyOn(window, 'addEventListener').mockImplementationOnce(broken),
    ],
  ])('gives everything back and says so: %s', async (_, arrange) => {
    const r = rig(),
      listened = vi.spyOn(document, 'addEventListener'),
      left = vi.spyOn(document, 'removeEventListener');
    arrange(r);
    expect(await startMultiSoundRun(r.options).done).toEqual({
      status: 'failed',
      failure: { code: 'unexpected', sound: 0, message: 'Broken.' },
      sounds: [1, 2, 3].map((program) => ({ status: 'not-started', name: `Sound ${program}` })),
    });
    expect(r.log).toEqual([]);
    free(r);
    expect(left.mock.calls).toEqual(listened.mock.calls);
  });

  it('is not disturbed by who listens to the reservations', async () => {
    const r = rig(programs(1, 2));
    r.recordings.subscribe(broken);
    r.routes.subscribe(broken);
    expect((await startMultiSoundRun(r.options).done).status).toBe('completed');
    free(r);
    // Nor when the run is refused.
    r.options.plan = programs(1);
    expect((await startMultiSoundRun(r.options).done).status).toBe('refused');
    free(r);
  });

  it('gives back the rest when one thing cannot be given back', async () => {
    const names = ['watch', 'recording', 'output'] as const;
    for (const name of names) {
      const r = rig(programs(1, 2)),
        { midi, routes, recordings } = r.options,
        given: string[] = [];
      const giveBack = (own: (typeof names)[number], release: () => void) => () => {
        given.push(own);
        release();
        if (own === name) broken();
      };
      r.options.midi = {
        ...midi,
        onDisconnect: (listener) => giveBack('watch', midi.onDisconnect(listener)),
      };
      const acquireRecording = recordings!.acquire.bind(recordings),
        acquireOutput = routes!.acquire.bind(routes);
      recordings!.acquire = (owner) => {
        const lease = acquireRecording(owner)!;
        return { ...lease, release: giveBack('recording', lease.release) };
      };
      routes!.acquire = (...args) => {
        const lease = acquireOutput(...args)!;
        return { ...lease, release: giveBack('output', lease.release) };
      };
      expect(await startMultiSoundRun(r.options).done, name).toMatchObject({
        status: 'failed',
        failure: { code: 'unexpected', sound: 1, message: 'Broken.' },
        sounds: [{ status: 'saved' }, { status: 'saved' }],
      });
      expect(new Set(given), name).toEqual(new Set(names));
      free(r);
    }
  });
});

describe('ending a run early', () => {
  /** Places in the second of three sounds, and how many notes of it were played by then. */
  const places: Record<string, string> = {
    'while the input opens': 'open 4',
    'right after the program change': '193 1',
    'after a note-on': '145 60 100',
    'while a note settles': 'close 5',
    'while the sound is saved': 'save Sound 2',
  };
  const begin = (
    r: Rig,
    line: string,
    action: (run: ReturnType<typeof startMultiSoundRun>) => void,
  ) => {
    let hits = 0;
    const run = startMultiSoundRun(r.options);
    const arm = () =>
      r.at(line, () => {
        // Notes are the same for every sound. The second sound is meant.
        if (line.startsWith('145') && ++hits < 2) queueMicrotask(arm);
        else action(run);
      });
    arm();
    return run;
  };

  it.each(Object.entries(places))(
    'keeps finished presets and sends nothing more %s',
    async (_, line) => {
      const r = rig();
      let sent = -1;
      const run = begin(r, line, (own) => {
        void own.stop();
        sent = messages(r).length;
      });
      const outcome = await run.done;
      expect(outcome).toMatchObject({ status: 'stopped', reason: 'user' });
      expect(outcome).not.toHaveProperty('failure');
      expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
      // The note-off of a sounding note is sent during `stop`, not later.
      expect(messages(r)).toHaveLength(sent);
      expect(notes(r, 'off')).toHaveLength(notes(r, 'on').length);
      expect(r.routes.current('synth')).toBeUndefined();
      expect(r.recordings.current()).toBeUndefined();
      // Every input that was opened is closed again.
      expect(r.log.filter((line) => line.startsWith('close'))).toHaveLength(
        r.log.filter((line) => line.startsWith('open')).length,
      );
      // What comes late changes nothing.
      const { log, progress } = r,
        counts = [log.length, progress.length];
      for (const callback of r.callbacks) callback.onError('late');
      run.soundChanged();
      expect(await run.stop('left')).toBe(outcome);
      await new Promise((resolve) => setTimeout(resolve));
      expect([log.length, progress.length]).toEqual(counts);
    },
  );

  describe('from inside a callback of the run', () => {
    /** Also listens before each note, slowly enough for the run to tell that it waits. */
    const listening = (r: Rig) => {
      const { createCapture } = r.options;
      r.options.createCapture = (cb, request) => {
        const capture = createCapture(cb, request),
          { start } = capture;
        capture.start = () => {
          r.log.push('start');
          start();
        };
        capture.awaitQuiet = async () => {
          cb.onStatus({ state: 'armed', peaks: [0] });
          await new Promise((resolve) => setTimeout(resolve, 5_000));
          return { settled: true, level: 0, noise: 0 };
        };
        capture.finishWhenFaded = () => undefined;
        return capture;
      };
    };
    /** Runs to the end, or until callback number `at` stops it. Tells every callback. */
    const stopAt = async (plan: SoundPlan, at: number) => {
      const r = rig(plan),
        calls: string[] = [];
      listening(r);
      let logged = Infinity;
      const called = (name: string) => {
        if (calls.push(name) === at) {
          void run.stop();
          logged = r.log.length;
        }
        if (name === 'change-by-hand') queueMicrotask(() => run.soundChanged());
      };
      r.options.onProgress = ({ step }) => called(step);
      r.options.onSound = (_, { status }) => called(status);
      r.options.onSoundChange = () => called('sound-change');
      const run = startMultiSoundRun(r.options);
      await vi.runAllTimersAsync();
      return { calls, outcome: await run.done, after: r.log.slice(logged), r };
    };

    it.each([
      ['program', programs(1, 2)],
      ['hand', byHand],
    ])('opens, starts and sends nothing more, whichever it is: %s', async (_, plan) => {
      vi.useFakeTimers();
      try {
        const { calls, outcome } = await stopAt(plan, 0);
        expect(outcome.status).toBe('completed');
        expect(new Set(calls)).toEqual(
          new Set([
            'opening-input',
            'recording',
            'waiting-for-quiet',
            'saving',
            'saved',
            'checking-notes',
            'sound-change',
            plan.changeBy === 'program' ? 'loading' : 'change-by-hand',
          ]),
        );
        for (let at = 1; at <= calls.length; at += 1) {
          const { outcome: ended, after, r } = await stopAt(plan, at),
            where = `${calls[at - 1]}, callback ${at}`;
          expect(ended, where).toMatchObject({ status: 'stopped', reason: 'user' });
          expect(ended, where).not.toHaveProperty('failure');
          // Everything that is still open is closed, and that is all. A pause that was begun is
          // not waited for, and nothing comes after it.
          expect(
            after.filter((line) => !/^(close|wait)/.test(line)),
            where,
          ).toEqual([]);
          expect(r.routes.current('synth'), where).toBeUndefined();
        }
      } finally {
        vi.useRealTimers();
      }
    });

    it.each(['createCapture', 'inMemory', 'isConnected'] as const)(
      'lets nothing pass after a stop during %s',
      async (place) => {
        for (let at = 1; at <= 6; at += 1) {
          const r = rig(programs(1, 2)),
            owner = (place === 'isConnected' ? r.options.midi : r.options) as unknown as Record<
              string,
              (...args: unknown[]) => unknown
            >,
            usual = owner[place] ?? (() => ({}));
          let calls = 0,
            logged = Infinity;
          owner[place] = (...args) => {
            // The first of these come before the caller has the run.
            if (run && (calls += 1) === at) {
              void run.stop();
              logged = r.log.length;
            }
            return usual(...args);
          };
          let run: ReturnType<typeof startMultiSoundRun> | undefined = undefined;
          run = startMultiSoundRun(r.options);
          const { status } = await run.done;
          expect(calls).toBeGreaterThanOrEqual(at);
          expect(status).toBe('stopped');
          expect(r.log.slice(logged).filter((line) => !/^(close|wait)/.test(line))).toEqual([]);
        }
      },
    );
  });

  it('ends a wait for the loading time or for the user at once', async () => {
    for (const plan of [programs(1, 2), byHand]) {
      const r = rig(plan);
      if (plan.changeBy === 'program') r.hold('wait 2000');
      const run = startMultiSoundRun(r.options);
      await vi.waitFor(() =>
        expect(['loading', 'change-by-hand']).toContain(r.progress.at(-1)?.step),
      );
      expect(await run.stop()).toMatchObject({ status: 'stopped' });
      expect(r.routes.current('synth')).toBeUndefined();
    }
  });

  it('does not wait for the browser to ask about the microphone', async () => {
    const r = rig();
    r.hold('open 1');
    const run = startMultiSoundRun(r.options);
    await vi.waitFor(() => expect(r.log).toEqual(['open 1']));
    expect(await run.stop()).toMatchObject({ status: 'stopped' });
    expect(r.log).toEqual(['open 1', 'close 1']);
  });

  it.each(['stop', 'unplug'])(
    'is over when opening the input itself causes it: %s',
    async (how) => {
      const r = rig(),
        { createCapture } = r.options;
      r.options.createCapture = (...args) => ({
        ...createCapture(...args),
        // Ends the run before it returns, and is never answered.
        enableInput: () => {
          if (how === 'stop') void run.stop();
          else r.unplug();
          return new Promise(() => undefined);
        },
      });
      const run = startMultiSoundRun(r.options),
        ended = await Promise.race([
          run.done,
          new Promise<undefined>((resolve) => setTimeout(resolve, 200)),
        ]);
      expect(ended).toMatchObject(
        how === 'stop'
          ? { status: 'stopped', reason: 'user' }
          : { status: 'failed', failure: { code: 'midi-output' } },
      );
      expect(r.log).toEqual(['close 1']);
      expect(r.recordings.current()).toBeUndefined();
    },
  );

  it('releases the output only after the input was really closed', async () => {
    const r = rig(),
      close = r.hold('close 2');
    const run = begin(r, '145 48 100', () => undefined);
    r.at('145 48 100', () => void run.stop());
    await vi.waitFor(() => expect(r.log).toContain('close 2'));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(r.routes.current('synth')).toBe('autosampling');
    expect(r.recordings.current()).toBe('several-sounds');
    close();
    await run.done;
    expect(r.routes.current('synth')).toBeUndefined();
    expect(r.recordings.current()).toBeUndefined();
  });

  it.each([
    ['hidden', () => document.dispatchEvent(new Event('visibilitychange'))],
    ['left', () => window.dispatchEvent(new Event('pagehide'))],
  ])('ends when the page is %s, and no longer listens afterwards', async (reason, happen) => {
    const r = rig();
    begin(r, '145 60 100', () => undefined);
    r.at('145 60 100', () => {
      if (reason === 'hidden') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      happen();
    });
    const run = startMultiSoundRun({
      ...r.options,
      routes: new RouteLeaseRegistry(),
      recordings: new RecordingLeaseRegistry(),
    });
    expect(await run.done).toMatchObject({ status: 'stopped', reason });
  });

  it('listens to the page only while it runs', async () => {
    const listeners = new Set<unknown>();
    for (const target of [document, window]) {
      const { addEventListener: add, removeEventListener: remove } = target;
      vi.spyOn(target, 'addEventListener').mockImplementation((...args: unknown[]) => {
        listeners.add(args[1]);
        return add.apply(target, args as never);
      });
      vi.spyOn(target, 'removeEventListener').mockImplementation((...args: unknown[]) => {
        listeners.delete(args[1]);
        return remove.apply(target, args as never);
      });
    }
    const r = rig(programs(1, 2));
    let during = 0;
    r.at('save Sound 1', () => (during = listeners.size));
    expect((await startMultiSoundRun(r.options).done).status).toBe('completed');
    expect(during).toBe(2);
    expect(listeners.size).toBe(0);
  });

  it('does not start on a page that is hidden already', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    const r = rig();
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'stopped',
      reason: 'hidden',
    });
    expect(r.log).toEqual([]);
  });

  it('reports a note that could not be released', async () => {
    const r = rig(),
      { midi } = r.options,
      { send } = midi;
    midi.send = (message) => {
      if (message[0] === 129) throw new Error('Port closed.');
      send(message);
    };
    const run = startMultiSoundRun(r.options);
    r.at('145 48 100', () => void run.stop());
    expect(await run.done).toMatchObject({
      status: 'stopped',
      reason: 'user',
      stuckNote: expect.stringMatching(/note 48 .*may still be sounding.*Port closed/),
    });
    // Without a stop, the same refusal ends the run by itself.
    const failed = await startMultiSoundRun(r.options).done;
    expect(failed).toMatchObject({
      status: 'failed',
      failure: {
        code: 'midi-output',
        sound: 0,
        note: 48,
        message: expect.stringMatching(/could not send .*Port closed/),
      },
      stuckNote: expect.stringMatching(/note 48 .*may still be sounding/),
    });
  });
});

describe('what goes wrong during a run', () => {
  it('ends with what the recorder says when it fails during a note', async () => {
    const r = rig(),
      run = startMultiSoundRun(r.options);
    r.at('save Sound 1', () =>
      r.at('145 48 100', () => r.callbacks.at(-1)!.onError('Interrupted.')),
    );
    expect(await run.done).toMatchObject({
      status: 'failed',
      failure: { code: 'capture', sound: 1, note: 48, message: 'Interrupted.' },
      sounds: [
        { status: 'saved' },
        { status: 'unfinished', playedNotes: 0, totalNotes: 2 },
        { status: 'not-started' },
      ],
    });
    expect(notes(r, 'off')).toHaveLength(3);
    expect(notes(r, 'on')).toHaveLength(3);
  });

  it('never takes a reported error for a success, however late it comes', async () => {
    // Reported by the last capture of a sound, after its take: every note seems to be there.
    const r = rig(),
      run = startMultiSoundRun(r.options);
    r.at('save Sound 1', () => r.callbacks.at(-1)!.onError('Something broke.'));
    const outcome = await run.done;
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { code: 'capture', sound: 0, message: 'Something broke.' },
    });
    expect(statuses(outcome)).toEqual(['unfinished', 'not-started', 'not-started']);
    const late = rig(),
      { createCapture } = late.options;
    let captures = 0;
    late.options.createCapture = (cb, request) => {
      const capture = createCapture(cb, request),
        { dispose } = capture,
        last = ++captures === 3;
      capture.dispose = async () => {
        await dispose();
        if (last) cb.onError('Failed while closing.');
      };
      return capture;
    };
    expect(await startMultiSoundRun(late.options).done).toMatchObject({
      status: 'failed',
      failure: { message: 'Failed while closing.' },
    });
    expect(late.saves).toEqual([]);
    // Even if the notes were ever called complete in spite of it.
    vi.spyOn(AutoSampler.prototype, 'run').mockImplementation(async function (this: AutoSampler) {
      const { deps } = this as unknown as { deps: { onError: (message: string) => void } };
      deps.onError('Something else broke.');
      return { status: 'completed', notes: [] };
    });
    expect(await startMultiSoundRun(rig().options).done).toMatchObject({
      status: 'failed',
      failure: { code: 'capture', message: 'Something else broke.' },
    });
  });

  it('ends when the output disconnects between the messages', async () => {
    const r = rig(),
      { midi } = r.options;
    r.at('save Sound 1', () => (midi.isConnected = () => false));
    const outcome = await startMultiSoundRun(r.options).done;
    expect(outcome).toMatchObject({ status: 'failed', failure: { code: 'midi-output', sound: 1 } });
    expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
    expect(messages(r).filter((line) => line.startsWith('193'))).toEqual(['193 0']);
  });

  describe('when the output disconnects', () => {
    const lost = { code: 'midi-output', message: expect.stringMatching(/output disconnected/) };
    it.each<[string, SoundPlan, SoundRunProgress['step'], string[]]>([
      [
        'the input opens',
        programs(1, 2, 3),
        'opening-input',
        ['saved', 'unfinished', 'not-started'],
      ],
      ['a sound loads', programs(1, 2, 3), 'loading', ['saved', 'unfinished', 'not-started']],
      ['the user changes the sound', byHand, 'change-by-hand', ['saved', 'unfinished']],
      ['a range is played', programs(1, 2, 3), 'recording', ['saved', 'unfinished', 'not-started']],
    ])('ends at once while %s', async (_, plan, step, expected) => {
      const r = rig(plan);
      let sent = -1,
        loads = 0;
      r.options.onProgress = (now) => {
        if (now.sound !== 1 || now.step !== step || sent >= 0) return;
        sent = 0;
        // When the run has settled in this state.
        setTimeout(() => {
          sent = messages(r).length;
          r.unplug();
        });
      };
      // Waits take a moment, so that it happens during one. That for the second sound has no end.
      r.options.sleep = (ms) =>
        new Promise((resolve) => {
          if (ms !== 2000 || (loads += 1) !== 2 || step !== 'loading') setTimeout(resolve, 5);
        });
      if (step === 'opening-input') r.hold('open 4');
      const outcome = await startMultiSoundRun(r.options).done;
      expect(outcome).toMatchObject({ status: 'failed', failure: { ...lost, sound: 1 } });
      expect(statuses(outcome)).toEqual(expected);
      // At most the note-off for the note that sounds.
      expect(
        messages(r)
          .slice(sent)
          .every((line) => line.startsWith('129 ')),
      ).toBe(true);
      expect(notes(r, 'off')).toHaveLength(notes(r, 'on').length);
      expect(r.watching()).toBe(0);
    });

    it('says that a note may still be sounding, because its note-off has no way any more', async () => {
      const r = rig();
      r.at('145 60 100', () => r.unplug());
      const outcome = await startMultiSoundRun(r.options).done;
      expect(outcome).toMatchObject({
        status: 'failed',
        failure: { ...lost, sound: 0 },
        stuckNote: expect.stringMatching(/note 60 .*may still be sounding/),
      });
      expect(notes(r, 'off')).toEqual(['129 48 0', '129 60 0']);
    });

    it.each([
      ['saving', 'saved'],
      ['checking-notes', 'checked'],
    ])('finishes %s a sound that is complete, and then ends', async (step) => {
      const r = rig(),
        order: string[] = [];
      r.options.onSound = (sound, { status }) => order.push(`${sound} ${status}`);
      r.options.onProgress = (now) => {
        if (now.sound === 1 && now.step === step) r.unplug();
      };
      const outcome = await startMultiSoundRun(r.options).done;
      expect(statuses(outcome)).toEqual(['saved', 'saved', 'not-started']);
      expect(outcome).toMatchObject({ status: 'failed', failure: { ...lost, sound: 2 } });
      expect(order).toEqual(['0 saved', '0 saved', '1 saved', '1 saved']);
      expect(r.log.filter((line) => line.startsWith('open'))).toHaveLength(6);
      // With the last sound, nothing is missing: the output was not needed any more.
      const last = rig(programs(1, 2));
      last.options.onProgress = (now) => {
        if (now.sound === 1 && now.step === step) last.unplug();
      };
      expect(await startMultiSoundRun(last.options).done).toMatchObject({
        status: 'completed',
        sounds: [{ status: 'saved' }, { status: 'saved' }],
      });
    });

    describe('after the last note of a sound was recorded', () => {
      /** Loses the output at the end of the second sound, whose last note has the sixth input. */
      const moments: Record<string, (r: Rig, lose: () => void) => void> = {
        'as soon as its take is there': (r, lose) => {
          const { createCapture } = r.options;
          r.options.createCapture = (cb, request) =>
            createCapture(
              {
                ...cb,
                onTake: (take) => (cb.onTake(take), take.id === '2:60' && lose()),
                onSilence: (silence) => (
                  cb.onSilence?.(silence),
                  r.callbacks.length === 6 && lose()
                ),
              },
              request,
            );
        },
        'while its input closes': (r, lose) => {
          const close = r.hold('close 6');
          r.at('close 6', () => (lose(), close()));
        },
        'when that is told': (r, lose) => {
          r.options.onProgress = (now) => {
            if (now.sound === 1 && now.step === 'recording' && now.playedNotes === 2) lose();
          };
        },
      };
      it.each(Object.entries(moments))(
        'saves that sound, and then ends: %s',
        async (_, arrange) => {
          const r = rig();
          arrange(r, r.unplug);
          const outcome = await startMultiSoundRun(r.options).done;
          expect(outcome).toMatchObject({ status: 'failed', failure: { ...lost, sound: 2 } });
          expect(outcome).not.toHaveProperty('stuckNote');
          expect(statuses(outcome)).toEqual(['saved', 'saved', 'not-started']);
          expect(r.saves[1].takes.map(({ id }) => id)).toEqual(['2:48', '2:60']);
          // Nothing is missing after the last sound.
          const last = rig(programs(1, 2));
          arrange(last, last.unplug);
          expect((await startMultiSoundRun(last.options).done).status).toBe('completed');
          // The same for a last note that is silent.
          const silent = rig(programs(1, 2, 3), (_program, note) =>
            note === 60 ? 'silence' : 0.5,
          );
          arrange(silent, silent.unplug);
          expect(statuses(await startMultiSoundRun(silent.options).done)).toEqual([
            'saved',
            'saved',
            'not-started',
          ]);
        },
      );

      it.each(Object.entries(moments))(
        'still ends for an error of the input: %s',
        async (_, arrange) => {
          const r = rig();
          arrange(r, () => {
            r.unplug();
            r.callbacks.at(-1)!.onError('Interrupted.');
          });
          const outcome = await startMultiSoundRun(r.options).done;
          expect(outcome).toMatchObject({
            status: 'failed',
            failure: { code: 'capture', sound: 1, message: 'Interrupted.' },
          });
          expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
        },
      );

      it('has not happened yet while an earlier note is finished', async () => {
        const r = rig();
        r.at('close 5', () => r.unplug());
        const outcome = await startMultiSoundRun(r.options).done;
        expect(outcome).toMatchObject({ status: 'failed', failure: { ...lost, sound: 1 } });
        expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
      });
    });

    it('is not misled when it comes back before the next sound', async () => {
      // The instrument may have been switched off and on, and by hand nothing would be sent to it.
      const r = rig(byHand);
      r.options.onProgress = ({ step }) => {
        if (step === 'saving') {
          r.unplug();
          r.options.midi.isConnected = () => true;
        }
      };
      expect(await startMultiSoundRun(r.options).done).toMatchObject({
        status: 'failed',
        failure: lost,
        sounds: [{ status: 'saved' }, { status: 'not-started' }],
      });
    });

    it('listens to that only while it runs', async () => {
      const r = rig(programs(1, 2)),
        run = startMultiSoundRun(r.options);
      expect(r.watching()).toBe(1);
      const outcome = await run.done;
      expect(r.watching()).toBe(0);
      expect(outcome.status).toBe('completed');
      const refused = rig(programs(1));
      await startMultiSoundRun(refused.options).done;
      expect(refused.watching()).toBe(0);
    });
  });

  it('sends no program after a bank that was refused', async () => {
    const r = rig({
        changeBy: 'program',
        loadingSeconds: 1,
        sounds: [
          { name: 'A', program: 1, bankMsb: 1 },
          { name: 'B', program: 2, bankMsb: 1 },
        ],
      }),
      send = vi.fn(() => {
        throw new Error('Port closed.');
      });
    r.options.midi.send = send;
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'failed',
      failure: {
        code: 'midi-output',
        sound: 0,
        message: expect.stringMatching(/could not send .*Port closed/),
      },
    });
    expect(send).toHaveBeenCalledOnce();
  });

  it('ends when the storage is full, with the presets that were saved before', async () => {
    const r = rig(),
      { saveSound } = r.options;
    r.options.saveSound = (request): Promise<SoundSaveOutcome> =>
      request.name === 'Sound 2'
        ? Promise.resolve({ status: 'failed', message: 'The storage is full.' })
        : saveSound!(request);
    const outcome = await startMultiSoundRun(r.options).done;
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { code: 'storage', sound: 1, message: 'The storage is full.' },
      sounds: [
        { status: 'saved' },
        { status: 'unfinished', playedNotes: 2, totalNotes: 2 },
        { status: 'not-started' },
      ],
    });
    expect(messages(r).filter((line) => line.startsWith('193'))).toHaveLength(2);
  });

  it.each([
    ['saved', { status: 'saved', presetId: 'late', revision: 'first', name: 'Sound 2' }, 'saved'],
    ['failed', { status: 'failed', message: 'The storage is full.' }, 'unfinished'],
  ] as const)(
    'waits after a stop for a preset that was being committed, which was then %s',
    async (_, result, status) => {
      const r = rig(),
        { saveSound } = r.options;
      let commit!: () => void;
      const told = vi.fn();
      r.options.onSound = told;
      r.options.saveSound = async (request) => {
        const usual = await saveSound!(request);
        if (request.name !== 'Sound 2') return usual;
        await new Promise<void>((resolve) => {
          commit = resolve;
        });
        return result;
      };
      const run = startMultiSoundRun(r.options);
      await vi.waitFor(() => expect(commit).toBeTypeOf('function'));
      let ended = false;
      const stopping = run.stop().then((outcome) => ((ended = true), outcome));
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(ended).toBe(false);
      expect(r.routes.current('synth')).toBe('autosampling');
      commit();
      const outcome = await stopping;
      expect(outcome).toMatchObject({ status: 'stopped', reason: 'user' });
      expect(statuses(outcome)).toEqual(['saved', status, 'not-started']);
      expect((outcome as { failure?: { code: string } }).failure?.code).toBe(
        status === 'saved' ? undefined : 'storage',
      );
      // Twice for the first sound, whose notes were checked. The stop left no time for the second.
      expect(told).toHaveBeenCalledTimes(status === 'saved' ? 3 : 2);
      expect(r.saves).toHaveLength(2);
    },
  );

  it('compares a sound with the one before it only while the run goes on', async () => {
    const alike = async (stopping: boolean) => {
      const r = rig(programs(1, 2), () => 0.5),
        { saveSound } = r.options,
        prints = vi.spyOn(likeness, 'soundPrint'),
        run = startMultiSoundRun({
          ...r.options,
          saveSound: async (request) => {
            const saved = await saveSound!(request);
            // Too late to undo it.
            if (stopping && request.name === 'Sound 2') void run.stop();
            return saved;
          },
        }),
        { status, sounds } = await run.done;
      expect(statuses({ sounds })).toEqual(['saved', 'saved']);
      return [status, prints.mock.calls.length];
    };
    expect(await alike(false)).toEqual(['completed', 4]);
    vi.restoreAllMocks();
    expect(await alike(true)).toEqual(['stopped', 2]);
  });

  it('ends in order when a listener of the page throws', async () => {
    const r = rig();
    r.options.onSound = () => {
      throw new Error('Rendering failed.');
    };
    expect(await startMultiSoundRun(r.options).done).toMatchObject({
      status: 'failed',
      failure: { code: 'unexpected', sound: 0, message: 'Rendering failed.' },
      sounds: [{ status: 'saved' }, { status: 'not-started' }, { status: 'not-started' }],
    });
    expect(r.routes.current('synth')).toBeUndefined();
  });
});

describe('the input of a run', () => {
  const mine = { deviceId: 'default', groupId: 'a', label: 'Default - Interface' },
    other = { deviceId: 'default', groupId: 'b', label: 'Default - Built-in Microphone' };

  // The openings of a run: one before each sound, and one for each of its two notes.
  it.each([
    ['the first note', 2, ['193 0']],
    ['the second note', 3, ['193 0', '145 48 100', '129 48 0']],
    ['the next program', 4, ['193 0', '145 48 100', '129 48 0', '145 60 100', '129 60 0']],
  ])('ends it when it is another one before %s', async (_, from, sent) => {
    const r = rig(programs(1, 2)),
      told = vi.fn();
    r.options.audioDeviceId = '';
    r.tells((opening) => (opening < from ? mine : other));
    const outcome = await startMultiSoundRun({ ...r.options, onEnding: told }).done;
    expect(messages(r)).toEqual(sent);
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: {
        code: 'input',
        sound: from > 3 ? 1 : 0,
        message: expect.stringMatching(/another audio input.*before you record the remaining/),
      },
    });
    expect(statuses(outcome)[0]).toBe(from > 3 ? 'saved' : 'unfinished');
    expect(told.mock.calls).toEqual([[outcome.status === 'failed' && outcome.failure.message]]);
    expect(r.log.at(-1)).toBe(`close ${from}`);
  });

  it('is asked for by its id, which binds it already', async () => {
    const r = rig(programs(1, 2));
    r.tells((opening) => (opening % 2 ? mine : other));
    expect(await startMultiSoundRun(r.options).done).toMatchObject({ status: 'completed' });
  });

  it('stays the same whatever a browser leaves out or writes in another way', async () => {
    const r = rig(programs(1, 2)),
      ways: OpenedInput[] = [
        {},
        mine,
        { deviceId: 'id-1', groupId: '', label: 'Interface' },
        { deviceId: '', groupId: 'a', label: '' },
        { deviceId: 'default', label: 'Interface (Built-in)' },
        { deviceId: 'id-1', groupId: 'a', label: 'INTERFACE' },
      ];
    r.options.audioDeviceId = '';
    r.tells((opening) => ways[opening - 1]);
    expect(await startMultiSoundRun(r.options).done).toMatchObject({ status: 'completed' });
    expect(r.log.filter((line) => line.startsWith('open'))).toHaveLength(ways.length);
  });

  it('is judged once for the whole run, and not again by each sound', async () => {
    const r = rig(programs(1, 2)),
      // Seen from the second one alone, the third would be another one.
      ways: OpenedInput[] = [
        { groupId: 'a', label: 'Interface' },
        { deviceId: 'id-1' },
        { deviceId: 'id-2', label: 'Interface' },
      ];
    r.options.audioDeviceId = '';
    r.tells((opening) => ways[opening - 1] ?? {});
    expect(await startMultiSoundRun(r.options).done).toMatchObject({ status: 'completed' });
  });

  it('may be another one in the next run', async () => {
    for (const input of [mine, other]) {
      const r = rig(programs(1, 2));
      r.options.audioDeviceId = '';
      r.tells(() => input);
      expect(await startMultiSoundRun(r.options).done).toMatchObject({ status: 'completed' });
    }
  });
});

describe('why a run is ending', () => {
  /** What was told before the input that is opened as this one is closed. */
  const toldBeforeClosing = async (r: Rig, opening: number) => {
    const told: string[] = [],
      close = r.hold(`close ${opening}`),
      run = startMultiSoundRun({ ...r.options, onEnding: (message) => told.push(message) });
    await vi.waitFor(() => expect(r.log).toContain(`close ${opening}`));
    const early = [...told];
    close();
    const outcome = await run.done;
    expect(told).toEqual(early);
    return { early, outcome };
  };

  it.each([
    ['of a sound', 1],
    ['of a note', 2],
  ])('is told before the input %s that did not open is cleaned up', async (_, opening) => {
    const r = rig(programs(1, 2));
    r.at(`open ${opening}`, () => r.callbacks[opening - 1].onError(CAPTURE_ENDED.notOpened));
    r.hold(`open ${opening}`);
    const { early, outcome } = await toldBeforeClosing(r, opening);
    expect(early).toEqual([recorderText(CAPTURE_ENDED.notOpened)]);
    expect(outcome).toMatchObject({ status: 'failed', failure: { message: early[0] } });
  });

  it('is told for a refusal as well', async () => {
    const r = rig(programs(1, 2));
    r.options.inMemory = () => (r.log.length ? { retained: { count: 32, bytes: 0 } } : {});
    const { early, outcome } = await toldBeforeClosing(r, 1);
    expect(outcome).toMatchObject({ status: 'refused', problems: [{ message: early[0] }] });
  });

  describe('stays the reason when the run is stopped while it is cleaned up', () => {
    const hide = () => {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const stoppedWhileClosing = async (r: Rig, how: string) => {
      const told: string[] = [],
        close = r.hold('close 2'),
        run = startMultiSoundRun({ ...r.options, onEnding: (message) => told.push(message) });
      await vi.waitFor(() => expect(r.log).toContain('close 2'));
      expect(told).toHaveLength(1);
      if (how === 'Stop') void run.stop();
      else hide();
      close();
      const outcome = await run.done;
      expect(outcome).toMatchObject({
        status: 'failed',
        failure: { sound: 0, note: 48, message: told[0] },
      });
      return outcome;
    };

    it.each(['Stop', 'hidden'])('after an input that did not open: %s', async (how) => {
      const r = rig(programs(1, 2));
      r.at('open 2', () => r.callbacks[1].onError(CAPTURE_ENDED.notOpened));
      r.hold('open 2');
      expect(await stoppedWhileClosing(r, how)).toMatchObject({ failure: { code: 'input' } });
    });

    it.each(['Stop', 'hidden'])('after an input that delivers nothing: %s', async (how) => {
      const r = rig(programs(1, 2)),
        { createCapture } = r.options;
      r.options.settings = { ...settings, readinessTimeoutSeconds: 0.1 };
      r.options.createCapture = (...args) => ({
        ...createCapture(...args),
        start: () => undefined,
      });
      expect(await stoppedWhileClosing(r, how)).toMatchObject({ failure: { code: 'readiness' } });
      expect(notes(r, 'on')).toEqual([]);
    });
  });

  it('stays a refusal when the run is stopped while the input closes', async () => {
    const r = rig(programs(1, 2)),
      { createCapture } = r.options;
    let release!: () => void;
    const closed = new Promise<void>((resolve) => {
      release = resolve;
    });
    r.options.inMemory = () => (r.log.length ? { retained: { count: 32, bytes: 0 } } : {});
    r.options.createCapture = (...args) => {
      const capture = createCapture(...args),
        { enableInput } = capture;
      capture.enableInput = async (...input) => {
        const opened = await enableInput(...input);
        await closed;
        return opened;
      };
      return capture;
    };
    const told = vi.fn(),
      run = startMultiSoundRun({ ...r.options, onEnding: told });
    await vi.waitFor(() => expect(told).toHaveBeenCalledOnce());
    void run.stop();
    release();
    expect(await run.done).toMatchObject({
      status: 'refused',
      problems: [{ message: told.mock.calls[0][0] }],
    });
  });

  it('is not told when the user has stopped it', async () => {
    const r = rig(programs(1, 2)),
      told = vi.fn(),
      run = startMultiSoundRun({ ...r.options, onEnding: told });
    r.at('open 1', () => {
      void run.stop();
      r.callbacks[0].onError(CAPTURE_ENDED.disconnected);
    });
    expect(await run.done).toMatchObject({ status: 'stopped' });
    expect(told).not.toHaveBeenCalled();
  });
});

describe('while the input between two sounds closes', () => {
  /** Changes the capture that is open while the second sound is chosen. */
  const between = (r: Rig, dispose: (cb: AutoCaptureCallbacks) => Promise<void>) => {
    const { createCapture } = r.options;
    let captures = 0;
    r.options.createCapture = (cb, request) => {
      const capture = createCapture(cb, request),
        usual = capture.dispose;
      if ((captures += 1) === 4)
        capture.dispose = async () => {
          await usual();
          await new Promise((resolve) => setTimeout(resolve, 5));
          await dispose(cb);
        };
      return capture;
    };
  };
  it.each<[string, (cb: AutoCaptureCallbacks) => Promise<void>, RegExp]>([
    ['reports an error', async (cb) => cb.onError('Interrupted.'), /^Interrupted\.$/],
    [
      'cannot be closed',
      async () => {
        throw new Error('Device busy.');
      },
      /could not be closed.*Device busy/,
    ],
  ])('ends before the next note when it %s', async (_, dispose, message) => {
    const r = rig();
    between(r, dispose);
    const outcome = await startMultiSoundRun(r.options).done;
    expect(outcome).toMatchObject({
      status: 'failed',
      failure: { code: 'capture', sound: 1, message: expect.stringMatching(message) },
    });
    expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
    expect(notes(r, 'on')).toHaveLength(2);
    expect(r.recordings.current()).toBeUndefined();
  });

  it('tells after a stop as well that it could not be closed', async () => {
    const r = rig();
    between(r, () => Promise.reject(new Error('Device busy.')));
    const run = startMultiSoundRun(r.options);
    r.at('193 1', () => void run.stop());
    expect(await run.done).toMatchObject({
      status: 'stopped',
      reason: 'user',
      failure: { code: 'capture', sound: 1 },
    });
  });
});

describe('what the run says', () => {
  /** Words for what was recorded, which a run does not have. */
  const wrongHere =
    /take[s]? (is|are) kept|keep it|retry|record this note again|remaining notes|re-?enable|reviewed|start again/i;
  /** Changes the captures of the second sound, whose first one only opens the input. */
  const inSecond = (
    r: Rig,
    change: (capture: AutoCapture, callbacks: AutoCaptureCallbacks, note: number) => void,
  ) => {
    const { createCapture } = r.options;
    let captures = 0;
    r.options.createCapture = (cb, request) => {
      const capture = createCapture(cb, request),
        place = (captures += 1) - 4;
      if (place >= 0) change(capture, cb, place);
      return capture;
    };
  };
  const takes = (r: Rig, change: (take: SessionTake) => SessionTake) => {
    const { createCapture } = r.options;
    r.options.createCapture = (cb, request) =>
      createCapture(
        { ...cb, onTake: (take) => cb.onTake(take.id === '2:60' ? change(take) : take) },
        request,
      );
  };

  it.each<[string, (r: Rig) => void, string, RegExp]>([
    [
      'the rate of the input changes during a sound',
      (r) =>
        inSecond(r, (capture, _, place) => {
          if (place === 2) capture.enableInput = async (_device, admit) => admit!(48_000);
        }),
      'input',
      /from 8 kHz to 48 kHz while “Sound 2”/,
    ],
    [
      'the input does not open for a note',
      (r) =>
        inSecond(r, (capture, _, place) => {
          if (place === 1) capture.enableInput = async () => false;
        }),
      'input',
      /could not be opened/,
    ],
    [
      'the input does not open for the change of the sound',
      (r) => inSecond(r, (capture) => (capture.enableInput = async () => false)),
      'input',
      /could not be opened/,
    ],
    [
      'no audio arrives',
      (r) => {
        r.options.settings = { ...settings, readinessTimeoutSeconds: 0.1 };
        inSecond(r, (capture) => (capture.start = () => undefined));
      },
      'readiness',
      /not ready for MIDI note 48/,
    ],
    [
      'a take does not come',
      (r) => inSecond(r, (capture) => (capture.stop = async () => undefined)),
      'incomplete',
      /note 48 was not recorded completely/,
    ],
    [
      'the input paused too long',
      (r) => takes(r, (take) => ({ ...take, clockGapSeconds: 2, greatestClockGapSeconds: 2 })),
      'incomplete',
      /note 60 was not recorded completely/,
    ],
    [
      'the clock was set back',
      (r) => takes(r, (take) => ({ ...take, clockGapSeconds: Infinity })),
      'incomplete',
      /note 60 was not recorded completely/,
    ],
    [
      'a take ran into its limit',
      (r) => takes(r, (take) => ({ ...take, completionReason: 'length' })),
      'incomplete',
      /note 60 was not recorded completely/,
    ],
    ...Object.entries(CAPTURE_ENDED).flatMap(([reason, said]) =>
      [0, 1].map((place): [string, (r: Rig) => void, string, RegExp] => [
        `the recorder ends ${place ? 'during a note' : 'while a sound loads'}: ${reason}`,
        (r) =>
          inSecond(r, (capture, cb, at) => {
            if (at !== place) return;
            if (place) capture.stop = async () => cb.onError(said);
            else r.at('193 1', () => cb.onError(said));
          }),
        'capture',
        /before you record the remaining sounds\.$/,
      ]),
    ),
  ])('fits a run when %s', async (_, happen, code, message) => {
    const r = rig();
    happen(r);
    const outcome = await startMultiSoundRun(r.options).done;
    if (outcome.status !== 'failed') throw new Error(outcome.status);
    expect(outcome.failure).toMatchObject({ code, sound: 1 });
    expect(outcome.failure.message).toMatch(message);
    expect(outcome.failure.message).not.toMatch(wrongHere);
    expect(statuses(outcome)).toEqual(['saved', 'unfinished', 'not-started']);
  });

  it('fits a run when something else has used up the room', async () => {
    const r = rig();
    // Free at the check before the sound, and gone at that before its first note.
    r.options.inMemory = () =>
      r.log.at(-1) === 'open 5' ? { retained: { count: 31, bytes: 0 } } : {};
    const outcome = await startMultiSoundRun(r.options).done;
    if (outcome.status !== 'failed') throw new Error(outcome.status);
    expect(outcome.failure).toMatchObject({ code: 'capacity', sound: 1, note: 48 });
    expect(outcome.failure.message).toMatch(/no more room .*“Sound 2”.*what was recorded/);
    expect(outcome.failure.message).not.toMatch(wrongHere);
  });

  it('keeps what the recorder adds to its reason', () => {
    expect(recorderText(`Opening failed (Error). ${CAPTURE_ENDED.full} At 48 kHz.`)).toBe(
      'Opening failed (Error). There is no more room for recordings. Remove what was recorded before you record the remaining sounds. At 48 kHz.',
    );
    expect(recorderText('Microphone permission was denied.')).toBe(
      'Microphone permission was denied.',
    );
  });

  it('does not ask whether to keep a take that is saved already', async () => {
    const r = rig(programs(1, 2));
    takes(r, (take) => ({ ...take, greatestClockGapSeconds: 1 }));
    const { sounds } = await startMultiSoundRun(r.options).done;
    expect(sounds[1]).toMatchObject({
      notes: [{}, { diagnostics: ['input-paused'], messages: [expect.stringMatching(/gap/)] }],
    });
    expect(JSON.stringify(sounds)).not.toMatch(wrongHere);
  });

  it('speaks of the what was recorded only as something else, when there is no room', async () => {
    const r = rig();
    r.options.inMemory = () => ({ retained: { count: 31, bytes: 0 } });
    const tray = await startMultiSoundRun(r.options).done;
    r.options.inMemory = () => ({ retained: { count: 1, bytes: 255 * 1024 * 1024 } });
    const space = await startMultiSoundRun(r.options).done;
    const said = [tray, space].map((outcome) => {
      if (outcome.status !== 'refused') throw new Error(outcome.status);
      expect(outcome.problems).toMatchObject([{ field: 'space' }]);
      return outcome.problems[0].message;
    });
    expect(said).toEqual([
      expect.stringMatching(
        /^The recorder does not have room for 2 notes next to what was recorded/,
      ),
      expect.stringMatching(
        /^There is not enough space to record 2 notes.*Remove what was recorded/,
      ),
    ]);
  });
});

describe('the audio in memory', () => {
  /** Follows every recorded buffer without holding it. */
  function watched(r: Rig) {
    const buffers: Array<{ take: string; buffer: WeakRef<AudioBuffer> }> = [],
      { createCapture } = r.options;
    r.options.createCapture = (cb, request) =>
      createCapture(
        {
          ...cb,
          onTake: (take) => {
            buffers.push({ take: take.id, buffer: new WeakRef(take.audioBuffer) });
            cb.onTake(take);
          },
        },
        request,
      );
    return async () => {
      // What only this test holds on to.
      r.saves.length = r.callbacks.length = 0;
      await collectGarbage();
      return buffers.flatMap(({ take, buffer }) => (buffer.deref() ? [take] : []));
    };
  }

  it('is never more than that of one sound', async () => {
    const r = rig(programs(1, 2, 3)),
      alive = watched(r),
      { createCapture, saveSound } = r.options,
      before: string[][] = [],
      saving: string[][] = [];
    r.options.saveSound = async (request) => {
      saving.push(await alive());
      return saveSound!(request);
    };
    r.options.createCapture = (...args) => {
      const capture = createCapture(...args),
        { enableInput } = capture;
      capture.enableInput = async (...input) => {
        before.push(await alive());
        return enableInput(...input);
      };
      return capture;
    };
    const run = startMultiSoundRun(r.options),
      outcome = await run.done;
    expect(outcome.status).toBe('completed');
    // The input opens for the change of the sound and for each of its two notes.
    expect(before).toEqual([[], [], ['1:48'], [], [], ['2:48'], [], [], ['3:48']]);
    expect(saving).toEqual([
      ['1:48', '1:60'],
      ['2:48', '2:60'],
      ['3:48', '3:60'],
    ]);
    expect(await alive()).toEqual([]);
    // Still reachable until here, so that nothing went only because the run itself did.
    expect([run, outcome]).toHaveLength(2);
  });

  it.each(['storage', 'capture', 'stop'])('is let go when a run ends early: %s', async (how) => {
    const r = rig(programs(1, 2)),
      alive = watched(r);
    if (how === 'storage')
      r.options.saveSound = async () => ({ status: 'failed', message: 'The storage is full.' });
    const run = startMultiSoundRun(r.options);
    if (how === 'capture') r.at('145 60 100', () => r.callbacks.at(-1)!.onError('Broken.'));
    if (how === 'stop') r.at('145 60 100', () => void run.stop());
    const outcome = await run.done;
    expect(outcome.status).toBe(how === 'stop' ? 'stopped' : 'failed');
    expect(await alive()).toEqual([]);
    expect([run, outcome]).toHaveLength(2);
  });

  it('is counted for the recorder and for the room that the next note needs', async () => {
    const r = rig(programs(1, 2)),
      kept = { retained: { count: 3, bytes: 1_000 }, checkBytes: 16 };
    r.options.inMemory = () => kept;
    await startMultiSoundRun(r.options).done;
    // Four mono frames, twice, and a header.
    const one = { count: 1, bytes: 2 * 4 * 4 + 24 },
      none = { count: 0, bytes: 0 };
    expect(r.requests.map(({ held }) => held)).toEqual([none, none, one, none, none, one]);
    // With this much in review the first note of a sound still fits, and the second does not.
    const full = rig(programs(1, 2));
    full.options.settings = { ...settings, holdSeconds: 2, tailSeconds: 6 };
    let bytes = 0;
    full.options.inMemory = () => ({ retained: { count: 1, bytes } });
    full.at('close 2', () => (bytes = 255 * 1024 * 1024));
    expect(await startMultiSoundRun(full.options).done).toMatchObject({
      status: 'failed',
      failure: { code: 'capacity', sound: 0, note: 60 },
    });
    expect(notes(full, 'on')).toHaveLength(1);
  });
});
