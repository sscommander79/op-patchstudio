import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FitToSize } from '../../components/common/FitToSize';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  useProjectHistory,
  type AppAction,
} from '../../context/AppContext';
import * as fit from '../../utils/fitToSize';

let context: ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>;
function Probe() {
  context = { ...useAppContext(), ...useProjectHistory() };
  return null;
}
const audio = () => new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: 44100 });
const restore = (name: string): AppAction => ({
  type: 'RESTORE_SESSION',
  payload: {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, sampleRate: 44100, normalize: false },
    drumSamples: [
      {
        ...initialState.drumSamples[0],
        isLoaded: true,
        name,
        file: new File(['source'], name),
        audioBuffer: audio(),
        originalIndex: 0,
      },
    ],
  },
});
const find = fit.findFitPlan;
let search: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  search = vi.spyOn(fit, 'findFitPlan').mockImplementation((state, instrument, unassigned) =>
    find(state, instrument, unassigned, {
      budget: 50,
      measure: async (candidate) => (candidate.drumSettings.sampleRate === 22050 ? 40 : 100),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
function Page({ open = true }) {
  return (
    <AppContextProvider>
      <Probe />
      {open && <FitToSize instrument="drum" includeUnassigned={false} />}
    </AppContextProvider>
  );
}
const region = () => screen.getByRole('status', { name: 'Fit plan' });
const stopped = () => context.state.notifications.filter(({ title }) => title === 'fit stopped');

describe('applying a fit plan', () => {
  async function measured() {
    const user = userEvent.setup();
    render(<Page />);
    act(() => context.dispatch(restore('first.wav')));
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    return { user, apply: await screen.findByRole('button', { name: 'Apply fit plan' }) };
  }

  it('commits all settings as one Undo step and then announces it', async () => {
    const { user, apply } = await measured();
    await user.click(apply);
    expect(context.state.drumSettings.sampleRate).toBe(22050);
    expect(region()).toHaveTextContent(/^Fit plan applied\./);
    act(() => context.dispatch({ type: 'UNDO' }));
    expect(context.state.drumSettings.sampleRate).toBe(44100);
    expect(context.canUndo).toBe(false);
    expect(region()).not.toHaveTextContent('Fit plan applied');
  });

  it.each<[string, () => AppAction]>([
    [
      'a sample replacement',
      () => ({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 0, updates: { audioBuffer: audio() } },
      }),
    ],
    ['a session restore', () => restore('other.wav')],
    ['a settings change', () => ({ type: 'SET_DRUM_NORMALIZE', payload: true })],
  ])('is refused when %s is queued but not rendered yet', async (_name, queued) => {
    const { apply } = await measured();
    // act renders only when it ends, so the button still belongs to the measured project.
    act(() => {
      context.dispatch(queued());
      apply.click();
    });
    expect(context.state.drumSettings.sampleRate).toBe(44100);
    expect(region()).not.toHaveTextContent('Fit plan applied');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Samples or settings changed. The fit plan was not applied.',
    );
    expect(screen.getByRole('button', { name: 'Apply fit plan' })).toBeDisabled();
  });
});

describe('leaving while a fit is measured', () => {
  it('stops the job and says once that nothing was changed', async () => {
    let signal: AbortSignal | undefined;
    search.mockImplementation((...args: Parameters<typeof find>) => {
      signal = args[3]?.signal;
      return new Promise(() => {});
    });
    const user = userEvent.setup();
    const view = render(<Page />);
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    view.rerender(<Page open={false} />);
    expect(signal!.aborted).toBe(true);
    expect(stopped()).toEqual([
      expect.objectContaining({ message: 'Nothing was changed.', type: 'info' }),
    ]);
  });

  it('says nothing after a finished measurement', async () => {
    const user = userEvent.setup();
    const view = render(<Page />);
    act(() => context.dispatch(restore('first.wav')));
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    await screen.findByRole('button', { name: 'Apply fit plan' });
    view.rerender(<Page open={false} />);
    expect(stopped()).toEqual([]);
  });

  it('says nothing when StrictMode mounts twice, and still tells once afterwards', async () => {
    search.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    const page = (open: boolean) => (
      <StrictMode>
        <Page open={open} />
      </StrictMode>
    );
    const view = render(page(true));
    expect(context.state.notifications).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    view.rerender(page(false));
    expect(stopped()).toHaveLength(1);
  });
});
