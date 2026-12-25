import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWebMidi } from '../../hooks/useWebMidi';

const midi = vi.hoisted(() => ({
  supported: true,
  enabled: false,
  inputs: [] as unknown[],
  outputs: [],
  enable: vi.fn(async () => {
    throw new DOMException('permission denied', 'NotAllowedError');
  }),
  addListener: vi.fn(),
  removeListener: vi.fn(),
}));
vi.mock('webmidi', () => ({ WebMidi: midi, Input: class {}, Output: class {} }));

describe('useWebMidi initialization ownership', () => {
  beforeEach(() => {
    midi.enabled = false;
    midi.enable.mockClear();
  });

  it('allows one automatic permission attempt across hook instances and preserves explicit retry', async () => {
    const first = renderHook(() => useWebMidi()),
      second = renderHook(() => useWebMidi());
    await act(async () => {
      expect(await first.result.current.initialize({ automatic: true })).toBe(false);
    });
    await act(async () => {
      expect(await second.result.current.initialize({ automatic: true })).toBe(false);
    });
    expect(midi.enable).toHaveBeenCalledOnce();
    expect(first.result.current.state.error).toBe('permission denied');

    await act(async () => {
      expect(await second.result.current.initialize()).toBe(false);
    });
    expect(midi.enable).toHaveBeenCalledTimes(2);
    first.unmount();
    second.unmount();
  });
});

describe('the listeners of a MIDI device', () => {
  it.each([undefined, 3])(
    'are taken off a device that was unplugged in between (channel %s)',
    (channel) => {
      const listeners = new Set<unknown>();
      const source = {
        addListener: (_type: string, listener: unknown) => listeners.add(listener),
        removeListener: (_type: string, listener: unknown) => listeners.delete(listener),
      };
      midi.inputs = [{ ...source, channels: { 3: source } }];
      const { result, unmount } = renderHook(() => useWebMidi());
      const stop = result.current.onMidiEvent(vi.fn(), channel);
      expect(listeners.size).toBe(1);
      // As the library does it, in the same list.
      midi.inputs.pop();
      stop();
      expect(listeners.size).toBe(0);
      unmount();
    },
  );
});
