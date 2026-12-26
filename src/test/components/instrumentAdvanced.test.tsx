import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
  VirtualMidiKeyboard: ({ onUnassignedKeyClick }: { onUnassignedKeyClick(note: number): void }) => (
    <button onClick={() => onUnassignedKeyClick(50)}>empty key</button>
  ),
}));

let state: AppState, dispatch: (action: AppAction) => void;
function Probe() {
  ({ state, dispatch } = useAppContext());
  return null;
}
function load(rootNote: number, hasLoopData = false) {
  const audioBuffer = new AudioBuffer({ length: 8000, sampleRate: 8000, numberOfChannels: 1 });
  act(() =>
    dispatch({
      type: 'LOAD_MULTISAMPLE_FILE',
      payload: {
        file: new File(['x'], `${rootNote}.wav`),
        audioBuffer,
        rootNoteOverride: rootNote,
        metadata: {
          format: 'wav',
          duration: 1,
          sampleRate: 8000,
          bitDepth: 16,
          channels: 1,
          isFloat: false,
          audioBuffer,
          fileSize: 4,
          midiNote: rootNote,
          loopStart: hasLoopData ? 0.2 : 0,
          loopEnd: hasLoopData ? 0.8 : 0,
          hasLoopData,
          bringsLoop: hasLoopData,
        },
      },
    }),
  );
}
const edit = (...payload: AppAction[]) => act(() => payload.forEach((action) => dispatch(action)));
const line = () => document.querySelector('details[data-advanced] > summary')!;
const looping = () => screen.getByRole('switch', { name: 'Looping' });

beforeEach(() => {
  localStorage.clear();
  document.cookie.split('; ').forEach((cookie) => {
    document.cookie = `${cookie.split('=')[0]}=; max-age=0; path=/`;
  });
  render(
    <AppContextProvider>
      <Probe />
      <MultisampleTool />
    </AppContextProvider>,
  );
});

it('shows two fields and one closed line after an import', () => {
  load(60);
  load(72);
  const inView = [...document.querySelectorAll('input:not([type=file]), select, [role=switch]')];
  expect(inView.filter((field) => !field.closest('details'))).toEqual([
    screen.getByRole('combobox', { name: 'Selected recording' }),
    looping(),
  ]);
  expect(document.querySelectorAll('details')).toHaveLength(1);
  expect(line()).toHaveTextContent(/^Advanced standard settings$/);
  expect(line().closest('details')).not.toHaveAttribute('open');
});

it('has nothing about one recording while there is none, and nothing in the table', () => {
  expect(screen.queryByRole('region', { name: 'This recording', hidden: true })).toBeNull();
  expect(screen.getByText('No recordings yet')).toBeVisible();
  load(60);
  fireEvent.click(line());
  expect(screen.getByRole('region', { name: 'This recording' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(screen.queryByRole('region', { name: 'This recording' })).toBeNull();
  // The line stays open, and the button that was pressed keeps its place.
  expect(line().closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
});

it('counts what is not standard behind the line, and nothing that is in view', () => {
  load(60);
  edit({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true });
  expect(line()).toHaveTextContent('standard settings');
  edit(
    { type: 'SET_MULTISAMPLE_TRANSPOSE', payload: 3 },
    {
      type: 'SET_MULTISAMPLE_AMP_ENVELOPE',
      payload: { attack: 1, decay: 2, sustain: 3, release: 4 },
    },
    { type: 'SET_MULTISAMPLE_GAIN', payload: 2 },
    // The level alone does nothing.
    { type: 'SET_MULTISAMPLE_NORMALIZE_LEVEL', payload: -3 },
  );
  expect(line()).toHaveTextContent('3 changed');
  fireEvent.click(line());
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include this recording in the preset' }));
  expect(line()).toHaveTextContent('4 changed');
  // In the table the loop switch stands behind the line, and the box of one recording does not.
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(line()).toHaveTextContent('4 changed');
  edit({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: false });
  expect(line()).toHaveTextContent('3 changed');
});

it('says why looping is on or off', () => {
  load(60, true);
  expect(looping()).toBeChecked();
  expect(looping()).toHaveAccessibleDescription(/your files bring loops/);
  load(72);
  expect(looping()).not.toBeChecked();
  expect(looping()).toHaveAccessibleDescription(
    'Off for all, because only some of your sounds bring a loop.',
  );
  fireEvent.click(looping());
  expect(looping()).toHaveAccessibleDescription(/Counts for all recordings/);
  fireEvent.click(looping());
  expect(looping()).toHaveAccessibleDescription('Each recording plays once.');
  expect(state.multisampleSettings.loopSetBy).toBe('chosen');
});

it('says in the table too that only some sounds bring a loop, beside the switch', () => {
  load(60, true);
  load(72);
  fireEvent.click(line());
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  const toggle = () => document.getElementById('multisample-loop-enabled')!;
  const text = 'Off for all, because only some of your sounds bring a loop.';
  expect(screen.getByText(text)).toBeVisible();
  expect(toggle()).toHaveAccessibleDescription(text);
  fireEvent.click(toggle());
  expect(state.multisampleSettings).toMatchObject({ loopEnabled: true, loopSetBy: 'chosen' });
  expect(screen.queryByText(text)).toBeNull();
  expect(toggle()).toHaveAccessibleDescription('');
});

describe('Add sounds after an empty key was clicked', () => {
  const add = () => screen.getByRole('button', { name: /^Add sounds/ });
  const forKey = () =>
    document.querySelector('input[type=file]:not([multiple]):not([aria-label])')!;
  beforeEach(() => {
    fireEvent.click(screen.getByRole('button', { name: 'empty key' }));
    expect(add()).toHaveAccessibleName('Add sounds to MIDI 50');
  });
  it.each([
    ['cancelled', () => fireEvent(forKey(), new Event('cancel', { bubbles: true }))],
    ['closed without a file', () => fireEvent.change(forKey(), { target: { files: [] } })],
  ])('is the normal one again when the file window is %s', (_, close) => {
    fireEvent.click(add());
    close();
    expect(add()).toHaveAccessibleName('Add sounds');
  });
  it('is the normal one again in another project', () => {
    edit({ type: 'BUMP_PROJECT_GENERATION' });
    expect(add()).toHaveAccessibleName('Add sounds');
  });
});

describe('a yes counts for what was asked, also when something was queued just before it', () => {
  const keys = () => state.multisampleFiles.map(({ rootNote }) => rootNote);
  const ask = (name: string) => {
    fireEvent.click(line());
    fireEvent.click(screen.getByRole('button', { name }));
  };
  /** Nothing is rendered between the two. */
  const yesAfter = (change: () => void) =>
    act(async () => {
      change();
      screen.getByRole('button', { name: 'ok' }).click();
    });
  const remove = (payload: number) => dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload });
  const otherProject = () => dispatch({ type: 'BUMP_PROJECT_GENERATION' });
  beforeEach(() => {
    load(60);
    load(72);
    fireEvent.change(screen.getByRole('combobox', { name: 'Selected recording' }), {
      target: { value: 0 },
    });
    expect(keys()).toEqual([72, 60]);
  });

  it('Remove takes the recording away wherever it is now', async () => {
    ask('Remove');
    await yesAfter(() =>
      dispatch({ type: 'REORDER_MULTISAMPLE_FILES', payload: { fromIndex: 0, toIndex: 1 } }),
    );
    expect(keys()).toEqual([60]);
  });
  it('Remove takes nothing away when the recording is gone, and says so', async () => {
    ask('Remove');
    await yesAfter(() => remove(0));
    expect(keys()).toEqual([60]);
    expect(state.notifications.at(-1)!.message).toMatch(/“72\.wav” is no longer/);
  });
  it('Clear all takes what is there by then', async () => {
    ask('Clear all sounds');
    await yesAfter(() => load(50));
    expect(keys()).toEqual([]);
    edit({ type: 'UNDO' });
    expect(keys()).toEqual([72, 60, 50]);
  });
  it.each(['Remove', 'Clear all sounds', 'Reset whole instrument'])(
    '%s changes nothing in another project',
    async (name) => {
      edit({ type: 'SET_MULTISAMPLE_PRESET_NAME', payload: 'Other' });
      ask(name);
      const { multisampleFiles, multisampleSettings } = state;
      await yesAfter(otherProject);
      expect(state).toMatchObject({ projectGeneration: 1, multisampleFiles, multisampleSettings });
      expect(state.notifications.map(({ title }) => title)).toContain('window closed');
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );
});

it('looping follows the recordings that are in the preset, also through Undo', async () => {
  load(60, true);
  load(72);
  fireEvent.click(line());
  const included = () =>
    screen.getByRole('checkbox', { name: 'Include this recording in the preset' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Selected recording' }), {
    target: { value: state.multisampleFiles.findIndex(({ rootNote }) => rootNote === 72) },
  });
  expect(looping()).not.toBeChecked();
  fireEvent.click(included());
  expect(looping()).toBeChecked();
  expect(looping()).toHaveAccessibleDescription(/your files bring loops/);
  fireEvent.click(included());
  expect(looping()).not.toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
  });
  expect(state.multisampleFiles).toHaveLength(1);
  expect(looping()).toBeChecked();
  edit({ type: 'UNDO' });
  expect(looping()).not.toBeChecked();
});

it('offers to reset the loop switch only when it is not as the recordings want it', () => {
  load(60, true);
  fireEvent.click(line());
  const reset = () => screen.getByRole('button', { name: 'reset settings' });
  expect(reset()).toBeDisabled();
  fireEvent.click(looping());
  expect(looping()).not.toBeChecked();
  expect(reset()).toBeEnabled();
  fireEvent.click(looping());
  expect(reset()).toBeDisabled();
  fireEvent.click(looping());
  fireEvent.click(reset());
  expect(looping()).toBeChecked();
  expect(looping()).toHaveAccessibleDescription(/your files bring loops/);
  load(72);
  expect(looping()).not.toBeChecked();
});

it('says once that C3 and C4 can both mean note 60', () => {
  load(60);
  fireEvent.click(line());
  const all = within(screen.getByRole('region', { name: 'All recordings' }));
  expect(all.getByText(/^C3 and C4 can both mean note 60\./)).toBeVisible();
  expect(screen.getByText('Key C3')).toBeVisible();
  fireEvent.click(all.getByRole('switch', { name: 'c4=60' }));
  expect(screen.getByText('Key C4')).toBeVisible();
});
