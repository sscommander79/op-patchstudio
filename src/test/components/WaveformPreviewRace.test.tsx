import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaveformZoomModal } from '../../components/common/WaveformZoomModal';

/** The real player on an audio device that takes as long to wake up as the test wants. */
const device = vi.hoisted(() => ({
  now: 0,
  waiting: [] as Array<() => void>,
  sources: [] as Array<{
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
    loop?: boolean;
    loopStart?: number;
    onended?: (() => void) | null;
  }>,
}));

vi.mock('../../utils/audioContext', () => {
  const param = () => ({
    value: 1,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    cancelAndHoldAtTime: vi.fn(),
  });
  const node = () => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: param(),
    pan: param(),
    context: { currentTime: 0 },
  });
  const context = {
    state: 'running',
    currentTime: 0,
    sampleRate: 44_100,
    destination: {},
    createGain: node,
    createStereoPanner: node,
    createBuffer: (channels: number, length: number, rate: number) =>
      new (AudioBuffer as unknown as new (...args: number[]) => AudioBuffer)(
        channels,
        length,
        rate,
      ),
    createBufferSource: () => {
      const source = { ...node(), playbackRate: param(), start: vi.fn(), stop: vi.fn() };
      device.sources.push(source);
      return source;
    },
  };
  return {
    audioContextManager: {
      getCurrentTime: () => device.now,
      getSampleRate: () => 44_100,
      getAudioContext: () => new Promise((resolve) => device.waiting.push(() => resolve(context))),
    },
  };
});

vi.mock('../../utils/loopFinder', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/loopFinder')>()),
  findLoops: async () => ({
    candidates: [{ start: 4800, end: 12_800, join: 0.01 }],
    reason: null,
    bestJoin: 0.01,
  }),
}));

const RATE = 8000;
const tone = () => {
  const buffer = new (AudioBuffer as unknown as new (...args: number[]) => AudioBuffer)(
    1,
    3 * RATE,
    RATE,
  );
  buffer
    .getChannelData(0)
    .forEach((_, frame, data) => (data[frame] = Math.sin((2 * Math.PI * 220 * frame) / RATE)));
  return buffer;
};
type Props = ComponentProps<typeof WaveformZoomModal>;
const openEditor = (more: Partial<Props> = {}) => {
  const props: Props = {
    isOpen: true,
    onClose: vi.fn(),
    audioBuffer: tone(),
    initialInPoint: 0,
    initialOutPoint: 3,
    initialLoopStart: 0.5,
    initialLoopEnd: 2.5,
    onSave: vi.fn(),
    onSaveForAll: vi.fn(),
    ...more,
  };
  const view = render(<WaveformZoomModal {...props} />);
  return {
    ...view,
    update: (next: Partial<Props>) => view.rerender(<WaveformZoomModal {...props} {...next} />),
  };
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
/** The device wakes up: every sound that was still waiting may start now. */
const wakeUp = () => act(async () => device.waiting.splice(0).forEach((start) => start()));

describe('a preview that is still starting', () => {
  beforeEach(() => {
    device.now = 0;
    device.waiting.length = 0;
    device.sources.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('plays when nothing stops it', async () => {
    openEditor();
    press('Play loop');
    await wakeUp();
    expect(device.sources).toHaveLength(1);
    expect(device.sources[0].start).toHaveBeenCalledTimes(1);
  });

  // `onClose` does nothing here, so the buttons must stop the sound themselves.
  it.each<[string, (editor: ReturnType<typeof openEditor>) => void]>([
    ['Stop', () => press('Stop')],
    ['Cancel', () => press('Cancel')],
    ['Save markers', () => press('Save markers')],
    [
      'Save for all',
      () => {
        press('Save for all…');
        press('Replace markers on all samples');
      },
    ],
    ['a press outside the editor', () => fireEvent.pointerDown(screen.getByRole('dialog'))],
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    ['closing the editor', ({ update }) => update({ isOpen: false })],
    ['leaving the page', ({ unmount }) => unmount()],
    ['another sample', ({ update }) => update({ audioBuffer: tone() })],
    ['removing the sample', ({ update }) => update({ audioBuffer: null })],
  ])('never sounds after %s', async (_name, stop) => {
    const editor = openEditor();
    press('Play loop');
    expect(device.waiting).toHaveLength(1);
    stop(editor);
    await wakeUp();
    expect(device.sources).toHaveLength(0);
    expect(screen.queryByText(/could not be played/)).not.toBeInTheDocument();
  });

  it('never sounds after P is released', async () => {
    openEditor();
    fireEvent.keyDown(document, { key: 'p' });
    expect(device.waiting).toHaveLength(1);
    fireEvent.keyUp(document, { key: 'p' });
    await wakeUp();
    expect(device.sources).toHaveLength(0);
  });

  it('gives way to a newer preview, which is the only one that sounds', async () => {
    openEditor();
    press('Play');
    press('Play loop');
    expect(device.waiting).toHaveLength(2);
    await wakeUp();
    expect(device.sources).toHaveLength(1);
    expect(device.sources[0]).toMatchObject({ loop: true });
    expect(device.sources[0].stop).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
  });

  /** Every way to ask for a sound, and how to recognise that it is the one that plays. */
  const REQUESTS = {
    Play: { ask: () => press('Play'), sound: { loop: false } },
    'the P key': {
      ask: () => fireEvent.keyDown(document, { key: 'p' }),
      sound: { loop: false },
    },
    'Play loop': { ask: () => press('Play loop'), sound: { loop: true, loopStart: 0.5 } },
    'choosing a loop': {
      ask: () => fireEvent.click(screen.getByRole('button', { name: /^Loop 1:/ })),
      sound: { loop: true, loopStart: 0.6 },
    },
  };
  type Request = keyof typeof REQUESTS;
  const names = Object.keys(REQUESTS) as Request[];
  const pairs = names.flatMap((first) => names.map((second) => [first, second] as const));
  const openWithLoops = async () => {
    const editor = openEditor();
    press('Find loop');
    await screen.findByRole('button', { name: /^Loop 1:/ });
    return editor;
  };
  /** Where choosing a loop moved the markers, Play loop repeats that one. */
  const expected = (first: Request, second: Request) =>
    first === 'choosing a loop' && second === 'Play loop'
      ? REQUESTS[first].sound
      : REQUESTS[second].sound;
  // A key that is held down does not ask twice.
  const askAgain = (first: Request, second: Request) => {
    if (first === 'the P key' && second === first) fireEvent.keyUp(document, { key: 'p' });
    REQUESTS[second].ask();
  };

  it.each(pairs)('%s, then %s, both waiting: only the last one sounds', async (first, second) => {
    await openWithLoops();
    REQUESTS[first].ask();
    askAgain(first, second);
    await wakeUp();
    expect(device.sources).toHaveLength(1);
    expect(device.sources[0]).toMatchObject(expected(first, second));
    expect(device.sources[0].start).toHaveBeenCalledTimes(1);
    expect(device.sources[0].stop).not.toHaveBeenCalled();
  });

  it.each(
    pairs.flatMap(([first, second]) =>
      ['Stop', 'closing', 'another sample'].map((end) => [first, second, end] as const),
    ),
  )('%s, then %s, then %s: nothing sounds', async (first, second, end) => {
    const { update } = await openWithLoops();
    REQUESTS[first].ask();
    askAgain(first, second);
    if (end === 'Stop') press('Stop');
    else update(end === 'closing' ? { isOpen: false } : { audioBuffer: tone() });
    await wakeUp();
    expect(device.sources).toHaveLength(0);
    expect(screen.queryByText(/could not be played/)).not.toBeInTheDocument();
  });

  it.each(names)('a request can still replace %s that replaced a playing sound', async (second) => {
    await openWithLoops();
    press('Play loop');
    await wakeUp();
    // From here the sample plays, and is told to loop before the device answers.
    press('Stop loop');
    press('Play');
    await wakeUp();
    expect(device.sources).toHaveLength(2);
    press('Play loop');
    expect(device.sources[1].stop).toHaveBeenCalled();
    REQUESTS[second].ask();
    await wakeUp();
    expect(device.sources).toHaveLength(3);
    expect(device.sources[2]).toMatchObject(REQUESTS[second].sound);
    expect(device.sources[2].stop).not.toHaveBeenCalled();
  });

  it('plays the sample, not the paused loop, when Play is the last of three requests', async () => {
    openEditor();
    press('Play loop');
    await wakeUp();
    press('Pause');
    // On its own Play goes on with the paused loop.
    press('Play');
    await wakeUp();
    expect(device.sources[1]).toMatchObject({ loop: true });
    press('Pause');
    press('Play loop');
    press('Play');
    await wakeUp();
    expect(device.sources).toHaveLength(3);
    expect(device.sources[2]).toMatchObject({ loop: false });
  });

  it('replaces a resumed sound that is still waiting', async () => {
    openEditor();
    press('Play');
    await wakeUp();
    press('Pause');
    press('Play');
    press('Play loop');
    await wakeUp();
    expect(device.sources).toHaveLength(2);
    expect(device.sources[1]).toMatchObject({ loop: true });
  });

  it('replaces a released note that still rings', async () => {
    openEditor();
    press('Play');
    await wakeUp();
    press('Release');
    press('Play');
    await wakeUp();
    expect(device.sources).toHaveLength(2);
    expect(device.sources[0].stop).toHaveBeenCalled();
    expect(device.sources[1].stop).not.toHaveBeenCalled();
  });

  it('starts nothing for P while a sound plays, and leaves that sound alone', async () => {
    openEditor();
    press('Play loop');
    await wakeUp();
    fireEvent.keyDown(document, { key: 'p' });
    fireEvent.keyUp(document, { key: 'p' });
    await wakeUp();
    expect(device.sources).toHaveLength(1);
    expect(device.sources[0].stop).not.toHaveBeenCalled();
  });

  const change = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const EDITS: Array<[string, () => void]> = [
    ['the loop start', () => change('Loop start frames', '4400')],
    ['the loop end', () => change('Loop end frames', '18000')],
    ['the in point', () => change('Playback start frames', '800')],
    ['the out point', () => change('Playback end frames', '23000')],
    ['the crossfade', () => change('Loop crossfade percent', '5')],
    [
      'a marker with the arrow keys',
      () => fireEvent.keyDown(screen.getByLabelText(/^Waveform editor/), { key: 'ArrowRight' }),
    ],
  ];
  it.each(EDITS)('stops a loop that sounds when %s changes', async (_name, edit) => {
    openEditor();
    press('Play loop');
    await wakeUp();
    edit();
    expect(device.sources[0].stop).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    // The next one has the new values.
    press('Play loop');
    await wakeUp();
    expect(device.sources).toHaveLength(2);
    expect(device.sources[1].stop).not.toHaveBeenCalled();
  });
  it.each(EDITS)('never starts a loop when %s changes first', async (_name, edit) => {
    openEditor();
    press('Play loop');
    edit();
    await wakeUp();
    expect(device.sources).toHaveLength(0);
    expect(screen.queryByText(/could not be played/)).not.toBeInTheDocument();
  });
  it.each(EDITS)('forgets a paused loop when %s changes', async (_name, edit) => {
    openEditor();
    press('Play loop');
    await wakeUp();
    press('Pause');
    edit();
    expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
    // Looping is off, so Play plays the sample once.
    press('Play');
    await wakeUp();
    expect(device.sources).toHaveLength(2);
    expect(device.sources[1]).toMatchObject({ loop: false });
  });
  it('goes on with a paused loop when nothing was changed, however often', async () => {
    openEditor();
    press('Play loop');
    await wakeUp();
    for (const count of [2, 3]) {
      press('Pause');
      change('Loop crossfade percent', '0.0');
      press('Play');
      await wakeUp();
      expect(device.sources).toHaveLength(count);
      expect(device.sources[count - 1]).toMatchObject({ loop: true });
      expect(screen.getByRole('button', { name: 'Stop loop' })).toBeInTheDocument();
    }
  });
  it('leaves ordinary Play alone, and a loop when an edit changes nothing', async () => {
    openEditor();
    press('Play');
    await wakeUp();
    EDITS.forEach(([, edit]) => edit());
    expect(device.sources[0].stop).not.toHaveBeenCalled();
    press('Play loop');
    await wakeUp();
    change('Loop crossfade percent', '5.0');
    fireEvent.change(screen.getByLabelText('Loop end frames'), { target: { value: '018000' } });
    expect(device.sources[1].stop).not.toHaveBeenCalled();
  });

  it('cancels a waiting sound with Escape in the Save for all question, then closes', async () => {
    const onClose = vi.fn();
    const { update } = openEditor();
    update({ onClose });
    press('Play loop');
    press('Save for all…');
    fireEvent.keyDown(document, { key: 'Escape' });
    await wakeUp();
    expect(device.sources).toHaveLength(0);
    expect(screen.queryByText(/Replace markers on/)).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  describe('a released loop', () => {
    let frames: Map<number, FrameRequestCallback>;
    beforeEach(() => {
      let last = 0;
      frames = new Map();
      vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        frames.set(++last, callback);
        return last;
      });
      vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    });
    /** The audio clock, the timers and the screen all move on by this much. */
    const pass = (seconds: number) =>
      act(() => {
        device.now += seconds;
        vi.advanceTimersByTime(seconds * 1000);
        const due = [...frames.values()];
        frames.clear();
        due.forEach((callback) => callback(0));
      });
    const playhead = () => screen.getByText(/^Playhead/).textContent;
    const START = 'Playhead: 0 frames';

    // The release of a loop that is tried out takes a tenth of a second.
    it.each([true, false])('ends the playhead with the sound, loopOnRelease=%s', async (keeps) => {
      openEditor({ loopOnRelease: keeps });
      press('Play loop');
      await wakeUp();
      pass(0.05);
      const playing = playhead();
      press('Release');
      pass(0.05);
      expect(playhead()).not.toBe(playing);
      expect(playhead()).not.toBe(START);
      expect(frames.size).toBe(1);
      pass(0.1);
      expect(frames.size).toBe(0);
      expect(playhead()).toBe(START);
      expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
      pass(5);
      expect(playhead()).toBe(START);
    });

    it('also ends when the release takes no time at all', async () => {
      const ampEnvelope = { attack: 0, decay: 0, sustain: 32767, release: 0 };
      openEditor({ loopEnabled: true, loopOnRelease: true, ampEnvelope });
      press('Play');
      await wakeUp();
      pass(0.05);
      press('Release');
      pass(0.05);
      expect(frames.size).toBe(0);
      expect(playhead()).toBe(START);
    });

    it.each(['Play', 'Play loop'])('is not heard of again after %s', async (next) => {
      openEditor({ loopOnRelease: true });
      press('Play loop');
      await wakeUp();
      const oldEnd = device.sources[0].onended;
      pass(0.05);
      press('Release');
      pass(0.05);
      press(next);
      await wakeUp();
      // The first loop would have ended during this, and its source says so too.
      pass(0.1);
      act(() => oldEnd?.());
      pass(0.1);
      expect(device.sources).toHaveLength(2);
      expect(device.sources[1].stop).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
      expect(frames.size).toBe(1);
      expect(playhead()).not.toBe(START);
    });
  });

  describe('a held P key that is let go somewhere else', () => {
    const LEAVING: Array<[string, () => void]> = [
      ['the window loses focus', () => fireEvent.blur(window)],
      [
        'the page is hidden',
        () => {
          const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
          fireEvent(document, new Event('visibilitychange'));
          hidden.mockRestore();
        },
      ],
    ];
    const hold = () => fireEvent.keyDown(document, { key: 'p' });
    const letGo = () => fireEvent.keyUp(document, { key: 'p' });

    it.each(LEAVING)('never sounds when %s while it starts', async (_name, leave) => {
      openEditor({ loopEnabled: true });
      hold();
      leave();
      await wakeUp();
      expect(device.sources).toHaveLength(0);
    });
    it.each(LEAVING)('stops when %s, and works again', async (_name, leave) => {
      openEditor({ loopEnabled: true });
      hold();
      await wakeUp();
      expect(device.sources[0].stop).not.toHaveBeenCalled();
      leave();
      expect(device.sources[0].stop).toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
      hold();
      await wakeUp();
      expect(device.sources).toHaveLength(2);
      letGo();
      expect(device.sources[1].stop).toHaveBeenCalled();
    });
    it.each(LEAVING)('leaves a newer loop alone when %s', async (_name, leave) => {
      openEditor();
      hold();
      await wakeUp();
      press('Play loop');
      leave();
      await wakeUp();
      leave();
      letGo();
      expect(device.sources).toHaveLength(2);
      expect(device.sources[1]).toMatchObject({ loop: true });
      expect(device.sources[1].stop).not.toHaveBeenCalled();
    });
    it.each(LEAVING)('leaves a loop alone that no key started, when %s', async (_name, leave) => {
      openEditor();
      press('Play loop');
      await wakeUp();
      leave();
      expect(device.sources[0].stop).not.toHaveBeenCalled();
    });
    it('goes on when the page only becomes visible', async () => {
      openEditor();
      hold();
      await wakeUp();
      fireEvent(document, new Event('visibilitychange'));
      expect(device.sources[0].stop).not.toHaveBeenCalled();
    });
  });
});
