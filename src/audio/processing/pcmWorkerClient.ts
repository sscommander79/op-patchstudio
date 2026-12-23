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
  opened: Promise<void>;
  closed: boolean;
  receive?: (reply: PcmReply) => void;
  fail: (error: Error) => void;
}
/** The kernel itself declined the audio, so running it again elsewhere cannot help. */
class PcmRefusal extends Error {}

const READY_TIMEOUT_MS = 10_000;
/** A worker that keeps failing is left alone until reload, so later jobs do not wait for it. */
const FAILURE_LIMIT = 2;

/**
 * How long a ready worker may stay silent about one job before the main thread takes over.
 *
 * The slowest job measured on a desktop, a cleanup, takes about 12 ms per megabyte sent. One
 * second per megabyte allows a device about 80 times slower: a five-minute stereo zone (about
 * 106 MB) gets more than two minutes. The fixed 30 seconds cover short sounds on a busy device.
 * It only has to end a worker that will never answer, so it errs on the long side.
 */
export const replyDeadlineMs = (bytes: number) => 30_000 + bytes / 1000;

/**
 * Runs PCM jobs one at a time in a single worker.
 *
 * One at a time is what makes the rest simple: an abort can terminate a worker in the middle of a
 * loop without losing anybody else's job, and only the running job's copy of the audio exists.
 */
export class PcmWorkerClient {
  private readonly create: () => PcmWorkerPort;
  private readonly report: (report: PcmJobReport) => void;
  private readonly readyTimeoutMs: number;
  private slot: Slot | null = null;
  private tail: Promise<unknown> = Promise.resolve();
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
    const generation = ++this.generation;
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const abandon = () => reject(signal?.reason);
      signal?.addEventListener('abort', abandon, { once: true });
      this.tail = this.tail
        .then(async () => {
          if (!signal?.aborted) resolve(await this.execute(generation, kind, prepare, signal));
        })
        .catch(reject)
        .finally(() => signal?.removeEventListener('abort', abandon));
    });
  }

  private async execute<K extends PcmJobKind>(
    generation: number,
    kind: K,
    prepare: () => PcmJobs[K]['input'],
    signal?: AbortSignal,
  ): Promise<PcmJobs[K]['output']> {
    const startedAt = performance.now();
    let reason = 'The audio worker is unavailable';
    if (this.failures < FAILURE_LIMIT) {
      try {
        const slot = (this.slot ??= this.open());
        await this.ready(slot, signal);
        const output = await this.exchange(slot, { generation, kind, input: prepare() }, signal);
        this.failures = 0;
        this.report({ kind, where: 'worker', startedAt });
        return output;
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof PcmRefusal) throw new Error(error.message, { cause: error });
        if (this.slot) this.close(this.slot);
        this.failures++;
        if (error instanceof Error && error.message) reason = error.message;
      }
    }
    // Let the page paint and take input between jobs that have to block it.
    await new Promise((resolve) => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    const output = runPcmKernel(kind, prepare());
    this.report({ kind, where: 'main', reason, startedAt });
    return output;
  }

  /** An abort ends a worker that is still starting, so the next job does not wait for it. */
  private async ready(slot: Slot, signal?: AbortSignal) {
    const stop = () => slot.fail(new Error('Cancelled while the audio worker was starting'));
    signal?.addEventListener('abort', stop, { once: true });
    try {
      await slot.opened;
    } finally {
      signal?.removeEventListener('abort', stop);
    }
    signal?.throwIfAborted();
  }

  private open(): Slot {
    const port = this.create();
    let opened = () => {};
    let refused: (error: Error) => void = () => {};
    const slot: Slot = {
      port,
      opened: new Promise<void>((resolve, reject) => {
        opened = resolve;
        refused = reject;
      }),
      closed: false,
      fail: (error) => {
        clearTimeout(timer);
        this.close(slot);
        refused(error);
      },
    };
    // The next job reports the failure; an idle worker's crash must not surface as unhandled.
    slot.opened.catch(() => {});
    const timer = setTimeout(
      () => slot.fail(new Error('The audio worker did not start in time')),
      this.readyTimeoutMs,
    );
    port.onmessage = ({ data }: MessageEvent<PcmReply>) => {
      if (data.type !== 'ready') return slot.receive?.(data);
      clearTimeout(timer);
      opened();
    };
    port.onerror = (event) => slot.fail(new Error(event.message || 'The audio worker failed'));
    port.onmessageerror = () => slot.fail(new Error('The audio worker sent an unreadable reply'));
    return slot;
  }

  private exchange<K extends PcmJobKind>(
    slot: Slot,
    request: PcmRequest<K>,
    signal?: AbortSignal,
  ): Promise<PcmJobs[K]['output']> {
    const { fail } = slot;
    let stop = () => {};
    let deadline: ReturnType<typeof setTimeout> | undefined;
    return new Promise<PcmJobs[K]['output']>((resolve, reject) => {
      if (slot.closed) throw new Error('The audio worker failed');
      stop = () => {
        this.close(slot);
        reject(signal?.reason);
      };
      slot.fail = (error) => {
        this.close(slot);
        reject(error);
      };
      slot.receive = (reply) => {
        if (reply.type === 'unreadable') {
          reject(new Error('The audio worker could not read the job'));
          return;
        }
        if (reply.type === 'ready' || reply.generation !== request.generation) return;
        if (reply.type === 'done') resolve(reply.output as PcmJobs[K]['output']);
        // Plain errors are the kernels' own messages. Anything else, such as a RangeError
        // for memory, is about this thread, so the main thread gets a try.
        else if (reply.error.name === 'Error') reject(new PcmRefusal(reply.error.message));
        else reject(new Error(reply.error.message));
      };
      signal?.addEventListener('abort', stop, { once: true });
      const buffers = [...transferables(request.input)];
      const bytes = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
      deadline = setTimeout(
        () => slot.fail(new Error('The audio worker did not reply in time')),
        replyDeadlineMs(bytes),
      );
      slot.port.postMessage(request, buffers);
    }).finally(() => {
      clearTimeout(deadline);
      signal?.removeEventListener('abort', stop);
      slot.receive = undefined;
      slot.fail = fail;
    });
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
