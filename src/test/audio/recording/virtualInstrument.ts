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
  sampleRate?: number;
  channels?: number;
  /** One sample of everything the input hears at `frame`. */
  sound: (frame: number, notes: readonly PlayedNote[], sampleRate: number) => number;
  /** How long the page takes to answer each meter message. */
  meterAcknowledgementSeconds?: number;
  /** How late the page receives each meter message. */
  meterDelaySeconds?: number;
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
  const sampleRate = options.sampleRate ?? 8_000,
    channels = options.channels ?? 1;
  let frame = 0,
    connected = true,
    delivering = true,
    running: Processor | undefined;
  const notes: PlayedNote[] = [],
    midiLog: string[] = [],
    takes: SessionTake[] = [],
    statuses: CaptureStatus[] = [],
    toProcessor: string[] = [],
    requests: unknown[] = [];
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
    const track = {
      getSettings: () => ({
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
          const deliver = () => audio.onmessage?.({ data });
          if (data.type === 'ack-meter' && options.meterAcknowledgementSeconds)
            window.setTimeout(deliver, options.meterAcknowledgementSeconds * 1000);
          else queueMicrotask(deliver);
        };
        audio.postMessage = (data) => {
          const deliver = () => page.onmessage?.({ data });
          if (data.type === 'meter' && options.meterDelaySeconds)
            window.setTimeout(deliver, options.meterDelaySeconds * 1000);
          else queueMicrotask(deliver);
        };
        nextPort = audio;
        own = new Constructor({ processorOptions: nodeOptions.processorOptions });
        running = own;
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
  /** Plays one audio block and lets the page's timers catch up with it. */
  const step = async () => {
    worklet.currentFrame = frame;
    worklet.sampleRate = sampleRate;
    const block = Float32Array.from({ length: BLOCK }, (_, index) =>
      options.sound(frame + index, notes, sampleRate),
    );
    running?.process(
      [delivering ? Array.from({ length: channels }, () => block.slice()) : []],
      [[new Float32Array(BLOCK)]],
    );
    frame += BLOCK;
    await vi.advanceTimersByTimeAsync((BLOCK / sampleRate) * 1000);
  };
  return {
    midi,
    midiLog,
    notes,
    takes,
    statuses,
    toProcessor,
    requests,
    createCapture,
    step,
    seconds: () => frame / sampleRate,
    disconnect: () => {
      connected = false;
    },
    stopInput: () => {
      delivering = false;
    },
    /** Runs the clock until `work` settles. Fails instead of hanging. */
    finish: async <T>(work: Promise<T>, limitSeconds = 120): Promise<T> => {
      let settled = false;
      void work.then(
        () => (settled = true),
        () => (settled = true),
      );
      const end = frame + limitSeconds * sampleRate;
      while (!settled) {
        if (frame > end) throw new Error(`Still running after ${limitSeconds} simulated seconds`);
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
