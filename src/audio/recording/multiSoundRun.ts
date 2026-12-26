/**
 * Records several sounds of one instrument, one after another, and saves each as a preset.
 *
 * One run has the MIDI output, and recording in this tab, for itself from before its first message
 * until everything is closed, also between sounds and while it waits for the user. It holds the
 * audio of one sound at most: a sound is saved, or given up, before anything is done for the next.
 * So whenever a run ends, also when the page is closed, every preset that it reported is complete
 * and nothing else was stored.
 */
import type { AppState } from '../../context/AppContext';
import { midiRoutes, type RouteLeaseRegistry } from '../../midi/routeLease';
import { compareWithSentNote, type NoteComparison } from '../../utils/heardNote';
import { midiNoteToString } from '../../utils/audio';
import { believedComparison, mayBeAnotherSound } from '../../utils/heardNoteCorrection';
import type { SavedSound } from '../../utils/savedSoundCorrection';
import { saveSoundPreset } from '../../utils/soundPreset';
import { autoSampleTakeSeconds } from './autoSampleCapacity';
import {
  AutoSampler,
  validateAutoSampleSettings,
  type AutoCapture,
  type AutoCaptureCallbacks,
  type AutoCaptureRequest,
  type AutoSampleFailureCode,
  type AutoSampleResult,
  type AutoSampleSettings,
  type TakeDiagnostic,
  type TakeDiagnosticKind,
} from './autoSampler';
import { isSameSound, soundLikenessText, soundPrint, type SoundPrint } from './soundLikeness';
import { inputWatch } from './openedInput';
import { RECORDING_BUSY, recordingLeases, type RecordingLeaseRegistry } from './recordingLease';
import {
  ANOTHER_INPUT,
  INPUT_CLOSED,
  OUTPUT_GONE,
  closingText,
  noteText,
  rangeFailureText,
  recorderText,
  sendText,
  stuckNoteText,
  type RangeFacts,
} from './soundRunMessages';
import {
  cleanSoundPlan,
  programMessages,
  soundPlanProblems,
  soundSpaceRefusal,
  type SoundPlan,
  type SoundPlanProblem,
  type SoundSpace,
} from './soundPlan';

/** What a note of a sound was like. Holds no audio. */
export interface SoundNote {
  /** The note that was sent. */
  note: number;
  diagnostics: TakeDiagnosticKind[];
  /** The same in words, in the same order. */
  messages: string[];
}
export interface SavedNote extends SoundNote {
  takeId: string;
}
export type SoundOutcome =
  /** `omitted` are the notes without a usable take. They are not in the preset. */
  | {
      status: 'saved';
      name: string;
      presetId: string;
      /** What the preset is called. Has a number when `name` was taken in the library. */
      savedName: string;
      notes: SavedNote[];
      omitted: SoundNote[];
      /** The instrument seems to have played the sound before instead of this one. */
      remark?: string;
      /**
       * For `correctSavedSound`, which gives the next one. Its takes get their `comparison` after
       * the sound was saved. Those that the run did not get to have none, and those that began while
       * an earlier sound was still ringing are unclear from the start.
       */
      correctable: SavedSound;
    }
  /** Recorded to the end, but no note had a usable take. */
  | { status: 'skipped'; name: string; omitted: SoundNote[] }
  /** The run ended here. What was recorded of this sound is gone. */
  | { status: 'unfinished'; name: string; playedNotes: number; totalNotes: number }
  | { status: 'not-started'; name: string };

/** An output or input that goes away is not among these. The run notices it, and has failed then. */
export type SoundStopReason = 'user' | 'hidden' | 'left';
export interface SoundRunFailure {
  code: AutoSampleFailureCode | 'storage' | 'unexpected';
  /** The place of the sound in the list, from 0. */
  sound: number;
  note?: number;
  /** What went wrong and what to look at. It says nothing about what was saved: `sounds` does. */
  message: string;
}
/** `sounds` always has one entry for each sound of the plan, in its order. */
export type MultiSoundOutcome = {
  sounds: SoundOutcome[];
  /**
   * A note could not be released and may still be sounding. Says what to do about it. No `message`
   * of a failure says that, so it is to be shown next to one.
   */
  stuckNote?: string;
} & (
  | { status: 'completed' }
  /** Nothing was sent to the instrument. */
  | { status: 'refused'; problems: SoundPlanProblem[] }
  /** `failure`: something went wrong as well while the run was ending. */
  | { status: 'stopped'; reason: SoundStopReason; failure?: SoundRunFailure }
  | { status: 'failed'; failure: SoundRunFailure }
);

export type SoundRunProgress = { sound: number } & (
  | { step: 'opening-input' | 'loading' | 'saving' }
  /** The sound is saved. The run listens which notes it really has. */
  | { step: 'checking-notes' }
  /** The run waits for `soundChanged`. */
  | { step: 'change-by-hand' }
  | { step: 'recording'; playedNotes: number; totalNotes: number }
  | { step: 'waiting-for-quiet'; note: number }
);

export type SoundsInMemory = Pick<SoundSpace, 'retained' | 'checkBytes'>;
export interface MultiSoundRunOptions {
  /** Copied at the start, like the settings. A later change has no effect on the run. */
  plan: SoundPlan;
  /** The same notes and timing for every sound. The program changes use its channel. */
  settings: AutoSampleSettings;
  audioDeviceId: string;
  outputId: string;
  midi: {
    isConnected: () => boolean;
    send: (message: number[]) => void;
    /**
     * Calls `listener` whenever this output goes away, and returns how to end that. Most of a run is
     * waiting, in which nothing is sent that could fail, so it has to be told.
     */
    onDisconnect: (listener: () => void) => () => void;
  };
  /**
   * Must not ask for the reservation of recording itself: the run has it until it is over.
   * `held` is what the run has in memory, for the recorder's own count next to
   * `inMemory`.
   */
  createCapture: (
    callbacks: AutoCaptureCallbacks,
    request: AutoCaptureRequest & { held: { count: number; bytes: number } },
  ) => AutoCapture;
  /** Audio in memory that is not part of the run: takes in review and the sound check. */
  inMemory?: () => SoundsInMemory;
  midiNoteMapping: AppState['midiNoteMapping'];
  onProgress?: (progress: SoundRunProgress) => void;
  /**
   * From here on the instrument may be on another sound than before the run. Called before each
   * message that selects one, and when the user is asked to change it.
   */
  onSoundChange?: () => void;
  /**
   * Tells once why the run is ending by itself, as soon as that is known. The end can take some
   * seconds more, because the input and the output are given back only when all is closed. After
   * that the outcome says the same, whatever the user does meanwhile. `isRefusal` when it will be
   * `refused`.
   */
  onEnding?: (message: string, isRefusal?: boolean) => void;
  /** Called as soon as a sound is saved or skipped, and again when its notes were listened to. */
  onSound?: (sound: number, outcome: SoundOutcome) => void;
  saveSound?: typeof saveSoundPreset;
  compare?: typeof compareWithSentNote;
  routes?: RouteLeaseRegistry;
  recordings?: RecordingLeaseRegistry;
  sleep?: (ms: number) => Promise<void>;
}
export interface MultiSoundRun {
  /** Settles when everything was released. Never rejects. */
  done: Promise<MultiSoundOutcome>;
  /** Sends nothing more, except the note-off for a note that sounds. Resolves like `done`. */
  stop: (reason?: SoundStopReason) => Promise<MultiSoundOutcome>;
  /** The user has changed the sound by hand. Does nothing while the run does not wait for it. */
  soundChanged: () => void;
}

/** Thrown to leave the steps of a run that has ended. The reason is kept elsewhere. */
const ENDED = new DOMException('The run has ended.', 'AbortError');
const delay = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
const textOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
const kindsOf = (diagnostics: readonly TakeDiagnostic[]) => diagnostics.map(({ kind }) => kind);
/** As the recorder counts a take: twice its audio and a header. */
const takeBytes = ({ take }: AutoSampleResult) => 2 * take.frames * take.channels * 4 + 24;

export function startMultiSoundRun(options: MultiSoundRunOptions): MultiSoundRun {
  const {
      audioDeviceId,
      outputId,
      midi,
      inMemory = (): SoundsInMemory => ({}),
      midiNoteMapping,
      saveSound = saveSoundPreset,
      compare = compareWithSentNote,
      routes = midiRoutes,
      recordings = recordingLeases,
      sleep = delay,
    } = options,
    // As they are now. What was checked is what is done, also when a form goes on changing.
    plan = cleanSoundPlan(options.plan),
    settings = structuredClone(options.settings),
    ending = new AbortController(),
    { signal } = ending,
    sounds = plan.sounds.map(({ name }): SoundOutcome => ({ status: 'not-started', name }));
  /** Takes of the sound that is being recorded. Emptied before the next one. */
  const held: AutoSampleResult[] = [];
  /** What the notes of the last recorded sound were like. A few numbers for each, no audio. */
  let before: { name: string; prints: Map<number, SoundPrint | undefined> } | undefined;
  let sampler: AutoSampler | undefined,
    stopReason: SoundStopReason | undefined,
    failure: SoundRunFailure | undefined,
    problems: SoundPlanProblem[] | undefined,
    stuckNote: string | undefined,
    sentAnything = false,
    /** The place of the sound that the run is at. */
    current = 0,
    /** False once the last note of that sound was recorded. The output is not needed for the rest. */
    playing = true,
    outputLost = false,
    /** Why the run is ending by itself, from when that was told. A stop comes too late then. */
    toldWhy: SoundRunFailure | undefined,
    /** The browser took another input than the one that the run began with. */
    isAnotherInput = false,
    resume: (() => void) | undefined;

  const isSameInput = inputWatch(audioDeviceId);
  const tellWhy = (why: SoundRunFailure) => {
    if (signal.aborted || toldWhy) return;
    toldWhy = why;
    options.onEnding?.(why.message);
  };
  const end = () => {
    // Sends the note-off at once, before anything else can happen.
    void sampler?.cancel();
    ending.abort();
  };
  const fail = (why: SoundRunFailure) => {
    tellWhy(why);
    failure ??= toldWhy ?? why;
    end();
    return ENDED;
  };
  const checkGoingOn = () => {
    if (signal.aborted) throw ENDED;
  };
  /** Begins something only while the run goes on, and does not wait for it any longer than that. */
  const unlessEnded = async <T>(begin: () => Promise<T>) => {
    checkGoingOn();
    let leave!: () => void;
    const ended = new Promise<never>((_, reject) => {
      leave = () => reject(ENDED);
    });
    // Before it begins, because that alone can end the run.
    signal.addEventListener('abort', leave);
    try {
      return await Promise.race([begin(), ended]).finally(checkGoingOn);
    } finally {
      signal.removeEventListener('abort', leave);
    }
  };
  const progress = (value: SoundRunProgress) => {
    if (!signal.aborted) options.onProgress?.(value);
  };
  const finish = (sound: number, outcome: SoundOutcome) => {
    sounds[sound] = outcome;
    options.onSound?.(sound, outcome);
  };

  const heldUsage = () => ({
    count: held.length,
    bytes: held.reduce((sum, result) => sum + takeBytes(result), 0),
  });
  const refusal = (sampleRate: number, notes?: number) => {
    const { retained = { count: 0, bytes: 0 }, checkBytes } = inMemory(),
      own = heldUsage();
    return soundSpaceRefusal(settings, {
      notes,
      sampleRate,
      checkBytes,
      retained: { count: retained.count + own.count, bytes: retained.bytes + own.bytes },
    });
  };
  const createCapture = (callbacks: AutoCaptureCallbacks, request: AutoCaptureRequest) => {
    checkGoingOn();
    const own = {
      ...callbacks,
      onError: (message: string) => callbacks.onError(recorderText(message)),
    };
    const capture = options.createCapture(own, { ...request, held: heldUsage() }),
      { enableInput, start } = capture,
      dispose = capture.dispose.bind(capture);
    let closing: Promise<void> | undefined;
    // Any callback can end the run, also one between two steps of `AutoSampler`.
    capture.enableInput = async (deviceId, admit) => {
      checkGoingOn();
      return enableInput.call(capture, deviceId, (sampleRate, input) => {
        // For the whole run, so also from one sound to the next.
        isAnotherInput = !isSameInput(input);
        if (isAnotherInput) tellWhy({ code: 'input', sound: current, message: ANOTHER_INPUT });
        // It is not told on, or `AutoSampler` would judge it once more with what it knows itself.
        return !isAnotherInput && admit?.(sampleRate) !== false;
      });
    };
    capture.start = () => {
      checkGoingOn();
      start.call(capture);
    };
    // Whoever asks waits for the real end, so the input is free when the run is over.
    capture.dispose = () => (closing ??= dispose());
    return capture;
  };
  const send = (sound: number, message: number[]) => {
    if (!midi.isConnected()) throw fail({ code: 'midi-output', sound, message: OUTPUT_GONE });
    options.onSoundChange?.();
    // Asked last, so that nothing can come between the answer and the message.
    checkGoingOn();
    try {
      sentAnything = true;
      midi.send(message);
    } catch (reason) {
      throw fail({ code: 'midi-output', sound, message: sendText(textOf(reason)) });
    }
  };

  /** A sound that was played to its end needs no output, so it is still saved and listened to. */
  const outputGone = () => {
    outputLost = true;
    if (playing) fail({ code: 'midi-output', sound: current, message: OUTPUT_GONE });
  };

  /**
   * Gets the instrument to the next sound. The input is open meanwhile: without it, or without room
   * for a sound at its rate, nothing is sent, and it is noticed when it goes away during a wait.
   */
  const changeSound = async (sound: number) => {
    progress({ step: 'opening-input', sound });
    let opened = false,
      closed = false,
      refused: string | undefined;
    const input = createCapture(
      {
        onStatus: () => undefined,
        onTake: () => undefined,
        onError: (message) => {
          if (!closed) fail({ code: opened ? 'capture' : 'input', sound, message });
        },
      },
      { maxSeconds: autoSampleTakeSeconds(settings), addsTake: false },
    );
    try {
      opened = await unlessEnded(() =>
        input.enableInput(audioDeviceId, (sampleRate) => {
          refused = refusal(sampleRate);
          if (refused === undefined) return true;
          if (sentAnything) tellWhy({ code: 'capacity', sound, message: refused });
          else if (!signal.aborted) {
            problems = [{ field: 'space', message: refused }];
            options.onEnding?.(refused, true);
          }
          return false;
        }),
      );
      if (problems) {
        end();
        throw ENDED;
      }
      if (!opened)
        throw fail({
          code: refused === undefined ? 'input' : 'capacity',
          sound,
          message: isAnotherInput ? ANOTHER_INPUT : (refused ?? INPUT_CLOSED),
        });
      if (plan.changeBy === 'program') {
        for (const message of programMessages(plan.sounds[sound], settings.channel))
          send(sound, message);
        progress({ step: 'loading', sound });
        if (plan.loadingSeconds > 0) await unlessEnded(() => sleep(plan.loadingSeconds * 1000));
      } else if (sound > 0) {
        const changed = new Promise<void>((resolve) => {
          resume = resolve;
        });
        // Also when the run is stopped then: the user may have changed it already.
        options.onSoundChange?.();
        progress({ step: 'change-by-hand', sound });
        await unlessEnded(() => changed);
      }
    } finally {
      resume = undefined;
      // An error counts until the input is really closed.
      await input.dispose().catch((reason) => {
        fail({ code: 'capture', sound, message: closingText(textOf(reason)) });
      });
      closed = true;
    }
    checkGoingOn();
  };

  /** Plays the range once. Usable takes are in `held` afterwards, the other notes are returned. */
  const recordRange = async (sound: number) => {
    const omitted: SoundNote[] = [],
      totalNotes = validateAutoSampleSettings(settings).length,
      { name } = plan.sounds[sound];
    const rates: number[] = [],
      facts: RangeFacts = { name, rates };
    let playedNotes = 0,
      over = false,
      reported: string | undefined;
    const tellProgress = () => progress({ step: 'recording', sound, playedNotes, totalNotes }),
      played = () => {
        playedNotes += 1;
        sounds[sound] = { status: 'unfinished', name, playedNotes, totalNotes };
        tellProgress();
      },
      /** The recorder has closed a note, and nothing more is sent for it. */
      recorded = () => {
        if (playedNotes === totalNotes - 1) playing = false;
      };
    const own = new AutoSampler({
      createCapture: (callbacks, request) => {
        const capture = createCapture(
            {
              ...callbacks,
              onTake: (take) => {
                recorded();
                callbacks.onTake(take);
              },
              onSilence: (silence) => {
                recorded();
                callbacks.onSilence?.(silence);
              },
              onError: (message) => {
                facts.recorder ??= message;
                callbacks.onError(message);
                // The range is complete, but something is wrong with the input. Go no further.
                if (over) fail({ code: 'capture', sound, message });
              },
            },
            request,
          ),
          { enableInput } = capture;
        capture.enableInput = (deviceId, admit) =>
          enableInput(deviceId, (sampleRate) => {
            rates.push(sampleRate);
            return admit?.(sampleRate) !== false;
          });
        return capture;
      },
      admit: ({ sampleRate, notes }) => refusal(sampleRate, notes),
      midi: {
        isConnected: midi.isConnected,
        noteOn: (note, velocity, channel) => {
          checkGoingOn();
          sentAnything = true;
          try {
            midi.send([0x90 | (channel - 1), note, velocity]);
          } catch (reason) {
            facts.output = textOf(reason);
            throw reason;
          }
        },
        noteOff: (note, channel) => {
          try {
            midi.send([0x80 | (channel - 1), note, 0]);
          } catch (reason) {
            facts.output = textOf(reason);
            stuckNote = stuckNoteText(note, facts.output);
            throw reason;
          }
          if (midi.isConnected()) return;
          // Browsers take messages for an output that is gone, and drop them.
          stuckNote = stuckNoteText(note, 'The output is disconnected.');
          throw new Error(OUTPUT_GONE);
        },
      },
      sleep,
      onWaiting: (note, waiting) => {
        if (waiting) progress({ step: 'waiting-for-quiet', sound, note });
        else tellProgress();
      },
      onTake: (result) => {
        if (result.selected) held.push(result);
        else
          omitted.push({
            note: result.rootNote,
            diagnostics: kindsOf(result.diagnostics),
            messages: result.diagnostics.map(noteText),
          });
        played();
      },
      onSilent: (note) => {
        omitted.push({ note, diagnostics: ['silent'], messages: ['No sound was heard.'] });
        played();
      },
      onEnding: (failure) =>
        tellWhy({ ...failure, sound, message: rangeFailureText(failure, facts) }),
      // Not only from the recorder. Whatever it is, it is no success.
      onError: (message) => (reported ??= message),
    });
    sampler = own;
    tellProgress();
    // A sampler that was cancelled before it runs would run all the same.
    checkGoingOn();
    const outcome = await own.run(settings, audioDeviceId);
    over = true;
    checkGoingOn();
    if (outcome.status === 'failed')
      throw fail({
        ...outcome.failure,
        sound,
        message: isAnotherInput ? ANOTHER_INPUT : rangeFailureText(outcome.failure, facts),
      });
    // Whatever was reported as an error is one, also when all notes seem to be there.
    if (outcome.status !== 'completed' || reported !== undefined)
      throw fail({
        code: 'capture',
        sound,
        message: facts.recorder ?? reported ?? 'Recording ended before all notes were played.',
      });
    return omitted;
  };

  /** Compares the sound in `held` with the one before it, and remembers it for the next one. */
  const likeness = (sound: number) => {
    const { name } = plan.sounds[sound],
      last = before,
      prints = new Map(
        held.map(({ rootNote, take, diagnostics }) => [
          rootNote,
          // An earlier sound that rings on in both would make them alike.
          mayBeAnotherSound(kindsOf(diagnostics)) ? undefined : soundPrint(take),
        ]),
      );
    before = { name, prints };
    if (!last) return undefined;
    const of = [...prints.keys()];
    return soundLikenessText({
      name,
      other: last.name,
      notes: of.filter((note) => isSameSound(prints.get(note), last.prints.get(note))),
      of,
      changeBy: plan.changeBy,
      channel: settings.channel,
      last: sound === plan.sounds.length - 1,
    });
  };

  /** Listens to the takes in `held`, for as long as the run goes on. Nothing depends on it. */
  const checkNotes = async (sound: number, saved: SoundOutcome & { status: 'saved' }) => {
    progress({ step: 'checking-notes', sound });
    const heard = new Map<string, NoteComparison>();
    const known = new Set(
      saved.correctable.takes.flatMap(({ id, comparison }) => (comparison ? [id] : [])),
    );
    for (const { take, rootNote } of held) {
      if (signal.aborted) break;
      if (known.has(take.id)) continue;
      try {
        heard.set(take.id, await compare(take.audioBuffer, rootNote, { signal }));
      } catch {
        // Not known when the run has ended, and otherwise not to be told.
        if (!signal.aborted) heard.set(take.id, { kind: 'unclear' });
      }
    }
    const { correctable } = saved,
      takes = correctable.takes.map((take) => ({
        ...take,
        comparison: take.comparison ?? heard.get(take.id),
      }));
    if (heard.size) finish(sound, { ...saved, correctable: { ...correctable, takes } });
  };

  const recordSound = async (sound: number) => {
    const { name } = plan.sounds[sound];
    sounds[sound] = {
      status: 'unfinished',
      name,
      playedNotes: 0,
      totalNotes: validateAutoSampleSettings(settings).length,
    };
    try {
      await changeSound(sound);
      const omitted = await recordRange(sound);
      if (!held.length) {
        finish(sound, { status: 'skipped', name, omitted });
        return;
      }
      progress({ step: 'saving', sound });
      checkGoingOn();
      const saved = await saveSound({
        name,
        otherNames: plan.sounds.filter((_, other) => other !== sound).map((other) => other.name),
        takes: held.map(({ take, rootNote }) => ({
          id: take.id,
          rootNote,
          audioBuffer: take.audioBuffer,
        })),
        midiNoteMapping,
        signal,
      });
      if (saved.status === 'failed') throw fail({ code: 'storage', sound, message: saved.message });
      if (saved.status === 'stopped') throw ENDED;
      const remark = signal.aborted ? undefined : likeness(sound);
      // Also when the run was stopped meanwhile: this is what the storage says happened.
      const outcome: SoundOutcome = {
        status: 'saved',
        name,
        presetId: saved.presetId,
        savedName: saved.name,
        notes: held.map(({ take, rootNote, diagnostics }) => ({
          note: rootNote,
          takeId: take.id,
          diagnostics: kindsOf(diagnostics),
          messages: diagnostics.map(noteText),
        })),
        omitted,
        ...(remark !== undefined && { remark }),
        correctable: {
          presetId: saved.presetId,
          name: saved.name,
          revision: saved.revision,
          midiNoteMapping,
          takes: held.map(({ take, rootNote, diagnostics }) => {
            const comparison = believedComparison(kindsOf(diagnostics), undefined);
            return {
              id: take.id,
              name: midiNoteToString(rootNote, midiNoteMapping),
              nameGiven: 'app',
              rootNote,
              sentNote: rootNote,
              run: sound,
              ...(comparison && { comparison }),
            };
          }),
        },
      };
      finish(sound, outcome);
      await checkNotes(sound, outcome);
    } finally {
      held.length = 0;
    }
  };

  const stop = (how: SoundStopReason = 'user') => {
    if (!signal.aborted) {
      if (toldWhy) fail(toldWhy);
      else if (!problems) stopReason = how;
      end();
    }
    return done;
  };
  const visibility = () => {
      if (document.hidden) void stop('hidden');
    },
    leaving = () => void stop('left');

  /** What the run has taken, each with how to give it back. */
  const taken: Array<() => void> = [];
  /** Takes what the run needs, or tells why it must not start. */
  const prepare = (): SoundPlanProblem[] => {
    const found = soundPlanProblems(plan, settings, inMemory());
    if (found.length) return found;
    if (!midi.isConnected())
      return [{ field: 'output', message: 'Choose a connected MIDI output before starting.' }];
    const busy = recordings.current(),
      recording = recordings.acquire('several-sounds');
    if (!recording) return [{ field: 'input', message: RECORDING_BUSY[busy ?? 'recorder'] }];
    taken.push(() => recording.release());
    const output = routes.acquire(outputId, 'autosampling');
    if (!output) return [{ field: 'output', message: 'Something else is using this MIDI output.' }];
    taken.push(() => output.release());
    taken.push(() => document.removeEventListener('visibilitychange', visibility));
    document.addEventListener('visibilitychange', visibility);
    taken.push(() => window.removeEventListener('pagehide', leaving));
    window.addEventListener('pagehide', leaving);
    taken.push(midi.onDisconnect(outputGone));
    return [];
  };
  const unexpected = (reason: unknown) =>
    fail({
      code: 'unexpected',
      sound: Math.min(current, plan.sounds.length - 1),
      message: textOf(reason),
    });

  const run = async (): Promise<MultiSoundOutcome> => {
    try {
      const found = prepare();
      if (found.length) problems = found;
      else {
        // The caller has the run by then, so that it can be stopped from the first event on.
        await Promise.resolve();
        visibility();
        for (; current < plan.sounds.length; current += 1) {
          checkGoingOn();
          // Also when it is there again: the instrument may have been off in between.
          if (outputLost) throw fail({ code: 'midi-output', sound: current, message: OUTPUT_GONE });
          playing = true;
          await recordSound(current);
        }
      }
    } catch (reason) {
      if (reason !== ENDED) unexpected(reason);
    }
    for (const giveBack of taken)
      try {
        giveBack();
      } catch (reason) {
        // The rest is given back all the same.
        unexpected(reason);
      }
    if (problems) {
      // Without a sound there is no first one, and this may be the problem.
      const [first] = plan.sounds;
      if (first) sounds[0] = { status: 'not-started', name: first.name };
      return { status: 'refused', problems, sounds };
    }
    const stuck = stuckNote === undefined ? {} : { stuckNote };
    if (stopReason)
      return {
        status: 'stopped',
        reason: stopReason,
        sounds,
        ...(failure && { failure }),
        ...stuck,
      };
    if (failure) return { status: 'failed', failure, sounds, ...stuck };
    return { status: 'completed', sounds };
  };
  const done = run();
  return { done, stop, soundChanged: () => resume?.() };
}
