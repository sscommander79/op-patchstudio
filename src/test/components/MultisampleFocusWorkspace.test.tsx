import type { ReactNode } from 'react';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { fireEvent, render as rtlRender, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MultisampleFocusWorkspace } from '../../components/multisample/MultisampleFocusWorkspace';
import { MultisampleRecordingSettings } from '../../components/multisample/MultisampleRecordingSettings';
import { useRecordingPreview } from '../../hooks/useRecordingPreview';
import {
  initialState,
  useAppContext,
  type AppState,
  type MultisampleFile,
} from '../../context/AppContext';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';

vi.mock('../../context/AppContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../context/AppContext')>();
  return { ...actual, useAppContext: vi.fn() };
});
vi.mock('../../hooks/useAudioPlayer');
vi.mock('../../components/common/SmallWaveform', () => ({
  SmallWaveform: () => null,
}));
vi.mock('../../components/common/WaveformZoomModal', () => ({
  WaveformZoomModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>editor is open</p> : null),
}));

const render = (ui: ReactNode) => rtlRender(ui, { wrapper: MultisampleRootChoiceProvider });
const dispatch = vi.fn(),
  playWithADSR = vi.fn().mockResolvedValue(undefined),
  releaseNote = vi.fn();
function makeSample(name = 'zone.wav', frames = 8): MultisampleFile {
  const audioBuffer = new AudioContext().createBuffer(1, frames, 8_000);
  return {
    file: new File([name], name),
    audioBuffer,
    name,
    isLoaded: true,
    rootNote: 60,
    note: 'C3',
    inPoint: 0,
    outPoint: frames / 8_000,
    loopStart: Math.min(2, frames - 1) / 8_000,
    loopEnd: Math.min(6, frames) / 8_000,
    originalBitDepth: 16,
    originalSampleRate: 8_000,
    originalChannels: 1,
    fileSize: 4,
    duration: frames / 8_000,
    isFloat: false,
  };
}
/** The recording in view, and its part of Advanced, with the one preview that both use. */
function Editor({ selectedIndex = 0 }: { selectedIndex?: number }) {
  const sample = useAppContext().state.multisampleFiles[selectedIndex],
    preview = useRecordingPreview(sample);
  return (
    <>
      <MultisampleFocusWorkspace
        selectedIndex={selectedIndex}
        preview={preview}
        onSelect={vi.fn()}
        onReplace={vi.fn()}
      />
      {sample && (
        <MultisampleRecordingSettings
          selectedIndex={selectedIndex}
          sample={sample}
          preview={preview}
          onRecord={vi.fn()}
          onClear={vi.fn()}
        />
      )}
    </>
  );
}
function renderFocus(files = [makeSample()], selectedIndex = 0) {
  const state = {
    ...initialState,
    multisampleFiles: files,
    multisampleSettings: {
      ...initialState.multisampleSettings,
      loopEnabled: true,
      loopSetBy: 'chosen' as const,
      loopOnRelease: true,
      gain: 3,
      playmode: 'mono' as const,
      ampEnvelope: { attack: 100, decay: 200, sustain: 20_000, release: 400 },
    },
  } as AppState;
  vi.mocked(useAppContext).mockReturnValue({
    importPresetFile: vi.fn(async () => {}),
    state,
    dispatch,
  } as ReturnType<typeof useAppContext>);
  return render(<Editor selectedIndex={selectedIndex} />);
}

describe('MultisampleFocusWorkspace', () => {
  beforeEach(() => {
    dispatch.mockClear();
    playWithADSR.mockClear();
    releaseNote.mockClear();
    vi.mocked(useAudioPlayer).mockReturnValue({
      playWithADSR,
      releaseNote,
    } as unknown as ReturnType<typeof useAudioPlayer>);
  });

  it('shows the assignment once and changes it without modifying audio or markers', () => {
    renderFocus();
    expect(screen.getByText('Key C3')).toBeVisible();
    expect(screen.queryByRole('spinbutton', { name: 'Root note' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Change key' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Key of this recording' }), {
      target: { value: '69' },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: { rootNote: 69, note: 'A3' },
        expected: vi.mocked(useAppContext).mock.results.at(-1)!.value.state.multisampleFiles[0],
      },
      projectGeneration: 0,
    });
    expect(
      screen.queryByRole('combobox', { name: 'Key of this recording' }),
    ).not.toBeInTheDocument();
  });
  it('does not overwrite a key already assigned to another sample', () => {
    const other = { ...makeSample('other.wav'), rootNote: 69 };
    renderFocus([makeSample(), other]);
    fireEvent.click(screen.getByRole('button', { name: 'Change key' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Key of this recording' }), {
      target: { value: '69' },
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/already assigned/);
  });
  it('restores invalid marker values without creating history', () => {
    renderFocus();
    const loopEnd = screen.getByRole('spinbutton', { name: /Loop End \(seconds\)/i });
    fireEvent.change(loopEnd, { target: { value: '-1' } });
    fireEvent.blur(loopEnd);
    expect(loopEnd).toHaveValue(0.001);
    expect(screen.getByRole('alert')).toHaveTextContent(/within the selected audio/i);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('explains invalid drafts', () => {
    renderFocus([makeSample('long.wav', 48000)]);
    const end = screen.getByRole('spinbutton', { name: 'Playback end (seconds)' });
    fireEvent.change(end, { target: { value: '0' } });
    expect(end).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getAllByText(/Needs fixing · Playback end/)).toHaveLength(2);
    fireEvent.blur(end);
    expect(end).toHaveValue(6);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it('silences its own preview when Trim opens', async () => {
    renderFocus();
    playWithADSR.mockResolvedValueOnce('playing');
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(playWithADSR).toHaveBeenCalledTimes(1));
    const [, noteId, { signal }] = playWithADSR.mock.calls[0];
    expect(screen.getByRole('button', { name: 'Stop' })).toBeVisible();
    expect(screen.queryByText('editor is open')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Trim' }));
    expect(screen.getByText('editor is open')).toBeInTheDocument();
    // Released if it sounds already, cancelled if the device is still waking up.
    expect(releaseNote).toHaveBeenCalledWith(noteId, true);
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Listen' })).toBeVisible();
  });
  it('plays one preview at a time, wherever it was started', async () => {
    const sample = makeSample('sustain.wav', 8000),
      channel = sample.audioBuffer!.getChannelData(0);
    for (let frame = 1000; frame < 7000; frame++)
      channel[frame] = Math.sin((2 * Math.PI * frame) / 40) * 0.5;
    renderFocus([sample]);
    playWithADSR.mockResolvedValue('playing');
    fireEvent.click(screen.getByRole('button', { name: 'Suggest start, end and loop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(playWithADSR).toHaveBeenCalledTimes(1));
    expect(screen.getAllByRole('button', { name: 'Stop' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Listen to loop' }));
    await waitFor(() => expect(playWithADSR).toHaveBeenCalledTimes(2));
    expect(releaseNote).toHaveBeenCalledWith(playWithADSR.mock.calls[0][1], true);
    // The button in view stops whatever plays, and so does the one of the suggestion.
    expect(screen.getAllByRole('button', { name: 'Stop' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Listen' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Stop' })[0]);
    expect(releaseNote).toHaveBeenCalledWith(playWithADSR.mock.calls[1][1], true);
    expect(screen.getByRole('button', { name: 'Listen' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Listen to loop' })).toBeVisible();
    playWithADSR.mockResolvedValue(undefined);
  });
  it('changes only the loop setting with the looping switch, and says what it does', () => {
    renderFocus();
    const toggle = screen.getByRole('switch', { name: 'Looping' });
    expect(toggle).toBeChecked();
    expect(toggle).toHaveAccessibleDescription(/Counts for all recordings/);
    fireEvent.click(toggle);
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: false });
  });

  it('hides loop points while looping is off and says that they are kept', () => {
    const view = renderFocus();
    const context = vi.mocked(useAppContext).mock.results.at(-1)!.value;
    context.state = {
      ...context.state,
      multisampleSettings: { ...context.state.multisampleSettings, loopEnabled: false },
    };
    vi.mocked(useAppContext).mockReturnValue(context);
    view.rerender(<Editor />);
    expect(screen.queryByRole('spinbutton', { name: /Loop start/i })).not.toBeInTheDocument();
    expect(screen.getByText(/The loop points are kept/)).toBeVisible();
    expect(screen.getByRole('spinbutton', { name: 'Playback start (seconds)' })).toBeVisible();
  });

  it('shows readable times without rounding saved markers on focus and blur', () => {
    const sample = makeSample('precise.wav', 95563);
    renderFocus([sample]);
    const end = screen.getByRole('spinbutton', { name: 'Playback end (seconds)' });
    expect(end).toHaveValue(Number(sample.outPoint.toFixed(3)));
    fireEvent.focus(end);
    expect(end).toHaveValue(sample.outPoint);
    fireEvent.blur(end);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it('normalizes one-frame marker edits before one atomic update', () => {
    renderFocus([makeSample('one.wav', 1)]);
    const loopStart = screen.getByRole('spinbutton', { name: /Loop Start \(seconds\)/i });
    fireEvent.focus(loopStart);
    fireEvent.change(loopStart, { target: { value: '0.00001' } });
    fireEvent.blur(loopStart);
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: { inPoint: 0, outPoint: 1 / 8_000, loopStart: 0, loopEnd: 1 / 8_000 },
      },
    });
  });

  it('auditions the selected zone with ADSR and loop settings, then stops explicitly', async () => {
    const view = renderFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() =>
      expect(playWithADSR).toHaveBeenCalledWith(
        expect.anything(),
        expect.stringMatching(/^multisample-focus-/),
        expect.objectContaining({
          gain: 3,
          pan: 0,
          playMode: 'mono',
          adsr: { attack: 100, decay: 200, sustain: 20_000, release: 400 },
          loopEnabled: true,
          loopOnRelease: true,
          loopStart: 2 / 8_000,
          loopEnd: 6 / 8_000,
          inFrame: 0,
          outFrame: 8,
        }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(releaseNote).toHaveBeenCalledWith(expect.stringMatching(/^multisample-focus-/), true);
    releaseNote.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    await waitFor(() => expect(playWithADSR).toHaveBeenCalledTimes(2));
    view.unmount();
    expect(releaseNote).toHaveBeenCalledWith(expect.stringMatching(/^multisample-focus-/), true);
  });

  it('keeps trim and loop suggestions private and applies trim without replacing the crafted loop', async () => {
    const sample = makeSample('sustain.wav', 8000),
      audio = sample.audioBuffer!;
    sample.loopStart = 2000 / 8000;
    sample.loopEnd = 5000 / 8000;
    const channel = audio.getChannelData(0);
    for (let frame = 1000; frame < 7000; frame++)
      channel[frame] = Math.sin((2 * Math.PI * frame) / 40) * 0.5;
    renderFocus([sample]);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest start, end and loop' }));
    expect(screen.getByRole('status')).toHaveTextContent(/trim:/i);
    expect(screen.getByRole('status')).toHaveTextContent(/loop:/i);
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Listen to trim' }));
    await waitFor(() =>
      expect(playWithADSR).toHaveBeenCalledWith(
        audio,
        expect.any(String),
        expect.objectContaining({
          loopEnabled: true,
          inFrame: expect.any(Number),
          outFrame: expect.any(Number),
        }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply trim' }));
    expect(releaseNote).toHaveBeenCalled();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: {
          inPoint: expect.any(Number),
          outPoint: expect.any(Number),
          loopStart: sample.loopStart,
          loopEnd: sample.loopEnd,
        },
      },
    });
    expect(screen.queryByRole('button', { name: 'Apply trim' })).not.toBeInTheDocument();
  });

  it('previews and applies a loop only when explicitly selected', async () => {
    const sample = makeSample('sustain.wav', 8000),
      audio = sample.audioBuffer!;
    const channel = audio.getChannelData(0);
    for (let frame = 1000; frame < 7000; frame++)
      channel[frame] = Math.sin((2 * Math.PI * frame) / 40) * 0.5;
    renderFocus([sample]);
    fireEvent.click(screen.getByRole('button', { name: 'Suggest start, end and loop' }));
    expect(screen.getByRole('button', { name: 'Apply loop' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Listen to loop' }));
    await waitFor(() =>
      expect(playWithADSR).toHaveBeenCalledWith(
        audio,
        expect.any(String),
        expect.objectContaining({ loopEnabled: true }),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply loop' }));
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch.mock.calls[0][0]).toMatchObject({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: { loopStart: expect.any(Number), loopEnd: expect.any(Number) },
      },
    });
    expect(dispatch.mock.calls[0][0].payload.updates).not.toHaveProperty('inPoint');
  });
});

it('keeps the legacy resampled-rate notice in the focused sample', () => {
  renderFocus([{ ...makeSample(), originalSampleRate: 44100, decodedSampleRate: 8000 }]);
  expect(screen.getByText(/Resampled import: original 44100 Hz; decoded 8000 Hz/)).toBeVisible();
});
