import { describe, expect, it, vi } from 'vitest';
import { RecordingLeaseRegistry } from '../../../audio/recording/recordingLease';

describe('the reservation for recording', () => {
  it('goes to one at a time, whatever the input is', () => {
    const registry = new RecordingLeaseRegistry(),
      first = registry.acquire('several-sounds')!;
    expect(first.owner).toBe('several-sounds');
    expect(registry.current()).toBe('several-sounds');
    expect(registry.acquire('recorder')).toBeUndefined();
    expect(registry.acquire('several-sounds')).toBeUndefined();
    first.release();
    expect(registry.current()).toBeUndefined();
    expect(registry.acquire('recorder')).toBeDefined();
  });

  it('cannot be released by someone who had it before', () => {
    const registry = new RecordingLeaseRegistry(),
      first = registry.acquire('recorder')!;
    first.release();
    registry.acquire('recorder');
    first.release();
    expect(registry.current()).toBe('recorder');
  });

  it('tells who has it, until nobody wants to know', () => {
    const registry = new RecordingLeaseRegistry(),
      listener = vi.fn(),
      leave = registry.subscribe(listener),
      lease = registry.acquire('several-sounds')!;
    registry.acquire('recorder');
    lease.release();
    lease.release();
    expect(listener.mock.calls).toEqual([['several-sounds'], [undefined]]);
    leave();
    registry.acquire('recorder');
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('is given, given back and told whatever one listener does', () => {
    const registry = new RecordingLeaseRegistry(),
      listener = vi.fn();
    registry.subscribe(() => {
      throw new Error('Rendering failed.');
    });
    registry.subscribe(listener);
    registry.acquire('recorder')!.release();
    expect(listener.mock.calls).toEqual([['recorder'], [undefined]]);
    expect(registry.current()).toBeUndefined();
  });
});
