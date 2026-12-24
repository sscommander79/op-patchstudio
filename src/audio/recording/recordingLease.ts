/**
 * Who records in this tab. There is one place for all inputs, because they share the memory for
 * recordings. A run of several sounds keeps it also while its input is closed for a moment.
 */
export type RecordingOwner = 'recorder' | 'several-sounds';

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
