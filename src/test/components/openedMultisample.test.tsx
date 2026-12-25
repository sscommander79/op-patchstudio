import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  AppContextProvider,
  useAppContext,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';

vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({
    play: vi.fn(),
    playWithADSR: vi.fn(),
    releaseNote: vi.fn(),
    stopAllNotes: vi.fn(),
  }),
}));
vi.mock('../../components/multisample/VirtualMidiKeyboard', () => ({
  VirtualMidiKeyboard: () => null,
}));
// The window itself has tests of its own. Here it only says which sound it shows, and saves it.
vi.mock('../../components/common/WaveformZoomModal', () => ({
  WaveformZoomModal: ({
    isOpen,
    audioBuffer,
    onSave,
  }: {
    isOpen: boolean;
    audioBuffer: AudioBuffer | null;
    onSave: (start: number, end: number, loopStart: number, loopEnd: number) => void;
  }) =>
    isOpen ? (
      <div role="dialog" aria-label="Edit sample">
        <output>{audioBuffer?.length}</output>
        <button onClick={() => onSave(0.1, 0.5, 0.2, 0.4)}>Save</button>
      </div>
    ) : null,
}));

let state: AppState, dispatch: (action: AppAction) => void;
function Probe() {
  ({ state, dispatch } = useAppContext());
  return null;
}
/** The length says which sound it is. */
function load(rootNote: number, length: number) {
  const audioBuffer = new AudioBuffer({ length, sampleRate: 8000, numberOfChannels: 1 });
  dispatch({
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: {
      file: new File(['x'], `${length}.wav`),
      audioBuffer,
      rootNoteOverride: rootNote,
      metadata: {
        format: 'wav',
        duration: length / 8000,
        sampleRate: 8000,
        bitDepth: 16,
        channels: 1,
        isFloat: false,
        audioBuffer,
        fileSize: 4,
        midiNote: rootNote,
        loopStart: 0,
        loopEnd: 0,
        hasLoopData: false,
      },
    },
  });
}
const starts = () =>
  Object.fromEntries(state.multisampleFiles.map((zone) => [zone.name, zone.inPoint]));
const shown = () => within(screen.getByRole('dialog', { name: 'Edit sample' })).getByRole('status');
const openAnother = () => dispatch({ type: 'BUMP_PROJECT_GENERATION' });

beforeEach(() => {
  render(
    <AppContextProvider>
      <Probe />
      <MultisampleTool />
    </AppContextProvider>,
  );
  act(() => load(60, 8001));
});
afterEach(() => vi.unstubAllGlobals());

const openFromFocus = () => fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
const openFromTable = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  fireEvent.click(screen.getByRole('button', { name: /edit waveform|zoom/i }));
};
for (const [from, open] of [
  ['the chosen recording', openFromFocus],
  ['the table', openFromTable],
] as const) {
  it(`keeps the sound that Trim was opened for, from ${from}, when files arrive`, () => {
    open();
    expect(shown()).toHaveTextContent('8001');
    // Higher keys come first, so the sound gets another place.
    act(() => load(72, 8002));
    expect(state.multisampleFiles.map((zone) => zone.name)).toEqual(['8002.wav', '8001.wav']);
    expect(shown()).toHaveTextContent('8001');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(starts()).toEqual({ '8001.wav': 0.1, '8002.wav': 0 });
  });
  it(`changes nothing when that sound is gone, from ${from}`, () => {
    act(() => load(72, 8002));
    if (from === 'the chosen recording')
      fireEvent.change(screen.getByRole('combobox', { name: 'Selected recording' }), {
        target: { value: '1' },
      });
    else {
      fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    }
    // The table shows the lowest key first.
    const buttons = screen.queryAllByRole('button', { name: /edit waveform|zoom/i });
    if (from === 'the table') fireEvent.click(buttons[0]);
    else openFromFocus();
    expect(shown()).toHaveTextContent('8001');
    act(() => dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 1 }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(starts()).toEqual({ '8002.wav': 0 });
    expect(state.notifications.at(-1)?.message).toBe(
      '“8001.wav” is no longer in the instrument. Nothing was changed.',
    );
  });
  it(`closes when another project is opened, from ${from}`, async () => {
    open();
    act(openAnother);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit sample' })).toBeNull());
    expect(starts()).toEqual({ '8001.wav': 0 });
  });
}

const question = () => screen.queryByText('are you sure you want to clear this sample?');
const confirm = () =>
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));
it('removes the sound that was asked about, also when files arrive before the answer', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  act(() => load(72, 8002));
  confirm();
  await waitFor(() => expect(Object.keys(starts())).toEqual(['8002.wav']));
  // The button that asked can be gone, so the focus goes to the heading.
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Edit your recordings' })).toHaveFocus(),
  );
});
it('removes all sounds, also those that arrived before the answer', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Clear all sounds' }));
  act(() => load(72, 8002));
  confirm();
  await waitFor(() => expect(state.multisampleFiles).toHaveLength(0));
});
it('drops the question when another project is opened', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  expect(question()).toBeVisible();
  act(openAnother);
  await waitFor(() => expect(question()).toBeNull());
  expect(Object.keys(starts())).toEqual(['8001.wav']);
});
