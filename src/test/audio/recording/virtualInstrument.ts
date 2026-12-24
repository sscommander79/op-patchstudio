import { vi } from 'vitest';
import {
  CaptureSession,
  type CaptureStatus,
  type SessionTake,
} from '../../../audio/recording/captureSession';
import type {
  AutoCapture,
  AutoCaptureCallbacks,
  AutoSampleMidiOutput,
} from '../../../audio/recording/autoSampler';

import type { FadeRequest, QuietRequest } from '../../../audio/recording/listening';

/**
 * Runs the real capture processor, core and session against synthetic sound. Only the browser
 * is replaced: one simulated clock drives both the audio blocks and the timers.
 */
const BLOCK = 128;
export interface PlayedNote {
  note: number;
  on: number;
  off?: number;
}
export interface VirtualInstrumentOptions {
  /** A function is asked again each time the input is opened. */
  sampleRate?: number | (() => number);
  /** What the browser tells of its track. Asked again each time the input is opened. */
  tells?: () => { deviceId?: string; groupId?: string; label?: string };
  channels?: number;
  /** One sample of everything the input hears at `frame`. */
  sound: (
    frame: number,
    notes: readonly PlayedNote[],
    sampleRate: number,
    /** Frame at which the input was opened last. */
    openedAt: number,
  ) => number;
  /** What the second channel hears instead. */
  secondChannel?: VirtualInstrumentOptions['sound'];
  /** How long the page takes to answer each meter message. */
  meterAcknowledgementSeconds?: number;
  /** How late the page receives each meter message. */
  meterDelaySeconds?: number;
  /** How late the page receives the recorder's word that it recorded its first frame. */
  startReportDelaySeconds?: number;
  /** How late the page receives the recorder's word that it marked a note, one for each time. */
  markAnswerDelaySeconds?: number[];
  /** How late the page receives the recorder's word that the input is quiet. */
  quietReportDelaySeconds?: number;
  /** How long an opened input delivers nothing at all, not even silence. */
  audioDelaySeconds?: number;
  /** Used by a capture that is created without a request. */
  capture?: { maxSeconds?: number };
  /** False for an input that omits its sample rate. */
  reportRate?: boolean;
  retained?: () => { count: number; bytes: number };
  /** Settles when the user answers the browser's microphone question; rejects when they refuse. */
  permission?: () => Promise<void>;
}
interface PortMessage {
  type: string;
  [key: string]: unknown;
}
interface FakePort {
  onmessage: ((event: { data: PortMessage }) => void) | null;
  postMessage: (data: PortMessage) => void;
  close: () => void;
}
interface Processor {
  process: (inputs: Float32Array[][], outputs: Float32Array[][]) => boolean;
}
type ProcessorConstructor = new (options: { processorOptions?: unknown }) => Processor;

const worklet = globalThis as unknown as {
  AudioWorkletProcessor: unknown;
  registerProcessor: unknown;
  currentFrame: number;
  sampleRate: number;
};
let constructor: ProcessorConstructor | undefined, nextPort: FakePort | undefined;

async function loadProcessor() {
  if (constructor) return constructor;
  worklet.AudioWorkletProcessor = class {
    port = nextPort;
  };
  worklet.registerProcessor = (_name: string, value: ProcessorConstructor) => {
    constructor = value;
  };
  await import('../../../audio/recording/captureProcessor');
  return constructor!;
}

export async function virtualInstrument(options: VirtualInstrumentOptions) {
  const Constructor = await loadProcessor();
  const readRate = () =>
    (typeof options.sampleRate === 'function' ? options.sampleRate() : options.sampleRate) ?? 8_000;
  let sampleRate = typeof options.sampleRate === 'function' ? 8_000 : readRate();
  const channels = options.channels ?? 1;
  let frame = 0,
    openedAt = 0,
    connected = true,
    /** Frame from which the input delivers again. */
    deliversFrom = 0,
    /** Time for which the audio clock still stands still. */
    stoppedSeconds = 0,
    /** Blocks that the audio clock makes up for at once when it goes on, and what they hold. */
    missedBlocks = 0,
    catchUp: 'sound' | 'zeros' | undefined,
    marksAnswered = 0,
    running: Processor | undefined;
  const notes: PlayedNote[] = [],
    midiLog: string[] = [],
    takes: SessionTake[] = [],
    statuses: CaptureStatus[] = [],
    toProcessor: string[] = [],
    requests: unknown[] = [],
    /** One per answered permission question, with whether the page let go of the input again. */
    inputs: Array<{ stop: ReturnType<typeof vi.fn> }> = [],
    waits: QuietRequest[] = [],
    fades: FadeRequest[] = [];
  const midi: AutoSampleMidiOutput = {
    isConnected: () => connected,
    noteOn: (note) => {
      midiLog.push(`on:${note}`);
      notes.push({ note, on: frame });
    },
    noteOff: (note) => {
      midiLog.push(`off:${note}`);
      const playing = notes.find((item) => item.note === note && item.off === undefined);
      if (playing) playing.off = frame;
    },
  };
  const createCapture = (
    callbacks: AutoCaptureCallbacks,
    request?: { maxSeconds?: number },
  ): AutoCapture => {
    requests.push(request);
    if (typeof options.sampleRate === 'function') sampleRate = readRate();
    const { label, ...ids } = options.tells?.() ?? {};
    const track = {
      label,
      getSettings: () => ({
        ...ids,
        ...(options.reportRate === false ? {} : { sampleRate }),
        channelCount: channels,
      }),
      stop: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
    const context = {
      sampleRate,
      state: 'running',
      audioWorklet: { addModule: async () => undefined },
      destination: {},
      createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
      createBuffer: (count: number, frames: number, rate: number) =>
        new AudioContext().createBuffer(count, frames, rate),
      suspend: async () => undefined,
      resume: async () => undefined,
      close: async () => {
        if (running === own) running = undefined;
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    let own: Processor | undefined;
    return new CaptureSession({
      mediaDevices: {
        getUserMedia: async () => {
          await options.permission?.();
          inputs.push(track);
          return stream;
        },
        enumerateDevices: async () => [],
      } as unknown as MediaDevices,
      workletUrl: 'virtual',
      createContext: () => context as unknown as AudioContext,
      createWorkletNode: (_context, nodeOptions) => {
        const page: FakePort = { onmessage: null, postMessage: () => {}, close: vi.fn() },
          audio: FakePort = { onmessage: null, postMessage: () => {}, close: vi.fn() };
        page.postMessage = (data) => {
          toProcessor.push(data.type);
          if (data.type === 'await-quiet') waits.push(data.request as QuietRequest);
          if (data.type === 'finish-when-faded') fades.push(data.request as FadeRequest);
          const deliver = () => audio.onmessage?.({ data });
          if (data.type === 'ack-meter' && options.meterAcknowledgementSeconds)
            window.setTimeout(deliver, options.meterAcknowledgementSeconds * 1000);
          else queueMicrotask(deliver);
        };
        audio.postMessage = (data) => {
          const deliver = () => page.onmessage?.({ data });
          const late =
            data.type === 'meter'
              ? options.meterDelaySeconds
              : data.type === 'recording'
                ? options.startReportDelaySeconds
                : data.type === 'note-marked'
                  ? options.markAnswerDelaySeconds?.[marksAnswered++]
                  : data.type === 'quiet'
                    ? options.quietReportDelaySeconds
                    : undefined;
          if (late) window.setTimeout(deliver, late * 1000);
          else queueMicrotask(deliver);
        };
        nextPort = audio;
        own = new Constructor({ processorOptions: nodeOptions.processorOptions });
        running = own;
        openedAt = frame;
        return {
          port: page,
          connect: vi.fn(),
          disconnect: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        } as unknown as AudioWorkletNode;
      },
      capture: {
        mode: 'manual',
        preRollSeconds: 0,
        maxSeconds: 20,
        ...options.capture,
        ...request,
      },
      getRetainedUsage: options.retained,
      ...callbacks,
      onStatus: (status) => {
        statuses.push(status);
        callbacks.onStatus(status);
      },
      onTake: (take) => {
        takes.push(take);
        callbacks.onTake(take);
      },
    });
  };
  const playBlock = (zeros = false) => {
    worklet.currentFrame = frame;
    worklet.sampleRate = sampleRate;
    const hear = (sound: VirtualInstrumentOptions['sound']) =>
        Float32Array.from({ length: BLOCK }, (_, index) =>
          zeros ? 0 : sound(frame + index, notes, sampleRate, openedAt),
        ),
      block = hear(options.sound),
      second = options.secondChannel && hear(options.secondChannel);
    running?.process(
      [
        frame >= deliversFrom && frame - openedAt >= (options.audioDelaySeconds ?? 0) * sampleRate
          ? Array.from({ length: channels }, (_, channel) =>
              (channel === 1 && second ? second : block).slice(),
            )
          : [],
      ],
      [[new Float32Array(BLOCK)]],
    );
    frame += BLOCK;
  };
  /** Plays one audio block and lets the page's timers catch up with it. */
  const step = async () => {
    const blockSeconds = BLOCK / sampleRate;
    if (stoppedSeconds > 0) {
      stoppedSeconds -= blockSeconds;
      if (catchUp) missedBlocks += 1;
      await vi.advanceTimersByTimeAsync(blockSeconds * 1000);
      return;
    }
    for (; missedBlocks > 0; missedBlocks -= 1) playBlock(catchUp === 'zeros');
    playBlock();
    await vi.advanceTimersByTimeAsync(blockSeconds * 1000);
  };
  return {
    midi,
    midiLog,
    notes,
    takes,
    statuses,
    toProcessor,
    requests,
    inputs,
    waits,
    fades,
    createCapture,
    step,
    seconds: () => frame / sampleRate,
    disconnect: () => {
      connected = false;
    },
    /** The audio clock goes on, but the input delivers nothing. */
    stopInput: (seconds = Infinity) => {
      deliversFrom = frame + seconds * sampleRate;
    },
    /**
     * The audio clock stops while the page, its timers and all messages go on. Afterwards it may
     * make up for the time at once, with the sound it missed or with zeros in its place.
     */
    stopClock: (seconds = Infinity, after?: 'sound' | 'zeros') => {
      stoppedSeconds = seconds;
      catchUp = after;
    },
    /** Runs the clock until `work` settles. Fails instead of hanging. */
    finish: async <T>(work: Promise<T>, limitSeconds = 120): Promise<T> => {
      let settled = false;
      void work.then(
        () => (settled = true),
        () => (settled = true),
      );
      let steps = (limitSeconds * sampleRate) / BLOCK;
      while (!settled) {
        if ((steps -= 1) < 0)
          throw new Error(`Still running after ${limitSeconds} simulated seconds`);
        await step();
      }
      return work;
    },
    until: async (condition: () => boolean, limitSeconds = 60) => {
      const end = frame + limitSeconds * sampleRate;
      while (!condition()) {
        if (frame > end) throw new Error(`Condition not met in ${limitSeconds} simulated seconds`);
        await step();
      }
    },
  };
}
