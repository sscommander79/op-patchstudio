import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { useAudioImport } from '../../components/common/AudioImportContext';
import { FitToSize } from '../../components/common/FitToSize';
import { ProcessingButton } from '../../components/common/ProcessingDialog';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type AppAction,
} from '../../context/AppContext';
import * as audioFormats from '../../utils/audioFormats';
import * as fit from '../../utils/fitToSize';
import * as projectHistory from '../../utils/projectHistory';
import { reviewWav } from '../fixtures/nativeReviewAudio';
import { applyWithoutUndo } from '../fixtures/undoLossQuestion';

let context: ReturnType<typeof useAppContext>;
let intake: ReturnType<typeof useAudioImport>;
function Probe() {
  context = useAppContext();
  intake = useAudioImport();
  return null;
}
function sample(name: string) {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: 44100 });
  audioBuffer.getChannelData(0).fill(0.5, 16, 112);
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
const restore = (): AppAction => ({
  type: 'RESTORE_SESSION',
  payload: {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, normalize: false, sampleRate: 0 },
    drumSamples: [sample('first.wav'), sample('second.wav')].map((item, originalIndex) => ({
      ...item,
      originalIndex,
    })),
  },
});
function setup(children: React.ReactNode) {
  render(
    <AppContextProvider>
      <AudioImportProvider>
        <Probe />
        {children}
      </AudioImportProvider>
    </AppContextProvider>,
  );
  act(() => context.dispatch(restore()));
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('cleanup announcements', () => {
  it('describes Apply without Undo by its warning, then announces the result', async () => {
    vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    const user = userEvent.setup();
    setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
    const outcome = screen.getByRole('status', { name: 'Cleanup result' });
    expect(outcome).toBeEmptyDOMElement();
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    const confirm = await screen.findByRole('button', { name: 'Apply without Undo' });
    expect(confirm).toHaveAccessibleDescription(
      'This change is too large to keep in Undo. Applying it clears all Undo history for this session.',
    );
    await applyWithoutUndo(user);
    expect(screen.getByRole('status', { name: 'Cleanup result' })).toBe(outcome);
    expect(outcome).toHaveTextContent('Cleanup applied to 1 sample. It cannot be undone.');
  });

  it('counts the samples, mentions Undo and starts empty again next time', async () => {
    const user = userEvent.setup();
    setup(<ProcessingButton instrument="drum" focusedIndex={0} />);
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await user.click(screen.getByRole('button', { name: 'Apply cleanup' }));
    const outcome = screen.getByRole('status', { name: 'Cleanup result' });
    await waitFor(() =>
      expect(outcome).toHaveTextContent('Cleanup applied to 2 samples. Undo restores them.'),
    );
    await user.click(screen.getByRole('button', { name: 'Processing' }));
    expect(outcome).toBeEmptyDOMElement();
  });
});

describe('fit announcements', () => {
  it('uses one status region, mounted before the first result and never inside aria-busy', async () => {
    let release: (result: fit.FitResult) => void = () => {};
    vi.spyOn(fit, 'findFitPlan').mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const user = userEvent.setup();
    setup(<FitToSize instrument="drum" includeUnassigned={false} />);
    const section = screen.getByRole('region', { name: 'Fit to size' });
    const region = within(section).getByRole('status', { name: 'Fit plan' });
    const only = () => {
      expect(within(section).getAllByRole('status')).toEqual([region]);
      expect(region.closest('[aria-busy]')).toBeNull();
    };
    expect(region).toBeEmptyDOMElement();
    only();
    await user.click(screen.getByRole('button', { name: 'Find fit plan' }));
    expect(region).toHaveTextContent('Measuring encoded audio files…');
    only();
    vi.mocked(fit.findFitPlan).mockRestore();
    const proposal = await fit.findFitPlan(context.state, 'drum', false, {
      budget: 50,
      measure: async (state) => (state.drumSettings.channels === 1 ? 40 : 100),
    });
    await act(async () => release(proposal));
    expect(region).toHaveTextContent('40 / 50 bytes');
    only();
    act(() => context.dispatch({ type: 'SET_DRUM_NORMALIZE', payload: true }));
    expect(region).toHaveTextContent('Samples or settings changed. Find a new fit plan');
    only();
    act(() => context.dispatch({ type: 'UNDO' }));
  });
});

describe('an import that stops by itself', () => {
  const wav = () => new File([reviewWav([1000, 2000, 3000], 16, 1, 1, 44100)], 'late.wav');
  it.each<[string, () => void, RegExp]>([
    [
      'the project is replaced',
      () => context.dispatch(restore()),
      /project was replaced or reset/i,
    ],
    [
      'a newer import starts',
      () => intake!.beginFiles([wav()], { instrument: 'drum' }),
      /a newer import was started/i,
    ],
  ])('tells the user when %s, and its late decode adds nothing', async (_name, stop, message) => {
    const read = audioFormats.readAudioMetadata;
    let release = () => {};
    let signal: AbortSignal | undefined;
    vi.spyOn(audioFormats, 'readAudioMetadata').mockImplementationOnce(async (...args) => {
      signal = args[3];
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      // Deliberately ignores the abort, like a decoder that cannot be interrupted.
      return read(args[0], args[1], args[2]);
    });
    setup(null);
    act(() => intake!.beginFiles([wav()], { instrument: 'drum', drumPads: [5] }));
    await waitFor(() => expect(signal).toBeDefined());
    act(stop);
    expect(signal!.aborted).toBe(true);
    await act(async () => release());
    expect(context.state.drumSamples[5]?.isLoaded ?? false).toBe(false);
    const told = context.state.notifications.filter(({ title }) => title === 'import stopped');
    expect(told).toHaveLength(1);
    expect(told[0].message).toMatch(message);
  });
});
