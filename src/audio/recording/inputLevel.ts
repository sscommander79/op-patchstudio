import type { CaptureStatus } from './captureSession';

/** Whether the two say the same, apart from the level and the length, which change all the time. */
const sameInput = (a: CaptureStatus, b: CaptureStatus) =>
  a.state === b.state &&
  a.sampleRate === b.sampleRate &&
  a.channels === b.channels &&
  a.settingsReported === b.settingsReported;

/**
 * The latest status of an input, for the parts of the picture that show its level and length. Those
 * arrive for each block of audio, up to 375 times a second, so nothing else is drawn again for them.
 */
export class InputLevel {
  private status: CaptureStatus = { state: 'idle' };
  private readonly listeners = new Set<(status: CaptureStatus) => void>();

  readonly read = () => this.status;
  readonly subscribe = (listener: (status: CaptureStatus) => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Tells whether more than the level and the length is new. */
  show(status: CaptureStatus): boolean {
    const before = this.status;
    this.status = status;
    this.listeners.forEach((listener) => listener(status));
    return !sameInput(before, status);
  }
}
