import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WaveformZoomModal } from '../../components/common/WaveformZoomModal';

/** The real player on an audio device that takes as long to wake up as the test wants. */
const device = vi.hoisted(() => ({
  waiting: [] as Array<() => void>,
  sources: [] as Array<{ start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }>,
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
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), gain: param(), pan: param() });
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
      getCurrentTime: () => 0,
      getSampleRate: () => 44_100,
      getAudioContext: () => new Promise((resolve) => device.waiting.push(() => resolve(context))),
    },
  };
});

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
const openEditor = () => {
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
});
