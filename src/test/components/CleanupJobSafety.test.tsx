import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPcmKernel, type PcmJobs } from '../../audio/processing/kernels';
import { ProcessingButton, ProcessingDialog } from '../../components/common/ProcessingDialog';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import {
  AppContextProvider,
  appReducer,
  initialState,
  useAppContext,
  useProjectHistory,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import { DEFAULT_CLEANUP_OPTIONS, prepareCleanup } from '../../utils/audioCleanup';
import * as projectArchive from '../../utils/projectArchive';
import * as projectHistory from '../../utils/projectHistory';
import type { RestoredProject } from '../../utils/projectSerialization';
import { applyWithoutUndo, undoAgreement, undoWarning } from '../fixtures/undoLossQuestion';

type Cleanup = PcmJobs['cleanup'];
/** Each job waits until the test finishes it, whatever happens to the project meanwhile. */
const jobs = vi.hoisted(() => ({
  held: [] as { finish: () => void; fail: (error: Error) => void; signal?: AbortSignal }[],
}));
vi.mock('../../audio/processing/pcmWorkerClient', () => ({
  runPcmJob: (_kind: 'cleanup', prepare: () => Cleanup['input'], signal?: AbortSignal) =>
    new Promise<Cleanup['output']>((resolve, reject) => {
      const input = prepare();
      jobs.held.push({
        // Deliberately ignores the abort: a late reply must be harmless on its own.
        finish: () => resolve(runPcmKernel('cleanup', input)),
        fail: reject,
        signal,
      });
    }),
}));

let context: ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>;
function Probe() {
  context = { ...useAppContext(), ...useProjectHistory() };
  return null;
}
function loaded(name: string, value: number) {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(value, 16, 112);
  return {
    ...initialState.drumSamples[0],
    isLoaded: true,
    name,
    file: new File(['source'], name),
    audioBuffer,
    outPoint: audioBuffer.duration,
    originalSampleRate: 44100,
    originalBitDepth: 16,
  };
}
const project = (): AppState => ({
  ...initialState,
  drumSamples: [loaded('first.wav', 0.5), { ...loaded('second.wav', 0.25), assignedKey: 1 }],
});
const restore = (state: AppState): AppAction => ({
  type: 'RESTORE_SESSION',
  payload: {
    ...state,
    drumSamples: state.drumSamples.map((sample, originalIndex) => ({ ...sample, originalIndex })),
  },
});
async function startCleanup() {
  const user = userEvent.setup();
  const view = render(
    <AppContextProvider>
      <Probe />
      <ProcessingButton instrument="drum" focusedIndex={0} />
    </AppContextProvider>,
  );
  act(() => context.dispatch(restore(project())));
  const original = context.state.drumSamples[0].audioBuffer;
  await user.click(screen.getByRole('button', { name: 'Processing' }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  await waitFor(() => expect(jobs.held).toHaveLength(1));
  return { user, view, original };
}
const finish = (index = 0) => act(async () => jobs.held[index].finish());
async function finishWithoutRendering() {
  jobs.held[0].finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
}
const dialog = () => screen.queryByRole('dialog', { name: 'Processing' });

beforeEach(() => {
  jobs.held = [];
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('cleanup jobs and the live project', () => {
  it('says that it is working, takes no second Apply, then commits one Undo step', async () => {
    const { user, original } = await startCleanup();
    expect(within(screen.getByRole('dialog')).getByRole('status')).toHaveTextContent(
      'Cleaning up 1 sample…',
    );
    const apply = screen.getByRole('button', { name: 'Cleaning up…' });
    expect(apply).toHaveFocus();
    expect(apply).toHaveAttribute('aria-disabled', 'true');
    await user.keyboard('{Enter}');
    expect(jobs.held).toHaveLength(1);
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
    await finish();
    expect(dialog()).not.toBeInTheDocument();
    expect(context.state.drumSamples[0].audioBuffer).not.toBe(original);
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
    expect(context.canUndo).toBe(false);
  });

  it.each(['Cancel', 'Escape'])(
    '%s stops the job and a late result changes nothing',
    async (way) => {
      const { user, original } = await startCleanup();
      if (way === 'Cancel') await user.click(screen.getByRole('button', { name: 'Cancel' }));
      else await user.keyboard('{Escape}');
      expect(dialog()).not.toBeInTheDocument();
      expect(jobs.held[0].signal!.aborted).toBe(true);
      await finish();
      expect(context.state.drumSamples[0].audioBuffer).toBe(original);
      expect(context.canUndo).toBe(false);
      expect(context.state.notifications).toMatchObject([
        { title: 'cleanup stopped', message: 'Your samples were not changed.' },
      ]);
    },
  );

  it.each<[string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>]>([
    ['Cancel', (user) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
    ['Escape', (user) => user.keyboard('{Escape}')],
    [
      'the backdrop',
      (user) =>
        user.pointer({
          keys: '[MouseLeft>]',
          target: document.querySelector('.studio-dialog-backdrop')!,
        }),
    ],
  ])('%s wins over a result that arrives while the dialog is still there', async (_way, close) => {
    const user = userEvent.setup();
    // The page may take the dialog away in its own time; here only when the test says so.
    const stoppedFirst: boolean[] = [];
    const onClose = () => void stoppedFirst.push(jobs.held[0].signal!.aborted);
    const page = (shown: boolean) => (
      <AppContextProvider>
        <Probe />
        {shown && <ProcessingDialog instrument="drum" focusedIndex={0} onClose={onClose} />}
      </AppContextProvider>
    );
    const view = render(page(false));
    act(() => context.dispatch(restore(project())));
    const original = context.state.drumSamples[0].audioBuffer;
    view.rerender(page(true));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    await close(user);
    await finish();
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
    expect(context.canUndo).toBe(false);
    expect(stoppedFirst).toEqual([true]);
    view.rerender(page(false));
    expect(context.state.notifications).toMatchObject([
      { title: 'cleanup stopped', message: 'Your samples were not changed.' },
    ]);
  });

  it('unmounting stops the job, says so and never applies its result', async () => {
    const user = userEvent.setup();
    const page = (shown: boolean) => (
      <AppContextProvider>
        <Probe />
        {shown && <ProcessingButton instrument="drum" focusedIndex={0} />}
      </AppContextProvider>
    );
    const view = render(page(true));
    act(() => context.dispatch(restore(project())));
    const original = context.state.drumSamples[0].audioBuffer;
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    view.rerender(page(false));
    expect(jobs.held[0].signal!.aborted).toBe(true);
    await finish();
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
    expect(context.state.notifications).toHaveLength(1);
  });

  it.each<[string, () => AppAction]>([
    [
      'an edit',
      () => ({ type: 'UPDATE_DRUM_SAMPLE', payload: { index: 0, updates: { gain: 3 } } }),
    ],
    ['a session restore', () => restore(project())],
    ['clearing the sample', () => ({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 })],
  ])('%s during the job stops it and tells the user', async (_name, change) => {
    await startCleanup();
    act(() => context.dispatch(change()));
    const changed = context.state.drumSamples;
    expect(jobs.held[0].signal!.aborted).toBe(true);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Samples changed while Processing was open, so nothing was cleaned up. Look at what is ticked, then apply again.',
    );
    await finish();
    expect(context.state.drumSamples).toBe(changed);
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply cleanup' })).toBeVisible();
  });

  const boxes = () =>
    screen
      .getAllByRole('checkbox', { name: /^\d+\. / })
      .map(
        (box) =>
          `${box.closest('.cds--form-item')!.textContent} ${(box as HTMLInputElement).checked}`,
      );
  it.each<[string, () => AppAction, string[]]>([
    [
      'changes places',
      () => ({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 1 } }),
      ['1. second.wav false', '2. first.wav true'],
    ],
    [
      'goes, and nothing else is ticked for it',
      () => ({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 }),
      ['2. second.wav false'],
    ],
  ])('keeps the tick on its sound when that %s during the job', async (_name, change, after) => {
    const { user } = await startCleanup();
    expect(boxes()).toEqual(['1. first.wav true', '2. second.wav false']);
    act(() => context.dispatch(change()));
    expect(boxes()).toEqual(after);
    if (!after.some((box) => box.endsWith('true'))) return;
    const [second, first] = context.state.drumSamples;
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    await waitFor(() => expect(jobs.held).toHaveLength(2));
    await finish(1);
    expect(dialog()).not.toBeInTheDocument();
    expect(context.state.drumSamples[0]).toBe(second);
    expect(context.state.drumSamples[1].audioBuffer).not.toBe(first.audioBuffer);
  });

  it('refuses a result when an edit is queued that no component has rendered yet', async () => {
    await startCleanup();
    const replacement = loaded('new.wav', 0.9).audioBuffer;
    // act renders only when it ends, so the dialog still sees the old samples when it commits.
    await act(async () => {
      context.dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 0, updates: { audioBuffer: replacement } },
      });
      await finishWithoutRendering();
      expect(jobs.held[0].signal!.aborted).toBe(false);
    });
    expect(context.state.guardedEditResults).toMatchObject([{ status: 'stale' }]);
    expect(context.state.drumSamples[0].audioBuffer).toBe(replacement);
    expect(screen.getByRole('alert')).toHaveTextContent(/Samples changed while Processing/);
  });

  it('decides about Undo from the project as it is when the job ends', async () => {
    const eligible = vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(true);
    const { original } = await startCleanup();
    expect(eligible).not.toHaveBeenCalled();
    act(() => context.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'Renamed meanwhile' }));
    eligible.mockReturnValue(false);
    await finish();
    expect(eligible.mock.calls[0][0].drumSettings.presetName).toBe('Renamed meanwhile');
    expect(undoWarning()).toHaveFocus();
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
  });

  it('does not apply without Undo once the samples have changed', async () => {
    vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    const { user } = await startCleanup();
    await finish();
    act(() =>
      context.dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 1, updates: { gain: 2 } },
      }),
    );
    const changed = context.state.drumSamples;
    await applyWithoutUndo(user);
    expect(context.state.drumSamples).toBe(changed);
    expect(screen.getByText(/Samples changed while Processing was open/)).toBeVisible();
  });

  describe('with the question open', () => {
    const ask = async () => {
      vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
      const started = await startCleanup();
      act(() => context.dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'Earlier edit' }));
      await finish();
      expect(undoWarning()).toHaveFocus();
      return started;
    };
    const told = () =>
      context.state.notifications.filter(({ title }) => title === 'cleanup stopped');

    it.each<[string, AppAction, RegExp]>([
      [
        'tuning on another sample',
        { type: 'UPDATE_DRUM_SAMPLE', payload: { index: 1, updates: { transpose: 2 } } },
        /^Samples changed while Processing was open/,
      ],
      [
        'a setting',
        { type: 'SET_DRUM_PRESET_NAME', payload: 'Later edit' },
        /^The project changed while this question was open\. Your samples were not changed\./,
      ],
      [
        'the other instrument',
        { type: 'SET_MULTISAMPLE_GAIN', payload: 3 },
        /^The project changed while this question was open/,
      ],
      [
        'the note mapping',
        { type: 'SET_MIDI_NOTE_MAPPING', payload: 'C4' },
        /^The project changed while this question was open/,
      ],
    ])('a yes is refused after %s was queued just before it', async (_name, edit, message) => {
      const { user, original } = await ask();
      const confirm = screen.getByRole('button', { name: 'Apply without Undo' });
      await user.click(undoAgreement());
      act(() => {
        context.dispatch(edit);
        confirm.click();
      });
      expect(context.state.drumSamples[0].audioBuffer).toBe(original);
      expect(context.canUndo).toBe(true);
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('button', { name: 'Apply cleanup' })).toHaveFocus();
    });

    it('keeps the tick on its sound when that changes places, and a yes changes nothing', async () => {
      const { user } = await ask();
      act(() =>
        context.dispatch({ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 1 } }),
      );
      const swapped = context.state.drumSamples;
      expect(boxes()).toEqual(['1. second.wav false', '2. first.wav true']);
      await applyWithoutUndo(user);
      expect(context.state.drumSamples).toBe(swapped);
      expect(screen.getByRole('alert')).toHaveTextContent(/^Samples changed while Processing/);
      expect(boxes()).toEqual(['1. second.wav false', '2. first.wav true']);
    });
    it('can be asked again after an unrelated edit, and then applies', async () => {
      const { user, original } = await ask();
      act(() => context.dispatch({ type: 'SET_MULTISAMPLE_GAIN', payload: 3 }));
      await applyWithoutUndo(user);
      expect(context.state.drumSamples[0].audioBuffer).toBe(original);
      await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
      await waitFor(() => expect(jobs.held).toHaveLength(2));
      await finish(1);
      expect(undoAgreement()).not.toBeChecked();
      await applyWithoutUndo(user);
      expect(dialog()).not.toBeInTheDocument();
      expect(context.state.drumSamples[0].audioBuffer).not.toBe(original);
      expect(told()).toEqual([]);
    });

    it.each<[string, (user: ReturnType<typeof userEvent.setup>) => Promise<void>]>([
      ['Cancel', (user) => user.click(screen.getByRole('button', { name: 'Cancel' }))],
      ['Escape', (user) => user.keyboard('{Escape}')],
      [
        'the backdrop',
        (user) =>
          user.pointer({
            keys: '[MouseLeft>]',
            target: document.querySelector('.studio-dialog-backdrop')!,
          }),
      ],
    ])('%s says once that nothing was changed', async (_way, stop) => {
      const { user, original } = await ask();
      await stop(user);
      expect(dialog()).not.toBeInTheDocument();
      expect(told()).toMatchObject([{ message: 'Your samples were not changed.' }]);
      expect(context.state.undoQuestions).toEqual([]);
      expect(context.state.drumSamples[0].audioBuffer).toBe(original);
    });

    it('says that the samples changed for Back, when the last one that was ticked is gone', async () => {
      const { user } = await ask();
      act(() => context.dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 }));
      expect(boxes()).toEqual(['2. second.wav false']);
      await user.click(screen.getByRole('button', { name: 'Back to cleanup' }));
      expect(screen.getByRole('alert')).toHaveTextContent(/^Samples changed while Processing/);
      expect(context.state.undoQuestions).toEqual([]);
      // Apply can take no focus, since nothing is ticked.
      expect(screen.getByRole('button', { name: 'Apply cleanup' })).toBeDisabled();
      expect(screen.getByRole('checkbox', { name: 'Select all' })).toHaveFocus();
    });
    it('says nothing for Back, nor when the dialog is closed after it', async () => {
      const { user } = await ask();
      await user.click(screen.getByRole('button', { name: 'Back to cleanup' }));
      expect(context.state.undoQuestions).toEqual([]);
      expect(screen.queryByRole('alert')).toBeNull();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(told()).toEqual([]);
    });
  });

  it.each([
    ['with an open question goes away', false],
    ['goes away in the very moment of an edit and the yes', true],
  ])('says so once when the page %s', async (_name, answered) => {
    vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    const user = userEvent.setup();
    const page = (shown: boolean) => (
      <AppContextProvider>
        <Probe />
        {shown && <ProcessingButton instrument="drum" focusedIndex={0} />}
      </AppContextProvider>
    );
    const view = render(page(true));
    act(() => context.dispatch(restore(project())));
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    await finish();
    expect(undoWarning()).toBeVisible();
    const confirm = screen.getByRole('button', { name: 'Apply without Undo' });
    if (answered) await user.click(undoAgreement());
    act(() => {
      if (answered) {
        context.dispatch({ type: 'SET_MULTISAMPLE_GAIN', payload: 3 });
        confirm.click();
      }
      view.rerender(page(false));
    });
    expect(context.state.notifications).toMatchObject([
      { title: 'cleanup stopped', message: 'Your samples were not changed.' },
    ]);
    expect(context.state.undoQuestions).toEqual([]);
  });

  describe('together with a backup that opens in the same moment', () => {
    const both = async (first: 'cleanup' | 'backup') => {
      let arrive!: (value: RestoredProject) => void;
      vi.spyOn(projectArchive, 'importProjectArchive').mockReturnValueOnce(
        new Promise((resolve) => (arrive = resolve)),
      );
      const user = userEvent.setup();
      render(
        <AppContextProvider>
          <Probe />
          <ProjectToolbar />
          <ProcessingButton instrument="drum" focusedIndex={0} />
        </AppContextProvider>,
      );
      act(() => context.dispatch(restore(project())));
      fireEvent.change(screen.getByLabelText('Project backup file'), {
        target: { files: [new File(['x'], 'slow.opstudio')] },
      });
      await user.click(screen.getByRole('button', { name: 'Processing' }));
      await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
      await waitFor(() => expect(jobs.held).toHaveLength(1));
      const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
      const backup = {
        ...initialState,
        drumSamples: [{ ...loaded('other.wav', 0.5), originalIndex: 0 }],
      };
      // Both are reduced before anything is rendered.
      await act(async () => {
        if (first === 'backup') arrive(backup);
        else jobs.held[0].finish();
        await settle();
        if (first === 'backup') jobs.held[0].finish();
        else arrive(backup);
        await settle();
      });
      return user;
    };

    it('closes when the cleanup came first, and the backup is refused', async () => {
      await both('cleanup');
      expect(dialog()).not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'Cleanup result' })).toHaveTextContent(
        'Cleanup applied to 1 sample.',
      );
      expect(context.state.drumSamples[0]).toMatchObject({
        name: 'first.wav',
        hasBeenEdited: true,
      });
      expect(screen.getByText(/^Could not open project/)).toBeVisible();
    });

    it('says why when the backup came first, and Apply works again', async () => {
      const user = await both('backup');
      expect(screen.getByText('Opened project backup slow.opstudio')).toBeVisible();
      expect(within(dialog()!).getByRole('alert')).toHaveTextContent(/^Samples changed/);
      await user.click(screen.getByRole('checkbox', { name: 'Select all' }));
      await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
      await waitFor(() => expect(jobs.held).toHaveLength(2));
      await finish(1);
      expect(dialog()).not.toBeInTheDocument();
      expect(context.state.drumSamples[0]).toMatchObject({
        name: 'other.wav',
        hasBeenEdited: true,
      });
    });
  });

  it('shows a refusal from the job and allows another attempt', async () => {
    const { user } = await startCleanup();
    await act(async () => jobs.held[0].fail(new Error('Cleanup requires finite audio samples.')));
    expect(screen.getByRole('alert')).toHaveTextContent('Cleanup requires finite audio samples.');
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    await finish(1);
    expect(dialog()).not.toBeInTheDocument();
  });
});

describe('COMMIT_GUARDED_EDIT', () => {
  const prepare = async (state: AppState) => {
    const commit = prepareCleanup(state, 'drum', [0, 1], DEFAULT_CLEANUP_OPTIONS);
    for (let index = 0; index < 2; index++) {
      await vi.waitFor(() => expect(jobs.held).toHaveLength(index + 1));
      jobs.held[index].finish();
    }
    return commit;
  };
  it('applies every edit or none, against exactly the samples it was prepared from', async () => {
    const state = project();
    const commit = await prepare(state);
    const applied = appReducer(state, commit);
    expect(applied.guardedEditResults).toMatchObject([{ status: 'applied' }]);
    expect(applied.drumSamples.every(({ hasBeenEdited }) => hasBeenEdited)).toBe(true);

    const edited = { ...state, drumSamples: [...state.drumSamples] };
    const refused = appReducer(edited, commit);
    expect(refused.guardedEditResults).toMatchObject([{ status: 'stale' }]);
    expect(refused.drumSamples).toBe(edited.drumSamples);
  });

  it('a refused commit adds no Undo step', async () => {
    const commit = await prepare(project());
    const history = projectHistory.createHistory(project());
    const next = projectHistory.reduceHistory(history, commit, appReducer);
    expect(next.past).toEqual([]);
    expect(next.present.drumSamples).toBe(history.present.drumSamples);
  });
});
