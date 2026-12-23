import { autoSampleTakeSeconds } from './autoSampleCapacity';
import type { CaptureStatus, SessionSilence, SessionTake } from './captureSession';
import {
  LISTENING,
  couldBeNoise,
  fadeThreshold,
  isHeard,
  quietThreshold,
  type FadeRequest,
  type QuietRequest,
  type QuietResult,
} from './listening';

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
}
export interface AutoCapture {
  /** `admit` is asked once the real input rate is known; false closes the input again. */
  enableInput: (deviceId: string, admit?: (sampleRate: number) => boolean) => Promise<boolean>;
  start: () => void;
  /** A capture that cannot listen leaves both of these out and is given fixed timing. */
  awaitQuiet?: (request: QuietRequest) => Promise<QuietResult>;
  finishWhenFaded?: (request: FadeRequest) => void;
  stop: () => Promise<void>;
  dispose: () => Promise<void>;
}
export interface AutoSampleMidiOutput {
  isConnected: () => boolean;
  noteOn: (note: number, velocity: number, channel: number) => void;
  noteOff: (note: number, channel: number) => void;
}
export type TakeDiagnosticKind = 'silent' | 'clipped' | 'previous-sound' | 'tail-cut';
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
  onProgress?: (completed: number, total: number, note: number) => void;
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
  integer('Start note', settings.startNote, 0, 127);
  integer('End note', settings.endNote, 0, 127);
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
export function validateAutoSampleSettings(settings: AutoSampleSettings) {
  integer('Start note', settings.startNote, 0, 127);
  integer('End note', settings.endNote, 0, 127);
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
  if (
    settings.readinessTimeoutSeconds + settings.holdSeconds + settings.tailSeconds >
    AUTO_SAMPLE_LIMITS.captureSeconds
  )
    throw new Error(
      'Readiness, hold and release tail must fit within the 20 seconds allowed for one capture.',
    );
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
  'tail-cut': {
    severity: 'advisory',
    message:
      'The sound was still ringing when recording stopped, so its end may be cut off. Raise Release tail to record more of it.',
  },
};

/**
 * The two ends of a take. Undefined when it is too short to tell them from the note itself.
 * The end covers at most the later half of the tail, so a short tail is not judged by the held note.
 */
function measureEdges(take: SessionTake, tailSeconds: number) {
  const { startCheckSeconds, endCheckSeconds } = LISTENING,
    first = Math.round(startCheckSeconds * take.sampleRate),
    last = Math.round(
      Math.max(startCheckSeconds, Math.min(endCheckSeconds, tailSeconds / 2)) * take.sampleRate,
    );
  if (take.frames < first + last) return undefined;
  let start = 0,
    end = 0;
  for (let channel = 0; channel < take.audioBuffer.numberOfChannels; channel += 1) {
    const data = take.audioBuffer.getChannelData(channel);
    for (let frame = 0; frame < first; frame += 1) start = Math.max(start, Math.abs(data[frame]));
    for (let frame = take.frames - last; frame < take.frames; frame += 1)
      end = Math.max(end, Math.abs(data[frame]));
  }
  return { start, end };
}

/** `heard` carries the background noise from one note of a run to the next. */
function inspectTake(
  take: SessionTake,
  tailSeconds: number,
  heard: Heard,
  quietBefore: boolean | undefined,
) {
  let peak = 0,
    clipped = 0,
    total = 0;
  for (let channel = 0; channel < take.audioBuffer.numberOfChannels; channel += 1) {
    const data = take.audioBuffer.getChannelData(channel);
    for (let frame = 0; frame < take.frames; frame += 1) {
      const value = Math.abs(data[frame] || 0);
      peak = Math.max(peak, value);
      if (value >= 0.999) clipped += 1;
      total += 1;
    }
  }
  const kinds: TakeDiagnosticKind[] = [],
    edges = measureEdges(take, tailSeconds);
  // Without a wait for quiet, the moment before the note sounds is all there is to go by.
  if (quietBefore === undefined && edges && couldBeNoise(edges.start))
    heard.noise = Math.min(heard.noise ?? Infinity, edges.start);
  if (!isHeard(peak, heard.noise)) kinds.push('silent');
  if (total > 0 && clipped / total >= 0.01) kinds.push('clipped');
  if (
    quietBefore === false ||
    (quietBefore === undefined && edges && edges.start >= quietThreshold(heard.noise))
  )
    kinds.push('previous-sound');
  if (take.completionReason !== 'fade' && edges && edges.end >= fadeThreshold(peak, heard.noise))
    kinds.push('tail-cut');
  return kinds.map((kind): TakeDiagnostic => ({ kind, ...DIAGNOSTICS[kind] }));
}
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

/** What a run has learned about its input so far. */
interface Heard {
  /** Quietest background level measured before any note. */
  noise?: number;
  /** The last take ended in a full window of quiet. */
  endedQuiet?: boolean;
  /** A note was played, so a steady sound may now be that note and is no longer learned as noise. */
  played?: boolean;
}
const NOTICEABLE_WAIT_MS = 1_000;

export class AutoSampler {
  private generation = 0;
  private active?: { capture: AutoCapture; note?: number; channel: number };
  private runState?: {
    generation: number;
    abort: AbortController;
    heard: Heard;
    captureFailure?: AutoSampleFailure;
  };
  private readonly deps: Dependencies;
  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  /** Resolves with what happened to every note; only invalid settings reject. */
  async run(
    settings: AutoSampleSettings,
    deviceId: string,
    onlyNote?: number,
  ): Promise<AutoSampleRunOutcome> {
    if (this.runState) {
      const message = 'Automatic capture is already running.';
      this.deps.onError?.(message);
      return { status: 'failed', notes: [], failure: { code: 'busy', message } };
    }
    const notes = onlyNote === undefined ? validateAutoSampleSettings(settings) : [onlyNote];
    if (onlyNote !== undefined) {
      validateAutoSampleSettings({ ...settings, startNote: onlyNote, endNote: onlyNote });
    }
    const generation = ++this.generation,
      runState: NonNullable<AutoSampler['runState']> = {
        generation,
        abort: new AbortController(),
        heard: {},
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
          runState.heard,
        );
        if (generation !== this.generation) throw abortError();
        if ('silence' in result) {
          const { frames, sampleRate } = result.silence;
          outcomes.push({ kind: 'silent', note, frames, sampleRate });
          throw new AutoSampleError('silent', `MIDI note ${note} did not produce a complete take.`);
        }
        outcomes.push({
          kind: 'take',
          note,
          takeId: result.take.id,
          selected: result.selected,
          diagnostics: result.diagnostics.map((item) => item.kind),
        });
        this.deps.onTake?.(result);
        this.deps.onProgress?.(index + 1, notes.length, note);
        if (index < notes.length - 1) await this.wait(settings.settleSeconds * 1000, generation);
      }
      return { status: 'completed', notes: outcomes };
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === 'AbortError')
        return runState.captureFailure
          ? { status: 'failed', notes: outcomes, failure: runState.captureFailure }
          : { status: 'stopped', notes: outcomes };
      const message = reason instanceof Error ? reason.message : String(reason);
      this.deps.onError?.(message);
      return {
        status: 'failed',
        notes: outcomes,
        failure: {
          code: reason instanceof AutoSampleError ? reason.code : 'capture',
          note: current,
          message,
        },
      };
    } finally {
      if (this.runState === runState) this.runState = undefined;
    }
  }

  async cancel() {
    ++this.generation;
    this.runState?.abort.abort();
    await this.cleanupActive();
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
    heard: Heard,
  ): Promise<AutoSampleResult | { silence: SessionSilence }> {
    let opened = false,
      candidate: SessionTake | undefined,
      silence: SessionSilence | undefined,
      refusal: string | undefined,
      quietBefore: boolean | undefined,
      sealedResolve: (() => void) | undefined,
      readyResolve: (() => void) | undefined;
    const ready = new Promise<void>((resolve) => {
      readyResolve = resolve;
    });
    const sealed = new Promise<void>((resolve) => {
      sealedResolve = resolve;
    });
    const capture = this.deps.createCapture(
      {
        onStatus: (status) => {
          if (generation === this.generation && (status.elapsedFrames ?? 0) > 0) readyResolve?.();
        },
        onTake: (take) => {
          if (generation === this.generation) candidate = take;
          sealedResolve?.();
        },
        onSilence: (value) => {
          if (generation === this.generation) silence = value;
          sealedResolve?.();
        },
        onError: (message) => {
          if (generation !== this.generation) return;
          if (this.runState)
            this.runState.captureFailure = { code: opened ? 'capture' : 'input', note, message };
          this.deps.onError?.(message);
          void this.cancel();
        },
      },
      { maxSeconds: autoSampleTakeSeconds(settings) },
    );
    this.active = { capture, channel: settings.channel };
    try {
      opened = await capture.enableInput(deviceId, (sampleRate) => {
        refusal = this.deps.admit?.({ sampleRate, notes: remaining });
        return refusal === undefined;
      });
      // A run that was stopped, or whose capture already gave its reason, must not blame the input.
      this.assertCurrent(generation);
      if (!opened) {
        if (refusal !== undefined) throw new AutoSampleError('capacity', refusal);
        throw new AutoSampleError(
          'input',
          'Audio input could not be enabled. Check permission and the selected device, then retry.',
        );
      }
      const listening =
        settings.stopWhenFaded === true && !!capture.awaitQuiet && !!capture.finishWhenFaded;
      if (listening) quietBefore = await this.waitForQuiet(capture, note, settings, generation);
      capture.start();
      await this.withTimeout(
        ready,
        settings.readinessTimeoutSeconds * 1000,
        'No captured audio frames arrived before the readiness timeout.',
        generation,
      );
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
      heard.played = true;
      await this.wait(settings.holdSeconds * 1000, generation);
      const refused = this.releaseOwnedNote();
      if (refused)
        throw new AutoSampleError(
          'midi-output',
          `Note-off for MIDI note ${note} could not be sent, so it may still be sounding. Stop the note on the instrument, check the MIDI output, then retry. (${refused.message})`,
        );
      if (listening && settings.tailSeconds > 0) {
        capture.finishWhenFaded!({
          windowSeconds: LISTENING.fadeWindowSeconds,
          maxSeconds: settings.tailSeconds,
          noise: heard.noise,
        });
        // The recorder ends the take on its own clock. The timeout only covers a clock that froze.
        await this.withTimeout(
          sealed,
          (settings.tailSeconds + settings.readinessTimeoutSeconds) * 1000,
          `MIDI note ${note} did not produce a complete take.`,
          generation,
          'incomplete',
        );
      } else await this.wait(settings.tailSeconds * 1000, generation);
      await capture.stop();
      this.assertCurrent(generation);
      // Silence that ran into the length limit is a capture that never finished, like any other.
      heard.endedQuiet = (candidate?.completionReason ?? silence?.reason) === 'fade';
      if (silence && silence.reason !== 'length') return { silence };
      if (!candidate)
        throw new AutoSampleError(
          'incomplete',
          `MIDI note ${note} did not produce a complete take.`,
        );
      if (candidate.completionReason === 'length')
        throw new AutoSampleError(
          'incomplete',
          `MIDI note ${note} capture ended before its intended release tail.`,
        );
      const diagnostics = inspectTake(candidate, settings.tailSeconds, heard, quietBefore);
      return {
        take: candidate,
        rootNote: note,
        selected: !diagnostics.some((item) => item.severity === 'retry'),
        diagnostics,
        warnings: diagnostics.map((item) => item.message),
      };
    } finally {
      this.releaseOwnedNote();
      await capture.dispose().catch(() => undefined);
      if (this.active?.capture === capture) this.active = undefined;
    }
  }

  /** Listens until the previous sound is gone. False when it was still there at the limit. */
  private async waitForQuiet(
    capture: AutoCapture,
    note: number,
    settings: AutoSampleSettings,
    generation: number,
  ) {
    const heard = this.runState!.heard;
    let announced = false;
    const notice = window.setTimeout(() => {
      if (generation !== this.generation) return;
      announced = true;
      this.deps.onWaiting?.(note, true);
    }, NOTICEABLE_WAIT_MS);
    try {
      const { settled, noise } = await this.withTimeout(
        capture.awaitQuiet!({
          windowSeconds:
            heard.endedQuiet && heard.noise !== undefined
              ? LISTENING.briefWindowSeconds
              : LISTENING.fadeWindowSeconds,
          maxSeconds: LISTENING.quietWaitSeconds,
          noise: heard.noise ?? (heard.played ? 0 : undefined),
        }),
        (LISTENING.quietWaitSeconds + settings.readinessTimeoutSeconds) * 1000,
        'No captured audio frames arrived before the readiness timeout.',
        generation,
      );
      if (settled && noise !== undefined) heard.noise = Math.min(heard.noise ?? Infinity, noise);
      if (announced) this.deps.onWaiting?.(note, false);
      return settled;
    } finally {
      window.clearTimeout(notice);
    }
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
  private async wait(ms: number, generation: number) {
    if (ms > 0)
      await Promise.race([
        (
          this.deps.sleep ??
          ((value) => new Promise((resolve) => window.setTimeout(resolve, value)))
        )(ms),
        this.abortPromise(generation),
      ]);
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
  /** Tries once per note. Returns the error when the output refused; clean-up paths ignore it. */
  private releaseOwnedNote(): Error | undefined {
    const owned = this.active;
    if (owned?.note === undefined) return undefined;
    const note = owned.note;
    owned.note = undefined;
    try {
      this.deps.midi.noteOff(note, owned.channel);
      return undefined;
    } catch (reason) {
      return reason instanceof Error ? reason : new Error(String(reason));
    }
  }
  private async cleanupActive() {
    const owned = this.active;
    this.releaseOwnedNote();
    await owned?.capture.dispose().catch(() => undefined);
    if (this.active === owned) this.active = undefined;
  }
}
