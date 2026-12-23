import { describe, expect, it, vi } from 'vitest';
import { answerPcmRequest, type PcmRequest } from '../../../audio/processing/kernels';
import { copyPcm } from '../../../audio/processing/pcm';
import {
  PcmWorkerClient,
  type PcmJobReport,
  type PcmWorkerPort,
} from '../../../audio/processing/pcmWorkerClient';
import { DEFAULT_CLEANUP_OPTIONS } from '../../../utils/audioCleanup';

/** Runs the real kernels behind real structured-clone transfer, so detaching is genuine. */
class TestWorker implements PcmWorkerPort {
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  onmessageerror: ((event: MessageEvent) => void) | null = null;
  terminated = false;
  received: PcmRequest[] = [];
  /** Requests wait here until the test releases them, unless `auto`. */
  private held: PcmRequest[] = [];
  private readonly auto: boolean;
  constructor(auto = true, ready = true) {
    this.auto = auto;
    // A real port queues messages until the page listens; a task later is the same thing.
    if (ready) setTimeout(() => this.emit({ type: 'ready' }), 0);
  }
  emit(data: unknown) {
    this.onmessage?.({ data } as MessageEvent);
  }
  postMessage(message: PcmRequest, transfer: Transferable[]) {
    const request = structuredClone(message, { transfer });
    this.received.push(request);
    this.held.push(request);
    if (this.auto) queueMicrotask(() => this.release());
  }
  release() {
    const { reply, transfer } = answerPcmRequest(this.held.shift()!);
    this.emit(structuredClone(reply, { transfer }));
  }
  terminate() {
    this.terminated = true;
  }
}
function source(value = 0.5) {
  const audio = new AudioBuffer({ numberOfChannels: 2, length: 64, sampleRate: 44100 });
  audio.getChannelData(0).fill(value, 8, 60);
  audio.getChannelData(1).fill(-value, 10, 50);
  return audio;
}
const options = { ...DEFAULT_CLEANUP_OPTIONS, preRollMs: 0 };
function harness(create: () => PcmWorkerPort, readyTimeoutMs?: number) {
  const reports: PcmJobReport[] = [];
  const client = new PcmWorkerClient(create, (report) => reports.push(report), readyTimeoutMs);
  const clean = (audio: AudioBuffer, signal?: AbortSignal) =>
    client.run('cleanup', () => ({ audio: copyPcm(audio), options }), signal);
  return { client, reports, clean, ran: () => reports.map(({ kind, where }) => [kind, where]) };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

describe('PCM worker client', () => {
  it('runs a job in the worker and leaves the live source attached and unchanged', async () => {
    const workers: TestWorker[] = [];
    const { clean, ran } = harness(() => {
      workers.push(new TestWorker());
      return workers.at(-1)!;
    });
    const audio = source();
    const before = Array.from(audio.getChannelData(0));
    const result = await clean(audio);
    expect(result.startFrame).toBe(8);
    expect(result.audio.channels[0]).toHaveLength(52);
    expect(audio.getChannelData(0).buffer.byteLength).toBe(256);
    expect(Array.from(audio.getChannelData(0))).toEqual(before);
    expect(ran()).toEqual([['cleanup', 'worker']]);
    await clean(audio);
    expect(workers).toHaveLength(1);
  });

  it('moves the copies to the worker instead of cloning them again', async () => {
    const { client } = harness(() => new TestWorker());
    const audio = copyPcm(source());
    await client.run('cleanup', () => ({ audio, options }));
    expect(audio.channels.map((data) => data.byteLength)).toEqual([0, 0]);
  });

  it('gives the worker one job at a time and copies audio only when its turn comes', async () => {
    const worker = new TestWorker(false);
    const { client, clean } = harness(() => worker);
    const first = clean(source());
    const prepare = vi.fn(() => ({ audio: copyPcm(source()), options }));
    const second = client.run('cleanup', prepare);
    await settle();
    expect(worker.received).toHaveLength(1);
    expect(prepare).not.toHaveBeenCalled();
    worker.release();
    await first;
    await settle();
    expect(prepare).toHaveBeenCalledTimes(1);
    worker.release();
    await second;
    expect(worker.received.map(({ generation }) => generation)).toEqual([1, 2]);
  });

  it('stops the running worker on abort, ignores its late reply and serves the next job', async () => {
    const workers: TestWorker[] = [];
    const { clean, ran } = harness(() => {
      workers.push(new TestWorker(workers.length > 0));
      return workers.at(-1)!;
    });
    const controller = new AbortController();
    const cancelled = clean(source(), controller.signal);
    const next = clean(source(0.25));
    const rejected = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    controller.abort();
    expect(workers[0].terminated).toBe(true);
    workers[0].release();
    await rejected;
    const result = await next;
    expect(result.audio.channels[0][0]).toBe(0.25);
    expect(workers).toHaveLength(2);
    expect(ran()).toEqual([['cleanup', 'worker']]);
  });

  it('drops an aborted queued job at once without touching the running one', async () => {
    const worker = new TestWorker(false);
    const { client, clean, ran } = harness(() => worker);
    const running = clean(source());
    const controller = new AbortController();
    const prepare = vi.fn(() => ({ audio: copyPcm(source()), options }));
    const queued = client.run('cleanup', prepare, controller.signal);
    const rejected = expect(queued).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    controller.abort();
    await rejected;
    expect(worker.terminated).toBe(false);
    worker.release();
    await running;
    await settle();
    expect(prepare).not.toHaveBeenCalled();
    expect(ran()).toEqual([['cleanup', 'worker']]);
    const already = client.run('cleanup', prepare, controller.signal);
    await expect(already).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('ignores a reply that belongs to another generation', async () => {
    const worker = new TestWorker(false);
    const { clean } = harness(() => worker);
    const job = clean(source());
    await settle();
    const stale = answerPcmRequest({
      generation: 99,
      kind: 'cleanup',
      input: { audio: copyPcm(source(0.9)), options },
    });
    worker.emit(stale.reply);
    worker.release();
    expect((await job).audio.channels[0][0]).toBe(0.5);
  });

  it('reports a refusal from the kernel as an error, not as a worker failure', async () => {
    const { clean, reports } = harness(() => new TestWorker());
    const audio = source();
    audio.getChannelData(1)[3] = Number.NaN;
    await expect(clean(audio)).rejects.toThrow('Cleanup requires finite audio samples.');
    expect(reports).toEqual([]);
  });

  const broken: Record<string, () => PcmWorkerPort> = {
    'cannot be constructed': () => {
      throw new Error('blocked');
    },
    'fails to load': () => {
      const worker = new TestWorker(true, false);
      setTimeout(() => worker.onerror?.({ message: 'load failed' } as ErrorEvent), 0);
      return worker;
    },
    'crashes during the job': () => {
      const worker = new TestWorker(false);
      const post = worker.postMessage.bind(worker);
      worker.postMessage = (message, transfer) => {
        post(message, transfer);
        queueMicrotask(() => worker.onerror?.({ message: 'crashed' } as ErrorEvent));
      };
      return worker;
    },
    'runs out of memory': () => {
      const worker = new TestWorker(false);
      worker.postMessage = (message) => {
        const { generation } = message;
        const error = { name: 'RangeError', message: 'Array buffer allocation failed' };
        queueMicrotask(() => worker.emit({ type: 'failed', generation, error }));
      };
      return worker;
    },
    'cannot receive the job': () => {
      const worker = new TestWorker();
      worker.postMessage = () => {
        throw new DOMException('no', 'DataCloneError');
      };
      return worker;
    },
  };
  it.each(Object.keys(broken))(
    'falls back to the same result on the main thread when the worker %s',
    async (name) => {
      const good = await harness(() => new TestWorker()).clean(source());
      const { clean, reports } = harness(broken[name]);
      const audio = source();
      const result = await clean(audio);
      expect(result.startFrame).toBe(good.startFrame);
      expect(result.audio.channels.map((data) => Array.from(data))).toEqual(
        good.audio.channels.map((data) => Array.from(data)),
      );
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({ kind: 'cleanup', where: 'main' });
      expect(reports[0].reason).toBeTruthy();
      expect(audio.getChannelData(0).buffer.byteLength).toBe(256);
    },
  );

  it('falls back when the worker never becomes ready, and stops trying after repeated failures', async () => {
    const create = vi.fn(() => new TestWorker(true, false));
    const { clean, ran } = harness(create, 5);
    await clean(source());
    await clean(source());
    await clean(source());
    expect(create).toHaveBeenCalledTimes(2);
    expect(ran()).toEqual([
      ['cleanup', 'main'],
      ['cleanup', 'main'],
      ['cleanup', 'main'],
    ]);
  });

  it('does not run the fallback for a job aborted while the worker was failing', async () => {
    const worker = new TestWorker(true, false);
    const { clean, reports } = harness(() => worker);
    const controller = new AbortController();
    const job = clean(source(), controller.signal);
    const rejected = expect(job).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    controller.abort();
    worker.onerror?.({ message: 'late' } as ErrorEvent);
    await rejected;
    await settle();
    expect(reports).toEqual([]);
  });
});
