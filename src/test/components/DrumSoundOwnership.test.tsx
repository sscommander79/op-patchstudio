import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrumTool } from '../../components/drum/DrumTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
  type AppState,
  type DrumSample,
} from '../../context/AppContext';
import { drumPadClashes } from '../../utils/drumPlaces';

vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ play: vi.fn(async () => true), stopCurrentPlayback: vi.fn() }),
}));

let state!: AppState;
let dispatch!: (action: AppAction) => void;
function Project() {
  const context = useAppContext();
  state = context.state;
  dispatch = context.dispatch;
  return <DrumTool />;
}

/** A sound of one second that starts to swing before and after zero, so that a crossing is near. */
function sound(name: string, exportedTo?: number): Partial<DrumSample> {
  const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
  audioBuffer
    .getChannelData(0)
    .forEach((_, frame, data) => (data[frame] = Math.sin((frame + 5) / 7)));
  return {
    file: new File([name], name),
    audioBuffer,
    name,
    isLoaded: true,
    outPoint: 1,
    duration: 1,
    isAssigned: exportedTo !== undefined,
    assignedKey: exportedTo,
  };
}
const project = (sounds: Record<number, Partial<DrumSample>>) =>
  ({
    ...initialState,
    drumSamples: Object.entries(sounds).map(([index, item]) => ({
      ...initialState.drumSamples[0],
      ...item,
      originalIndex: Number(index),
    })),
  }) as unknown as Extract<AppAction, { type: 'IMPORT_PROJECT' }>['payload'];
/** Opens a project, as a saved one is opened. Its places are given by their index. */
function open(sounds: Record<number, Partial<DrumSample>>) {
  render(
    <AppContextProvider>
      <Project />
    </AppContextProvider>,
  );
  act(() => dispatch({ type: 'RESTORE_SESSION', payload: project(sounds) }));
}
const press = (index: number) =>
  fireEvent.click(document.querySelector(`button[data-drum-pad="${index}"]`)!);
const names = () => state.drumSamples.map((item) => (item.isLoaded ? item.name : ''));
const target = (index: number) =>
  fireEvent.change(screen.getByLabelText('Move or swap with pad'), {
    target: { value: String(index) },
  });
const move = () => screen.getByRole('button', { name: 'Move or swap', hidden: true });

beforeEach(() => vi.clearAllMocks());

describe('Move or swap with a pad that a sound shown elsewhere is exported to', () => {
  it('is not offered as an empty pad, and names that sound', () => {
    open({ 0: sound('kick.wav', 0), 5: sound('clap.wav', 2) });
    press(0);
    target(2);
    expect(screen.queryByText('Pad 3 is empty. The selected sound will move there.')).toBeNull();
    expect(screen.getByText(/Pad 3, snare, is used by “clap\.wav”/)).toBeInTheDocument();
    fireEvent.click(move());
    expect(names().slice(0, 6)).toEqual(['kick.wav', '', '', '', '', 'clap.wav']);
    expect(drumPadClashes(state.drumSamples)).toEqual([]);
  });

  it('is not done either when the other sound of a swap would go to such a pad', () => {
    // Pad 1 shows a sound that is exported to pad 9, and clap is exported to pad 1.
    open({ 0: sound('kick.wav', 8), 3: sound('snare.wav', 3), 5: sound('clap.wav', 0) });
    press(0);
    target(3);
    expect(screen.getByText(/Pad 1, kick, is used by “clap\.wav”/)).toBeInTheDocument();
    fireEvent.click(move());
    expect(names().slice(0, 6)).toEqual(['kick.wav', '', '', 'snare.wav', '', 'clap.wav']);
  });

  it('is done for that sound itself, to the pad it is exported to and to the one it is shown on', () => {
    open({ 0: sound('kick.wav', 0), 5: sound('clap.wav', 2) });
    press(5);
    target(2);
    expect(screen.getByText(/pad 3 is empty/i)).toBeInTheDocument();
    fireEvent.click(move());
    expect(names().slice(0, 6)).toEqual(['kick.wav', '', 'clap.wav', '', '', '']);
    expect(state.drumSamples[2]).toMatchObject({ isAssigned: true, assignedKey: 2 });

    act(() => dispatch({ type: 'UNDO' }));
    expect(state.drumSamples[5].assignedKey).toBe(2);
    target(5);
    expect(screen.getByText(/shown on this pad, but exported to pad 3/i)).toBeInTheDocument();
    fireEvent.click(move());
    expect(state.drumSamples[5]).toMatchObject({ name: 'clap.wav', assignedKey: 5 });
    expect(screen.getByText('The selected sound is on this pad now.')).toBeInTheDocument();
    expect(move()).toBeDisabled();
  });

  it('gives a sound without a pad its pad in the same way', () => {
    open({ 5: sound('clap.wav', 2), 24: sound('waits.wav') });
    fireEvent.click(screen.getByRole('button', { name: 'waits.wav', hidden: true }));
    target(2);
    expect(screen.getByText(/is used by “clap\.wav”/)).toBeInTheDocument();
    fireEvent.click(move());
    expect(names()[24]).toBe('waits.wav');
    target(3);
    fireEvent.click(move());
    expect(names()[3]).toBe('waits.wav');
  });
});

describe('what is being set belongs to its sound', () => {
  const start = () => screen.getByLabelText('Playback start (seconds)');

  it('is not given to the sound that takes the place while a number is typed', () => {
    open({ 0: sound('kick.wav', 0) });
    fireEvent.change(start(), { target: { value: '0.25' } });
    // An import that ends now, as it does when the project is told of it.
    act(() =>
      dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 0, updates: sound('other.wav', 0) },
      }),
    );
    fireEvent.blur(start());
    expect(state.drumSamples[0]).toMatchObject({ name: 'other.wav', inPoint: 0 });
    expect(start()).toHaveValue(0);
  });

  it('follows its sound to another pad', () => {
    open({ 0: sound('kick.wav', 0), 3: sound('snare.wav', 3) });
    fireEvent.change(start(), { target: { value: '0.25' } });
    act(() => dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 3 } }));
    fireEvent.blur(start());
    expect(state.drumSamples[3]).toMatchObject({ name: 'kick.wav', inPoint: 0.25 });
    expect(state.drumSamples[0]).toMatchObject({ name: 'snare.wav', inPoint: 0 });
  });

  it('is kept by a held slider when another pad is pressed, as one step of Undo', () => {
    open({ 0: sound('kick.wav', 0), 3: sound('snare.wav', 3) });
    press(0);
    const gain = () => screen.getByRole('slider', { name: 'Gain', hidden: true });
    const held = gain();
    fireEvent.pointerDown(held);
    fireEvent.change(held, { target: { value: '4' } });
    fireEvent.change(held, { target: { value: '6' } });
    press(3);
    // The finger is still on it.
    fireEvent.change(held, { target: { value: '9' } });
    expect(gain()).toHaveValue('0');
    expect([0, 3].map((index) => state.drumSamples[index].gain)).toEqual([6, 0]);
    act(() => dispatch({ type: 'UNDO' }));
    expect([0, 3].map((index) => state.drumSamples[index].gain)).toEqual([0, 0]);
  });
});

describe('Trim is for the sound it was opened for', () => {
  const trim = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
    fireEvent.change(screen.getByLabelText('Playback start frames'), { target: { value: '800' } });
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save markers' }));

  it('and goes to where that is when the window is closed', () => {
    open({ 0: sound('kick.wav', 0), 3: sound('snare.wav', 3) });
    trim();
    act(() => dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 3 } }));
    save();
    expect(state.drumSamples[3]).toMatchObject({ name: 'kick.wav', inPoint: 0.1 });
    expect(state.drumSamples[0]).toMatchObject({ name: 'snare.wav', inPoint: 0 });
  });

  it('and changes nothing, but says so, when that is gone', () => {
    open({ 0: sound('kick.wav', 0), 3: sound('snare.wav', 3) });
    trim();
    act(() =>
      dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 0, updates: sound('other.wav', 0) },
      }),
    );
    save();
    expect(state.drumSamples[0]).toMatchObject({ name: 'other.wav', inPoint: 0 });
    expect(state.notifications.at(-1)?.message).toBe(
      '“kick.wav” is no longer in the kit. Nothing was changed.',
    );
  });
});

describe('what is saved before the screen shows what changed under the window', () => {
  const kick = sound('kick.wav', 0),
    trim = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
      fireEvent.change(screen.getByLabelText('Playback start frames'), {
        target: { value: '800' },
      });
    },
    press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name })),
    starts = () => [0, 3].map((index) => state.drumSamples[index].inPoint);

  // The same sound can be in the other project too. What was set was not meant for that one.
  it.each([
    ['another sound', () => sound('other.wav', 0)],
    ['the same sound', () => kick],
  ])('goes to no other project, with %s on that pad', (_, there) => {
    open({ 0: kick, 3: sound('snare.wav', 3) });
    trim();
    act(() => {
      dispatch({ type: 'IMPORT_PROJECT', payload: project({ 0: there(), 3: sound('b.wav', 3) }) });
      press('Save markers');
    });
    expect(starts()).toEqual([0, 0]);
    expect(state.notifications.at(-1)?.message).toBe(
      'Another project was opened. Nothing from the open window was saved.',
    );
  });

  it('goes to no other project for all sounds either', () => {
    open({ 0: kick, 3: sound('snare.wav', 3) });
    trim();
    press('Save for all…');
    act(() => {
      dispatch({ type: 'IMPORT_PROJECT', payload: project({ 0: sound('a.wav', 0), 3: kick }) });
      press('Replace markers on 2 samples');
    });
    expect(starts()).toEqual([0, 0]);
    expect(state.notifications.at(-1)?.message).toBe(
      'Another project was opened. Nothing from the open window was saved.',
    );
  });

  it('is told once, also when two windows were open', () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    open({ 0: kick, 3: sound('snare.wav', 3) });
    fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
    fireEvent.click(screen.getAllByTitle('settings')[0]);
    press('Zoom waveform');
    press('Save for all…');
    act(() => {
      dispatch({ type: 'IMPORT_PROJECT', payload: project({ 0: sound('a.wav', 0), 3: kick }) });
      press('Replace markers on 2 samples');
    });
    vi.unstubAllGlobals();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(starts()).toEqual([0, 0]);
    const told = () => state.notifications.filter(({ title }) => title === 'window closed');
    expect(told()).toHaveLength(1);
    // The next project is another matter.
    fireEvent.click(screen.getAllByTitle('settings')[0]);
    act(() => dispatch({ type: 'IMPORT_PROJECT', payload: project({ 0: kick }) }));
    expect(told()).toHaveLength(2);
  });

  it('goes with its sound to another pad', () => {
    open({ 0: kick, 3: sound('snare.wav', 3) });
    trim();
    act(() => {
      dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 3 } });
      press('Save markers');
    });
    expect(starts()).toEqual([0, 0.1]);
  });
});

describe('sounds that find their pad by themselves', () => {
  it('leaves a pad to the sound that is exported to it, when the demo kit is added', async () => {
    // The demo kit would like to have pad 3 for its snare. All other pads are taken but pad 2.
    open(
      Object.fromEntries(
        Array.from({ length: 24 }, (_, index) => index)
          .filter((index) => index !== 1 && index !== 2)
          .map((index) => [index, sound(`${index}.wav`, index === 5 ? 2 : index)]),
      ),
    );
    act(() => dispatch({ type: 'SET_SESSION_RECOVERY_RESOLVED', payload: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Add demo kit', hidden: true }));
    expect(screen.getByText(/10 of 10 preferred pads are in use: .*Pad 3,/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add to project' }));
    await waitFor(() => expect(names()[1]).toBe('Seed Kick'), { timeout: 10_000 });
    expect(names()[2]).toBe('');
    expect(names().slice(24)).toHaveLength(9);
    expect(drumPadClashes(state.drumSamples)).toEqual([]);
    expect(state.notifications.at(-1)?.message).toBe('1 sound assigned; 9 kept without a pad');
  });
});

it('moves start and end of one sound to zero crossings with the settings that everyone has', () => {
  open({ 0: sound('kick.wav', 0) });
  expect(state.drumSettings.autoZeroCrossing).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Apply zero crossing', hidden: true }));
  const { inPoint, outPoint } = state.drumSamples[0];
  expect(inPoint).toBeGreaterThan(0);
  expect(outPoint).toBeLessThan(1);
});
