import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { answerPcmRequest, type PcmRequest } from '../../../audio/processing/kernels';
import { copyPcm } from '../../../audio/processing/pcm';
import {
  PcmWorkerClient,
  replyDeadlineMs,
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

  it('frees the queue at once when a job is cancelled while the worker is starting', async () => {
    const workers: TestWorker[] = [];
    const { clean, ran } = harness(() => {
      // The first worker never says anything, neither before nor after the abort.
      workers.push(new TestWorker(true, workers.length > 0));
      return workers.at(-1)!;
    });
    const controller = new AbortController();
    const cancelled = clean(source(), controller.signal);
    const rejected = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    const next = clean(source(0.25));
    await settle();
    controller.abort();
    await rejected;
    await settle();
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
    expect((await next).audio.channels[0][0]).toBe(0.25);
    expect(ran()).toEqual([['cleanup', 'worker']]);
  });

  it('uses the fallback when the worker says it could not read the job', async () => {
    const worker = new TestWorker(false);
    worker.postMessage = () => queueMicrotask(() => worker.emit({ type: 'unreadable' }));
    const { clean, reports } = harness(() => worker);
    expect((await clean(source())).startFrame).toBe(8);
    expect(reports).toMatchObject([{ where: 'main', reason: expect.stringMatching(/read/) }]);
    expect(worker.terminated).toBe(true);
  });
});

describe('one record owns a job until it settles', () => {
  // Steps are microtasks, so this covers every place where a client could wait after "ready".
  it.each([0, 1, 2, 3, 4, 5])(
    'prepares and posts nothing after an abort %i steps after "ready"',
    async (steps) => {
      const workers: TestWorker[] = [];
      const { client, clean, ran } = harness(() => {
        workers.push(new TestWorker(workers.length > 0, workers.length > 0));
        return workers.at(-1)!;
      });
      const controller = new AbortController();
      const prepare = vi.fn(() => ({ audio: copyPcm(source()), options }));
      const cancelled = client.run('cleanup', prepare, controller.signal);
      const rejected = expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
      const next = clean(source(0.25));
      await settle();
      workers[0].emit({ type: 'ready' });
      for (let step = 0; step < steps; step++) await Promise.resolve();
      const done = () => [prepare.mock.calls.length, workers[0].received.length];
      const before = done();
      controller.abort();
      await rejected;
      expect((await next).audio.channels[0][0]).toBe(0.25);
      expect(done()).toEqual(before);
      expect(ran()).toEqual([['cleanup', 'worker']]);
    },
  );

  it('posts nothing when the abort comes while the audio is being copied', async () => {
    const worker = new TestWorker();
    const { client, clean, ran } = harness(() => worker);
    const controller = new AbortController();
    const cancelled = client.run(
      'cleanup',
      () => {
        const input = { audio: copyPcm(source()), options };
        controller.abort();
        return input;
      },
      controller.signal,
    );
    const next = clean(source(0.25));
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    expect((await next).audio.channels[0][0]).toBe(0.25);
    expect(worker.received).toHaveLength(1);
    // The worker had nothing to do with it and serves the next job.
    expect(worker.terminated).toBe(false);
    expect(ran()).toEqual([['cleanup', 'worker']]);
  });

  it('starts nothing for jobs that share an aborted signal, and goes on with the next', async () => {
    const workers: TestWorker[] = [];
    const { client, clean } = harness(() => {
      workers.push(new TestWorker(workers.length > 0));
      return workers.at(-1)!;
    });
    const controller = new AbortController();
    const prepare = vi.fn(() => ({ audio: copyPcm(source()), options }));
    const shared = [0, 1, 2].map(() => client.run('cleanup', prepare, controller.signal));
    const outcomes = Promise.allSettled(shared);
    const next = clean(source(0.25));
    await settle();
    expect(prepare).toHaveBeenCalledTimes(1);
    controller.abort();
    expect((await outcomes).map(({ status }) => status)).toEqual(Array(3).fill('rejected'));
    await next;
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(workers.map(({ received }) => received.length)).toEqual([1, 1]);
  });

  it('lets go of the audio of an aborted queued job while an earlier job still runs', async () => {
    setFlagsFromString('--expose_gc');
    const collect = runInNewContext('gc') as () => void;
    const worker = new TestWorker(false);
    const { client, clean } = harness(() => worker);
    const running = clean(source());
    const controllers = [new AbortController(), new AbortController()];
    const enqueue = (signal: AbortSignal) => {
      const audio = { sampleRate: 44100, channels: [new Float32Array(1024)] };
      client.run('cleanup', () => ({ audio, options }), signal).catch(() => {});
      return new WeakRef(audio);
    };
    const [aborted, waiting] = controllers.map(({ signal }) => enqueue(signal));
    await settle();
    controllers[0].abort();
    await settle();
    collect();
    expect(aborted.deref()).toBeUndefined();
    // The one still waiting proves that the collector alone does not explain it.
    expect(waiting.deref()).toBeDefined();
    expect(worker.terminated).toBe(false);
    controllers[1].abort();
    worker.release();
    await running;
  });
});

describe('a report that throws', () => {
  it.each<[string, () => PcmWorkerPort]>([
    ['the worker', () => new TestWorker()],
    [
      'the main thread',
      () => {
        throw new Error('blocked');
      },
    ],
  ])('does not hold up the job or the next one (%s)', async (_where, create) => {
    const report = vi.fn(() => {
      throw new Error('No timeline here');
    });
    const client = new PcmWorkerClient(create, report);
    const clean = (value: number) =>
      client.run('cleanup', () => ({ audio: copyPcm(source(value)), options }));
    const [first, second] = await Promise.all([clean(0.5), clean(0.25)]);
    expect(first.audio.channels[0][0]).toBe(0.5);
    expect(second.audio.channels[0][0]).toBe(0.25);
    expect(report).toHaveBeenCalledTimes(2);
  });
});

describe('the failure limit', () => {
  /** Each entry is one job: how the worker treats it. */
  type Fate = 'crash' | 'refusal' | 'done';
  function scripted(fates: Fate[]) {
    const create = vi.fn(() => {
      const worker = new TestWorker(false);
      const post = worker.postMessage.bind(worker);
      worker.postMessage = (message, transfer) => {
        post(message, transfer);
        const fate = fates.shift();
        queueMicrotask(() =>
          fate === 'crash'
            ? worker.onerror?.({ message: 'crashed' } as ErrorEvent)
            : worker.release(),
        );
      };
      return worker;
    });
    const run = harness(create);
    const go = async (fate: Fate) => {
      const audio = source();
      if (fate === 'refusal') audio.getChannelData(0)[0] = Number.NaN;
      await run.clean(audio).catch(() => {});
    };
    return { ...run, create, go };
  }

  it.each<[string, Fate]>([
    ['a result', 'done'],
    ['a refusal by the kernel', 'refusal'],
  ])('counts failures in a row only: %s starts the count again', async (_name, healthy) => {
    const fates: Fate[] = ['crash', healthy, 'crash', 'done'];
    const { go, ran } = scripted([...fates]);
    for (const fate of fates) await go(fate);
    expect(ran().at(-1)).toEqual(['cleanup', 'worker']);
  });

  it('gives up after two in a row', async () => {
    const { go, create, ran } = scripted(['crash', 'crash']);
    for (let job = 0; job < 4; job++) await go('done');
    expect(create).toHaveBeenCalledTimes(2);
    expect(ran()).toEqual(Array(4).fill(['cleanup', 'main']));
  });

  it('reports audio that cannot be read as itself, once, and keeps the healthy worker', async () => {
    const worker = new TestWorker();
    const create = vi.fn(() => worker);
    const { client, clean, ran } = harness(create);
    const broken = new TypeError('The recording was released');
    const prepare = vi.fn(() => {
      throw broken;
    });
    for (let job = 0; job < 3; job++)
      await expect(client.run('cleanup', prepare)).rejects.toBe(broken);
    expect(prepare).toHaveBeenCalledTimes(3);
    await clean(source());
    expect(create).toHaveBeenCalledTimes(1);
    expect(worker.terminated).toBe(false);
    expect(ran()).toEqual([['cleanup', 'worker']]);
  });
});

/**
 * A page that can be suspended: while it sleeps no timer runs, and on waking every overdue one
 * runs once. Fake timers cannot show this; they would run a repeated timer for each missed turn.
 */
function suspendablePage() {
  let now = 0;
  let serial = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  vi.stubGlobal('setTimeout', (run: () => void, ms = 0) => {
    timers.set(++serial, { at: now + ms, run });
    return serial;
  });
  vi.stubGlobal('clearTimeout', (id: number) => timers.delete(id));
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  const flush = async () => {
    for (let turn = 0; turn < 20; turn++) await Promise.resolve();
  };
  const fireDue = async () => {
    const due = [...timers].filter(([, { at }]) => at <= now);
    for (const [id, { run }] of due.sort((a, b) => a[1].at - b[1].at)) {
      if (!timers.delete(id)) continue;
      run();
      await flush();
    }
  };
  return {
    timers,
    /** The page runs normally. */
    run: async (ms: number) => {
      await flush();
      const end = now + ms;
      for (;;) {
        const next = Math.min(...[...timers.values()].map(({ at }) => at));
        if (next > end) break;
        now = Math.max(now, next);
        await fireDue();
      }
      now = end;
    },
    /** The page sleeps and wakes up. */
    sleep: async (ms: number) => {
      now += ms;
      await fireDue();
    },
  };
}

describe('the reply deadline', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each(['reply', 'start'])('does not count the time a page slept (%s)', async (waitingFor) => {
    const page = suspendablePage();
    const worker = new TestWorker(false, waitingFor === 'reply');
    const { clean, ran } = harness(() => worker);
    const job = clean(source());
    await page.run(5_000);
    await page.sleep(60 * 60_000);
    await page.run(3_000);
    expect(worker.terminated).toBe(false);
    if (waitingFor === 'start') worker.emit({ type: 'ready' });
    worker.release();
    expect((await job).startFrame).toBe(8);
    expect(ran()).toEqual([['cleanup', 'worker']]);
    expect(page.timers.size).toBe(0);
  });

  // The deadline here is just over 30 s: thirty full ticks and a very short last one.
  it.each([29_500, 30_000.2])(
    'gives the worker another tick after a sleep that began at %i ms',
    async (asleepAt) => {
      const page = suspendablePage();
      const worker = new TestWorker(false);
      const { clean, ran } = harness(() => worker);
      const job = clean(source());
      await page.run(asleepAt);
      await page.sleep(60 * 60_000);
      await page.run(900);
      expect(worker.terminated).toBe(false);
      worker.release();
      expect((await job).startFrame).toBe(8);
      expect(ran()).toEqual([['cleanup', 'worker']]);
      expect(page.timers.size).toBe(0);
    },
  );

  it('ends a silent worker one tick after such a sleep, and also on a page that is always late', async () => {
    const page = suspendablePage();
    for (const [name, wait] of [
      [
        'sleep',
        async () => {
          await page.run(29_500);
          await page.sleep(60 * 60_000);
          await page.run(1_100);
        },
      ],
      [
        'busy',
        async () => {
          await page.run(0);
          for (let tick = 0; tick < 60; tick++) await page.sleep(3_000);
        },
      ],
    ] as const) {
      const worker = new TestWorker(false);
      const { clean, ran } = harness(() => worker);
      const job = clean(source());
      await wait();
      expect(worker.terminated, name).toBe(true);
      await page.run(1);
      await job;
      expect(ran()).toEqual([['cleanup', 'main']]);
    }
  });

  it('still ends a silent worker after enough running time, sleep or not', async () => {
    const page = suspendablePage();
    const worker = new TestWorker(false);
    const { clean, ran } = harness(() => worker);
    const job = clean(source());
    await page.run(20_000);
    await page.sleep(60 * 60_000);
    await page.run(5_000);
    expect(worker.terminated).toBe(false);
    await page.run(10_000);
    expect(worker.terminated).toBe(true);
    await job;
    expect(ran()).toEqual([['cleanup', 'main']]);
  });

  it('ends a ready worker that never replies, and the next job still completes', async () => {
    vi.useFakeTimers();
    const workers: TestWorker[] = [];
    const { clean, reports, ran } = harness(() => {
      workers.push(new TestWorker(workers.length > 0));
      return workers.at(-1)!;
    });
    const stuck = clean(source());
    const next = clean(source(0.25));
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect((await stuck).startFrame).toBe(8);
    expect((await next).audio.channels[0][0]).toBe(0.25);
    expect(workers[0].terminated).toBe(true);
    expect(ran()).toEqual([
      ['cleanup', 'main'],
      ['cleanup', 'worker'],
    ]);
    expect(reports[0].reason).toMatch(/in time/);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('lets a slow worker finish inside its deadline and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const worker = new TestWorker(false);
    const { clean, ran } = harness(() => worker);
    const job = clean(source());
    await vi.advanceTimersByTimeAsync(25_000);
    expect(worker.terminated).toBe(false);
    worker.release();
    await job;
    expect(ran()).toEqual([['cleanup', 'worker']]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is cleared by an abort, a refusal and a crash', async () => {
    vi.useFakeTimers();
    for (const end of ['abort', 'refusal', 'crash']) {
      const worker = new TestWorker(false);
      const { clean } = harness(() => worker);
      const audio = source();
      if (end === 'refusal') audio.getChannelData(0)[0] = Number.NaN;
      const controller = new AbortController();
      const job = clean(audio, controller.signal).catch(() => {});
      await vi.advanceTimersByTimeAsync(5);
      expect(worker.received).toHaveLength(1);
      if (end === 'abort') controller.abort();
      else if (end === 'refusal') worker.release();
      else worker.onerror?.({ message: 'crashed' } as ErrorEvent);
      await vi.advanceTimersByTimeAsync(5);
      await job;
      expect(vi.getTimerCount(), end).toBe(0);
    }
  });

  it('grows with the audio, far beyond what a slow phone needs', () => {
    const fiveMinutesStereo = 300 * 44100 * 2 * 4;
    expect(replyDeadlineMs(0)).toBeGreaterThanOrEqual(30_000);
    // The slowest kernel took up to 4 s for this on a busy desktop. Twenty-five times slower must
    // still be allowed.
    expect(replyDeadlineMs(fiveMinutesStereo)).toBeGreaterThan(100_000);
    expect(replyDeadlineMs(2 * fiveMinutesStereo)).toBeGreaterThan(
      1.5 * replyDeadlineMs(fiveMinutesStereo),
    );
  });
});

describe('the worker entry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    globalThis.onmessage = null;
    globalThis.onmessageerror = null;
  });
  it('answers a message it cannot read instead of staying silent', async () => {
    const post = vi.fn();
    vi.stubGlobal('postMessage', post);
    await import('../../../audio/processing/pcmWorker');
    expect(post).toHaveBeenLastCalledWith({ type: 'ready' });
    (globalThis as { onmessageerror: unknown } as { onmessageerror: () => void }).onmessageerror();
    expect(post).toHaveBeenLastCalledWith({ type: 'unreadable' });
  });
});
