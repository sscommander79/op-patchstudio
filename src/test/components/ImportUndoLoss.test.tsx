import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useLayoutEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAudioImport, type AudioImportIntent } from '../../components/common/AudioImportContext';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  useProjectHistory,
  type AppAction,
} from '../../context/AppContext';
import * as projectHistory from '../../utils/projectHistory';
import { findOpenDialog } from '../fixtures/openDialog';
import { applyWithoutUndo, undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';

const mocked = vi.hoisted(() => ({ prepare: vi.fn(), hear: vi.fn() }));
vi.mock('../../utils/noteSuggestion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/noteSuggestion')>()),
  suggestOriginalNote: mocked.hear,
}));
vi.mock('../../utils/audioImport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/audioImport')>();
  return { ...actual, prepareAudioImportFiles: mocked.prepare };
});

const MIB = 1024 * 1024;
const WARNING =
  'This change is too large to keep in Undo. Applying it clears all Undo history for this session.';
let context: ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>;
let intake: ReturnType<typeof useAudioImport>;
function Probe() {
  context = { ...useAppContext(), ...useProjectHistory() };
  intake = useAudioImport();
  useLayoutEffect(() => {
    const press = onScreen;
    onScreen = undefined;
    press?.();
  });
  return null;
}
/** Done once when the next change of the project is on the screen, before React runs its effects. */
let onScreen: (() => void) | undefined;
/** Reports the sizes of a real file without allocating them. */
function sized(name: string, fileBytes: number, frames: number) {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 44100 });
  Object.defineProperty(audioBuffer, 'length', { value: frames });
  Object.defineProperty(audioBuffer, 'duration', { value: frames / 44100 });
  const file = new File(['audio'], name);
  Object.defineProperty(file, 'size', { value: fileBytes });
  return { file, audioBuffer };
}
/** A 16-bit mono WAV of this size, which decodes to twice as many bytes of 32-bit audio. */
const wav16 = (name: string, fileBytes: number) => sized(name, fileBytes, fileBytes / 2);
const sound = (source: ReturnType<typeof sized>) => ({
  ...source,
  isLoaded: true,
  name: source.file.name,
  inPoint: 0,
  outPoint: source.audioBuffer.duration,
});
/** Where the large sound is. Replacing it there drops it from the project. */
type Place = 'zone' | 'tray' | 'pad';
const project = (place: Place, mebibytes: number): AppAction => {
  const large = sound(wav16('large.wav', mebibytes * MIB));
  const index = place === 'tray' ? 24 : 0;
  const drum = {
    ...initialState.drumSamples[0],
    ...large,
    isAssigned: place === 'pad',
    assignedKey: place === 'pad' ? 0 : undefined,
    originalIndex: index,
  };
  const zone = {
    ...large,
    rootNote: 60,
    note: 'C4',
    loopStart: 0,
    loopEnd: large.audioBuffer.duration,
  };
  return {
    type: 'RESTORE_SESSION',
    payload: {
      ...initialState,
      drumSamples: place === 'zone' ? [] : [drum],
      multisampleFiles: place === 'zone' ? [zone as never] : [],
    },
  };
};
const small = sized('small.wav', 60, 8);
beforeEach(() => {
  mocked.hear.mockReset().mockResolvedValue(null);
  mocked.prepare.mockImplementation(async (records: { id: string; path: string }[]) => ({
    assets: records.map(({ id, path }) => ({
      id,
      path,
      ...small,
      metadata: { format: 'wav', sampleRate: 44100, bitDepth: 16, midiNote: -1, ...small },
    })),
    rejected: [],
    excess: [],
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function setup(place: Place, mebibytes: number) {
  render(
    <AppContextProvider>
      <AudioImportProvider>
        <Probe />
      </AudioImportProvider>
    </AppContextProvider>,
  );
  act(() => context.dispatch(project(place, mebibytes)));
  act(() => context.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'Earlier edit' }));
  return userEvent.setup();
}
const begin = (intent: AudioImportIntent) => act(() => intake!.beginFiles([small.file], intent));
const samples = (place: Place) =>
  place === 'zone' ? context.state.multisampleFiles : context.state.drumSamples;
const large = (place: Place) => samples(place)[place === 'tray' ? 24 : 0];
async function replaceLarge(user: ReturnType<typeof userEvent.setup>, place: Place) {
  const { file, audioBuffer } = large(place);
  if (place === 'zone') {
    begin({ instrument: 'multisample', multisampleRoot: 60 });
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Assignment for small.wav' }),
      'replace',
    );
  } else {
    begin({
      instrument: 'drum',
      ...(place === 'tray'
        ? { drumReplacement: { file, audioBuffer } }
        : { drumPadReplacement: { padIndex: 0, expected: { file, audioBuffer } } }),
    });
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Destination for small.wav' }),
      place === 'tray' ? 'replace-selected' : 'replace:0',
    );
  }
  await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
}
const dialog = () => screen.queryByRole('dialog', { name: 'Import audio' });
const confirmButton = () => screen.queryByRole('button', { name: 'Apply without Undo' });

describe('an import too large to keep in Undo', () => {
  describe.each(['zone', 'tray'] as const)('replacing a sound in a %s', (place) => {
    it('asks first, and replaces a 48 MiB 16-bit WAV only after "Apply without Undo"', async () => {
      const user = setup(place, 48);
      const before = samples(place);
      await replaceLarge(user, place);
      await waitFor(() => expect(undoWarning()).toHaveFocus());
      expect(confirmButton()).toHaveAccessibleDescription(WARNING);
      expect(samples(place)).toBe(before);
      expect(context.canUndo).toBe(true);
      expect(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ })).toBeDisabled();
      expect(context.state.notifications.filter(({ type }) => type === 'error')).toEqual([]);

      await applyWithoutUndo(user);
      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      expect(large(place).file).toBe(small.file);
      expect(context.canUndo).toBe(false);
    });

    it('goes back to the review with the project and Undo history untouched', async () => {
      const user = setup(place, 48);
      const before = samples(place);
      await replaceLarge(user, place);
      await user.click(await screen.findByRole('button', { name: 'Back to import' }));
      expect(confirmButton()).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ })).toHaveFocus();
      expect(samples(place)).toBe(before);
      expect(context.canUndo).toBe(true);
    });

    it('adds no step for a replacement that still fits in Undo', async () => {
      const user = setup(place, 40);
      const before = large(place).file;
      await replaceLarge(user, place);
      await waitFor(() => expect(dialog()).not.toBeInTheDocument());
      expect(large(place).file).toBe(small.file);
      act(() => context.dispatch({ type: 'UNDO' }));
      expect(large(place).file).toBe(before);
    });
  });

  it('does not ask when a replaced pad sound only moves to the unassigned sounds', async () => {
    const user = setup('pad', 48);
    const before = large('pad').file;
    await replaceLarge(user, 'pad');
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(large('pad').file).toBe(small.file);
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(large('pad').file).toBe(before);
  });

  it('decides from the project it lands in, not from the one last rendered', async () => {
    const user = setup('zone', 48);
    const { file, audioBuffer } = large('zone');
    // While a pad uses the same sound, replacing the zone loses nothing.
    act(() =>
      context.dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 0, updates: { file, audioBuffer, isLoaded: true } },
      }),
    );
    begin({ instrument: 'multisample', multisampleRoot: 60 });
    await user.selectOptions(
      await screen.findByRole('combobox', { name: 'Assignment for small.wav' }),
      'replace',
    );
    const add = screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ });
    act(() => {
      context.dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 });
      add.click();
    });
    await waitFor(() => expect(confirmButton()).toBeInTheDocument());
    expect(large('zone').file).toBe(file);
  });

  it('still refuses a target that changed while the question was open', async () => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    await waitFor(() => expect(confirmButton()).toBeInTheDocument());
    const newer = wav16('newer.wav', 2 * MIB);
    act(() =>
      context.dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: newer } }),
    );
    await applyWithoutUndo(user);
    expect(large('zone').file).toBe(newer.file);
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('asks for the direct drop on a pad, which shows no review', async () => {
    const user = setup('pad', 1);
    const keeps = vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    begin({ instrument: 'drum', drumPads: [5] });
    await waitFor(() => expect(undoWarning()).toHaveFocus());
    expect(keeps).toHaveBeenCalled();
    expect(context.state.drumSamples[5].isLoaded).toBe(false);
    await applyWithoutUndo(user);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(context.state.drumSamples[5].file).toBe(small.file);
  });
});

describe('a yes to the question', () => {
  it.each<[string, AppAction]>([
    [
      'a loop crossfade on the same zone',
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { loopCrossfade: { fraction: 0.25 } } },
      },
    ],
    ['a setting', { type: 'SET_MULTISAMPLE_GAIN', payload: 3 }],
    ['the other instrument', { type: 'SET_DRUM_PRESET_NAME', payload: 'Later edit' }],
    ['the note mapping', { type: 'SET_MIDI_NOTE_MAPPING', payload: 'C4' }],
    ['Undo', { type: 'UNDO' }],
  ])('is refused after %s was queued just before it, and can be asked again', async (_n, edit) => {
    const user = setup('zone', 48);
    const { file } = large('zone');
    await replaceLarge(user, 'zone');
    const confirm = await screen.findByRole('button', { name: 'Apply without Undo' });
    await user.click(undoAgreement());
    act(() => {
      context.dispatch(edit);
      confirm.click();
    });
    expect(large('zone').file).toBe(file);
    // Whatever that edit left to undo or redo is still there.
    expect(context.canUndo || context.canRedo).toBe(true);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The project changed while this question was open. Nothing was added.',
    );
    expect(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
    expect(undoWarning()).toHaveFocus();
    expect(undoAgreement()).not.toBeChecked();
    expect(screen.queryByText(/The project changed/)).not.toBeInTheDocument();
    await applyWithoutUndo(user);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(large('zone').file).toBe(small.file);
  });
});

describe('cancelling an import', () => {
  const told = () => context.state.notifications.filter(({ title }) => title === 'import stopped');

  const ways: [string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>, RegExp?][] = [
    // Whoever presses Cancel knows it, so these two say nothing.
    ['Cancel', (user) => user.click(screen.getByRole('button', { name: 'Cancel import' }))],
    ['Escape', (user) => user.keyboard('{Escape}')],
    [
      'a newer import',
      async () => begin({ instrument: 'drum' }),
      /^A newer import was started\. Files still waiting to be imported were not added\.$/,
    ],
    [
      'a replaced project',
      async () => act(() => context.dispatch(project('zone', 1))),
      /^The project was replaced or reset\. Files still waiting/,
    ],
  ];
  const toldOnce = (message?: RegExp) =>
    message ? [expect.objectContaining({ message: expect.stringMatching(message) })] : [];
  it.each(ways)(
    'drops an open question, and says so unless it was the person (%s)',
    async (_way, stop, message) => {
      const user = setup('zone', 48);
      await replaceLarge(user, 'zone');
      await screen.findByRole('button', { name: 'Apply without Undo' });
      const { undoQuestions } = context.state;
      expect(undoQuestions).toHaveLength(1);
      await stop(user);
      expect(told()).toEqual(toldOnce(message));
      expect(context.state.undoQuestions).toEqual([]);
      expect(confirmButton()).not.toBeInTheDocument();
    },
  );

  it.each(ways)('also after a part was added (%s)', async (_way, stop, message) => {
    mocked.prepare.mockImplementationOnce(async (records: { id: string; path: string }[]) => ({
      assets: records.map(({ id }, index) => ({
        id,
        path: index ? 'small.wav' : 'first.wav',
        ...(index ? small : sized('first.wav', 60, 8)),
        metadata: { format: 'wav', sampleRate: 44100, bitDepth: 16, midiNote: index ? 60 : 72 },
      })),
      rejected: [],
      excess: [],
    }));
    const user = setup('zone', 48);
    act(() =>
      intake!.beginFiles([new File(['a'], 'first.wav'), small.file], { instrument: 'multisample' }),
    );
    await user.click((await screen.findAllByRole('button', { name: /^Yes, assign to / }))[0]);
    await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
    expect(await screen.findByText(/^1 added; 1 not added/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Done' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Yes, assign to / }));
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Assignment for small.wav' }),
      'replace',
    );
    await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
    expect(undoWarning()).toHaveFocus();
    await stop(user);
    expect(told()).toEqual(toldOnce(message));
  });

  it('withdraws a question that opens in the very moment of a cancel', async () => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    await user.click(await screen.findByRole('button', { name: 'Back to import' }));
    act(() => {
      screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }).click();
      screen.getByRole('button', { name: 'Cancel import' }).click();
    });
    expect(dialog()).not.toBeInTheDocument();
    expect(context.state.undoQuestions).toEqual([]);
    // The person ended it, so nothing has to tell them.
    expect(told()).toEqual([]);
  });

  it('keeps the focus in the dialog when a yes leaves sounds that cannot be added yet', async () => {
    mocked.prepare.mockImplementationOnce(async (records: { id: string; path: string }[]) => ({
      assets: records.map(({ id }, index) => ({
        id,
        path: index ? 'later.wav' : 'small.wav',
        ...(index ? sized('later.wav', 60, 8) : small),
        metadata: { format: 'wav', sampleRate: 44100, bitDepth: 16, midiNote: index ? 72 : 60 },
      })),
      rejected: [],
      excess: [],
    }));
    const user = setup('zone', 48);
    act(() =>
      intake!.beginFiles([small.file, new File(['a'], 'later.wav')], { instrument: 'multisample' }),
    );
    await user.click((await screen.findAllByRole('button', { name: /^Yes, assign to / }))[0]);
    await user.selectOptions(
      screen.getByRole('combobox', { name: 'Assignment for small.wav' }),
      'replace',
    );
    await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
    await applyWithoutUndo(user);
    expect(await screen.findByText(/^1 added; 1 not added/)).toBeVisible();
    expect(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ })).toBeDisabled();
    const done = screen.getByRole('button', { name: 'Done' });
    expect(done).toBeEnabled();
    expect(screen.getByText(/^1 added; 1 not added/)).toHaveFocus();
    // The Enter that said yes may still be down, and must not close the dialog.
    expect(fireEvent.keyDown(done, { key: 'Enter', repeat: true })).toBe(false);
  });

  it('says nothing for Back, for a yes, or for Done after a yes', async () => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    await user.click(await screen.findByRole('button', { name: 'Back to import' }));
    expect(context.state.undoQuestions).toEqual([]);
    await user.click(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ }));
    await applyWithoutUndo(user);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(told()).toEqual([]);
  });

  it.each<[string, () => void, RegExp]>([
    [
      'the project is replaced',
      () => context.dispatch(project('zone', 1)),
      /^The project was replaced or reset\. Files still waiting/,
    ],
    [
      'an edit is followed by a newer import',
      () => context.dispatch({ type: 'SET_MULTISAMPLE_GAIN', payload: 3 }),
      /^A newer import was started\. Files still waiting/,
    ],
  ])('is told once when %s in the very moment of the yes', async (_name, change, message) => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    const confirm = await screen.findByRole('button', { name: 'Apply without Undo' });
    await user.click(undoAgreement());
    act(() => {
      change();
      confirm.click();
      if (message.source.includes('newer'))
        intake!.beginFiles([small.file], { instrument: 'drum' });
    });
    expect(large('zone').file).not.toBe(small.file);
    expect(confirmButton()).not.toBeInTheDocument();
    const about = context.state.notifications.filter(({ type }) => type !== 'success');
    expect(about).toEqual([expect.objectContaining({ message: expect.stringMatching(message) })]);
  });

  it('is a yes also when a note is heard right before it is taken', async () => {
    const user = setup('zone', 48);
    let heard!: (note: null) => void;
    // The file is listened to again each time that the question opens.
    mocked.hear.mockReturnValue({
      catch: () => ({ then: (tell: typeof heard) => (heard = tell) }),
    });
    await replaceLarge(user, 'zone');
    await user.click(undoAgreement());
    act(() => {
      heard(null);
      context.dispatch({ type: 'SET_SESSION_SAVE_STATUS', payload: { status: 'saving' } });
      onScreen = () => confirmButton()!.click();
    });
    expect(large('zone').file).toBe(small.file);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(context.state.notifications).toMatchObject([{ title: 'audio imported' }]);
  });

  it('leads back to the files when the question is gone already', async () => {
    const user = setup('zone', 48);
    const { file } = large('zone');
    await replaceLarge(user, 'zone');
    const [{ operationId }] = context.state.undoQuestions!;
    act(() => context.dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId } }));
    await applyWithoutUndo(user);
    expect(large('zone').file).toBe(file);
    expect(confirmButton()).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Add (\d+ )?sounds?$/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel import' })).toBeEnabled();
  });

  it('counts a yes only once, however often it is pressed', async () => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    await screen.findByRole('button', { name: 'Apply without Undo' });
    await user.click(undoAgreement());
    await user.dblClick(confirmButton()!);
    await waitFor(() => expect(dialog()).not.toBeInTheDocument());
    expect(context.state.multisampleFiles).toHaveLength(1);
    expect(context.state.notifications).toMatchObject([{ title: 'audio imported' }]);
  });

  it('is not told as stopped when the yes and a newer import come together', async () => {
    const user = setup('zone', 48);
    await replaceLarge(user, 'zone');
    const confirm = await screen.findByRole('button', { name: 'Apply without Undo' });
    await user.click(undoAgreement());
    act(() => {
      confirm.click();
      intake!.beginFiles([small.file], { instrument: 'drum' });
    });
    expect(large('zone').file).toBe(small.file);
    expect(told()).toEqual([]);
  });

  it.each(['button', 'Escape'])('says nothing to the person who ended it (%s)', async (how) => {
    mocked.prepare.mockReturnValue(new Promise(() => {}));
    const user = setup('pad', 1);
    begin({ instrument: 'drum' });
    await findOpenDialog('Import audio');
    if (how === 'button') await user.click(screen.getByRole('button', { name: 'Cancel import' }));
    else await user.keyboard('{Escape}');
    expect(dialog()).not.toBeInTheDocument();
    expect(told()).toEqual([]);
  });

  it('says nothing after success, or when the provider only mounts twice in StrictMode', async () => {
    render(
      <StrictMode>
        <AppContextProvider>
          <AudioImportProvider>
            <Probe />
          </AudioImportProvider>
        </AppContextProvider>
      </StrictMode>,
    );
    expect(context.state.notifications).toEqual([]);
    begin({ instrument: 'drum', drumPads: [5] });
    await waitFor(() => expect(context.state.drumSamples[5].isLoaded).toBe(true));
    await waitFor(() => expect(screen.queryByText(/Adding sample/)).not.toBeInTheDocument());
    expect(told()).toEqual([]);
  });
});
