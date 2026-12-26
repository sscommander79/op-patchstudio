import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DrumFocusWorkspace } from '../../components/drum/DrumFocusWorkspace';
import { DrumKeyboard } from '../../components/drum/DrumKeyboard';
import { DrumSampleTable } from '../../components/drum/DrumSampleTable';
import {
  AppContextProvider,
  useAppContext,
  type AppAction,
  type AppState,
  type DrumSample,
} from '../../context/AppContext';
import { normalizeSecondRanges } from '../../utils/loopEditing';

const { play } = vi.hoisted(() => ({ play: vi.fn() }));
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ play, stopCurrentPlayback: vi.fn() }),
}));

const RATE = 44100;
let dispatch: (action: AppAction) => void;
let state: AppState;
function Kit() {
  ({ dispatch, state } = useAppContext());
  return (
    <>
      <DrumKeyboard />
      <DrumFocusWorkspace
        selectedIndex={0}
        onAddSounds={vi.fn()}
        onFileUpload={vi.fn()}
        onClear={vi.fn()}
        onRecord={vi.fn()}
      />
      <DrumSampleTable onFileUpload={vi.fn()} onClearSample={vi.fn()} />
    </>
  );
}

beforeEach(() => {
  play.mockReset().mockResolvedValue(true);
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
afterEach(() => vi.unstubAllGlobals());

function load(index: number, updates: Partial<DrumSample> = {}) {
  const audioBuffer = new AudioContext().createBuffer(1, RATE, RATE);
  dispatch({
    type: 'LOAD_DRUM_SAMPLE',
    payload: {
      index,
      file: new File([`sound ${index + 1}`], `sound ${index + 1}.wav`),
      audioBuffer,
      metadata: {
        format: 'wav',
        audioBuffer,
        duration: 1,
        sampleRate: RATE,
        bitDepth: 16,
        channels: 1,
        isFloat: false,
        fileSize: 7,
        midiNote: 60,
        loopStart: 0,
        loopEnd: 0,
        hasLoopData: false,
      },
    },
  });
  dispatch({ type: 'UPDATE_DRUM_SAMPLE', payload: { index, updates } });
}

it.each([
  ['a trim between frames', 100.6 / RATE, 900.7 / RATE],
  ['a trim on frames that seconds cannot hold exactly', 1537 / RATE, 40001 / RATE],
  ['the whole sound', 0, 1],
])(
  'keyboard, Focus and Table play the frames that the export marks for %s',
  async (_, start, end) => {
    const { container } = render(
      <AppContextProvider>
        <Kit />
      </AppContextProvider>,
    );
    act(() => load(0, { inPoint: start, outPoint: end, reverse: true }));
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
      fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
      fireEvent.click(container.querySelector('.drum-sample-table [title="play"]')!);
    });
    const marked = normalizeSecondRanges(RATE, RATE, { start, end }).sample;
    expect(play).toHaveBeenCalledTimes(3);
    for (const [, options] of play.mock.calls)
      expect(options).toMatchObject({ inFrame: marked.start, outFrame: marked.end, reverse: true });
  },
);

it('Table refuses to drag a sound to a pad that a hidden sound is exported to', () => {
  const { container } = render(
    <AppContextProvider>
      <Kit />
    </AppContextProvider>,
  );
  act(() => {
    // Shown on pad 1 and exported to pad 3.
    load(0, { assignedKey: 2 });
    load(1);
  });
  const row = (pad: number) => container.querySelector(`[data-drum-pad-start="${pad - 1}"]`)!,
    drag = (from: number, to: number) => {
      const dataTransfer = { files: [], setData: vi.fn() };
      fireEvent.dragStart(row(from), { dataTransfer });
      fireEvent.drop(row(to), { dataTransfer });
    },
    names = () => state.drumSamples.slice(0, 3).map(({ isLoaded, name }) => (isLoaded ? name : ''));
  drag(2, 3);
  expect(names()).toEqual(['sound 1.wav', 'sound 2.wav', '']);
  expect(state.notifications.at(-1)?.message).toBe(
    'Pad 3, snare, is used by “sound 1.wav”, which is shown on pad 1, kick. Move or swap it; then it goes to the pad that is shown.',
  );
  // As it says there.
  drag(1, 3);
  expect(names()).toEqual(['', 'sound 2.wav', 'sound 1.wav']);
  drag(2, 1);
  expect(names()).toEqual(['sound 2.wav', '', 'sound 1.wav']);
});
