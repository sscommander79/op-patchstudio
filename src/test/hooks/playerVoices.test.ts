import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';
import { audioContextManager } from '../../utils/audioContext';

const RATE = 1000;
const sources: ReturnType<typeof makeSource>[] = [];
const makeSource = () => ({
  buffer: null as AudioBuffer | null,
  playbackRate: { value: 1 },
  loop: false,
  loopStart: 0,
  loopEnd: 0,
  onended: null as (() => void) | null,
  connect: vi.fn(),
  disconnect: vi.fn(),
  start: vi.fn(),
  stop: vi.fn(),
});
const makeBuffer = (channels: number, length: number, sampleRate: number) => {
  const data = Array.from({ length: channels }, () => new Float32Array(length));
  return {
    numberOfChannels: channels,
    length,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: (channel: number) => data[channel],
  } as unknown as AudioBuffer;
};
/** Every frame holds its own number, so what is heard says where it comes from. */
const numbered = (length: number, sampleRate = RATE) => {
  const buffer = makeBuffer(1, length, sampleRate);
  buffer.getChannelData(0).forEach((_, frame, data) => (data[frame] = frame));
  return buffer;
};
/** The frames of the original that a source without a loop sends out, in the order they are heard. */
const heard = ({ buffer, start }: ReturnType<typeof makeSource>) => {
  const [, from, duration] = start.mock.calls[0] as [number, number, number];
  const first = Math.round(from * buffer!.sampleRate);
  return [
    ...buffer!.getChannelData(0).slice(first, first + Math.round(duration * buffer!.sampleRate)),
  ];
};

beforeEach(() => {
  sources.length = 0;
  const context = { currentTime: 0, state: 'running', destination: {} };
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  vi.spyOn(audioContextManager, 'getAudioContext').mockResolvedValue({
    ...context,
    createBuffer: makeBuffer,
    createBufferSource: () => {
      sources.push(makeSource());
      return sources.at(-1);
    },
    createGain: () => ({ gain: param(), context, connect: vi.fn(), disconnect: vi.fn() }),
    createStereoPanner: () => ({ pan: { value: 0 }, connect: vi.fn(), disconnect: vi.fn() }),
  } as unknown as AudioContext);
});
afterEach(() => vi.restoreAllMocks());

const looped = { loopEnabled: true };
const stopped = () => sources.map(({ stop }) => stop.mock.calls.length > 0);

describe('letting a note go', () => {
  it.each([
    [6, [60, 61, 65, 69]],
    [10, [100, 105, 109]],
    [1, [10, 15, 19, 100, 127]],
  ])('releases note %i and no note whose number begins alike', async (note, others) => {
    const { result } = renderHook(() => useAudioPlayer());
    for (const key of [note, note, ...others])
      await act(async () => {
        const id = `multisample-${key}-${sources.length}`;
        await result.current.playWithADSR(numbered(8), id, looped);
      });
    act(() => result.current.releaseNote(`multisample-${note}-`));
    expect(stopped()).toEqual([true, true, ...others.map(() => false)]);
  });

  it('takes a star for any end, and the rest of the name to the letter', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    for (const id of ['multisample-6-a', 'multisample-60-b', 'multisample-6-c'])
      await act(async () => {
        await result.current.playWithADSR(numbered(8), id, looped);
      });
    act(() => result.current.releaseNote('multisample-6-*'));
    expect(stopped()).toEqual([true, false, true]);
  });
});

describe('a voice that is replaced under its name', () => {
  it('stops, and leaves only the new one', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    const onEnded = vi.fn();
    for (let turn = 0; turn < 2; turn += 1)
      await act(async () => {
        await result.current.playWithADSR(numbered(8), 'multisample-60-same', {
          ...looped,
          onEnded,
        });
      });
    expect(stopped()).toEqual([true, false]);
    expect(sources[0].disconnect).toHaveBeenCalled();
    expect(onEnded).not.toHaveBeenCalled();
    expect(result.current.getActiveNotesCount()).toBe(1);
    expect(window.opPatchstudioActiveNotes).toEqual(['multisample-60-same']);
    act(() => result.current.releaseNote('multisample-60-same'));
    expect(stopped()).toEqual([true, true]);
  });
});

describe('legato', () => {
  const adsr = { attack: 0, decay: 0, sustain: 32767, release: 8000 };
  const press = (player: ReturnType<typeof useAudioPlayer>, id: string, playbackRate = 1) =>
    act(async () => {
      await player.playWithADSR(numbered(8), id, { ...looped, adsr, playMode: 'legato', playbackRate }); // prettier-ignore
    });
  afterEach(() => vi.useRealTimers());

  it('bends the voice that is held', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    await press(result.current, 'multisample-60-1');
    await press(result.current, 'multisample-62-2', 2);
    expect(sources.map(({ playbackRate }) => playbackRate.value)).toEqual([2]);
  });

  it('gives a key its own voice during the release of the one before, and after it', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useAudioPlayer());
    await press(result.current, 'multisample-60-1');
    act(() => result.current.releaseNote('multisample-60-'));
    await press(result.current, 'multisample-62-2', 2);
    expect(sources.map(({ playbackRate }) => playbackRate.value)).toEqual([1, 2]);
    expect(sources[1].start).toHaveBeenCalledTimes(1);

    // The end of the first release leaves the second voice alone, and it is the one that is held now.
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(stopped()).toEqual([true, false]);
    await press(result.current, 'multisample-64-3', 3);
    expect(sources.map(({ playbackRate }) => playbackRate.value)).toEqual([1, 3]);

    act(() => result.current.releaseNote('multisample-62-'));
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    await press(result.current, 'multisample-65-4', 4);
    expect(sources.map(({ playbackRate }) => playbackRate.value)).toEqual([1, 3, 4]);
    expect(stopped()).toEqual([true, true, false]);
  });
});

describe('a preview of a part of a sound', () => {
  it('plays a whole sound as it is, without a copy', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    const sound = numbered(8);
    await act(async () => {
      await result.current.playWithADSR(sound, 'whole', { inFrame: 0, outFrame: 8 });
    });
    expect(sources[0].buffer).toBe(sound);
  });

  it.each([
    [false, [2, 3, 4]],
    [true, [4, 3, 2]],
  ])('plays the selected frames (reverse=%s)', async (reverse, frames) => {
    const { result } = renderHook(() => useAudioPlayer());
    const sound = numbered(10);
    await act(async () => {
      await result.current.play(sound, { inFrame: 2, outFrame: 5, reverse });
    });
    expect(heard(sources[0])).toEqual(frames);
    expect([...sound.getChannelData(0)]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('plays a whole sound backwards when no part is given', async () => {
    const { result } = renderHook(() => useAudioPlayer());
    await act(async () => {
      await result.current.play(numbered(4), { reverse: true });
    });
    expect(heard(sources[0])).toEqual([3, 2, 1, 0]);
  });
});
