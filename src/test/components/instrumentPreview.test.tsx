import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AppContextProvider,
  useAppContext,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
import type { RecorderRequest } from '../../components/common/MainTabs';

/** Whether the audio device answers. While it does not, a preview is still being prepared. */
const audio = vi.hoisted(() => ({
  asleep: false,
  voices: [] as {
    id: string;
    signal: AbortSignal;
    released: boolean;
    /** It was let go and still sounds. */
    fading: boolean;
    loopEnabled: boolean;
    playMode?: string;
  }[],
}));
vi.mock('../../hooks/useAudioPlayer', async () => {
  const { useState } = await import('react');
  // Each user of it has a player of its own, and ends only what that one has started.
  const player = () => {
    const own: typeof audio.voices = [],
      end = (voice: (typeof own)[number], hard: boolean) => {
        voice.fading = !hard && (voice.fading || !voice.released);
        voice.released = true;
      };
    return {
      play: vi.fn(),
      playWithADSR: (
        _buffer: AudioBuffer,
        id: string,
        {
          signal,
          loopEnabled,
          playMode,
        }: { signal: AbortSignal; loopEnabled: boolean; playMode?: string },
      ) => {
        const voice = { id, signal, loopEnabled, playMode, released: false, fading: false };
        own.push(voice);
        audio.voices.push(voice);
        return audio.asleep ? new Promise(() => {}) : Promise.resolve({});
      },
      releaseNote: (id: string, hard = false) =>
        own.filter((voice) => voice.id === id).forEach((voice) => end(voice, hard)),
      stopAllNotes: () => own.forEach((voice) => end(voice, true)),
    };
  };
  return { useAudioPlayer: () => useState(player)[0] };
});
vi.mock('../../components/multisample/VirtualMidiKeyboard', () => ({
  VirtualMidiKeyboard: () => null,
}));
vi.mock('../../components/common/RecordingModal', () => ({
  RecordingModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <p>recorder, {sounding().length} sounding</p> : null,
}));
vi.mock('../../utils/sampleSuggestions', () => ({
  suggestSampleMarkers: () => ({
    trim: { start: 100, end: 7000 },
    loop: { start: 2000, end: 4000 },
  }),
}));

const sounding = () =>
  audio.voices.filter(({ signal, released, fading }) => fading || (!signal.aborted && !released));
let state: AppState, dispatch: (action: AppAction) => void;
function Probe() {
  ({ state, dispatch } = useAppContext());
  return null;
}
const tool = (request?: RecorderRequest) => (
  <AppContextProvider>
    <MultisampleRootChoiceProvider>
      <Probe />
      <MultisampleTool recorderRequest={request} />
    </MultisampleRootChoiceProvider>
  </AppContextProvider>
);
function load(rootNote: number, bringsLoop = false) {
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
          loopStart: 0,
          loopEnd: 0,
          hasLoopData: false,
          bringsLoop,
        },
      },
    }),
  );
}
const button = (name: string) => screen.getByRole('button', { name }),
  click = (name: string) => fireEvent.click(button(name)),
  advanced = () => document.querySelector<HTMLDetailsElement>('details[data-advanced]')!,
  chosen = () => within(screen.getByRole('region', { name: 'Chosen recording' })),
  hear = (name: string) => {
    click(name);
    expect(sounding()).toHaveLength(1);
  };
let view: ReturnType<typeof render>;
beforeEach(() => {
  audio.asleep = false;
  audio.voices = [];
  localStorage.clear();
  view = render(tool());
  load(60);
});

describe.each([
  ['that sounds', false],
  ['that is still being prepared', true],
])('a preview %s', (_, asleep) => {
  beforeEach(() => {
    audio.asleep = asleep;
    fireEvent.click(advanced().querySelector('summary')!);
    click('Suggest start, end and loop');
  });
  it.each(['Listen to trim', 'Listen to loop'])('%s ends with its suggestion', (listen) => {
    hear(listen);
    click('Discard');
    expect(sounding()).toEqual([]);
    expect(button('Listen')).toBeVisible();
  });
  it('ends when the recording is no longer as the suggestion was made for', () => {
    hear('Listen to loop');
    act(() =>
      dispatch({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { inPoint: 0.2 } },
      }),
    );
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    expect(sounding()).toEqual([]);
  });
  it('ends when Advanced closes, with the button that stops it', async () => {
    hear('Listen to loop');
    fireEvent.click(advanced().querySelector('summary')!);
    await waitFor(() => expect(sounding()).toEqual([]));
    expect(advanced().open).toBe(false);
  });
  it.each(['Listen', 'Listen to loop'])('%s can be stopped where Listen is', (listen) => {
    hear(listen);
    expect(chosen().queryByRole('button', { name: 'Listen' })).toBeNull();
    fireEvent.click(chosen().getByRole('button', { name: 'Stop' }));
    expect(sounding()).toEqual([]);
    expect(chosen().getByRole('button', { name: 'Listen' })).toBeVisible();
  });
  it.each(['Record at this key', /^Record/])('ends before the recorder opens: %s', (name) => {
    hear('Listen');
    fireEvent.click(screen.getAllByRole('button', { name })[0]);
    expect(screen.getByText('recorder, 0 sounding')).toBeVisible();
  });
  it('ends before the recorder opens from elsewhere', () => {
    hear('Listen');
    view.rerender(tool({ id: 1, start: 'one' } as unknown as RecorderRequest));
    expect(screen.getByText('recorder, 0 sounding')).toBeVisible();
  });
});

describe('what the table plays', () => {
  const play = () => screen.getAllByTitle('play')[0];
  beforeEach(() => {
    fireEvent.click(advanced().querySelector('summary')!);
    click('Table');
  });
  const recorders: [string, () => void][] = [
    ['the button for the instrument', () => click('Record')],
    ['elsewhere', () => view.rerender(tool({ id: 2, start: 'one' } as unknown as RecorderRequest))],
  ];
  it.each(recorders)('ends before the recorder opens from %s', (_, open) => {
    fireEvent.mouseDown(play());
    expect(sounding()).toHaveLength(1);
    open();
    expect(screen.getByText('recorder, 0 sounding')).toBeVisible();
  });
  it.each(recorders)('ends with its release too, before it opens from %s', (_, open) => {
    fireEvent.mouseDown(play());
    fireEvent.mouseUp(play());
    expect(sounding()).toHaveLength(1);
    open();
    expect(screen.getByText('recorder, 0 sounding')).toBeVisible();
  });
  it.each(recorders)('does not start any more when it opens from %s', (_, open) => {
    audio.asleep = true;
    fireEvent.mouseDown(play());
    open();
    expect(screen.getByText('recorder, 0 sounding')).toBeVisible();
    expect(audio.voices[0].signal.aborted).toBe(true);
  });
});

describe('Listen repeats a recording that brings no loop', () => {
  // The other one brings a loop, and this one is not in the preset, so looping is on.
  beforeEach(() => {
    load(72, true);
    act(() =>
      dispatch({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 1, updates: { included: false } },
      }),
    );
    expect(state.multisampleSettings).toMatchObject({ loopEnabled: true, loopSetBy: 'files' });
    act(() => dispatch({ type: 'SET_SELECTED_MULTISAMPLE', payload: 1 }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Selected recording' }), {
      target: { value: 1 },
    });
  });
  const inFocus = () => click('Listen');
  const inTable = (rootNote: number) => {
    fireEvent.click(advanced().querySelector('summary')!);
    click('Table');
    const row = state.multisampleFiles.findIndex((file) => file.rootNote === rootNote);
    fireEvent.mouseDown(document.querySelector(`[data-multisample-zone="${row}"] [title="play"]`)!);
  };
  const set = () => act(() => dispatch({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }));
  it.each([
    ['Focus', inFocus],
    ['Table', () => inTable(60)],
  ])('not because of the others, but when somebody has set it: %s', (_, listen) => {
    listen();
    expect(audio.voices.at(-1)!.loopEnabled).toBe(false);
    if (screen.queryByRole('button', { name: 'Stop' })) click('Stop');
    set();
    if (screen.queryByRole('button', { name: 'Listen' })) click('Listen');
    else fireEvent.mouseDown(screen.getAllByTitle('play')[0]);
    expect(audio.voices.at(-1)!.loopEnabled).toBe(true);
  });
  it('and one that brings a loop repeats, in both', () => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Selected recording' }), {
      target: { value: 0 },
    });
    inFocus();
    expect(audio.voices.at(-1)!.loopEnabled).toBe(true);
    inTable(72);
    expect(audio.voices).toHaveLength(2);
    expect(audio.voices.at(-1)!.loopEnabled).toBe(true);
  });
  it.each([
    ['Focus', 60, false],
    ['Table', 60, false],
    ['Table', 72, true],
  ])('and neither does Play in Trim: %s, %i', async (view, rootNote, repeats) => {
    const row = state.multisampleFiles.findIndex((file) => file.rootNote === rootNote);
    if (view === 'Table') {
      fireEvent.click(advanced().querySelector('summary')!);
      click('Table');
      fireEvent.click(
        within(document.querySelector<HTMLElement>(`[data-multisample-zone="${row}"]`)!).getByTitle(
          /zoom|trim/i,
        ),
      );
    } else click('Trim');
    const trim = within(screen.getByRole('dialog'));
    // The switch of the instrument is on, so nothing may say that it is off.
    expect(trim.queryByText(/Looping is off for this instrument/)).toBeNull();
    await act(async () => fireEvent.click(trim.getByRole('button', { name: 'Play' })));
    expect(audio.voices.at(-1)!.loopEnabled).toBe(repeats);
    await act(async () => fireEvent.click(trim.getByRole('button', { name: 'Play loop' })));
    expect(audio.voices.at(-1)!.loopEnabled).toBe(true);
  });
  it('and a suggested loop always does', () => {
    fireEvent.click(advanced().querySelector('summary')!);
    click('Suggest start, end and loop');
    click('Listen to loop');
    expect(audio.voices.at(-1)!.loopEnabled).toBe(true);
  });
});

it('the recording itself goes on when Advanced closes, because its Stop is still in view', async () => {
  fireEvent.click(advanced().querySelector('summary')!);
  hear('Listen');
  fireEvent.click(advanced().querySelector('summary')!);
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(sounding()).toHaveLength(1);
});

it('counts that notes are named from C4', () => {
  const line = () => advanced().querySelector('summary')!;
  expect(line()).toHaveTextContent('standard settings');
  fireEvent.click(line());
  fireEvent.click(screen.getByRole('switch', { name: 'c4=60' }));
  expect(line()).toHaveTextContent('1 changed');
  fireEvent.click(button('Table'));
  expect(line()).toHaveTextContent('1 changed');
  fireEvent.click(screen.getByRole('switch', { name: 'c4=60' }));
  expect(line()).toHaveTextContent('standard settings');
});

describe('after the key was changed the focus is on Change key', () => {
  const picker = () => screen.getByRole('combobox', { name: 'Key of this recording' });
  const back = () => waitFor(() => expect(button('Change key')).toHaveFocus());
  it('with a free key', async () => {
    const user = userEvent.setup();
    await user.click(button('Change key'));
    expect(picker()).toHaveFocus();
    await user.selectOptions(picker(), '64');
    expect(state.multisampleFiles[0].rootNote).toBe(64);
    await back();
  });
  it('with Cancel', async () => {
    const user = userEvent.setup();
    await user.click(button('Change key'));
    await user.click(button('Cancel'));
    await back();
  });
  it.each(['Cancel', 'Nearest free key', 'Replace'])(
    'with a key that is taken, after the answer %s',
    async (answer) => {
      load(72);
      const user = userEvent.setup();
      await user.click(button('Change key'));
      const other = state.multisampleFiles
        .map(({ rootNote }) => rootNote)
        .find((rootNote) => rootNote !== Number((picker() as HTMLSelectElement).value))!;
      await user.selectOptions(picker(), String(other));
      const question = within(screen.getByRole('dialog'));
      await waitFor(() => expect(question.getByRole('button', { name: 'Cancel' })).toHaveFocus());
      await user.click(question.getByRole('button', { name: answer }));
      expect(screen.queryByRole('dialog')).toBeNull();
      await back();
    },
  );
});

describe('the Processing window', () => {
  const box = (name: string) => screen.getByRole('checkbox', { name });
  const open = async () => {
    const user = userEvent.setup();
    fireEvent.click(advanced().querySelector('summary')!);
    await user.click(button('Processing'));
    expect(box('1. 60.wav')).toBeChecked();
    return user;
  };
  it('stays with the recording it was opened for when another one comes before it', async () => {
    const user = await open();
    load(72);
    expect(box('1. 72.wav')).not.toBeChecked();
    expect(box('2. 60.wav')).toBeChecked();
    const [, before] = state.multisampleFiles,
      [added] = state.multisampleFiles;
    await user.click(box('Trim silence'));
    await user.click(box('Remove DC offset'));
    await user.click(button('Apply cleanup'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(state.multisampleFiles[0]).toBe(added);
    expect(state.multisampleFiles[1].audioBuffer).not.toBe(before.audioBuffer);
  });
  it('closes when what it was opened for is gone', async () => {
    load(72);
    act(() => dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 }));
    await open();
    load(74);
    act(() => dispatch({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 1 }));
    expect(state.multisampleFiles.map(({ rootNote }) => rootNote)).toEqual([74]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

it.each([
  ['legato', 'mono'],
  ['mono', 'mono'],
  ['poly', 'poly'],
] as const)('Listen in a row starts its own recording, also in %s', (playmode, playMode) => {
  load(72);
  act(() => dispatch({ type: 'SET_MULTISAMPLE_PLAYMODE', payload: playmode }));
  fireEvent.click(advanced().querySelector('summary')!);
  click('Table');
  for (const play of screen.getAllByTitle('play')) fireEvent.mouseDown(play);
  // With legato the player would only change the pitch of the one that still sounds.
  expect(audio.voices.map((voice) => voice.playMode)).toEqual([playMode, playMode]);
});
