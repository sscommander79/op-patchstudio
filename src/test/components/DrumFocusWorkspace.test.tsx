import { useState } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DrumFocusWorkspace } from '../../components/drum/DrumFocusWorkspace';
import { DrumSampleSettingsModal } from '../../components/drum/DrumSampleSettingsModal';
import { DrumSoundSettings } from '../../components/drum/DrumSoundSettings';
import { AppContextProvider, useAppContext } from '../../context/AppContext';

function Harness({
  fallback = false,
  onRecord = vi.fn(),
}: {
  fallback?: boolean;
  onRecord?: (index: number) => void;
}) {
  const { state, dispatch } = useAppContext();
  const [selected, setSelected] = useState(0);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const sample = (name: string, isAssigned: boolean) => {
    const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 100, sampleRate: 44100 });
    return {
      ...state.drumSamples[0],
      name,
      isLoaded: true,
      ...(fallback ? { originalSampleRate: 48000, decodedSampleRate: 44100, resampled: true } : {}),
      file: new File(['x'], `${name}.wav`),
      audioBuffer,
      outPoint: audioBuffer.duration,
      isAssigned,
      assignedKey: isAssigned ? 0 : undefined,
    };
  };
  return (
    <>
      <button
        onClick={() =>
          dispatch({
            type: 'STORE_DRUM_SAMPLE_ASSET',
            payload: { targetKeyIndex: null, sample: sample('tray sound', false) },
          })
        }
      >
        seed tray
      </button>
      <button
        onClick={() =>
          dispatch({
            type: 'STORE_DRUM_SAMPLE_ASSET',
            payload: { targetKeyIndex: 0, sample: sample('kick', true) },
          })
        }
      >
        seed pad
      </button>
      <button onClick={() => dispatch({ type: 'UNDO' })}>undo</button>
      <button onClick={() => dispatch({ type: 'SET_DRUM_AUTO_ZERO_CROSSING', payload: true })}>
        zero crossing on
      </button>
      <output aria-label="current pad mode">{state.drumSamples[0].playmode}</output>
      <DrumFocusWorkspace
        selectedIndex={selected}
        onAddSounds={vi.fn()}
        onFileUpload={vi.fn()}
        onClear={vi.fn()}
        onRecord={onRecord}
      />
      <DrumSoundSettings selectedIndex={selected} onSelect={setSelected} onSlice={vi.fn()} />
      {/* The table opens this window for its row. */}
      <button onClick={() => setOptionsOpen(true)}>sample options</button>
      <DrumSampleSettingsModal
        isOpen={optionsOpen}
        onClose={() => setOptionsOpen(false)}
        sampleIndex={selected}
      />
    </>
  );
}

/** A one-second pad whose stored trim is read straight from the real context, with an editor that can be remounted. */
function TrimHarness() {
  const { state, dispatch } = useAppContext();
  const [mounted, setMounted] = useState(true);
  const stored = state.drumSamples[0];
  const seed = () => {
    const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 44100, sampleRate: 44100 });
    dispatch({
      type: 'STORE_DRUM_SAMPLE_ASSET',
      payload: {
        targetKeyIndex: 0,
        sample: {
          ...state.drumSamples[0],
          name: 'kick',
          isLoaded: true,
          file: new File(['x'], 'kick.wav'),
          audioBuffer,
          inPoint: 0,
          outPoint: audioBuffer.duration,
          isAssigned: true,
          assignedKey: 0,
        },
      },
    });
  };
  return (
    <>
      <button onClick={seed}>seed long pad</button>
      <button
        onClick={() =>
          dispatch({
            type: 'UPDATE_DRUM_SAMPLE',
            payload: { index: 0, updates: { inPoint: 0.25, outPoint: 0.5 } },
          })
        }
      >
        trim inside
      </button>
      <button onClick={() => setMounted((value) => !value)}>toggle editor</button>
      <output aria-label="stored trim">
        {JSON.stringify({
          inPoint: stored.inPoint,
          outPoint: stored.outPoint,
          duration: stored.audioBuffer?.duration,
        })}
      </output>
      {mounted && <DrumSoundSettings selectedIndex={0} onSelect={vi.fn()} onSlice={vi.fn()} />}
    </>
  );
}
const storedTrim = () =>
  JSON.parse(screen.getByLabelText('stored trim').textContent ?? '{}') as {
    inPoint: number;
    outPoint: number;
    duration: number;
  };
const typeAndLeave = (label: string, text: string) => {
  const field = screen.getByLabelText(label);
  fireEvent.focus(field);
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
};

describe('DrumFocusWorkspace', () => {
  it('keeps displayed and stored endpoints equal when a zero-length range rejects crossing edits', () => {
    render(
      <AppContextProvider>
        <TrimHarness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed long pad' }));
    typeAndLeave('Playback start (seconds)', '0.5');
    typeAndLeave('Playback end (seconds)', '0.5');
    expect(storedTrim()).toMatchObject({ inPoint: 0.5, outPoint: 0.5 });
    typeAndLeave('Playback end (seconds)', '0.2');
    expect(screen.getByLabelText('Playback end (seconds)')).toHaveValue(0.5);
    typeAndLeave('Playback start (seconds)', '0.8');
    expect(screen.getByLabelText('Playback start (seconds)')).toHaveValue(0.5);
    typeAndLeave('Playback end (seconds)', '-1');
    expect(screen.getByLabelText('Playback end (seconds)')).toHaveValue(0.5);
    typeAndLeave('Playback start (seconds)', '99');
    expect(screen.getByLabelText('Playback start (seconds)')).toHaveValue(0.5);
    expect(storedTrim()).toMatchObject({ inPoint: 0.5, outPoint: 0.5 });
  });
  it('stores the clamped trim, not the previous one, when an out-of-range value is typed and left', () => {
    render(
      <AppContextProvider>
        <TrimHarness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed long pad' }));
    fireEvent.click(screen.getByRole('button', { name: 'trim inside' }));
    // Guard the starting trim, so the assertions below cannot pass on an untouched full-length sample.
    const { duration } = storedTrim();
    expect(duration).toBeGreaterThan(0.5);
    expect(storedTrim()).toMatchObject({ inPoint: 0.25, outPoint: 0.5 });

    typeAndLeave('Playback end (seconds)', '99');
    expect(storedTrim().outPoint).toBe(duration);
    expect(storedTrim().inPoint).toBe(0.25);

    typeAndLeave('Playback start (seconds)', '-1');
    expect(storedTrim()).toMatchObject({ inPoint: 0, outPoint: duration });

    // A remounted editor has no local draft left: it can only show what the project stored.
    fireEvent.click(screen.getByRole('button', { name: 'toggle editor' }));
    expect(screen.queryByLabelText('Playback end (seconds)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'toggle editor' }));
    expect(screen.getByLabelText('Playback end (seconds)')).toHaveValue(duration);
    expect(screen.getByLabelText('Playback start (seconds)')).toHaveValue(0);
    expect(storedTrim()).toMatchObject({ inPoint: 0, outPoint: duration });
  });

  it('moves through the pads, and names each with its plain name', () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    const [previous, next] = ['Previous pad', 'Next pad'].map((name) =>
      screen.getByRole('button', { name }),
    );
    expect(previous).toBeDisabled();
    expect(screen.getByText('Pad 1, kick')).toBeVisible();
    fireEvent.click(next);
    expect(screen.getByText('Pad 2, kick alt')).toBeVisible();
    fireEvent.click(previous);
    for (let index = 0; index < 23; index++) fireEvent.click(next);
    expect(screen.getByText('Pad 24, guiro')).toBeVisible();
    expect(next).toBeDisabled();
  });

  it('offers for an empty pad only what can be done with it', () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    expect(screen.getByRole('heading', { name: 'No sound assigned' })).toBeVisible();
    for (const name of ['Add sounds', 'Record here'])
      expect(screen.getByRole('button', { name })).toBeEnabled();
    for (const name of ['Listen', 'Trim', 'Replace', 'Slice this sound'])
      expect(screen.getByRole('button', { name })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Remove →' })).toBeNull();
    expect(screen.queryByLabelText('Play mode')).toBeNull();
  });

  it('shows a sound without a pad, moves it to a pad and never records over pad 24 for it', () => {
    const onRecord = vi.fn();
    render(
      <AppContextProvider>
        <Harness onRecord={onRecord} />
      </AppContextProvider>,
    );
    expect(screen.queryByRole('region', { name: 'Sounds without a pad' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'seed tray' }));
    fireEvent.click(screen.getByRole('button', { name: 'tray sound' }));
    expect(screen.getByRole('button', { name: 'tray sound' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.getByText('Without a pad')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Record here' }));
    expect(onRecord).not.toHaveBeenCalled();
    expect(screen.getByText(/pad 1 is empty/i)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Move or swap' }));
    expect(screen.getByText('Pad 1, kick')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'tray sound' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Sounds without a pad' })).toBeNull();
  });

  it('offers zero crossing for one sound only when the kit has it on', () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed pad' }));
    expect(screen.queryByRole('button', { name: 'Apply zero crossing' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'zero crossing on' }));
    expect(screen.getByRole('button', { name: 'Apply zero crossing' })).toBeEnabled();
  });

  it('keeps focus in the window Sample options, Escape, nested focus restoration, and one-step Undo', async () => {
    render(
      <AppContextProvider>
        <Harness />
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'seed pad' }));
    const detailed = screen.getByRole('button', { name: 'sample options' });
    detailed.focus();
    fireEvent.click(detailed);
    const editor = await screen.findByRole('dialog', { name: 'Sample options' });
    await waitFor(() => expect(editor).toContainElement(document.activeElement as HTMLElement));
    expect(document.activeElement).toBe(within(editor).getByRole('button', { name: 'Cancel' }));

    const zoom = within(editor).getByRole('button', { name: 'Zoom waveform' });
    zoom.focus();
    fireEvent.click(zoom);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.getAllByRole('dialog')).toHaveLength(1));
    expect(document.activeElement).toBe(zoom);

    const mode = within(editor).getByRole('combobox');
    fireEvent.change(mode, { target: { value: 'loop' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Sample options' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('current pad mode')).toHaveTextContent('loop');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'sample options' })),
    );
    fireEvent.click(screen.getByRole('button', { name: 'undo' }));
    expect(screen.getByLabelText('current pad mode')).toHaveTextContent('oneshot');

    screen.getByRole('button', { name: 'sample options' }).focus();
    fireEvent.click(screen.getByRole('button', { name: 'sample options' }));
    const reopened = await screen.findByRole('dialog', { name: 'Sample options' });
    fireEvent.change(within(reopened).getByRole('combobox'), { target: { value: 'gate' } });
    fireEvent.click(within(reopened).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByLabelText('current pad mode')).toHaveTextContent('oneshot');
  });
});

it('shows the notice about a changed sample rate all the time', async () => {
  render(
    <AppContextProvider>
      <Harness fallback />
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByText('seed pad'));
  expect(
    await screen.findByText(/Resampled import: original 48000 Hz; decoded 44100 Hz/),
  ).toBeVisible();
});
