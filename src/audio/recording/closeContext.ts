const CLOSE_MS = 3_000;

interface Timers {
  setTimer?: (callback: () => void, ms: number) => number;
  clearTimer?: (timer: number) => void;
}

/**
 * Settles when the context is closed and its device is free. Nobody has to wait longer than three
 * seconds for a browser that does not say so. Never rejects.
 */
export function closeContext(
  context: AudioContext,
  { setTimer = window.setTimeout, clearTimer = window.clearTimeout }: Timers = {},
): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimer(resolve, CLOSE_MS),
      done = () => {
        clearTimer(timer);
        resolve();
      };
    // Also when it throws instead of answering.
    void (async () => context.close())().then(done, done);
  });
}
