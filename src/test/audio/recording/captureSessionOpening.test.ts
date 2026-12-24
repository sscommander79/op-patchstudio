import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CAPTURE_ENDED,
  CaptureSession,
  type CaptureStatus,
} from '../../../audio/recording/captureSession';

function deferred<T = void>() {
  let resolve!: (value: T) => void, reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const never = () => new Promise<never>(() => undefined);

/** One input with everything the browser makes for it. */
function input() {
  const track = Object.assign(new EventTarget(), {
    kind: 'audio',
    readyState: 'live',
    stop: vi.fn(),
    getSettings: (): MediaTrackSettings => ({ sampleRate: 48_000, channelCount: 1 }),
  });
  const node = Object.assign(new EventTarget(), {
    port: { postMessage: vi.fn(), close: vi.fn(), onmessage: null },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const context = Object.assign(new EventTarget(), {
    sampleRate: 48_000,
    state: 'running',
    destination: {},
    audioWorklet: { addModule: vi.fn(async () => undefined as void) },
    createMediaStreamSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
    suspend: vi.fn(async () => undefined as void),
    resume: vi.fn(async () => undefined as void),
    close: vi.fn(async () => undefined as void),
  });
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  return {
    track,
    node,
    context,
    stream: stream as unknown as MediaStream,
    unplug() {
      track.readyState = 'ended';
      track.dispatchEvent(new Event('ended'));
    },
  };
}
type Input = ReturnType<typeof input>;

/** A session that gets the inputs one after another. */
function sessionWith(inputs: Input[], getUserMedia?: () => Promise<MediaStream>) {
  let asked = 0,
    contexts = 0,
    nodes = 0;
  const statuses: CaptureStatus['state'][] = [],
    onError = vi.fn(),
    byContext = new Map<unknown, Input>();
  const session = new CaptureSession({
    mediaDevices: {
      getUserMedia: getUserMedia ?? (async () => inputs[asked++].stream),
      enumerateDevices: async () => [],
    } as unknown as MediaDevices,
    createContext: () => {
      const made = inputs[contexts++];
      byContext.set(made.context, made);
      return made.context as unknown as AudioContext;
    },
    createWorkletNode: (context) => {
      nodes += 1;
      return byContext.get(context)!.node as unknown as AudioWorkletNode;
    },
    workletUrl: '/capture.js',
    onStatus: ({ state }) => statuses.push(state),
    onError,
  });
  return { session, statuses, onError, nodes: () => nodes };
}
/** What a promise has come to by now, without waiting for it. */
function watch<T>(promise: Promise<T>) {
  const seen: { value?: T; settled: boolean } = { settled: false };
  void promise.then((value) => Object.assign(seen, { value, settled: true }));
  return seen;
}

const CALLS = {
  suspend: (one: Input, call: () => Promise<void>) => one.context.suspend.mockImplementation(call),
  addModule: (one: Input, call: () => Promise<void>) =>
    one.context.audioWorklet.addModule.mockImplementation(call),
  resume: (one: Input, call: () => Promise<void>) => one.context.resume.mockImplementation(call),
};
const calls = Object.keys(CALLS) as Array<keyof typeof CALLS>;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('which input was opened', () => {
  it.each([
    ['with', 48_000],
    ['without', undefined],
  ])('is told before it is used, %s a reported rate', async (_, sampleRate) => {
    const one = input(),
      admit = vi.fn(() => false);
    one.track.getSettings = () => ({ sampleRate, deviceId: 'default', groupId: 'group' });
    Object.assign(one.track, { label: 'Default - Interface' });
    const { session, onError } = sessionWith([one]);
    await expect(session.enableInput('', admit)).resolves.toBe(false);
    expect(admit.mock.calls).toEqual([
      [48_000, { deviceId: 'default', groupId: 'group', label: 'Default - Interface' }],
    ]);
    expect(one.track.stop).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('an input that goes while it opens', () => {
  it.each(calls)('does not count as open when it goes during %s', async (call) => {
    const one = input(),
      answer = deferred();
    CALLS[call](one, () => answer.promise);
    const { session, statuses, onError } = sessionWith([one]),
      opened = watch(session.enableInput(''));
    await pass(0);
    one.unplug();
    answer.resolve();
    await pass(0);
    expect(opened).toEqual({ settled: true, value: false });
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.disconnected]]);
    expect(statuses).not.toContain('monitoring');
    expect(session.status.state).toBe('error');
    expect(one.track.stop).toHaveBeenCalledOnce();
    expect(one.context.close).toHaveBeenCalledOnce();
  });

  it('does not count as open when nobody told that it went', async () => {
    const one = input();
    one.context.resume.mockImplementation(async () => {
      one.track.readyState = 'ended';
    });
    const { session, statuses, onError } = sessionWith([one]);
    await expect(session.enableInput('')).resolves.toBe(false);
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.disconnected]]);
    expect(statuses).not.toContain('monitoring');
    expect(one.context.close).toHaveBeenCalledOnce();
  });

  it('makes nothing for an input that was gone when the permission came', async () => {
    const one = input();
    one.track.readyState = 'ended';
    const { session, onError } = sessionWith([one]);
    await expect(session.enableInput('')).resolves.toBe(false);
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.disconnected]]);
    expect(one.context.suspend).not.toHaveBeenCalled();
  });

  it('notices a processor that stops while it opens', async () => {
    const one = input();
    one.context.resume.mockImplementation(async () => {
      one.node.dispatchEvent(new Event('processorerror'));
    });
    const { session, statuses, onError } = sessionWith([one]);
    await expect(session.enableInput('')).resolves.toBe(false);
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.processor]]);
    expect(statuses).not.toContain('monitoring');
  });

  it('tells it once, and not of an input that was closed', async () => {
    const one = input(),
      { session, onError } = sessionWith([one]);
    await expect(session.enableInput('')).resolves.toBe(true);
    await session.dispose();
    one.unplug();
    one.node.dispatchEvent(new Event('processorerror'));
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('an input that does not open', () => {
  it('waits for the permission as long as it takes', async () => {
    const one = input(),
      permission = deferred<MediaStream>(),
      { session, onError } = sessionWith([one], () => permission.promise),
      opened = watch(session.enableInput(''));
    await pass(600_000);
    expect(opened.settled).toBe(false);
    permission.resolve(one.stream);
    await pass(0);
    expect(opened.value).toBe(true);
    await pass(600_000);
    expect(onError).not.toHaveBeenCalled();
    expect(session.status.state).toBe('monitoring');
  });

  it.each(calls)('gives up 20 seconds after the permission when %s never answers', async (call) => {
    const one = input(),
      two = input();
    CALLS[call](one, never);
    const { session, statuses, onError } = sessionWith([one, two]),
      opened = watch(session.enableInput(''));
    await pass(19_900);
    expect(opened.settled).toBe(false);
    expect(onError).not.toHaveBeenCalled();
    await pass(100);
    expect(opened).toEqual({ settled: true, value: false });
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.notOpened]]);
    expect(session.status.state).toBe('error');
    expect(one.track.stop).toHaveBeenCalledOnce();
    expect(one.context.close).toHaveBeenCalledOnce();
    expect(statuses).not.toContain('monitoring');
    // The next try has nothing to do with it.
    await expect(session.enableInput('')).resolves.toBe(true);
    await pass(60_000);
    expect(session.status.state).toBe('monitoring');
    expect(onError).toHaveBeenCalledOnce();
  });

  it('has one limit for all calls together', async () => {
    const one = input();
    for (const call of calls)
      CALLS[call](one, () => new Promise((resolve) => setTimeout(resolve, 8_000)));
    const { session, onError } = sessionWith([one]),
      opened = watch(session.enableInput(''));
    await pass(20_000);
    expect(opened.value).toBe(false);
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.notOpened]]);
  });

  it.each(calls)('lets nothing happen when %s answers late', async (call) => {
    const one = input(),
      two = input(),
      late = deferred();
    CALLS[call](one, () => late.promise);
    const { session, statuses, onError, nodes } = sessionWith([one, two]);
    void session.enableInput('');
    await pass(20_000);
    await expect(session.enableInput('')).resolves.toBe(true);
    const before = [...statuses],
      made = nodes();
    late.resolve();
    await pass(60_000);
    expect(statuses).toEqual(before);
    expect(session.status.state).toBe('monitoring');
    expect(nodes()).toBe(made);
    expect(onError).toHaveBeenCalledOnce();
    expect(one.context.close).toHaveBeenCalledOnce();
    expect(two.track.stop).not.toHaveBeenCalled();
  });

  it('is quiet when a call fails late', async () => {
    const one = input(),
      late = deferred();
    one.context.audioWorklet.addModule.mockImplementation(() => late.promise);
    const { session, onError } = sessionWith([one]);
    void session.enableInput('');
    await pass(20_000);
    late.reject(new Error('too late'));
    await pass(1_000);
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.notOpened]]);
  });

  it('gives a page that was frozen the answer that was waiting', async () => {
    for (const frozenAt of [0, 10_000, 19_500]) {
      const one = input(),
        answer = deferred();
      one.context.resume.mockImplementation(() => answer.promise);
      const { session, onError } = sessionWith([one]),
        opened = watch(session.enableInput(''));
      await pass(frozenAt);
      // Time went by without the page, so the timer that was due comes first.
      vi.setSystemTime(Date.now() + 25_000);
      const now = performance.now();
      vi.spyOn(performance, 'now').mockImplementation(() => now + 25_000);
      vi.advanceTimersToNextTimer();
      vi.mocked(performance.now).mockRestore();
      expect(onError).not.toHaveBeenCalled();
      answer.resolve();
      await pass(0);
      expect(opened).toEqual({ settled: true, value: true });
      expect(session.status.state).toBe('monitoring');
      await session.dispose();
    }
  });

  it('uses the timers it was given', async () => {
    const one = input(),
      timers = new Map<number, () => void>();
    let last = 0;
    one.context.resume.mockImplementation(never);
    const onError = vi.fn(),
      session = new CaptureSession({
        mediaDevices: { getUserMedia: async () => one.stream } as unknown as MediaDevices,
        createContext: () => one.context as unknown as AudioContext,
        createWorkletNode: () => one.node as unknown as AudioWorkletNode,
        workletUrl: '/capture.js',
        onError,
        setTimer: (callback) => {
          timers.set(++last, callback);
          return last;
        },
        clearTimer: (timer) => timers.delete(timer),
      });
    void session.enableInput('');
    await pass(60_000);
    expect(onError).not.toHaveBeenCalled();
    while (timers.size && !onError.mock.calls.length)
      for (const [timer, callback] of [...timers]) {
        timers.delete(timer);
        callback();
      }
    expect(onError.mock.calls).toEqual([[CAPTURE_ENDED.notOpened]]);
    await pass(0);
    expect(timers.size).toBe(0);
  });
});

describe('an input that does not close', () => {
  it.each(['stop', 'dispose'] as const)('waits 3 seconds for it at %s', async (end) => {
    const one = input();
    one.context.close.mockImplementation(never);
    const { session, onError } = sessionWith([one]);
    await expect(session.enableInput('')).resolves.toBe(true);
    const ended = watch(end === 'stop' ? session.stop() : session.dispose());
    if (end === 'stop')
      (one.node.port.onmessage as unknown as (event: { data: object }) => void)({
        data: { type: 'stopped' },
      });
    await pass(0);
    expect(one.track.stop).toHaveBeenCalledOnce();
    await pass(2_900);
    expect(ended.settled).toBe(false);
    await pass(100);
    expect(ended.settled).toBe(true);
    expect(session.status.state).toBe(end === 'stop' ? 'stopped' : 'closed');
    expect(onError).not.toHaveBeenCalled();
  });

  it('is no reason to wait longer when it closes late', async () => {
    const one = input(),
      two = input(),
      late = deferred();
    one.context.close.mockImplementation(() => late.promise);
    const { session, statuses } = sessionWith([one, two]);
    await expect(session.enableInput('')).resolves.toBe(true);
    const again = watch(session.enableInput(''));
    expect(one.track.stop).toHaveBeenCalledOnce();
    await pass(3_000);
    expect(again.value).toBe(true);
    const before = [...statuses];
    late.resolve();
    await pass(1_000);
    expect(statuses).toEqual(before);
  });

  it('tells at once that an input did not open, and is closed when its closing is over', async () => {
    const one = input();
    one.context.resume.mockImplementation(never);
    one.context.close.mockImplementation(never);
    const { session, onError } = sessionWith([one]),
      opened = watch(session.enableInput(''));
    await pass(20_000);
    expect(opened.value).toBe(false);
    expect(onError).toHaveBeenCalledOnce();
    // Whoever gives the input to somebody else asks for this.
    const closed = watch(session.dispose());
    await pass(2_900);
    expect(closed.settled).toBe(false);
    await pass(100);
    expect(closed.settled).toBe(true);
  });
});

describe('an opening that fails', () => {
  it.each(calls)('tells it before the input is closed: %s', async (call) => {
    const one = input(),
      answer = deferred();
    CALLS[call](one, () => answer.promise);
    one.context.close.mockImplementation(never);
    const { session, statuses, onError } = sessionWith([one]),
      opened = watch(session.enableInput(''));
    await pass(19_500);
    answer.reject(new Error('Device failed'));
    await pass(0);
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0][0]).toContain('Device failed');
    expect(statuses.at(-1)).toBe('error');
    expect(one.track.stop).toHaveBeenCalledOnce();
    const closed = watch(session.dispose());
    await pass(2_900);
    expect(closed.settled).toBe(false);
    await pass(100);
    expect(closed.settled).toBe(true);
    expect(opened.value).toBe(false);
    await pass(60_000);
    expect(onError).toHaveBeenCalledOnce();
  });
});

describe('stopping while an input opens', () => {
  const opening = [...calls, 'permission'] as const;
  it.each(opening.flatMap((call) => [[call, 'stop'] as const, [call, 'dispose'] as const]))(
    'gets through during %s with %s',
    async (call, end) => {
      const one = input(),
        permission = deferred<MediaStream>();
      if (call !== 'permission') {
        CALLS[call](one, never);
        permission.resolve(one.stream);
      }
      const { session, statuses, onError } = sessionWith([one], () => permission.promise),
        opened = watch(session.enableInput(''));
      await pass(5_000);
      const ended = watch(end === 'stop' ? session.stop() : session.dispose());
      await pass(0);
      expect(opened).toEqual({ settled: true, value: false });
      expect(ended.settled).toBe(true);
      const before = [...statuses];
      permission.resolve(one.stream);
      await pass(60_000);
      expect(one.track.stop).toHaveBeenCalledOnce();
      expect(statuses).toEqual(before);
      expect(onError).not.toHaveBeenCalled();
    },
  );
});
