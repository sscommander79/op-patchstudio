import type { FadeRequest, QuietRequest, QuietResult } from './listening';
import { closeContext } from './closeContext';
import type { CaptureOptions, CompletedSilence, CompletionReason } from './captureCore';
import type { OpenedInput } from './openedInput';

export const RECORDING_LIMITS = { takes: 32, ownedBytes: 256 * 1024 * 1024, flushMs: 500 } as const;

/** A browser can leave a call for an input unanswered for good. Its permission question may. */
const INPUT_LIMITS = {
  /** From the permission until the input is open, with the last chance at its end. */
  openMs: 20_000,
  lastChanceMs: 1_000,
} as const;

/** Left out by a recorder that cannot tell. Infinite when the wall clock was set back meanwhile. */
export interface CaptureClockGap {
  /** Time for which the audio clock stood still, as far as it was still missing at the end. */
  clockGapSeconds?: number;
  /** The most that was missing at any moment since the note was marked. */
  greatestClockGapSeconds?: number;
}

export interface SessionTake extends CaptureClockGap {
  id: string;
  audioBuffer: AudioBuffer;
  frames: number;
  sampleRate: number;
  channels: number;
  actualPreRollFrames: number;
  completionReason: CompletionReason;
  sourceStartFrame?: number;
  sourceEndFrame?: number;
  /** How many of the frames were recorded before the note was played, if that was marked. */
  framesBeforeNote?: number;
  /** How many of the frames were recorded before the note was released, if that was marked. */
  framesBeforeRelease?: number;
}

/** The capture ran to its end and the input delivered nothing but digital silence. */
export interface SessionSilence extends CompletedSilence, CaptureClockGap {
  sampleRate: number;
}

export interface CaptureClockSnapshot {
  audioTime: number;
  sampleRate: number;
  performanceTime: number;
}

export interface CaptureStatus {
  state:
    | 'idle'
    | 'requesting-permission'
    | 'monitoring'
    | 'armed'
    | 'recording'
    | 'waiting-for-quiet'
    | 'capacity-full'
    | 'stopped'
    | 'error'
    | 'closed';
  sampleRate?: number;
  channels?: number;
  settingsReported?: boolean;
  elapsedFrames?: number;
  peaks?: number[];
}

interface CaptureSessionDependencies {
  mediaDevices: MediaDevices;
  createContext: (sampleRate?: number) => AudioContext;
  createWorkletNode: (context: AudioContext, options: AudioWorkletNodeOptions) => AudioWorkletNode;
  workletUrl: string;
  capture?: Omit<CaptureOptions, 'sampleRate' | 'channels'>;
  onStatus?: (status: CaptureStatus) => void;
  onTake?: (take: SessionTake) => void | Promise<void>;
  /** Only automatic capture listens; a silent manual recording is simply discarded. */
  onSilence?: (silence: SessionSilence) => void;
  onError?: (message: string) => void;
  getRetainedUsage?: () => { count: number; bytes: number };
  /**
   * False for a take that does not make the review tray fuller: a sound check, or a retry that
   * replaces the take it repeats. Then only the space it needs decides.
   */
  addsTake?: boolean;
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (timer: number) => void;
}

interface ProcessorTakeMessage {
  type: 'take';
  take: {
    frames: number;
    startFrame: number;
    endFrame: number;
    preRollFrames: number;
    reason: CompletionReason;
    sampleRate: number;
    channels: Float32Array[];
    framesBeforeNote?: number;
    framesBeforeRelease?: number;
  } & CaptureClockGap;
}
type ProcessorMessage =
  | ProcessorTakeMessage
  | { type: 'silence'; silence: SessionSilence }
  | { type: 'quiet'; quiet: QuietResult }
  | { type: 'recording'; recordedFrames: number }
  | { type: 'note-marked' }
  | { type: 'stopped' }
  | { type: 'error'; message?: string }
  | { type: 'format'; channels: number; sampleRate: number }
  | { type: 'meter'; state: CaptureStatus['state']; recordedFrames: number; peaks: number[] };

interface SetupAttempt {
  generation: number;
  stream?: MediaStream;
  context?: AudioContext;
  source?: MediaStreamAudioSourceNode;
  node?: AudioWorkletNode;
  /** Ends the limit for its opening. */
  endLimit?: () => void;
  released: boolean;
  /** Settles when it is given up, so that nobody goes on waiting for the browser. */
  givenUp: Promise<void>;
  giveUp: () => void;
}

export function captureErrorMessage(reason: unknown) {
  const name = reason instanceof DOMException ? reason.name : (reason as { name?: string })?.name;
  if (name === 'NotAllowedError')
    return 'Microphone permission was denied. Allow input access in the browser, then retry.';
  if (name === 'NotFoundError')
    return 'No audio input was found. Connect an input or choose another device, then retry.';
  if (name === 'NotReadableError')
    return 'The selected input is in use or unavailable. Close other audio apps or reconnect it.';
  if (name === 'OverconstrainedError')
    return 'The selected device cannot provide a supported input. Choose a mono or stereo input.';
  return reason instanceof Error
    ? reason.message
    : 'Recording could not start. Check the input and retry.';
}

/** What the recorder says when it ends for one of these reasons. A run has its own words for them. */
export const CAPTURE_ENDED = {
  processor: 'The capture processor stopped. Re-enable the input to continue.',
  disconnected: 'The selected input disconnected. Reconnect it, then re-enable input.',
  interrupted: 'Audio capture was interrupted. Re-enable the input to continue.',
  notOpened:
    'The audio input did not open within 20 seconds. Reconnect it or choose another input, close other audio apps, then try again.',
  full: 'Recording capacity is full. Add or remove what was recorded before enabling input.',
  fullForMore: 'Recording capacity is full. Add or remove what was recorded before recording more.',
} as const;

function stopTracks(stream: MediaStream | undefined) {
  stream?.getTracks().forEach((track) => track.stop());
}

const hasEnded = (track: MediaStreamTrack) => track.readyState === 'ended';

function errorIdentity(reason: unknown) {
  const error = reason as { name?: string; message?: string };
  const name = error?.name && error.name !== 'Error' ? `${error.name}: ` : '';
  return `${name}${error?.message || String(reason)}`;
}

export class CaptureSession {
  status: CaptureStatus = { state: 'idle' };
  private generation = 0;
  private stream?: MediaStream;
  private track?: MediaStreamTrack;
  private context?: AudioContext;
  private source?: MediaStreamAudioSourceNode;
  private node?: AudioWorkletNode;
  private setupAttempt?: SetupAttempt;
  private stopOperation?: Promise<void>;
  private stopResolver?: () => void;
  private forceStopResolver?: () => void;
  private stopTimer?: number;
  private quietResolver?: (result: QuietResult) => void;
  private noteMarkResolver?: () => void;
  private processorStopped = false;
  private pendingMaterializations = 0;
  private flushTimedOut = false;
  private terminalError = false;
  private disposed = false;
  /** The contexts that are being closed. */
  private readonly closings = new Set<Promise<void>>();
  private readonly processorError = () => {
    void this.fail(CAPTURE_ENDED.processor);
  };
  private readonly trackEnded = () => {
    void this.fail(CAPTURE_ENDED.disconnected);
  };
  private readonly contextState = () => {
    if (this.context && this.context.state !== 'running') void this.fail(CAPTURE_ENDED.interrupted);
  };

  private readonly deps: CaptureSessionDependencies;
  constructor(deps: CaptureSessionDependencies) {
    this.deps = deps;
  }

  async enumerateInputs() {
    if (!this.deps.mediaDevices?.enumerateDevices) return [];
    const generation = this.generation;
    const devices = await this.deps.mediaDevices.enumerateDevices();
    if (generation !== this.generation || this.disposed) return [];
    let ordinal = 0;
    return devices
      .filter((device) => device.kind === 'audioinput')
      .map((device) => ({
        deviceId: device.deviceId,
        label: device.label || `Input ${++ordinal}`,
        groupId: device.groupId,
      }));
  }

  /**
   * `admit` is asked as soon as the real input rate is known, and is told which input it is. If it
   * returns false the input is closed again without an error, because the caller already knows why.
   */
  async enableInput(deviceId: string, admit?: (sampleRate: number, input: OpenedInput) => boolean) {
    if (this.disposed) this.disposed = false;
    this.terminalError = false;
    const generation = ++this.generation;
    const replacedStop = this.stopOperation;
    this.forceStopResolver?.();
    if (this.stopOperation === replacedStop) this.stopOperation = undefined;
    await this.releaseGraph(false);
    if (generation !== this.generation) return false;
    this.setStatus({ state: 'requesting-permission' });
    let giveUp!: () => void;
    const givenUp = new Promise<void>((resolve) => {
      giveUp = resolve;
    });
    const attempt: SetupAttempt = { generation, released: false, givenUp, giveUp };
    this.setupAttempt = attempt;
    /** Waits for an answer of the browser, but not after the attempt was given up. */
    const answered = (answer: Promise<unknown>) => Promise.race([answer, givenUp]);
    try {
      const permission = this.deps.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: false,
        },
      });
      await answered(
        permission.then((granted) => {
          // An answer that nobody waits for any longer must not leave the input open.
          if (attempt.released) stopTracks(granted);
          else attempt.stream = granted;
        }),
      );
    } catch (reason) {
      if (this.setupAttempt === attempt) this.setupAttempt = undefined;
      if (generation !== this.generation) return false;
      return this.reject(
        `Requesting audio input failed (${errorIdentity(reason)}). ${captureErrorMessage(reason)}`,
      );
    }
    const { stream } = attempt;
    if (attempt.released || !stream) return false;
    if (generation !== this.generation || this.disposed) {
      await this.releaseSetupAttempt(attempt);
      return false;
    }
    const tracks = stream.getAudioTracks();
    if (tracks.length !== 1) {
      await this.releaseSetupAttempt(attempt);
      return this.reject('Choose a stream with exactly one audio input track.');
    }
    const track = tracks[0],
      settings = track.getSettings();
    const opened = { deviceId: settings.deviceId, groupId: settings.groupId, label: track.label };
    const reportedRate = settings.sampleRate;
    const reportedChannels = settings.channelCount;
    if (reportedRate !== undefined && (reportedRate < 8_000 || reportedRate > 96_000)) {
      await this.releaseSetupAttempt(attempt);
      return this.reject('The selected input sample rate is outside the supported 8–96 kHz range.');
    }
    if (reportedChannels !== undefined && (reportedChannels < 1 || reportedChannels > 2)) {
      await this.releaseSetupAttempt(attempt);
      return this.reject(
        'Choose a mono or stereo input. Multichannel capture is not yet supported.',
      );
    }
    if (reportedRate !== undefined && admit && !admit(reportedRate, opened)) {
      await this.releaseSetupAttempt(attempt);
      if (generation === this.generation) this.setStatus({ state: 'stopped' });
      return false;
    }
    const retained = this.deps.getRetainedUsage?.() ?? { count: 0, bytes: 0 };
    // The processor discovers the delivered layout, which may differ from track settings.
    // Without a reported rate the bytes are only checked below, once the context has told it.
    if (
      this.trayIsFull(retained.count) ||
      (reportedRate !== undefined &&
        retained.bytes + this.reservationBytes(reportedRate, 2) > RECORDING_LIMITS.ownedBytes)
    ) {
      await this.releaseSetupAttempt(attempt);
      return this.reject(CAPTURE_ENDED.full);
    }
    attempt.endLimit = this.limitOpening();
    // From here on, because an input that goes while it opens tells it only once.
    track.addEventListener('ended', this.trackEnded);
    if (hasEnded(track)) {
      await this.fail(CAPTURE_ENDED.disconnected);
      return false;
    }
    let context: AudioContext | undefined;
    let stage = 'creating the audio capture context';
    try {
      context = this.deps.createContext(reportedRate);
      attempt.context = context;
      if (context.sampleRate < 8_000 || context.sampleRate > 96_000)
        throw new Error('The browser capture rate is outside the supported 8–96 kHz range.');
      if (reportedRate !== undefined && context.sampleRate !== reportedRate)
        throw new Error(
          `The browser could not preserve the reported ${reportedRate} Hz input rate.`,
        );
      if (reportedRate === undefined && admit && !admit(context.sampleRate, opened)) {
        await this.releaseSetupAttempt(attempt);
        if (generation === this.generation) this.setStatus({ state: 'stopped' });
        return false;
      }
      if (
        retained.bytes + this.reservationBytes(context.sampleRate, 2) >
        RECORDING_LIMITS.ownedBytes
      )
        throw new Error(CAPTURE_ENDED.full);
      if (context.state === 'running') {
        stage = 'suspending the audio capture context for graph setup';
        await answered(context.suspend());
      }
      if (generation !== this.generation || this.disposed) {
        await this.releaseSetupAttempt(attempt);
        return false;
      }
      stage = 'loading the local capture processor';
      await answered(context.audioWorklet.addModule(this.deps.workletUrl));
      if (generation !== this.generation || this.disposed) {
        await this.releaseSetupAttempt(attempt);
        return false;
      }
      stage = 'connecting the audio capture graph';
      const source = context.createMediaStreamSource(stream);
      const node = this.deps.createWorkletNode(context, {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        channelCountMode: 'max',
        channelInterpretation: 'discrete',
        processorOptions: {
          ...(this.deps.capture ?? { mode: 'manual' }),
          channels: reportedChannels,
        },
      });
      attempt.source = source;
      attempt.node = node;
      node.addEventListener('processorerror', this.processorError);
      const pendingMessages: ProcessorMessage[] = [];
      node.port.onmessage = (event) => {
        pendingMessages.push(event.data);
      };
      source.connect(node);
      node.connect(context.destination);
      stage = 'resuming the connected audio capture graph';
      await answered(context.resume());
      if (generation !== this.generation || this.disposed) {
        await this.releaseSetupAttempt(attempt);
        return false;
      }
      // Its event may still be on the way.
      if (hasEnded(track)) {
        await this.fail(CAPTURE_ENDED.disconnected);
        return false;
      }
      if (this.setupAttempt === attempt) this.setupAttempt = undefined;
      attempt.endLimit();
      attempt.stream = undefined;
      attempt.context = undefined;
      attempt.source = undefined;
      attempt.node = undefined;
      attempt.released = true;
      this.stream = stream;
      this.track = track;
      this.context = context;
      this.source = source;
      this.node = node;
      context.addEventListener('statechange', this.contextState);
      node.port.onmessage = (event) => {
        void this.handleMessage(event.data, generation);
      };
      this.setStatus({
        state: 'monitoring',
        sampleRate: context.sampleRate,
        channels: reportedChannels,
        settingsReported: reportedRate !== undefined,
      });
      for (const message of pendingMessages) {
        await this.handleMessage(message, generation);
        if (generation !== this.generation || this.disposed) return false;
      }
      return true;
    } catch (reason) {
      // Told before the cleaning up, which can take some seconds.
      if (generation === this.generation)
        this.reject(
          `${stage[0].toUpperCase()}${stage.slice(1)} failed (${errorIdentity(reason)}). ${captureErrorMessage(reason)}`,
        );
      await this.releaseSetupAttempt(attempt);
      return false;
    }
  }

  arm() {
    if (!this.node) throw new Error('Enable input before arming');
    this.node.port.postMessage({ type: 'arm' });
    this.setStatus({ ...this.status, state: 'armed' });
  }
  start() {
    if (!this.node) throw new Error('Enable input before recording');
    this.node.port.postMessage({ type: 'start' });
    this.setStatus({ ...this.status, state: 'recording' });
  }
  /** Listens to the input without recording it, until it is quiet or the wait runs out. */
  awaitQuiet(request: QuietRequest): Promise<QuietResult> {
    if (!this.node) throw new Error('Enable input before listening for quiet');
    this.quietResolver?.({ settled: false });
    return new Promise((resolve) => {
      this.quietResolver = resolve;
      this.node!.port.postMessage({ type: 'await-quiet', request });
    });
  }
  /** Resolves once the recorder has noted that the note is played from here on. */
  markNote(): Promise<void> {
    if (!this.node) throw new Error('Enable input before marking a note');
    this.noteMarkResolver?.();
    return new Promise((resolve) => {
      this.noteMarkResolver = resolve;
      this.node!.port.postMessage({ type: 'mark-note' });
    });
  }
  /** Has the recorder note that the note was released just now. */
  markRelease() {
    if (!this.node) throw new Error('Enable input before marking a release');
    this.node.port.postMessage({ type: 'mark-release' });
  }
  /** Leaves the end of the current take to the processor, which sees every frame. */
  finishWhenFaded(request: FadeRequest) {
    if (!this.node) throw new Error('Enable input before finishing a take');
    this.node.port.postMessage({ type: 'finish-when-faded', request });
  }
  clockSnapshot(): CaptureClockSnapshot {
    if (!this.context) throw new Error('Enable input before reading the capture clock');
    return {
      audioTime: this.context.currentTime,
      sampleRate: this.context.sampleRate,
      performanceTime: performance.now(),
    };
  }

  stop(): Promise<void> {
    if (this.stopOperation) return this.stopOperation;
    if (!this.node) {
      const generation = ++this.generation;
      this.forceStopResolver?.();
      const operation = (async () => {
        await this.releaseGraph(false);
        await this.closed();
        if (generation === this.generation && !this.disposed)
          this.setStatus({ state: this.terminalError ? 'error' : 'stopped' });
      })();
      this.stopOperation = operation;
      void operation.finally(() => {
        if (this.stopOperation === operation) this.stopOperation = undefined;
      });
      return operation;
    }
    const node = this.node;
    const generation = this.generation;
    const operation = (async () => {
      await new Promise<void>((resolve) => {
        let finished = false;
        const done = (force = false) => {
          if (
            finished ||
            (!force &&
              (!this.processorStopped || this.pendingMaterializations > 0) &&
              !this.flushTimedOut)
          )
            return;
          finished = true;
          this.stopResolver = undefined;
          this.forceStopResolver = undefined;
          resolve();
        };
        this.processorStopped = false;
        this.flushTimedOut = false;
        this.terminalError = false;
        this.stopResolver = done;
        node.port.postMessage({ type: 'stop' });
        this.forceStopResolver = () => done(true);
        const set = this.deps.setTimer ?? window.setTimeout;
        this.stopTimer = set(() => {
          if (generation !== this.generation || this.disposed) return;
          this.flushTimedOut = true;
          this.deps.onError?.(
            'Recording stopped before the unfinished recording could be sealed. The incomplete recording was discarded.',
          );
          done();
        }, RECORDING_LIMITS.flushMs);
      });
      if (generation !== this.generation || this.disposed) return;
      ++this.generation;
      await this.releaseGraph(false);
      if (!this.disposed)
        this.setStatus({ state: this.flushTimedOut || this.terminalError ? 'error' : 'stopped' });
    })();
    this.stopOperation = operation;
    void operation.finally(() => {
      if (this.stopOperation === operation) this.stopOperation = undefined;
    });
    return operation;
  }

  async dispose() {
    if (this.disposed) {
      await this.closed();
      return;
    }
    this.disposed = true;
    const generation = ++this.generation;
    this.forceStopResolver?.();
    await this.releaseGraph(true);
    await this.closed();
    if (generation === this.generation && this.disposed) this.setStatus({ state: 'closed' });
  }

  private async handleMessage(data: ProcessorMessage, generation: number) {
    if (generation !== this.generation || this.disposed) return;
    if (data?.type === 'stopped') {
      this.processorStopped = true;
      if (this.status.state === 'capacity-full') {
        ++this.generation;
        await this.releaseGraph(false);
      }
      this.stopResolver?.();
      return;
    }
    if (data?.type === 'error') {
      await this.fail(data.message || 'Capture processor failed');
      return;
    }
    if (data?.type === 'format') {
      if (data.channels < 1 || data.channels > 2 || data.sampleRate !== this.context?.sampleRate) {
        await this.fail('The input changed to an unsupported capture format.');
        return;
      }
      this.setStatus({ ...this.status, sampleRate: data.sampleRate, channels: data.channels });
      return;
    }
    if (data?.type === 'meter') {
      this.setStatus({
        ...this.status,
        state: data.state,
        elapsedFrames: data.recordedFrames,
        peaks: data.peaks,
      });
      this.node?.port.postMessage({ type: 'ack-meter' });
      return;
    }
    // The recorder's own word that it runs. Meter messages can be held up by the page's answers.
    if (data?.type === 'recording') {
      this.setStatus({ ...this.status, state: 'recording', elapsedFrames: data.recordedFrames });
      return;
    }
    if (data?.type === 'note-marked') {
      this.noteMarkResolver?.();
      this.noteMarkResolver = undefined;
      return;
    }
    if (data?.type === 'quiet') {
      const resolve = this.quietResolver;
      this.quietResolver = undefined;
      resolve?.(data.quiet);
      return;
    }
    if (data?.type === 'silence') {
      this.deps.onSilence?.(data.silence);
      return;
    }
    if (data?.type === 'take') {
      const take = data.take,
        channels = take?.channels;
      if (
        !Array.isArray(channels) ||
        !Number.isInteger(take.frames) ||
        take.frames < 1 ||
        take.frames > channels[0]?.length ||
        take.endFrame - take.startFrame !== take.frames ||
        channels.length < 1 ||
        channels.length > 2
      ) {
        await this.fail('The capture processor returned invalid take dimensions.');
        return;
      }
      const retained = this.deps.getRetainedUsage?.() ?? { count: 0, bytes: 0 };
      const transferredBytes = channels.reduce(
        (sum: number, channel: Float32Array) => sum + channel.byteLength,
        0,
      );
      const pcmBytes = take.frames * channels.length * 4,
        storedBytes = 24 + pcmBytes;
      const ringBytes =
        Math.round((this.deps.capture?.preRollSeconds ?? 0.25) * take.sampleRate) *
        channels.length *
        4;
      const peakOwnedBytes =
        retained.bytes +
        ringBytes +
        transferredBytes +
        pcmBytes +
        2 * storedBytes +
        transferredBytes;
      if (
        this.trayIsFull(retained.count) ||
        !Number.isSafeInteger(peakOwnedBytes) ||
        peakOwnedBytes > RECORDING_LIMITS.ownedBytes
      ) {
        await this.fail(CAPTURE_ENDED.fullForMore);
        return;
      }
      this.pendingMaterializations += 1;
      try {
        const audioBuffer = this.context!.createBuffer(
          channels.length,
          take.frames,
          take.sampleRate,
        );
        channels.forEach((channel: Float32Array, index: number) =>
          audioBuffer.copyToChannel(channel.subarray(0, take.frames), index),
        );
        const result: SessionTake = {
          id: crypto.randomUUID(),
          audioBuffer,
          frames: take.frames,
          sampleRate: take.sampleRate,
          channels: channels.length,
          actualPreRollFrames: take.preRollFrames,
          completionReason: take.reason,
          sourceStartFrame: take.startFrame,
          sourceEndFrame: take.endFrame,
          framesBeforeNote: take.framesBeforeNote,
          framesBeforeRelease: take.framesBeforeRelease,
          clockGapSeconds: take.clockGapSeconds,
          greatestClockGapSeconds: take.greatestClockGapSeconds,
        };
        await this.deps.onTake?.(result);
        if (generation === this.generation && !this.disposed) {
          const count = retained.count + this.addedTakes;
          const observed = this.deps.getRetainedUsage?.() ?? {
            count,
            bytes: retained.bytes + pcmBytes + storedBytes,
          };
          const after = {
            count: Math.max(observed.count, count),
            bytes: Math.max(observed.bytes, retained.bytes + pcmBytes + storedBytes),
          };
          if (
            this.trayIsFull(after.count) ||
            after.bytes + this.reservationBytes(take.sampleRate, channels.length) >
              RECORDING_LIMITS.ownedBytes
          ) {
            this.setStatus({ ...this.status, state: 'capacity-full' });
            this.node?.port.postMessage({ type: 'stop' });
          } else this.node?.port.postMessage({ type: 'ack-take' });
        }
      } catch (reason) {
        await this.fail(`Recorded take preparation failed: ${captureErrorMessage(reason)}`);
      } finally {
        this.pendingMaterializations = Math.max(0, this.pendingMaterializations - 1);
        this.stopResolver?.();
      }
    }
  }

  private reject(message: string) {
    this.setStatus({ state: 'error' });
    this.deps.onError?.(message);
    return false;
  }
  private async fail(message: string) {
    this.terminalError = true;
    this.deps.onError?.(message);
    ++this.generation;
    this.processorStopped = true;
    this.setStatus({ state: 'error' });
    this.forceStopResolver?.();
    await this.releaseGraph(true);
  }
  private setStatus(status: CaptureStatus) {
    this.status = status;
    this.deps.onStatus?.(status);
  }
  private get addedTakes() {
    return this.deps.addsTake === false ? 0 : 1;
  }
  private trayIsFull(count: number) {
    return count + this.addedTakes > RECORDING_LIMITS.takes;
  }
  private reservationBytes(rate: number, channels: number) {
    const maxFrames = Math.floor((this.deps.capture?.maxSeconds ?? 20) * rate),
      ringFrames = Math.round((this.deps.capture?.preRollSeconds ?? 0.25) * rate);
    const maxPcm = maxFrames * channels * 4,
      ring = ringFrames * channels * 4;
    return ring + 5 * maxPcm + 48;
  }
  /** Fails what is opening now when it takes too long. Returns how to end that. */
  private limitOpening() {
    const set = this.deps.setTimer ?? window.setTimeout,
      clear = this.deps.clearTimer ?? window.clearTimeout,
      { openMs, lastChanceMs } = INPUT_LIMITS;
    let timer: number;
    // In a page that was frozen the timer comes before the answers that were waiting. So these get
    // some time in a page that runs, and again when it was frozen just then.
    const lastChance = (again: boolean) => {
      const asked = performance.now();
      timer = set(() => {
        if (again && performance.now() - asked > 2 * lastChanceMs) lastChance(false);
        else void this.fail(CAPTURE_ENDED.notOpened);
      }, lastChanceMs);
    };
    timer = set(() => lastChance(true), openMs - lastChanceMs);
    return () => clear(timer);
  }
  private closeContext(context: AudioContext) {
    const closing = closeContext(context, this.deps);
    this.closings.add(closing);
    void closing.then(() => this.closings.delete(closing));
    return closing;
  }
  private async closed() {
    await Promise.all(this.closings);
  }
  private async releaseGraph(closePort: boolean) {
    this.quietResolver?.({ settled: false });
    this.quietResolver = undefined;
    this.noteMarkResolver?.();
    this.noteMarkResolver = undefined;
    const clear = this.deps.clearTimer ?? window.clearTimeout;
    if (this.stopTimer) {
      clear(this.stopTimer);
      this.stopTimer = undefined;
    }
    const attempt = this.setupAttempt,
      node = this.node,
      source = this.source,
      track = this.track,
      context = this.context,
      stream = this.stream;
    this.node = this.source = this.track = this.context = this.stream = undefined;
    const setupClosing = attempt ? this.releaseSetupAttempt(attempt) : undefined;
    if (track) track.removeEventListener('ended', this.trackEnded);
    if (node) node.removeEventListener('processorerror', this.processorError);
    if (context) context.removeEventListener('statechange', this.contextState);
    if (node) {
      node.port.onmessage = null;
      if (closePort) {
        try {
          node.port.postMessage({ type: 'close' });
        } catch {
          /* already closed */
        }
      }
      node.port.close();
      node.disconnect();
    }
    source?.disconnect();
    stopTracks(stream);
    const contextClosing = context ? this.closeContext(context) : undefined;
    if (setupClosing && contextClosing) await Promise.all([setupClosing, contextClosing]);
    else if (setupClosing) await setupClosing;
    else if (contextClosing) await contextClosing;
  }
  private async releaseSetupAttempt(attempt: SetupAttempt) {
    if (attempt.released) return;
    attempt.released = true;
    attempt.endLimit?.();
    attempt.giveUp();
    if (this.setupAttempt === attempt) this.setupAttempt = undefined;
    const stream = attempt.stream,
      context = attempt.context,
      source = attempt.source,
      node = attempt.node;
    attempt.stream = undefined;
    attempt.context = undefined;
    attempt.source = undefined;
    attempt.node = undefined;
    stream
      ?.getAudioTracks()
      .forEach((track) => track.removeEventListener('ended', this.trackEnded));
    if (node) {
      node.removeEventListener('processorerror', this.processorError);
      node.port.onmessage = null;
      try {
        node.port.postMessage({ type: 'close' });
      } catch {
        /* already closed */
      }
      node.port.close();
      node.disconnect();
    }
    source?.disconnect();
    stopTracks(stream);
    if (context) await this.closeContext(context);
  }
}
