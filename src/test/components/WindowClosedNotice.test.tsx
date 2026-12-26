import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { DrumTool } from '../../components/drum/DrumTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
  type AppState,
} from '../../context/AppContext';

vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ play: vi.fn(async () => true), stopCurrentPlayback: vi.fn() }),
}));

let state!: AppState;
let dispatch!: (action: AppAction) => void;
function Project() {
  ({ state, dispatch } = useAppContext());
  return <DrumTool />;
}

/** Opens a project with these drum sounds, or with none. */
function openProject(...names: string[]) {
  const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
  act(() =>
    dispatch({
      type: 'RESTORE_SESSION',
      payload: {
        ...initialState,
        drumSamples: names.map((name, index) => ({
          ...initialState.drumSamples[0],
          file: new File([name], name),
          audioBuffer,
          name,
          isLoaded: true,
          outPoint: 1,
          duration: 1,
          isAssigned: true,
          assignedKey: index,
          originalIndex: index,
        })),
      } as unknown as Extract<AppAction, { type: 'RESTORE_SESSION' }>['payload'],
    }),
  );
}
const told = () =>
  state.notifications.filter(
    ({ message }) =>
      message === 'Another project was opened. Nothing from the open window was saved.',
  );

it.each([
  ['with drum sounds', ['snare.wav']],
  ['without drum sounds', []],
])('a window that another project closes says so, for a project %s', async (_, sounds) => {
  render(
    <AppContextProvider>
      <Project />
    </AppContextProvider>,
  );
  openProject('kick.wav');
  fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
  expect(screen.getByRole('button', { name: 'Save markers' })).toBeInTheDocument();
  openProject(...sounds);
  await waitFor(() => expect(told()).toHaveLength(1));
  expect(screen.queryByRole('button', { name: 'Save markers' })).toBeNull();
  // An empty kit still opens on its sources.
  expect(
    screen.getByRole('heading', {
      level: 1,
      name: sounds.length ? 'your drum kit' : 'where are your drum sounds?',
    }),
  ).toBeInTheDocument();
});

it('says nothing when no window was open', () => {
  render(
    <AppContextProvider>
      <Project />
    </AppContextProvider>,
  );
  openProject('kick.wav');
  openProject();
  expect(told()).toHaveLength(0);
});
