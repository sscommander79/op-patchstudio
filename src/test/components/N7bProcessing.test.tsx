import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import * as projectHistory from '../../utils/projectHistory';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  useProjectHistory,
} from '../../context/AppContext';
import { ProcessingButton } from '../../components/common/ProcessingDialog';
import { FitToSize } from '../../components/common/FitToSize';
import { getPeakSummary } from '../../utils/waveformPeaks';

let context: ReturnType<typeof useAppContext> & ReturnType<typeof useProjectHistory>;
function Probe() {
  context = { ...useAppContext(), ...useProjectHistory() };
  return null;
}
function fixture() {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 2, length: 128, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 16, 112);
  audioBuffer.getChannelData(1).fill(-0.25, 24, 100);
  const sample = {
    ...initialState.drumSamples[0],
    isLoaded: true,
    name: 'first.wav',
    file: new File(['source'], 'first.wav'),
    audioBuffer,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalSampleRate: 44100,
    originalBitDepth: 16,
  };
  return {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, normalize: false, sampleRate: 0 },
    drumSamples: [sample, { ...sample, name: 'second.wav' }],
  };
}
function setup(children: React.ReactNode, state = fixture()) {
  render(
    <AppContextProvider>
      <Probe />
      {children}
    </AppContextProvider>,
  );
  act(() =>
    context.dispatch({
      type: 'RESTORE_SESSION',
      payload: {
        ...state,
        drumSamples: state.drumSamples.map((sample, originalIndex) => ({
          ...sample,
          originalIndex,
        })),
      },
    }),
  );
}
const pcm = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    Array.from(buffer.getChannelData(channel)),
  );

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('Processing starts with the focused sample, names every control, supports Select all and one exact Undo', async () => {
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={1} />);
  const original = context.state.drumSamples.map((sample) => sample.audioBuffer!);
  const summary = getPeakSummary(original[0]);
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  expect(screen.getByRole('dialog', { name: 'Processing' })).toBeVisible();
  expect(screen.getByRole('checkbox', { name: '1. first.wav' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: '2. second.wav' })).toBeChecked();
  for (const name of ['Silence threshold (dBFS)', 'Pre-roll (ms)', 'Fade in (ms)', 'Fade out (ms)'])
    expect(screen.getByRole('spinbutton', { name })).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Fade curve' })).toHaveValue('linear');
  await user.click(screen.getByRole('checkbox', { name: 'Select all' }));
  await user.click(screen.getByRole('checkbox', { name: 'Remove DC offset' }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: 'Processing' })).not.toBeInTheDocument(),
  );
  expect(context.canUndo).toBe(true);
  expect(context.state.drumSamples[0].audioBuffer).not.toBe(original[0]);
  act(() => context.dispatch({ type: 'UNDO' }));
  context.state.drumSamples.forEach((sample, index) => {
    if (original[index]) expect(pcm(sample.audioBuffer!)).toEqual(pcm(original[index]));
    else expect(sample.audioBuffer).toBeNull();
  });
  expect(getPeakSummary(context.state.drumSamples[0].audioBuffer!)).toBe(summary);
  expect(context.canUndo).toBe(false);
  await waitFor(() => expect(screen.getByRole('button', { name: /^Processing$/ })).toHaveFocus());
});

it('Processing traps keyboard focus and Escape restores the trigger without applying', async () => {
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Select all' })).toHaveFocus());
  await user.tab({ shift: true });
  expect(screen.getByRole('button', { name: /^Cancel$/ })).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(context.canUndo).toBe(false);
  await waitFor(() => expect(screen.getByRole('button', { name: /^Processing$/ })).toHaveFocus());
});

it('F1: fitting current Original settings says already fits and offers no Apply or history entry', async () => {
  const user = userEvent.setup();
  setup(<FitToSize instrument="drum" includeUnassigned={false} />);
  const before = context.state.drumSettings;
  await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
  expect(screen.getByText('Measuring encoded audio files…')).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent('Already fits.'),
  );
  expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent(
    'original sample rate (unchanged)',
  );
  expect(screen.getByRole('status', { name: 'Fit plan' })).toHaveTextContent('8,388,608 bytes');
  expect(screen.queryByRole('button', { name: 'Apply fit plan' })).not.toBeInTheDocument();
  expect(context.state.drumSettings).toBe(before);
  expect(context.canUndo).toBe(false);
});

it('F3: a cleanup over the Undo cap waits for explicit Apply without Undo confirmation', async () => {
  vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
  const original = context.state.drumSamples[0].audioBuffer;
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  await user.click(screen.getByRole('checkbox', { name: 'Select all' }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Applying it clears all Undo history for this session',
  );
  expect(context.state.drumSamples[0].audioBuffer).toBe(original);
  expect(context.canUndo).toBe(false);
  expect(screen.getByRole('button', { name: 'Apply cleanup' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Apply without Undo' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Back to cleanup' }));
  expect(screen.getByRole('button', { name: 'Apply cleanup' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(await screen.findByRole('button', { name: 'Apply without Undo' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Apply without Undo' }));
  expect(screen.queryByRole('dialog', { name: 'Processing' })).not.toBeInTheDocument();
  expect(context.state.drumSamples[0].audioBuffer).not.toBe(original);
});

it('F5: confirming an over-cap cleanup clears real past and future, and Undo does nothing', async () => {
  const reduce = projectHistory.reduceHistory;
  let history: projectHistory.ProjectHistory | undefined;
  vi.spyOn(projectHistory, 'reduceHistory').mockImplementation((...args) => {
    history = reduce(...args);
    return history;
  });
  // A real over-cap asset, trimmed to a handful of frames. No predictor mock or cap change.
  const audioBuffer = new AudioBuffer({
    numberOfChannels: 1,
    length: projectHistory.HISTORY_ASSET_BYTES / 4 + 1,
    sampleRate: 44100,
  });
  audioBuffer.getChannelData(0)[0] = 0.5;
  const state = fixture();
  state.drumSamples = [{ ...state.drumSamples[0], audioBuffer, outPoint: audioBuffer.duration }];
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={0} />, state);
  act(() => {
    context.dispatch({ type: 'SET_DRUM_SAMPLE_RATE', payload: 22050 });
    context.dispatch({ type: 'SET_DRUM_BIT_DEPTH', payload: 8 });
    context.dispatch({ type: 'SET_DRUM_CHANNELS', payload: 1 });
    context.dispatch({ type: 'UNDO' });
  });
  expect(history!.past).toHaveLength(2);
  expect(history!.future).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Applying it clears all Undo history for this session',
  );
  expect(history!.past).toHaveLength(2);
  expect(history!.future).toHaveLength(1);
  await user.click(screen.getByRole('button', { name: 'Apply without Undo' }));
  expect(history!.past).toEqual([]);
  expect(history!.future).toEqual([]);
  expect(context.canUndo).toBe(false);
  expect(context.canRedo).toBe(false);
  const processed = context.state.drumSamples[0].audioBuffer;
  expect(processed).not.toBe(audioBuffer);
  const present = history!.present;
  act(() => context.dispatch({ type: 'UNDO' }));
  expect(history!.present).toBe(present);
  expect(context.state.drumSamples[0].audioBuffer).toBe(processed);
});

it('all cleanup operations off disables Apply with no dispatch or history entry', async () => {
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
  const original = context.state.drumSamples[0].audioBuffer;
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  await user.click(screen.getByRole('checkbox', { name: 'Trim silence' }));
  expect(screen.getByRole('button', { name: 'Apply cleanup' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  expect(context.state.drumSamples[0].audioBuffer).toBe(original);
  expect(context.canUndo).toBe(false);
});

it('F6: cleanup focus moves to confirmation and returns on Back without manual focus', async () => {
  vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
  const user = userEvent.setup();
  setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
  await user.click(screen.getByRole('button', { name: /^Processing$/ }));
  await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply without Undo' }));
  await user.click(screen.getByRole('button', { name: 'Back to cleanup' }));
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Apply cleanup' }));
});
