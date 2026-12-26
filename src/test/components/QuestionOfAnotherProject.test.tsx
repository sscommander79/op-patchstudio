import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import { DrumTool } from '../../components/drum/DrumTool';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import * as projectArchive from '../../utils/projectArchive';
import * as studioDemo from '../../utils/studioDemo';
import * as projectHistory from '../../utils/projectHistory';
import type { RestoredProject } from '../../utils/projectSerialization';

vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ play: vi.fn(async () => true), stopCurrentPlayback: vi.fn() }),
}));
vi.mock('../../utils/sessionStorageIndexedDB', () => ({
  sessionStorageIndexedDB: { resetSavedToLibraryFlag: vi.fn(async () => {}) },
}));

let state!: AppState;
let dispatch!: (action: AppAction) => void;
function Project() {
  ({ state, dispatch } = useAppContext());
  return (
    <>
      <ProjectToolbar />
      <DrumTool />
    </>
  );
}

/** A project with these drum sounds, in which every setting that can be reset is changed. */
function project(...names: string[]): RestoredProject {
  const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
  return {
    ...initialState,
    drumSettings: {
      ...initialState.drumSettings,
      presetName: `Kit of ${names.length}`,
      sampleRate: 22_050,
      presetSettings: { ...initialState.drumSettings.presetSettings, volume: 42 },
    },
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
  };
}
const kit = () => ({
  sounds: state.drumSamples.flatMap(({ name, isLoaded, playmode }) =>
    isLoaded ? [`${name} ${playmode}`] : [],
  ),
  name: state.drumSettings.presetName,
  rate: state.drumSettings.sampleRate,
  volume: state.drumSettings.presetSettings.volume,
});
const notices = () => state.notifications.map(({ message }) => message);
const CLOSED = 'Another project was opened. Nothing from the open window was saved.';

const button = (name: string | RegExp) => screen.getByRole('button', { name, hidden: true });
/** Each question about the kit: the button that asks it, and the one that says yes. */
const questions = [
  ['Clear all sounds', 'Clear all sounds', 'ok'],
  ['Remove', /^Remove/, 'ok'],
  ['Reset whole instrument', 'Reset whole instrument', 'ok'],
  ['reset of the audio settings', 'reset audio settings', 'ok'],
  ['reset of the preset settings', 'reset settings', 'ok'],
  ['Bulk edit', 'Edit multiple sounds', /^Apply to/],
  ['Studio Seed', 'Add demo kit', 'Replace drum kit'],
] as const;

function start() {
  render(
    <AppContextProvider>
      <Project />
    </AppContextProvider>,
  );
  act(() => {
    dispatch({ type: 'SET_SESSION_RECOVERY_RESOLVED', payload: true });
    dispatch({ type: 'RESTORE_SESSION', payload: project('kick.wav', 'snare.wav') });
  });
}
function ask(opens: string | RegExp) {
  fireEvent.click(button(opens));
  const dialog = screen.getByRole('dialog');
  if (opens === 'Edit multiple sounds')
    fireEvent.change(within(dialog).getByLabelText('Play mode'), { target: { value: 'loop' } });
  return dialog;
}

afterEach(() => vi.restoreAllMocks());

it.each(
  questions.flatMap(([what, opens]) => [
    [what, 'a kit', opens, ['hat.wav', 'clap.wav', 'tom.wav']] as const,
    [what, 'an empty kit', opens, []] as const,
  ]),
)('%s: the question goes when a slow backup opens %s', async (_what, _kit, opens, sounds) => {
  start();
  let arrive!: (value: RestoredProject) => void;
  vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
    new Promise((resolve) => (arrive = resolve)),
  );
  fireEvent.change(screen.getByLabelText('Project backup file'), {
    target: { files: [new File(['x'], 'slow.opstudio')] },
  });
  ask(opens);
  await act(async () => arrive(project(...sounds)));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(kit()).toEqual({
    sounds: sounds.map((name) => `${name} oneshot`),
    name: `Kit of ${sounds.length}`,
    rate: 22_050,
    volume: 42,
  });
  expect(notices().filter((message) => message === CLOSED)).toHaveLength(1);
});

it.each(questions)(
  '%s: a yes in the moment in which another project opens changes nothing',
  async (_what, opens, yes) => {
    start();
    const dialog = ask(opens);
    await act(async () => {
      dispatch({ type: 'RESTORE_SESSION', payload: project('hat.wav', 'clap.wav') });
      fireEvent.click(within(dialog).getByRole('button', { name: yes }));
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(kit()).toEqual({
      sounds: ['hat.wav oneshot', 'clap.wav oneshot'],
      name: 'Kit of 2',
      rate: 22_050,
      volume: 42,
    });
    expect(notices()).toEqual([CLOSED]);
  },
);

it.each(questions.filter(([what]) => what !== 'Studio Seed'))(
  '%s: a yes in the same project does it, and no window is said to be closed',
  async (_what, opens, yes) => {
    start();
    const before = kit();
    const dialog = ask(opens);
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: yes })));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(kit()).not.toEqual(before);
    expect(notices()).not.toContain(CLOSED);
  },
);

it('Studio Seed: its own kit makes a new project, and no window is said to be closed', async () => {
  vi.spyOn(studioDemo, 'generateStudioSeedKit').mockResolvedValue({} as never);
  vi.spyOn(studioDemo, 'finalizeStudioSeedOperation').mockImplementation((now) => ({
    drumSamples: now.drumSamples,
    drumSettings: now.drumSettings,
    importedDrumPreset: null,
    assignedCount: 10,
    unassignedCount: 0,
    selectedIndex: 0,
  }));
  start();
  const before = state.projectGeneration!;
  const dialog = ask('Add demo kit');
  await act(async () =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace drum kit' })),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.projectGeneration).toBe(before + 1);
  expect(notices()).toEqual(['10 sounds assigned']);
});

it('Remove takes the sound it was asked about, wherever that is by now', async () => {
  start();
  const dialog = ask(/^Remove/);
  act(() => dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 1 } }));
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'ok' })));
  expect(kit().sounds).toEqual(['snare.wav oneshot']);
});

it('Remove says that its own sound is too large for Undo, wherever that is by now', () => {
  // Only the first sound is too large to be kept.
  vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockImplementation((_before, { drumSamples }) =>
    drumSamples.some(({ name }) => name === 'kick.wav'),
  );
  start();
  const dialog = ask(/^Remove/);
  expect(dialog).toHaveTextContent('too large for Undo');
  act(() => dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 1 } }));
  expect(state.drumSamples[1].name).toBe('kick.wav');
  expect(dialog).toHaveTextContent('too large for Undo');
});

it('Studio Seed: refused in the moment in which a backup opens, its question closes too', async () => {
  let finish!: () => void;
  vi.spyOn(studioDemo, 'generateStudioSeedKit').mockReturnValue(
    new Promise((resolve) => (finish = () => resolve({} as never))),
  );
  start();
  const dialog = ask('Add demo kit');
  await act(async () =>
    fireEvent.click(within(dialog).getByRole('button', { name: 'Replace drum kit' })),
  );
  // Both are reduced before anything is rendered.
  await act(async () => {
    dispatch({ type: 'RESTORE_SESSION', payload: project('hat.wav') });
    finish();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(state.studioSeedCommitResult).toMatchObject({ status: 'rejected' });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(notices()).toContain(CLOSED);
  expect(kit().sounds).toEqual(['hat.wav oneshot']);
});

it('Bulk edit starts anew for the project of a backup that opened late', async () => {
  start();
  let arrive!: (value: RestoredProject) => void;
  vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
    new Promise((resolve) => (arrive = resolve)),
  );
  fireEvent.change(screen.getByLabelText('Project backup file'), {
    target: { files: [new File(['x'], 'slow.opstudio')] },
  });
  ask('Edit multiple sounds');
  await act(async () => arrive(project('hat.wav', 'clap.wav')));
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(button('Edit multiple sounds'));
  expect(within(screen.getByRole('dialog')).getByLabelText('Play mode')).toHaveValue('oneshot');
});

it('Remove takes no other sound when its own is gone', async () => {
  start();
  const dialog = ask(/^Remove/);
  act(() => dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 }));
  await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'ok' })));
  expect(kit().sounds).toEqual(['snare.wav oneshot']);
  expect(notices()).toEqual(['“kick.wav” is no longer in the kit. Nothing was changed.']);
});
