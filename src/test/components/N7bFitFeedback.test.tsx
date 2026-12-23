import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { appReducer, initialState, type AppState } from '../../context/AppContext';
import { FitToSize } from '../../components/common/FitToSize';
import * as fit from '../../utils/fitToSize';

const mock = vi.hoisted(() => ({ state: null as unknown as AppState, dispatch: vi.fn() }));
vi.mock('../../context/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../context/AppContext')>();
  return { ...actual, useAppContext: () => ({ state: mock.state, dispatch: mock.dispatch }) };
});
const find = fit.findFitPlan;
beforeEach(() => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 44100 });
  mock.state = {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, sampleRate: 44100, normalize: false },
    drumSamples: [
      {
        ...initialState.drumSamples[0],
        isLoaded: true,
        audioBuffer,
        file: new File(['source'], 'a.wav'),
      },
    ],
  };
  mock.dispatch.mockReset().mockImplementation((action) => {
    mock.state =
      action.type === 'BATCH_EDIT'
        ? action.payload.reduce(appReducer, mock.state)
        : appReducer(mock.state, action);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('cannot fit displays the byte shortfall with no Apply button or dispatch', async () => {
  const proposal = await find(mock.state, 'drum', false, { budget: 1, measure: async () => 100 });
  vi.spyOn(fit, 'findFitPlan').mockResolvedValue(proposal);
  const user = userEvent.setup();
  render(<FitToSize instrument="drum" includeUnassigned={false} />);
  await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
  expect(await screen.findByRole('status', { name: 'Fit plan' })).toHaveTextContent(
    'Cannot fit. Shortfall: 99 bytes',
  );
  expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent(
    'at 11.025 kHz / mono / 8-bit',
  );
  expect(screen.getByRole('status', { name: 'Fit plan' })).not.toHaveTextContent(
    'minimum settings',
  );
  expect(screen.queryByRole('button', { name: 'Apply fit plan' })).not.toBeInTheDocument();
  expect(mock.dispatch).not.toHaveBeenCalled();
});

it.each([0, 2])(
  'Original depth and keep-channel policy %s have concrete unchanged wording and cannot apply',
  async (channels) => {
    mock.state = {
      ...mock.state,
      drumSettings: { ...mock.state.drumSettings, sampleRate: 0, channels, bitDepth: 0 },
    };
    const proposal = await find(mock.state, 'drum', false, { measure: async () => 100 });
    vi.spyOn(fit, 'findFitPlan').mockResolvedValue(proposal);
    const user = userEvent.setup();
    render(<FitToSize instrument="drum" includeUnassigned={false} />);
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    const status = await screen.findByRole('status', { name: 'Fit plan' });
    expect(status).toHaveTextContent('original channels (unchanged)');
    expect(status).toHaveTextContent('original bit depth (unchanged)');
    expect(status).not.toHaveTextContent('source-bit');
    expect(status).not.toHaveTextContent('source channels');
    expect(screen.queryByRole('button', { name: 'Apply fit plan' })).not.toBeInTheDocument();
    expect(mock.dispatch).not.toHaveBeenCalled();
  },
);

it('a changed fit applies once, blocks stale proposals and clears its applied message after Undo', async () => {
  const before = mock.state;
  const proposal = await find(before, 'drum', false, {
    budget: 50,
    measure: async (state) => (state.drumSettings.sampleRate === 22050 ? 40 : 100),
  });
  vi.spyOn(fit, 'findFitPlan').mockResolvedValue(proposal);
  const user = userEvent.setup();
  const view = render(<FitToSize instrument="drum" includeUnassigned={false} />);
  await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
  await user.click(await screen.findByRole('button', { name: 'Apply fit plan' }));
  expect(mock.dispatch).toHaveBeenCalledTimes(1);
  expect(mock.state.drumSettings.sampleRate).toBe(22050);
  expect(screen.getByText(/Fit plan applied/)).toBeVisible();
  expect(screen.getByText(/Fit plan applied/)).toHaveTextContent(
    '22.05 kHz / original channels (unchanged) / 16-bit. 40 / 50 bytes.',
  );
  const after = mock.state;
  mock.state = { ...before, drumSettings: { ...before.drumSettings } };
  view.rerender(<FitToSize instrument="drum" includeUnassigned={false} />);
  await waitFor(() => expect(screen.queryByText(/Fit plan applied/)).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: 'Apply fit plan' })).toBeDisabled();
  mock.state = after;
  view.rerender(<FitToSize instrument="drum" includeUnassigned={false} />);
  expect(screen.queryByText(/Fit plan applied/)).not.toBeInTheDocument();
});

it('F6: Find fit plan retains focus while busy and on the announced result', async () => {
  const proposal = await find(mock.state, 'drum', false, { measure: async () => 100 });
  let release: (result: fit.FitResult) => void = () => {};
  const pending = new Promise<fit.FitResult>((resolve) => {
    release = resolve;
  });
  const search = vi.spyOn(fit, 'findFitPlan').mockReturnValue(pending);
  const user = userEvent.setup();
  render(<FitToSize instrument="drum" includeUnassigned={false} />);
  const button = screen.getByRole('button', { name: 'Find fit plan' });
  await user.click(button);
  expect(document.activeElement).toBe(button);
  expect(button).not.toBeDisabled();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  await user.keyboard('{Enter}');
  expect(search).toHaveBeenCalledTimes(1);
  await act(async () => {
    release(proposal);
    await pending;
  });
  expect(document.activeElement).toBe(button);
  expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent('Already fits.');
});

it('unmounting while measuring aborts the request and never dispatches its late result', async () => {
  const proposal = await find(mock.state, 'drum', false, { measure: async () => 100 });
  let release: (result: fit.FitResult) => void = () => {};
  const pending = new Promise<fit.FitResult>((resolve) => {
    release = resolve;
  });
  const search = vi.spyOn(fit, 'findFitPlan').mockReturnValue(pending);
  const user = userEvent.setup();
  const view = render(<FitToSize instrument="drum" includeUnassigned={false} />);
  await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
  expect(screen.getByText('Measuring encoded audio files…')).toBeVisible();
  const signal = search.mock.calls[0][3]!.signal!;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    release(proposal);
    await pending;
  });
  expect(mock.dispatch.mock.calls).toEqual([
    [{ type: 'ADD_NOTIFICATION', payload: expect.objectContaining({ title: 'fit stopped' }) }],
  ]);
});
