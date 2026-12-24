/**
 * Who records in this tab. There is one place for all inputs, because they share the memory for
 * recordings. A run of several sounds keeps it also while its input is closed for a moment.
 */
export type RecordingOwner = 'recorder' | 'several-sounds' | 'tracks';

/** Why nothing else can record now, by who does. */
export const RECORDING_BUSY: Record<RecordingOwner, string> = {
  recorder: 'The recorder is using an audio input. Stop it first, then start again.',
  'several-sounds': 'Several sounds are being recorded already. Wait for them, or stop that first.',
  tracks: 'Tracks are being recorded. Wait for them, or stop that first.',
};

export interface RecordingLease {
  readonly owner: RecordingOwner;
  release(): void;
}

export type RecordingLeaseListener = (owner: RecordingOwner | undefined) => void;

export class RecordingLeaseRegistry {
  private held?: RecordingLease;
  private readonly listeners = new Set<RecordingLeaseListener>();

  current(): RecordingOwner | undefined {
    return this.held?.owner;
  }

  subscribe(listener: RecordingLeaseListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  acquire(owner: RecordingOwner): RecordingLease | undefined {
    if (this.held) return undefined;
    const lease: RecordingLease = {
      owner,
      release: () => {
        if (this.held !== lease) return;
        this.held = undefined;
        this.publish();
      },
    };
    this.held = lease;
    this.publish();
    return lease;
  }

  private publish(): void {
    this.listeners.forEach((listener) => {
      try {
        listener(this.current());
      } catch {
        // One listener cannot keep the owner from getting the lease or giving it back.
      }
    });
  }
}

export const recordingLeases = new RecordingLeaseRegistry();

/** Lets go of one use. Calling it again does nothing. */
export type EndUse = () => void;
/**
 * The reservation of one recorder, which can open an input before the one before it is closed. It is
 * given back with the last use.
 */
export class RecorderReservation {
  private lease?: RecordingLease;
  private uses = 0;
  private readonly owner: RecordingOwner;
  private readonly leases: RecordingLeaseRegistry;

  constructor(owner: RecordingOwner = 'recorder', leases = recordingLeases) {
    this.owner = owner;
    this.leases = leases;
  }

  /** Before an input is opened. The use ends when that input is closed. Throws why it cannot be. */
  use(): EndUse {
    if (!this.uses) {
      const busy = this.leases.current();
      this.lease = this.leases.acquire(this.owner);
      if (!this.lease) throw new Error(RECORDING_BUSY[busy ?? 'recorder']);
    }
    this.uses += 1;
    let ended = false;
    return () => {
      if (ended) return;
      ended = true;
      this.uses -= 1;
      if (this.uses) return;
      this.lease?.release();
      this.lease = undefined;
    };
  }
}
