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

  it.each([undefined, 3])('name the device that an event comes from (channel %s)', (channel) => {
    const listeners = new Map<string, (event: unknown) => void>();
    midi.inputs = ['keys', 'pads'].map((id) => {
      const source = {
        addListener: (type: string, listener: (event: unknown) => void) =>
          listeners.set(`${id} ${type}`, listener),
        removeListener: (type: string) => listeners.delete(`${id} ${type}`),
      };
      return { ...source, id, channels: { 3: source } };
    });
    const { result, unmount } = renderHook(() => useWebMidi());
    const heard = vi.fn();
    const stop = result.current.onMidiEvent(heard, channel);
    const event = { note: { number: 60 }, rawValue: 9, timestamp: 0, message: { channel: 3 } };
    listeners.get('pads noteon')!({ ...event, type: 'noteon' });
    listeners.get('keys noteoff')!({ ...event, type: 'noteoff' });
    expect(heard.mock.calls.map(([{ type, inputId }]) => [type, inputId])).toEqual([
      ['noteon', 'pads'],
      ['noteoff', 'keys'],
    ]);
    stop();
    expect(listeners.size).toBe(0);
    unmount();
    midi.inputs = [];
  });
});
