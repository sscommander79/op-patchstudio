import { autoSampleTakeSeconds } from './autoSampleCapacity';
import type { CaptureStatus, SessionSilence, SessionTake } from './captureSession';
import {
  LISTENING,
  fadeThreshold,
  heardThreshold,
  isOnlyBackground,
  levelsBefore,
  quietThreshold,
  type FadeRequest,
  type QuietRequest,
  type QuietResult,
} from './listening';
import { inputWatch, type OpenedInput } from './openedInput';

export const AUTO_SAMPLE_LIMITS = { notes: 24, captureSeconds: 20 } as const;

export interface AutoSampleSettings {
  startNote: number;
  endNote: number;
  step: number;
  velocity: number;
  channel: number;
  holdSeconds: number;
  tailSeconds: number;
  settleSeconds: number;
  readinessTimeoutSeconds: number;
  /**
   * Wait for quiet before each note and end each take when its sound fades, with the release
   * tail as the maximum. Off or missing: fixed timing.
   */
  stopWhenFaded?: boolean;
}
export interface AutoCaptureCallbacks {
  onStatus: (status: CaptureStatus) => void;
  onTake: (take: SessionTake) => void;
  /** The capture completed, but the input stayed digitally silent throughout. */
  onSilence?: (silence: SessionSilence) => void;
  onError: (message: string) => void;
}
export interface AutoCaptureRequest {
  /** Longest take the recorder may make. Space was planned for exactly this. */
  maxSeconds: number;
  /** False when the take will not make the review tray fuller. */
  addsTake?: boolean;
}
export interface AutoCapture {
  /**
   * `admit` is asked once the real input rate is known; false closes the input again. It is told
   * which input was opened, as far as that is known.
   */
  enableInput: (
    deviceId: string,
    admit?: (sampleRate: number, input?: OpenedInput) => boolean,
  ) => Promise<boolean>;
  start: () => void;
  /**
   * A capture that cannot listen leaves both of these out. It is given fixed timing, and its takes
   * cannot be compared with what was sounding before the note.
   */
  awaitQuiet?: (request: QuietRequest) => Promise<QuietResult>;
  finishWhenFaded?: (request: FadeRequest) => void;
  /**
   * Resolves once the recorder has marked where the note begins. A capture without it has its
   * whole take judged as the note.
   */
  markNote?: () => Promise<void>;
  /** Has the recorder mark where the note was released. `finishWhenFaded` marks it as well. */
  markRelease?: () => void;
  stop: () => Promise<void>;
  dispose: () => Promise<void>;
}
export interface AutoSampleMidiOutput {
  isConnected: () => boolean;
  noteOn: (note: number, velocity: number, channel: number) => void;
  noteOff: (note: number, channel: number) => void;
}
export type TakeDiagnosticKind =
  | 'silent'
  | 'clipped'
  | 'previous-sound'
  | 'input-paused'
  | 'tail-cut';
export interface TakeDiagnostic {
  kind: TakeDiagnosticKind;
  /** 'retry': not usable as it is. 'advisory': usable, but worth knowing before keeping it. */
  severity: 'retry' | 'advisory';
  message: string;
}
export interface AutoSampleResult {
  take: SessionTake;
  rootNote: number;
  /** False when any diagnostic asks for a retry. */
  selected: boolean;
  diagnostics: TakeDiagnostic[];
  /** The diagnostics' messages, in the same order. */
  warnings: string[];
}
/** What became of one requested note. Holds no audio, so a long run can be summarised cheaply. */
export type AutoSampleNoteOutcome =
  | {
      kind: 'take';
      note: number;
      takeId: string;
      selected: boolean;
      diagnostics: TakeDiagnosticKind[];
    }
  | { kind: 'silent'; note: number; frames: number; sampleRate: number };
export type AutoSampleFailureCode =
  | 'busy'
  | 'capacity'
  | 'input'
  | 'readiness'
  | 'midi-output'
  | 'capture'
  | 'incomplete'
  | 'silent';
export interface AutoSampleFailure {
  code: AutoSampleFailureCode;
  note?: number;
  message: string;
}
/** `notes` lists the notes that completed, in the order they were played. */
export type AutoSampleRunOutcome =
  | { status: 'completed' | 'stopped'; notes: AutoSampleNoteOutcome[] }
  | { status: 'failed'; notes: AutoSampleNoteOutcome[]; failure: AutoSampleFailure };

interface Dependencies {
  createCapture: (callbacks: AutoCaptureCallbacks, request: AutoCaptureRequest) => AutoCapture;
  /**
   * Decides, at the real input rate and before each note is played, whether the notes still to
   * come fit. Returns the reason when they do not.
   */
  admit?: (request: { sampleRate: number; notes: number }) => string | undefined;
  /** True once a wait for the previous sound becomes noticeable, false when it is over. */
  onWaiting?: (note: number, waiting: boolean) => void;
  midi: AutoSampleMidiOutput;
  sleep?: (ms: number) => Promise<void>;
  onTake?: (result: AutoSampleResult) => void;
  /**
   * Given when notes without a sound are expected, as in a drum kit with empty keys. Such a note is
   * reported here instead of through `onTake`, and the run goes on. That covers digital silence, and
   * a take that holds nothing but the background that was measured before it. A sound that is only
   * very quiet is a take to retry, as always. Left out, silence ends the run.
   */
  onSilent?: (note: number, completed: number, total: number) => void;
  onProgress?: (completed: number, total: number, note: number) => void;
  /** Why the run will fail, before the input is closed, which can take some seconds. */
  onEnding?: (failure: AutoSampleFailure) => void;
  onError?: (message: string) => void;
}

function integer(name: string, value: number, min: number, max: number) {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < min || value > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
}
function seconds(name: string, value: number, min = 0) {
  if (!Number.isFinite(value) || value < min)
    throw new Error(`${name} must be at least ${min} seconds.`);
}
export function noteSequence(settings: Pick<AutoSampleSettings, 'startNote' | 'endNote' | 'step'>) {
  integer('Lowest note', settings.startNote, 0, 127);
  integer('Highest note', settings.endNote, 0, 127);
  integer('Step', settings.step, 1, 127);
  if (settings.startNote > settings.endNote)
    throw new Error('The note range must run from a lower note to a higher note.');
  const notes: number[] = [];
  for (
    let note = settings.startNote;
    note <= settings.endNote && notes.length <= AUTO_SAMPLE_LIMITS.notes;
    note += settings.step
  )
    notes.push(note);
  return notes;
}
/** Why these times, each good by itself, cannot be used together, and which of them is the longest. */
export function timesProblem({
  holdSeconds,
  tailSeconds,
  readinessTimeoutSeconds,
}: AutoSampleSettings) {
  const { captureSeconds } = AUTO_SAMPLE_LIMITS,
    together = holdSeconds + tailSeconds + readinessTimeoutSeconds;
  if (!(together > captureSeconds)) return undefined;
  const longest = Math.max(holdSeconds, tailSeconds, readinessTimeoutSeconds);
  return {
    setting:
      longest === holdSeconds
        ? ('holdSeconds' as const)
        : longest === tailSeconds
          ? ('tailSeconds' as const)
          : ('readinessTimeoutSeconds' as const),
    message: `Hold duration, Release tail and Audio readiness timeout are ${Number(together.toFixed(2))} seconds together. They must fit within the ${captureSeconds} seconds that one recording can take, so make one of them shorter.`,
  };
}
export function validateAutoSampleSettings(settings: AutoSampleSettings) {
  integer('Lowest note', settings.startNote, 0, 127);
  integer('Highest note', settings.endNote, 0, 127);
  integer('Step', settings.step, 1, 127);
  integer('Velocity', settings.velocity, 1, 127);
  integer('Channel', settings.channel, 1, 16);
  if (settings.startNote > settings.endNote)
    throw new Error('The note range must run from a lower note to a higher note.');
  seconds('Hold time', settings.holdSeconds);
  seconds('Release tail', settings.tailSeconds);
  seconds('Settling time', settings.settleSeconds);
  seconds('Readiness timeout', settings.readinessTimeoutSeconds, 0.1);
  const notes = noteSequence(settings);
  if (notes.length > AUTO_SAMPLE_LIMITS.notes)
    throw new Error(`Automatic capture is limited to ${AUTO_SAMPLE_LIMITS.notes} notes.`);
  const tooLong = timesProblem(settings);
  if (tooLong) throw new Error(tooLong.message);
  return notes;
}

const DIAGNOSTICS: Record<TakeDiagnosticKind, Omit<TakeDiagnostic, 'kind'>> = {
  silent: { severity: 'retry', message: 'Capture appears silent.' },
  clipped: { severity: 'retry', message: 'Capture appears clipped.' },
  'previous-sound': {
    severity: 'advisory',
    message:
      'The input was not quiet when this note started. The previous sound may still have been ringing.',
  },
  'input-paused': {
    severity: 'advisory',
    message:
      'The audio input paused for a moment during this note and then caught up. Listen for a gap in the sound before you keep it.',
  },
  'tail-cut': {
    severity: 'advisory',
    message:
      'Recording stopped before the sound had clearly ended, so its end may be cut off. Raise Release tail to record more of it.',
  },
};

const NOT_ABOVE_PREVIOUS =
  'The note was not clearly louder than what was already sounding before it. Stop that sound first.';

/** The loudest sample of each channel from one frame of a take up to another. */
function peaksBetween(take: SessionTake, from: number, to: number) {
  return Array.from({ length: take.audioBuffer.numberOfChannels }, (_, channel) => {
    const data = take.audioBuffer.getChannelData(channel);
    let peak = 0;
    for (let frame = from; frame < to; frame += 1)
      peak = Math.max(peak, Math.abs(data[frame] || 0));
    return peak;
  });
}
/** The first frame that can hold the note. What was recorded before it says nothing about it. */
const noteStart = (take: SessionTake) => Math.min(take.framesBeforeNote ?? 0, take.frames);
/** The loudest sample of the note itself on each channel. */
const notePeaks = (take: SessionTake) => peaksBetween(take, noteStart(take), take.frames);
/** The loudest sample of the note itself. */
export const notePeak = (take: SessionTake) => Math.max(0, ...notePeaks(take));

/** For how long the note had been quiet, without a break, when its take ended. */
function quietAtEnd(take: SessionTake, noise: number | undefined) {
  const from = noteStart(take),
    threshold = fadeThreshold(notePeak(take), noise);
  let last = from;
  for (let channel = 0; channel < take.audioBuffer.numberOfChannels; channel += 1) {
    const data = take.audioBuffer.getChannelData(channel);
    let frame = take.frames;
    while (frame > last && Math.abs(data[frame - 1] || 0) < threshold) frame -= 1;
    last = frame;
  }
  return (take.frames - last) / take.sampleRate;
}

/**
 * True when a take stopped before its sound had clearly ended. A take that listened for the end
 * needs the full window of quiet, or an echo could still follow. With fixed timing the user chose
 * the end, and a tail shorter than the window has no room for it: there only the last moments
 * count, so that not every such take is advised on. They cover at most the later half of the tail,
 * so that a short tail is not judged by the held note.
 */
function stoppedEarly(take: SessionTake, tailSeconds: number, quietSeconds: number) {
  if (take.completionReason === 'fade') return false;
  const { shortestEndCheckSeconds, endCheckSeconds, fadeWindowSeconds } = LISTENING;
  if (take.completionReason === 'tail' && tailSeconds >= fadeWindowSeconds)
    return quietSeconds < fadeWindowSeconds;
  const last = Math.max(shortestEndCheckSeconds, Math.min(endCheckSeconds, tailSeconds / 2));
  return (take.frames - noteStart(take)) / take.sampleRate >= 2 * last && quietSeconds < last;
}

/** `before` is what listening found before the note was recorded, if the capture could listen. */
function inspectTake(
  take: SessionTake,
  tailSeconds: number,
  noise: number | undefined,
  before: QuietResult | undefined,
  quietSeconds: number,
) {
  const from = noteStart(take),
    peak = notePeak(take),
    /** The note is played a moment after recording starts, or up to a second when that is slow. */
    lead = Math.max(0, ...peaksBetween(take, 0, from));
  let clipped = 0,
    total = 0;
  for (let channel = 0; channel < take.audioBuffer.numberOfChannels; channel += 1) {
    const data = take.audioBuffer.getChannelData(channel);
    for (let frame = from; frame < take.frames; frame += 1) {
      if (Math.abs(data[frame] || 0) >= 0.999) clipped += 1;
      total += 1;
    }
  }
  const kinds: TakeDiagnosticKind[] = [],
    ringing = before?.settled === false || lead >= quietThreshold(noise);
  // The noise is the same for the whole run. The level before this note may well be above it.
  if (peak < heardThreshold(Math.max(noise ?? 0, before?.level ?? 0, lead))) kinds.push('silent');
  if (total > 0 && clipped / total >= 0.01) kinds.push('clipped');
  if (ringing) kinds.push('previous-sound');
  if ((take.greatestClockGapSeconds ?? 0) > LISTENING.clockGapSeconds) kinds.push('input-paused');
  if (stoppedEarly(take, tailSeconds, quietSeconds)) kinds.push('tail-cut');
  return kinds.map(
    (kind): TakeDiagnostic => ({
      kind,
      ...DIAGNOSTICS[kind],
      ...(kind === 'silent' && ringing ? { message: NOT_ABOVE_PREVIOUS } : {}),
    }),
  );
}
const delay = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
function abortError() {
  return new DOMException('Automatic capture stopped.', 'AbortError');
}
class AutoSampleError extends Error {
  readonly code: AutoSampleFailureCode;
  constructor(code: AutoSampleFailureCode, message: string) {
    super(message);
    this.code = code;
  }
}

const isAbort = (reason: unknown) => reason instanceof DOMException && reason.name === 'AbortError';
const failureOf = (reason: unknown, note: number | undefined): AutoSampleFailure => ({
  code: reason instanceof AutoSampleError ? reason.code : 'capture',
  note,
  message: reason instanceof Error ? reason.message : String(reason),
});

/**
 * What a run knows about its input. Its rate, noise and background are set before its first note,
 * then frozen.
 */
interface RunInput {
  /** Whether an input that was opened is still the one that the run began with. */
  isSame: (input?: OpenedInput) => boolean;
  sampleRate?: number;
  /** Background noise. `measured` without a `noise` means that it could not be told. */
  noise?: number;
  /** The loudest of that background on each channel, also when it is too low to count as noise. */
  background?: readonly number[];
  measured?: boolean;
  /** The last take ended in a full window of quiet, so a short look will do before the next. */
  endedQuiet?: boolean;
}
/** Shown when the instrument may be left with a sounding note. */
const stuckNote = (note: number, reason: Error) =>
  `Note-off for MIDI note ${note} could not be sent, so it may still be sounding. Stop the note on the instrument, check the MIDI output, then retry. (${reason.message})`;
const kHz = (rate: number) => `${Number((rate / 1000).toFixed(1))} kHz`;
const NOTICEABLE_WAIT_MS = 1_000;
/** One step of a 16-bit file. */
const SMALLEST_STEP = 2 ** -15;

export class AutoSampler {
  /** True once the output has refused a note-off: that note may still be sounding. */
  noteMaySound = false;
  private generation = 0;
  private active?: { capture: AutoCapture; note?: number; channel: number };
  private runState?: {
    generation: number;
    abort: AbortController;
    input: RunInput;
    captureFailure?: AutoSampleFailure;
  };
  private readonly deps: Dependencies;
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /**
   * Resolves with what happened to every note; only invalid settings reject. `only` names the notes
   * to play, in that order, instead of the range in the settings.
   */
  async run(
    settings: AutoSampleSettings,
    deviceId: string,
    only?: number | readonly number[],
  ): Promise<AutoSampleRunOutcome> {
    if (this.runState) {
      const message = 'Automatic capture is already running.';
      this.deps.onError?.(message);
      return { status: 'failed', notes: [], failure: { code: 'busy', message } };
    }
    const notes =
      only === undefined
        ? validateAutoSampleSettings(settings)
        : typeof only === 'number'
          ? [only]
          : [...only];
    if (!notes.length || notes.length > AUTO_SAMPLE_LIMITS.notes)
      throw new Error(`Automatic capture needs 1 to ${AUTO_SAMPLE_LIMITS.notes} notes.`);
    if (only !== undefined)
      for (const note of notes)
        validateAutoSampleSettings({ ...settings, startNote: note, endNote: note });
    const generation = ++this.generation,
      runState: NonNullable<AutoSampler['runState']> = {
        generation,
        abort: new AbortController(),
        input: { isSame: inputWatch(deviceId) },
      },
      outcomes: AutoSampleNoteOutcome[] = [];
    let current: number | undefined;
    this.runState = runState;
    try {
      for (let index = 0; index < notes.length; index += 1) {
        if (generation !== this.generation) throw abortError();
        const note = notes[index];
        current = note;
        const result = await this.captureNote(
          generation,
          note,
          settings,
          deviceId,
          notes.length - index,
          runState.input,
        );
        if (generation !== this.generation) throw abortError();
        if ('silence' in result) {
          const { frames, sampleRate } = result.silence;
          outcomes.push({ kind: 'silent', note, frames, sampleRate });
          if (!this.deps.onSilent)
            throw new AutoSampleError(
              'silent',
              `MIDI note ${note} did not produce a complete recording.`,
            );
          this.deps.onSilent(note, index + 1, notes.length);
        } else {
          outcomes.push({
            kind: 'take',
            note,
            takeId: result.take.id,
            selected: result.selected,
            diagnostics: result.diagnostics.map((item) => item.kind),
          });
          this.deps.onTake?.(result);
          this.deps.onProgress?.(index + 1, notes.length, note);
        }
        if (index < notes.length - 1) await this.wait(settings.settleSeconds * 1000, generation);
      }
      return { status: 'completed', notes: outcomes };
    } catch (reason) {
      if (isAbort(reason))
        return runState.captureFailure
          ? { status: 'failed', notes: outcomes, failure: runState.captureFailure }
          : { status: 'stopped', notes: outcomes };
      const failure = failureOf(reason, current);
      this.deps.onError?.(failure.message);
      return { status: 'failed', notes: outcomes, failure };
    } finally {
      if (this.runState === runState) this.runState = undefined;
    }
  }

  /** Stops at once. Reports only a note that could not be released. */
  async cancel() {
    ++this.generation;
    this.runState?.abort.abort();
    const stuck = this.releaseOwnedNote();
    if (stuck) this.deps.onError?.(stuck);
    await this.disposeActive();
  }
  outputDisconnected() {
    void this.cancel();
  }

  private async captureNote(
    generation: number,
    note: number,
    settings: AutoSampleSettings,
    deviceId: string,
    remaining: number,
    input: RunInput,
  ): Promise<AutoSampleResult | { silence: Pick<SessionSilence, 'frames' | 'sampleRate'> }> {
    let opened = false,
      candidate: SessionTake | undefined,
      silence: SessionSilence | undefined,
      refusal: string | undefined,
      changedRate: number | undefined,
      isAnother = false,
      before: QuietResult | undefined,
      sealedResolve: (() => void) | undefined,
      arrivingResolve: (() => void) | undefined,
      recordingResolve: (() => void) | undefined;
    const arriving = new Promise<void>((resolve) => {
      arrivingResolve = resolve;
    });
    const recording = new Promise<void>((resolve) => {
      recordingResolve = resolve;
    });
    const sealed = new Promise<void>((resolve) => {
      sealedResolve = resolve;
    });
    const capture = this.deps.createCapture(
      {
        onStatus: (status) => {
          if (generation !== this.generation) return;
          if (status.peaks) arrivingResolve?.();
          if ((status.elapsedFrames ?? 0) > 0) recordingResolve?.();
        },
        onTake: (take) => {
          if (generation === this.generation) candidate = take;
          sealedResolve?.();
        },
        onSilence: (value) => {
          if (generation === this.generation) silence = value;
          sealedResolve?.();
        },
        onError: (reason) => {
          if (generation !== this.generation) return;
          const message = [reason, this.releaseOwnedNote()].filter(Boolean).join(' ');
          const failure: AutoSampleFailure = { code: opened ? 'capture' : 'input', note, message };
          if (this.runState) this.runState.captureFailure = failure;
          this.deps.onEnding?.(failure);
          this.deps.onError?.(message);
          void this.cancel();
        },
      },
      { maxSeconds: autoSampleTakeSeconds(settings) },
    );
    this.active = { capture, channel: settings.channel };
    try {
      // The browser's permission question has no time limit, so stopping must not wait for it.
      opened = await Promise.race([
        this.abortPromise(generation),
        capture.enableInput(deviceId, (sampleRate, opened) => {
          if (generation !== this.generation) return false;
          isAnother = !input.isSame(opened);
          if (isAnother) return false;
          input.sampleRate ??= sampleRate;
          if (input.sampleRate !== sampleRate) {
            changedRate = sampleRate;
            return false;
          }
          refusal = this.deps.admit?.({ sampleRate, notes: remaining });
          return refusal === undefined;
        }),
      ]);
      // A run that was stopped, or whose capture already gave its reason, must not blame the input.
      this.assertCurrent(generation);
      if (!opened) {
        if (refusal !== undefined) throw new AutoSampleError('capacity', refusal);
        if (isAnother)
          throw new AutoSampleError(
            'input',
            'The browser took another audio input than at the start of the run, so this note was not played. What was recorded is kept. Reconnect the input or choose the one you want, then record the remaining notes.',
          );
        if (changedRate !== undefined)
          throw new AutoSampleError(
            'input',
            `The audio input changed from ${kHz(input.sampleRate!)} to ${kHz(changedRate)} during the run. What was recorded is kept. Set the input back to ${kHz(input.sampleRate!)} or keep the new rate, then record the remaining notes.`,
          );
        throw new AutoSampleError(
          'input',
          'Audio input could not be enabled. Check permission and the selected device, then retry.',
        );
      }
      const listening = !!capture.awaitQuiet && !!capture.finishWhenFaded,
        stopWhenFaded = listening && settings.stopWhenFaded === true,
        late = 'No captured audio frames arrived before the readiness timeout.';
      // Audio is known to arrive before recording starts, so waiting for it is never in the take.
      if (listening)
        before = await this.listen(capture, note, settings, arriving, late, generation);
      capture.start();
      const startMs =
          (listening ? LISTENING.startConfirmSeconds : settings.readinessTimeoutSeconds) * 1000,
        notStarted = listening
          ? 'The recorder did not start in time, so the note was not played. Check the audio input, then retry.'
          : late,
        startBy = performance.now() + startMs;
      await this.withTimeout(recording, startMs, notStarted, generation);
      await this.markNote(capture, startBy, generation);
      if (!this.deps.midi.isConnected())
        throw new AutoSampleError(
          'midi-output',
          'The selected MIDI output disconnected. Reconnect it, then retry.',
        );
      try {
        this.deps.midi.noteOn(note, settings.velocity, settings.channel);
      } catch (reason) {
        throw new AutoSampleError(
          'midi-output',
          reason instanceof Error ? reason.message : String(reason),
        );
      }
      this.active.note = note;
      await this.wait(settings.holdSeconds * 1000, generation);
      const stuck = this.releaseOwnedNote();
      if (stuck) throw new AutoSampleError('midi-output', stuck);
      capture.markRelease?.();
      if (stopWhenFaded && settings.tailSeconds > 0) {
        capture.finishWhenFaded!({
          windowSeconds: LISTENING.fadeWindowSeconds,
          maxSeconds: settings.tailSeconds,
          noise: input.noise,
        });
        // The recorder ends the take on its own clock. The timeout only covers a clock that froze.
        await this.withTimeout(
          sealed,
          (settings.tailSeconds + LISTENING.takeOverheadSeconds) * 1000,
          `MIDI note ${note} did not produce a complete recording.`,
          generation,
          'incomplete',
        );
      } else await this.wait(settings.tailSeconds * 1000, generation);
      await capture.stop();
      this.assertCurrent(generation);
      const { clockGapSeconds: missing = 0, greatestClockGapSeconds: greatest = 0 } =
          candidate ?? silence ?? {},
        paused = (seconds: number, consequence: string) =>
          new AutoSampleError(
            'incomplete',
            Number.isFinite(seconds)
              ? `The audio input paused for about ${seconds.toFixed(1)} seconds during MIDI note ${note}, so ${consequence}. Record this note again.`
              : `The computer's clock was set back during MIDI note ${note}, so it is not known whether part of the sound is missing. Record this note again.`,
          ),
        // Nothing was heard, but the sound may have come and gone while the input stood still.
        unheard = () => paused(Math.max(missing, greatest), 'its sound may have been missed');
      // Silence that ran into the length limit is a capture that never finished, like any other.
      if (silence && silence.reason !== 'length') {
        if (Math.max(missing, greatest) > LISTENING.clockGapSeconds) throw unheard();
        return { silence };
      }
      if (!candidate)
        throw new AutoSampleError(
          'incomplete',
          `MIDI note ${note} did not produce a complete recording.`,
        );
      if (candidate.completionReason === 'length')
        throw new AutoSampleError(
          'incomplete',
          `MIDI note ${note} capture ended before its intended release tail.`,
        );
      if (missing > LISTENING.clockGapSeconds)
        throw paused(missing, 'part of the sound is missing');
      const quietSeconds = quietAtEnd(candidate, input.noise),
        diagnostics = inspectTake(
          candidate,
          settings.tailSeconds,
          input.noise,
          before,
          quietSeconds,
        ),
        found = (kind: TakeDiagnosticKind) => diagnostics.some((item) => item.kind === kind);
      if (found('silent') && found('input-paused')) throw unheard();
      // Quiet while the note was held says nothing about its echoes. How much of the take came
      // after the release is the recorder's to say: page timers and audio blocks do not line up.
      const { frames, sampleRate, framesBeforeRelease } = candidate,
        releasedSeconds =
          framesBeforeRelease === undefined
            ? settings.tailSeconds
            : (frames - framesBeforeRelease) / sampleRate;
      input.endedQuiet =
        candidate.completionReason === 'fade' ||
        Math.min(quietSeconds, releasedSeconds) >= LISTENING.fadeWindowSeconds;
      // An earlier sound that went on is no background: a soft note may be hidden in it, so unless
      // there is nothing that 16 bits can hold, that take is for the user to judge. Background may
      // also have come or gone since the first note, so it has to fit what was there just now too.
      const peaks = notePeaks(candidate);
      if (
        this.deps.onSilent &&
        (peaks.every((peak) => peak < SMALLEST_STEP) ||
          (!found('previous-sound') &&
            isOnlyBackground(peaks, input.background, before && levelsBefore(before))))
      )
        return { silence: { frames, sampleRate } };
      return {
        take: candidate,
        rootNote: note,
        selected: !diagnostics.some((item) => item.severity === 'retry'),
        diagnostics,
        warnings: diagnostics.map((item) => item.message),
      };
    } catch (reason) {
      const stuck = this.releaseOwnedNote(),
        error = stuck
          ? new AutoSampleError('midi-output', `${failureOf(reason, note).message} ${stuck}`)
          : reason;
      if (!isAbort(error)) this.deps.onEnding?.(failureOf(error, note));
      throw error;
    } finally {
      await capture.dispose().catch(() => undefined);
      if (this.active?.capture === capture) this.active = undefined;
    }
  }

  /**
   * Listens before the note is recorded: until the previous sound is gone or, with fixed timing,
   * just long enough to know what is there. Before the first note it also measures the noise.
   */
  private async listen(
    capture: AutoCapture,
    note: number,
    settings: AutoSampleSettings,
    arriving: Promise<void>,
    late: string,
    generation: number,
  ) {
    const input = this.runState!.input,
      { fadeWindowSeconds, briefWindowSeconds, quietWaitSeconds, noiseWindowSeconds } = LISTENING,
      waiting = settings.stopWhenFaded === true,
      windowSeconds = input.endedQuiet ? briefWindowSeconds : fadeWindowSeconds,
      inputStartSeconds = input.endedQuiet
        ? LISTENING.inputStartSeconds
        : LISTENING.carefulInputStartSeconds,
      maxSeconds = waiting
        ? quietWaitSeconds
        : input.measured
          ? windowSeconds
          : noiseWindowSeconds + windowSeconds;
    let announced = false;
    const notice = window.setTimeout(
      () => {
        if (generation !== this.generation) return;
        announced = true;
        this.deps.onWaiting?.(note, true);
      },
      NOTICEABLE_WAIT_MS + inputStartSeconds * 1000,
    );
    try {
      const quiet = capture.awaitQuiet!({
        windowSeconds,
        maxSeconds,
        inputStartSeconds,
        noise: input.measured ? (input.noise ?? 0) : undefined,
      });
      await this.withTimeout(
        Promise.race([arriving, quiet]),
        settings.readinessTimeoutSeconds * 1000,
        late,
        generation,
      );
      // The recorder keeps the time. This limit only covers a clock that froze.
      const limit =
          (inputStartSeconds +
            maxSeconds +
            LISTENING.listenAgainSeconds +
            LISTENING.takeOverheadSeconds) *
          1000,
        result = await this.withTimeout(quiet, limit, late, generation);
      if (!input.measured) {
        input.measured = true;
        input.noise = result.noise;
        if (result.noise !== undefined) input.background = levelsBefore(result);
      }
      if (announced) this.deps.onWaiting?.(note, false);
      return result;
    } finally {
      window.clearTimeout(notice);
    }
  }

  /**
   * Has the recorder mark where the note begins, just before it is played. The answer comes first,
   * so nothing recorded before the mark can be the note. A slow answer leaves a stretch between mark
   * and note in which another sound could pass for it, so only a prompt one lets the note be played.
   */
  private async markNote(capture: AutoCapture, startBy: number, generation: number) {
    if (!capture.markNote) return;
    const late =
      'The recorder did not confirm the start of the note in time, so the note was not played. Close other demanding apps, then retry.';
    for (let asked = performance.now(); asked < startBy; asked = performance.now()) {
      await this.withTimeout(capture.markNote(), startBy - asked, late, generation);
      if (performance.now() - asked <= LISTENING.noteMarkSeconds * 1000) return;
    }
    throw new AutoSampleError('readiness', late);
  }

  private assertCurrent(generation: number) {
    if (generation !== this.generation) throw abortError();
  }
  private abortPromise(generation: number) {
    const signal =
      this.runState?.generation === generation ? this.runState.abort.signal : undefined;
    return new Promise<never>((_, reject) => {
      if (!signal || signal.aborted) {
        reject(abortError());
        return;
      }
      signal.addEventListener('abort', () => reject(abortError()), { once: true });
    });
  }
  private async unlessStopped<T>(operation: Promise<T>, generation: number) {
    const value = await Promise.race([operation, this.abortPromise(generation)]);
    this.assertCurrent(generation);
    return value;
  }
  private async wait(ms: number, generation: number) {
    if (ms > 0) await this.unlessStopped((this.deps.sleep ?? delay)(ms), generation);
    this.assertCurrent(generation);
  }
  private async withTimeout<T>(
    operation: Promise<T>,
    ms: number,
    message: string,
    generation: number,
    code: AutoSampleFailureCode = 'readiness',
  ) {
    let timer: number | undefined;
    try {
      const value = await Promise.race([
        operation,
        this.abortPromise(generation),
        new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new AutoSampleError(code, message)), ms);
        }),
      ]);
      this.assertCurrent(generation);
      return value;
    } finally {
      if (timer !== undefined) window.clearTimeout(timer);
    }
  }
  /** Tries once per note. Returns what to tell the user when the output refused it. */
  private releaseOwnedNote(): string | undefined {
    const owned = this.active;
    if (owned?.note === undefined) return undefined;
    const note = owned.note;
    owned.note = undefined;
    try {
      this.deps.midi.noteOff(note, owned.channel);
      return undefined;
    } catch (reason) {
      this.noteMaySound = true;
      return stuckNote(note, reason instanceof Error ? reason : new Error(String(reason)));
    }
  }
  private async disposeActive() {
    const owned = this.active;
    await owned?.capture.dispose().catch(() => undefined);
    if (this.active === owned) this.active = undefined;
  }
}
