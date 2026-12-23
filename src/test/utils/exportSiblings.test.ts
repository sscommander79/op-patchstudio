import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPcmRequest, type PcmRequest } from '../../audio/processing/kernels';
import type { PcmWorkerPort } from '../../audio/processing/pcmWorkerClient';
import { initialState, type AppState } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';
import { measureExportAudioBytes } from '../../utils/fitToSize';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';

interface Port extends PcmWorkerPort {
  received: PcmRequest[];
  terminated: boolean;
  release: () => void;
}
/** The real client and kernels; only the worker thread is played by the test. */
const pcm = vi.hoisted(() => ({
  ports: [] as Port[],
  run: undefined as unknown as (...args: never[]) => unknown,
}));
vi.mock('../../audio/processing/pcmWorkerClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../audio/processing/pcmWorkerClient')>();
  return { ...actual, runPcmJob: (...args: never[]) => pcm.run(...args) };
});
function port(): Port {
  const held: PcmRequest[] = [];
  const self: Port = {
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    received: [],
    terminated: false,
    postMessage: (message, transfer) => {
      const request = structuredClone(message, { transfer });
      self.received.push(request);
      held.push(request);
    },
    release: () => {
      const { reply } = answerPcmRequest(held.shift()!);
      self.onmessage!.call(self as never, { data: reply } as MessageEvent);
    },
    terminate: () => {
      self.terminated = true;
    },
  };
  setTimeout(
    () => self.onmessage?.call(self as never, { data: { type: 'ready' } } as MessageEvent),
    0,
  );
  return self;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

/** Each rendering waits until the test ends it. */
let renderings: { finish: () => void; fail: (error: Error) => void }[] = [];
beforeEach(async () => {
  const { PcmWorkerClient } = await import('../../audio/processing/pcmWorkerClient');
  pcm.ports = [];
  const client = new PcmWorkerClient(() => {
    pcm.ports.push(port());
    return pcm.ports.at(-1)!;
  });
  pcm.run = client.run.bind(client) as typeof pcm.run;
  renderings = [];
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () => new AudioContext(),
    createOfflineContext: (numberOfChannels, length, sampleRate) =>
      ({
        destination: {},
        createBufferSource: () => ({ buffer: null, connect: vi.fn(), start: vi.fn() }),
        createGain: () => ({ gain: { value: 1 }, connect: vi.fn() }),
        startRendering: () =>
          new Promise((resolve, reject) => {
            const output = new AudioBuffer({ numberOfChannels, length, sampleRate });
            renderings.push({ finish: () => resolve(output), fail: reject });
          }),
      }) as unknown as OfflineAudioContext,
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});

const NAMES = ['rendering', 'failing', 'posted', 'queued'];
function project(): AppState {
  const sounds = NAMES.map((name, index) => {
    const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 64, sampleRate: 44100 });
    audioBuffer.getChannelData(0).fill(0.1 * (index + 1));
    return {
      isLoaded: true,
      audioBuffer,
      file: new File(['source'], `${name}.wav`),
      name: `${name}.wav`,
      inPoint: 0,
      outPoint: audioBuffer.duration,
      originalSampleRate: 44100,
      originalBitDepth: 16,
    };
  });
  return {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, sampleRate: 22050 },
    multisampleSettings: { ...initialState.multisampleSettings, sampleRate: 22050 },
    drumSamples: sounds.map((sound, index) => ({ ...initialState.drumSamples[index], ...sound })),
    multisampleFiles: sounds.map((sound, index) => ({
      ...sound,
      rootNote: 60 + index,
      note: `C${index}`,
      loopStart: 0,
      loopEnd: sound.audioBuffer.duration,
    })) as never,
  };
}
const generators = {
  drum: (signal?: AbortSignal) =>
    generateDrumPatch(project(), 'Kit', 22050, 16, 'keep', 'wav', signal),
  multisample: (signal?: AbortSignal) =>
    generateMultisamplePatch(project(), 'Keys', 22050, 16, 'keep', 0, 'wav', signal),
};

describe.each(['drum', 'multisample'] as const)(
  'one failed sample of a %s export',
  (instrument) => {
    it.each([
      ['an ordinary download', () => generators[instrument](), undefined],
      ['a Fit', (signal: AbortSignal) => generators[instrument](signal), new AbortController()],
      [
        'a Fit measurement',
        (signal: AbortSignal) => measureExportAudioBytes(project(), instrument, false, signal),
        new AbortController(),
      ],
    ] as const)('ends all the others and keeps its own error (%s)', async (_name, begin, outer) => {
      const added = outer && vi.spyOn(outer.signal, 'addEventListener');
      const removed = outer && vi.spyOn(outer.signal, 'removeEventListener');
      const outcome = begin(outer?.signal as never).then(
        () => 'exported',
        (error: Error) => error,
      );
      await settle();
      const [worker] = pcm.ports;
      // Two samples get as far as rendering; the third job is then with the worker, the fourth waits.
      worker.release();
      await settle();
      worker.release();
      await settle();
      expect(renderings).toHaveLength(2);
      expect(worker.received).toHaveLength(3);

      const failure = new Error('The browser could not render it');
      renderings[1].fail(failure);
      const error = (await outcome) as Error;
      expect(error).toBeInstanceOf(Error);
      expect(error.message).toBe(
        'Failed to convert sample failing.wav to audio file: The browser could not render it',
      );
      expect(error.cause).toBe(failure);

      // The posted one is stopped, the queued one never starts, the rendered one is not encoded.
      expect(worker.terminated).toBe(true);
      renderings[0].finish();
      await settle();
      expect(pcm.ports).toHaveLength(1);
      expect(worker.received).toHaveLength(3);
      expect(renderings).toHaveLength(2);
      if (outer) {
        expect(outer.signal.aborted).toBe(false);
        expect(added!.mock.calls).toHaveLength(1);
        expect(removed!.mock.calls.map(([, listener]) => listener)).toEqual([
          added!.mock.calls[0][1],
        ]);
      }

      // Trying again gets a worker at once.
      const again = begin(outer?.signal as never).catch(() => {});
      await settle();
      expect(pcm.ports).toHaveLength(2);
      expect(pcm.ports[1].received).toHaveLength(1);
      pcm.ports[1].release();
      await settle();
      renderings[2].fail(failure);
      await again;
    });

    it('leaves no listener behind after a successful export either', async () => {
      const { signal } = new AbortController();
      const added = vi.spyOn(signal, 'addEventListener');
      const removed = vi.spyOn(signal, 'removeEventListener');
      let done = false;
      let served = 0;
      const blob = generators[instrument](signal).finally(() => (done = true));
      for (let turn = 0; !done && turn < 100; turn++) {
        await settle();
        renderings.splice(0).forEach(({ finish }) => finish());
        const [worker] = pcm.ports;
        if (worker.received.length > served) {
          served++;
          worker.release();
        }
      }
      expect((await blob).size).toBeGreaterThan(0);
      expect(added).toHaveBeenCalledTimes(1);
      expect(removed).toHaveBeenCalledWith('abort', added.mock.calls[0][1]);
    });
  },
);
