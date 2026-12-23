import {
  runPcmKernel,
  transferables,
  type PcmJobKind,
  type PcmJobs,
  type PcmReply,
  type PcmRequest,
} from './kernels';

/** The part of Worker the client uses, so tests can supply one. */
export interface PcmWorkerPort
  extends Pick<Worker, 'terminate' | 'onmessage' | 'onerror' | 'onmessageerror'> {
  postMessage(message: PcmRequest, transfer: Transferable[]): void;
}
export interface PcmJobReport {
  kind: PcmJobKind;
  where: 'worker' | 'main';
  /** Why the worker was not used. */
  reason?: string;
  startedAt: number;
}
interface Slot {
  port: PcmWorkerPort;
  ready: boolean;
  closed: boolean;
}
/**
 * Everything one job owns, from the moment it is queued until it settles. Settling drops all of
 * it at once, so an aborted job keeps no audio alive while an earlier job is still running.
 */
interface Job {
  generation: number;
  kind: PcmJobKind;
  /** Gone once the job has settled; that is also how a late event recognises a finished job. */
  prepare?: () => PcmRequest['input'];
  resolve: (output: PcmJobs[PcmJobKind]['output']) => void;
  reject: (reason: unknown) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
  startedAt: number;
  slot?: Slot;
  posted: boolean;
  stopTimer?: () => void;
}

const READY_TIMEOUT_MS = 10_000;
/** A worker that fails this often in a row is left alone until reload, so jobs do not wait for it. */
const FAILURE_LIMIT = 2;
const TICK_MS = 1000;
/** A tick this much too late means that the page slept or was busy. */
const OVERDUE_MS = 250;
/** How often a late tick may buy another one, so a page that is always late gets there too. */
const OVERDUE_LIMIT = 10;

/**
 * How long a ready worker may stay silent about one job before the main thread takes over.
 *
 * On a busy desktop the slowest kernel, AIFF encoding, took up to 38 ms per megabyte sent and a
 * cleanup about 12. One second per megabyte therefore allows a device about 25 times slower for
 * AIFF, and more for the rest, whatever the length: a five-minute stereo zone (about 106 MB) gets
 * just over two minutes. The fixed 30 seconds cover short sounds. It only has to end a worker
 * that will never answer, so it errs on the long side.
 */
export const replyDeadlineMs = (bytes: number) => 30_000 + bytes / 1000;

/**
 * Calls back once the page has really been running for `ms`, and returns how to stop that. Time is
 * counted in ticks of at most a second, each worth no more than its own length however late it
 * comes, so a suspended tab or a sleeping phone does not use up a worker's time. After a late tick
 * there is always a full one to come: a page that has just woken up has not heard the worker yet.
 */
function afterRunning(ms: number, callback: () => void): () => void {
  let left = ms;
  let extra = OVERDUE_LIMIT;
  let timer: ReturnType<typeof setTimeout>;
  const wait = () => {
    const step = Math.min(TICK_MS, left);
    const due = Date.now() + step;
    timer = setTimeout(() => {
      left -= step;
      if (left < TICK_MS && Date.now() - due > OVERDUE_MS && extra-- > 0) left = TICK_MS;
      if (left > 0) wait();
      else callback();
    }, step);
  };
  wait();
  return () => clearTimeout(timer);
}
const messageOf = (error: unknown) =>
  error instanceof Error && error.message ? error.message : 'The audio worker failed';

/**
 * Runs PCM jobs one at a time in a single worker.
 *
 * One at a time is what makes the rest simple: an abort can terminate a worker in the middle of a
 * loop without losing anybody else's job, and only the running job's copy of the audio exists.
 * Each step starts the next one directly, so an abort never falls between two of them.
 */
export class PcmWorkerClient {
  private readonly create: () => PcmWorkerPort;
  private readonly report: (report: PcmJobReport) => void;
  private readonly readyTimeoutMs: number;
  private slot: Slot | null = null;
  private readonly queue: Job[] = [];
  private current: Job | null = null;
  private generation = 0;
  private failures = 0;

  constructor(
    create: () => PcmWorkerPort,
    report: (report: PcmJobReport) => void = () => {},
    readyTimeoutMs = READY_TIMEOUT_MS,
  ) {
    this.create = create;
    this.report = report;
    this.readyTimeoutMs = readyTimeoutMs;
  }

  /**
   * `prepare` must return copies: its buffers are detached. It runs when the job's turn comes, and
   * once more if the worker fails, so it must read a source that stays available and unchanged.
   */
  run<K extends PcmJobKind>(
    kind: K,
    prepare: () => PcmJobs[K]['input'],
    signal?: AbortSignal,
  ): Promise<PcmJobs[K]['output']> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    const job: Job = {
      generation: ++this.generation,
      kind,
      prepare,
      resolve: () => {},
      reject: () => {},
      signal,
      startedAt: 0,
      posted: false,
    };
    const outcome = new Promise<PcmJobs[PcmJobKind]['output']>((resolve, reject) => {
      job.resolve = resolve;
      job.reject = reject;
    });
    job.onAbort = () => this.abort(job);
    signal?.addEventListener('abort', job.onAbort, { once: true });
    this.queue.push(job);
    this.startNext();
    return outcome as Promise<PcmJobs[K]['output']>;
  }

  private startNext() {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    this.current = job;
    // Jobs that share a signal are told one after the other, and the first may start this one.
    if (job.signal?.aborted) this.abort(job);
    else this.start(job);
  }

  private start(job: Job) {
    job.startedAt = performance.now();
    if (this.failures >= FAILURE_LIMIT) {
      this.useMainThread(job, 'The audio worker is unavailable');
      return;
    }
    try {
      job.slot = this.slot ??= this.open();
    } catch (error) {
      this.workerFailed(job, error);
      return;
    }
    if (job.slot.ready) this.post(job);
    else
      job.stopTimer = afterRunning(this.readyTimeoutMs, () =>
        this.workerFailed(job, new Error('The audio worker did not start in time')),
      );
  }

  private post(job: Job) {
    const { slot, prepare } = job;
    if (!slot || !prepare) return;
    job.stopTimer?.();
    let input: PcmRequest['input'];
    try {
      input = prepare();
    } catch (error) {
      // The audio could not be read. That says nothing about the worker, and trying again elsewhere
      // would only read it again.
      this.settle(job, () => job.reject(error));
      return;
    }
    if (!job.prepare) return;
    const buffers = [...transferables(input)];
    const bytes = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    job.posted = true;
    try {
      slot.port.postMessage({ generation: job.generation, kind: job.kind, input }, buffers);
    } catch (error) {
      // This message could not be sent; the worker never saw it and stays for the next job.
      this.useMainThread(job, messageOf(error));
      return;
    }
    job.stopTimer = afterRunning(replyDeadlineMs(bytes), () =>
      this.workerFailed(job, new Error('The audio worker did not reply in time')),
    );
  }

  private open(): Slot {
    const slot: Slot = { port: this.create(), ready: false, closed: false };
    const jobHere = () => (this.current?.slot === slot ? this.current : undefined);
    const fail = (error: Error) => {
      if (slot.closed) return;
      const job = jobHere();
      if (job) this.workerFailed(job, error);
      else this.close(slot);
    };
    slot.port.onmessage = ({ data }: MessageEvent<PcmReply>) => {
      if (slot.closed) return;
      const job = jobHere();
      if (data.type === 'ready') {
        slot.ready = true;
        if (job && !job.posted) this.post(job);
      } else if (job?.posted) this.receive(job, data);
    };
    slot.port.onerror = (event) => fail(new Error(event.message || 'The audio worker failed'));
    slot.port.onmessageerror = () => fail(new Error('The audio worker sent an unreadable reply'));
    return slot;
  }

  private receive(job: Job, reply: Exclude<PcmReply, { type: 'ready' }>) {
    if (reply.type === 'unreadable') {
      this.workerFailed(job, new Error('The audio worker could not read the job'));
      return;
    }
    if (reply.generation !== job.generation) return;
    if (reply.type === 'done') {
      this.failures = 0;
      this.tell({ kind: job.kind, where: 'worker', startedAt: job.startedAt });
      this.settle(job, () => job.resolve(reply.output));
      return;
    }
    const { name, message } = reply.error;
    // Plain errors are the kernels' own refusals: the worker is healthy, and running the same
    // audio elsewhere cannot help. Anything else, such as a RangeError for memory, is about that
    // thread, so the main thread gets a try.
    if (name === 'Error') {
      this.failures = 0;
      this.settle(job, () => job.reject(new Error(message)));
    } else this.workerFailed(job, new Error(message));
  }

  private workerFailed(job: Job, error: unknown) {
    if (job.slot) this.close(job.slot);
    this.failures++;
    this.useMainThread(job, messageOf(error));
  }

  private useMainThread(job: Job, reason: string) {
    job.stopTimer?.();
    job.slot = undefined;
    // Let the page paint and take input between jobs that have to block it.
    const timer = setTimeout(() => {
      if (!job.prepare) return;
      let output: PcmJobs[PcmJobKind]['output'];
      try {
        output = runPcmKernel(job.kind, job.prepare());
      } catch (error) {
        this.settle(job, () => job.reject(error));
        return;
      }
      if (!job.prepare) return;
      this.tell({ kind: job.kind, where: 'main', reason, startedAt: job.startedAt });
      this.settle(job, () => job.resolve(output));
    }, 0);
    job.stopTimer = () => clearTimeout(timer);
  }

  /** Reports are for diagnosis only, so a failing one must not hold up the job. */
  private tell(report: PcmJobReport) {
    try {
      this.report(report);
    } catch {
      // Nothing depends on it.
    }
  }

  private abort(job: Job) {
    // Only a worker that is busy with this job, or was starting for it, has to go.
    if (job.slot && (job.posted || !job.slot.ready)) this.close(job.slot);
    this.settle(job, () => job.reject(job.signal?.reason));
  }

  private settle(job: Job, deliver: () => void) {
    if (!job.prepare) return;
    job.prepare = undefined;
    job.stopTimer?.();
    if (job.onAbort) job.signal?.removeEventListener('abort', job.onAbort);
    job.slot = undefined;
    deliver();
    if (this.current === job) {
      this.current = null;
      this.startNext();
    } else {
      const place = this.queue.indexOf(job);
      if (place >= 0) this.queue.splice(place, 1);
    }
  }

  private close(slot: Slot) {
    slot.closed = true;
    slot.port.terminate();
    if (this.slot === slot) this.slot = null;
  }
}

/** Shows in the browser's performance timeline where each job really ran. */
function markOnTimeline({ kind, where, reason, startedAt }: PcmJobReport) {
  if (typeof performance.measure !== 'function') return;
  performance.measure(`opstudio:audio-job:${kind}:${where}`, {
    start: startedAt,
    detail: { reason },
  });
}

const client = new PcmWorkerClient(
  () =>
    new Worker(new URL('./pcmWorker.ts', import.meta.url), {
      type: 'module',
      name: 'opstudio-audio',
    }),
  markOnTimeline,
);

export const runPcmJob: PcmWorkerClient['run'] = (kind, prepare, signal) =>
  client.run(kind, prepare, signal);
