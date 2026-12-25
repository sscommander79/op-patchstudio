import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { DrumFocusWorkspace } from '../../components/drum/DrumFocusWorkspace';
import { DrumKeyboard } from '../../components/drum/DrumKeyboard';
import { AppContextProvider, useAppContext, type AppAction } from '../../context/AppContext';
import { normalizeSecondRanges } from '../../utils/loopEditing';

const { play } = vi.hoisted(() => ({ play: vi.fn() }));
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ play, stopCurrentPlayback: vi.fn() }),
}));

const RATE = 44100;
let dispatch: (action: AppAction) => void;
function Kit() {
  dispatch = useAppContext().dispatch;
  return (
    <>
      <DrumKeyboard />
      <DrumFocusWorkspace
        selectedIndex={0}
        onSelect={vi.fn()}
        onFileUpload={vi.fn()}
        onClear={vi.fn()}
        onRecord={vi.fn()}
        onSlice={vi.fn()}
        phase="prepare"
      />
    </>
  );
}

beforeEach(() => play.mockReset().mockResolvedValue(true));

it.each([
  ['a trim between frames', 100.6 / RATE, 900.7 / RATE],
  ['a trim on frames that seconds cannot hold exactly', 1537 / RATE, 40001 / RATE],
  ['the whole sound', 0, 1],
])('keyboard and Focus play the frames that the export marks for %s', async (_, start, end) => {
  const { container } = render(
    <AppContextProvider>
      <Kit />
    </AppContextProvider>,
  );
  const audioBuffer = new AudioContext().createBuffer(1, RATE, RATE);
  act(() => {
    dispatch({
      type: 'LOAD_DRUM_SAMPLE',
      payload: {
        index: 0,
        file: new File(['kick'], 'kick.wav'),
        audioBuffer,
        metadata: {
          format: 'wav',
          audioBuffer,
          duration: 1,
          sampleRate: RATE,
          bitDepth: 16,
          channels: 1,
          isFloat: false,
          fileSize: 4,
          midiNote: 60,
          loopStart: 0,
          loopEnd: 0,
          hasLoopData: false,
        },
      },
    });
    dispatch({
      type: 'UPDATE_DRUM_SAMPLE',
      payload: { index: 0, updates: { inPoint: start, outPoint: end, reverse: true } },
    });
  });
  const pointerDown = new Event('pointerdown', { bubbles: true });
  Object.defineProperties(pointerDown, {
    pointerType: { value: 'mouse' },
    button: { value: 0 },
    pointerId: { value: 1 },
  });
  await act(async () => {
    fireEvent(container.querySelector('[data-drum-pad="0"]')!, pointerDown);
  });
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Play selected' }));
  });
  const marked = normalizeSecondRanges(RATE, RATE, { start, end }).sample;
  expect(play).toHaveBeenCalledTimes(2);
  for (const [, options] of play.mock.calls)
    expect(options).toMatchObject({ inFrame: marked.start, outFrame: marked.end, reverse: true });
});
