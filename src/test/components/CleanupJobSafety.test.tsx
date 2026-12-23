import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runPcmKernel, type PcmJobs } from '../../audio/processing/kernels';
import { ProcessingButton } from '../../components/common/ProcessingDialog';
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
import * as projectHistory from '../../utils/projectHistory';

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
  drumSamples: [loaded('first.wav', 0.5), loaded('second.wav', 0.25)],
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
      'Samples changed while Processing was open. Close and reopen it before applying.',
    );
    await finish();
    expect(context.state.drumSamples).toBe(changed);
    expect(dialog()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply cleanup' })).toBeVisible();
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
    expect(context.state.cleanupCommitResult).toMatchObject({ status: 'stale' });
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
    expect(screen.getByRole('button', { name: 'Apply without Undo' })).toHaveFocus();
    expect(context.state.drumSamples[0].audioBuffer).toBe(original);
  });

  it('does not apply without Undo once the samples have changed', async () => {
    vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    const { user } = await startCleanup();
    await finish();
    const confirm = screen.getByRole('button', { name: 'Apply without Undo' });
    act(() =>
      context.dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 1, updates: { gain: 2 } },
      }),
    );
    const changed = context.state.drumSamples;
    await user.click(confirm);
    expect(context.state.drumSamples).toBe(changed);
    expect(screen.getByText(/Samples changed while Processing was open/)).toBeVisible();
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

describe('COMMIT_CLEANUP', () => {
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
    expect(applied.cleanupCommitResult).toMatchObject({ status: 'applied' });
    expect(applied.drumSamples.every(({ hasBeenEdited }) => hasBeenEdited)).toBe(true);

    const edited = { ...state, drumSamples: [...state.drumSamples] };
    const refused = appReducer(edited, commit);
    expect(refused.cleanupCommitResult).toMatchObject({ status: 'stale' });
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
