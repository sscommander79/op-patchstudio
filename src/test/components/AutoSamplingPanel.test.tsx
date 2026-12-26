import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode, useState } from 'react';
import { AutoSamplingPanel } from '../../components/common/AutoSamplingPanel';
import type {
  AutoCapture,
  AutoCaptureCallbacks,
  AutoSampleResult,
} from '../../audio/recording/autoSampler';
import { midiRoutes } from '../../midi/routeLease';
import { connectRoute, hearTestNote, startAutomatic } from '../connect';
import { isHeld } from '../isHeld';

const midi = vi.hoisted(() => ({
  supported: true,
  enabled: false,
  outputs: [
    {
      id: 'virtual',
      name: 'Synthetic MIDI output',
      state: 'connected',
      connection: 'open',
      send: vi.fn(),
    },
  ],
  enable: vi.fn(async () => {
    midi.enabled = true;
  }),
  addListener: vi.fn(),
  removeListener: vi.fn(),
  getOutputById: vi.fn((id: string, options?: { disconnected?: boolean }) =>
    options?.disconnected ? undefined : midi.outputs.find((output) => output.id === id),
  ),
}));
vi.mock('webmidi', () => ({ WebMidi: midi }));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
/** Shows the settings behind Advanced. */
function openAdvanced() {
  const details = document.querySelector<HTMLDetailsElement>('details[data-advanced]')!;
  act(() => {
    details.open = true;
  });
}
const usual = {
  startNote: 48,
  endNote: 72,
  step: 6,
  velocity: 100,
  channel: 1,
  holdSeconds: 0,
  tailSeconds: 0,
  settleSeconds: 0,
  readinessTimeoutSeconds: 2,
};
/** What was used the last time, the same in all three setups. */
function remember(settings: Partial<typeof usual> = {}) {
  const route = { audioDeviceId: '', outputId: 'virtual', settings: { ...usual, ...settings } };
  vi.mocked(localStorage.getItem).mockReturnValue(
    JSON.stringify({
      profile: 'custom',
      routes: { custom: route, 'nina-digitakt': route, ableton: route },
    }),
  );
}
let recordings = 0;
/** Records a sound for each note. `isSilent` tells that by the number of the recording, from 1. */
const recorder =
  (isSilent: (number: number) => boolean = () => false) =>
  (cb: AutoCaptureCallbacks): AutoCapture => {
    const number = ++recordings;
    return {
      enableInput: vi.fn(async () => true),
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: async () => {
        const audioBuffer = new AudioContext().createBuffer(1, 4, 8_000);
        audioBuffer.copyToChannel(
          Float32Array.from(isSilent(number) ? [0, 0, 0, 0] : [0.2, -0.2, 0.2, -0.2]),
          0,
        );
        cb.onTake({
          id: `recording-${number}`,
          audioBuffer,
          frames: 4,
          sampleRate: 8_000,
          channels: 1,
          actualPreRollFrames: 0,
          completionReason: 'manual',
        });
      },
      dispose: vi.fn(async () => {}),
    };
  };

describe('AutoSamplingPanel', () => {
  beforeEach(() => {
    midi.enabled = false;
    recordings = 0;
    midi.enable.mockClear();
    midi.outputs[0].send.mockClear();
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockClear();
    localStorage.clear();
  });
  afterEach(async () => {
    cleanup();
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
  });

  it('requests MIDI only on explicit Enable and captures the selected note range with exact roots', async () => {
    const results: AutoSampleResult[] = [],
      callbacks: AutoCaptureCallbacks[] = [];
    let sequence = 0;
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => {
      callbacks.push(cb);
      return {
        enableInput: vi.fn(async () => true),
        start: () => cb.onStatus({ state: 'recording', elapsedFrames: 128 }),
        stop: async () => {
          const audioBuffer = new AudioContext().createBuffer(1, 4, 8_000);
          audioBuffer.copyToChannel(Float32Array.from([0.2, -0.2, 0.2, -0.2]), 0);
          cb.onTake({
            id: `auto-${++sequence}`,
            audioBuffer,
            frames: 4,
            sampleRate: 8_000,
            channels: 1,
            actualPreRollFrames: 0,
            completionReason: 'manual',
          });
        },
        dispose: vi.fn(async () => {}),
      };
    };
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={(value) => results.push(value)}
        onRunningChange={vi.fn()}
      />,
    );
    expect(midi.enable).not.toHaveBeenCalled();
    await user.click(connectRoute());
    expect(midi.enable).toHaveBeenCalledOnce();
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    openAdvanced();
    for (const [label, value] of [
      ['Lowest note', '60'],
      ['Highest note', '66'],
      ['Note step', '6'],
      ['Hold duration', '0'],
      ['Release tail', '0'],
      ['Between-note settling', '0'],
    ] as const) {
      const input = screen.getByLabelText(label);
      await user.clear(input);
      await user.type(input, value);
    }
    await hearTestNote(user);
    expect(results).toEqual([]);
    callbacks.length = 0;
    midi.outputs[0].send.mockClear();
    await user.click(startAutomatic());
    await waitFor(() => expect(results.map((result) => result.rootNote)).toEqual([60, 66]));
    expect(callbacks).toHaveLength(2);
    expect(midi.outputs[0].send.mock.calls.map((call) => call[0])).toEqual([
      [0x90, 60, 100],
      [0x80, 60, 0],
      [0x90, 66, 100],
      [0x80, 66, 0],
    ]);
  });

  it('blocks occupied roots before sending MIDI', async () => {
    remember();
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[48]}
        createCapture={recorder()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await hearTestNote(user);
    midi.outputs[0].send.mockClear();
    await user.click(startAutomatic());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /MIDI note 48 has a recording already/,
    );
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
  });

  it('keeps the run of each note when notes of two runs are recorded again', async () => {
    const route = {
      audioDeviceId: '',
      outputId: 'virtual',
      pads: 1,
      layout: { inOrder: true },
      settings: usual,
    };
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        profile: 'custom',
        routes: { custom: route, 'nina-digitakt': route, ableton: route },
      }),
    );
    const user = userEvent.setup(),
      onTake = vi.fn();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        drums={{ pads: [], firstPad: 0, decisions: [], ticked: [], onDecide: vi.fn() }}
        createCapture={recorder((number) => number === 2 || number === 3)}
        onTake={onTake}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await hearTestNote(user);
    openAdvanced();
    await user.click(startAutomatic());
    await screen.findByRole('button', { name: 'Record the silent note again' });
    fireEvent.change(screen.getByLabelText('First pad'), { target: { value: '2' } });
    await user.click(startAutomatic());
    await user.click(
      await screen.findByRole('button', { name: 'Record the 2 silent notes again' }),
    );
    await waitFor(() => expect(onTake).toHaveBeenCalledTimes(2));
    const [first, second] = onTake.mock.calls.map(([{ run }]) => run as number);
    expect(second).toBe(first + 1);
  });

  it('denies a busy autosampling output without creating a capture or sending MIDI', async () => {
    const competingLease = midiRoutes.acquire('virtual', 'stem-capture')!;
    const createCapture = vi.fn();
    const user = userEvent.setup();
    try {
      render(
        <AutoSamplingPanel
          onAuditionCheck={async () => true}
          audioDeviceId="synthetic"
          audioSelectionVersion={1}
          audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
          disabled={false}
          retainedCount={0}
          retainedBytes={0}
          existingRoots={[]}
          createCapture={createCapture}
          onTake={vi.fn()}
          onRunningChange={vi.fn()}
        />,
      );
      await user.click(connectRoute());
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
      await user.click(screen.getByRole('button', { name: 'Play a test note' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /MIDI output is busy with track capture/i,
      );
      expect(createCapture).not.toHaveBeenCalled();
      expect(midi.outputs[0].send).not.toHaveBeenCalled();
      expect(midiRoutes.current('virtual')).toBe('stem-capture');
    } finally {
      competingLease.release();
    }
  });

  it('holds autosampling output ownership until cancel cleanup completes', async () => {
    const close = deferred();
    let disposed = false;
    const dispose = vi.fn(() => {
      if (disposed) return Promise.resolve();
      disposed = true;
      return close.promise;
    });
    const createCapture = (): AutoCapture => ({
      enableInput: vi.fn(async () => true),
      start: vi.fn(),
      stop: vi.fn(async () => {}),
      dispose,
    });
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));

    await waitFor(() => expect(midiRoutes.current('virtual')).toBe('autosampling'));
    expect(midiRoutes.acquire('virtual', 'stem-capture')).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(dispose).toHaveBeenCalled());
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('virtual');
    const competing = midiRoutes.acquire('virtual', 'stem-capture');
    const competingSend = vi.fn();
    if (competing) competingSend();
    competing?.release();
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
    expect(ownerWhileClosePending).toBe('autosampling');
    expect(competingSend).not.toHaveBeenCalled();
    const competingLease = midiRoutes.acquire('virtual', 'stem-capture');
    expect(competingLease?.owner).toBe('stem-capture');
    competingLease?.release();
  });

  it('holds autosampling output ownership through unmount disposal', async () => {
    const close = deferred();
    let disposed = false;
    const createCapture = (): AutoCapture => ({
      enableInput: vi.fn(async () => true),
      start: vi.fn(),
      stop: vi.fn(async () => {}),
      dispose: vi.fn(() => {
        if (disposed) return Promise.resolve();
        disposed = true;
        return close.promise;
      }),
    });
    const user = userEvent.setup();
    const view = render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(midiRoutes.current('virtual')).toBe('autosampling'));

    view.unmount();
    await Promise.resolve();
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('virtual');
    const competing = midiRoutes.acquire('virtual', 'stem-capture');
    competing?.release();
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
    expect(ownerWhileClosePending).toBe('autosampling');
    expect(competing).toBeUndefined();
  });

  it('keeps the warned take until a clean retry succeeds', async () => {
    const calls: Array<{ result: AutoSampleResult; replaces?: string }> = [];
    remember({ endNote: 48 });
    const user = userEvent.setup();
    // The test note is the first.
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={recorder((number) => number === 2)}
        onTake={(result, replaces) => calls.push({ result, replaces })}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await hearTestNote(user);
    await user.click(startAutomatic());
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toMatchObject({
      replaces: undefined,
      result: { rootNote: 48, selected: false },
    });
    await user.click(screen.getByRole('button', { name: 'Record MIDI note 48 again' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({
      replaces: calls[0].result.take.id,
      result: { rootNote: 48, selected: true },
    });
  });

  it('does not let a cancelled permission request clear a restarted run', async () => {
    let releaseFirst!: (value: boolean) => void,
      created = 0;
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => {
      created += 1;
      if (created === 1)
        return {
          enableInput: () =>
            new Promise((resolve) => {
              releaseFirst = resolve;
            }),
          start: vi.fn(),
          stop: vi.fn(async () => {}),
          dispose: vi.fn(async () => {}),
        };
      return {
        enableInput: vi.fn(async () => true),
        start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
        stop: vi.fn(async () => {}),
        dispose: vi.fn(async () => {}),
      };
    };
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(created).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
    releaseFirst(true);
    await Promise.resolve();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
  });

  it('serializes repeated Stop requests before allowing a replacement run', async () => {
    let releasePermission!: (value: boolean) => void,
      releaseDispose!: () => void,
      created = 0;
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => {
      created += 1;
      if (created === 1)
        return {
          enableInput: () =>
            new Promise((resolve) => {
              releasePermission = resolve;
            }),
          start: vi.fn(),
          stop: vi.fn(async () => {}),
          dispose: () =>
            new Promise((resolve) => {
              releaseDispose = resolve;
            }),
        };
      return {
        enableInput: vi.fn(async () => true),
        start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
        stop: vi.fn(async () => {}),
        dispose: vi.fn(async () => {}),
      };
    };
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(created).toBe(1));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(screen.queryByRole('button', { name: 'Play a test note' })).toBeNull();
    releaseDispose();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Play a test note' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
    releasePermission(true);
    await Promise.resolve();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Stop' }));
  });

  it('cancels the owned note when the page becomes hidden', async () => {
    const close = deferred();
    let disposed = false;
    const dispose = vi.fn(() => {
      if (disposed) return Promise.resolve();
      disposed = true;
      return close.promise;
    });
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => ({
      enableInput: vi.fn(async () => true),
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: vi.fn(async () => {}),
      dispose,
    });
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x80, 48, 0]));
    await waitFor(() => expect(dispose).toHaveBeenCalled());
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('virtual'),
      competing = midiRoutes.acquire('virtual', 'stem-capture');
    competing?.release();
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
    expect(ownerWhileClosePending).toBe('autosampling');
    expect(competing).toBeUndefined();
    expect(screen.getByRole('alert')).toHaveTextContent(/page was hidden/i);
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('restores independent audio, MIDI, and timing settings for named profiles', async () => {
    function Harness() {
      const [audio, setAudio] = useState('input-a'),
        [version, setVersion] = useState(0);
      return (
        <>
          <label>
            Profile audio input
            <select
              aria-label="Profile audio input"
              value={audio}
              onChange={(event) => {
                setAudio(event.target.value);
                setVersion((value) => value + 1);
              }}
            >
              <option value="">Default</option>
              <option value="input-a">Input A</option>
              <option value="input-b">Input B</option>
            </select>
          </label>
          <AutoSamplingPanel
            onAuditionCheck={async () => true}
            audioDeviceId={audio}
            audioDevices={[
              { deviceId: 'input-a', label: 'Input A' },
              { deviceId: 'input-b', label: 'Input B' },
            ]}
            audioSelectionVersion={version}
            onAudioDeviceChange={setAudio}
            disabled={false}
            retainedCount={0}
            retainedBytes={0}
            existingRoots={[]}
            createCapture={vi.fn()}
            onTake={vi.fn()}
            onRunningChange={vi.fn()}
          />
        </>
      );
    }
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(connectRoute());
    openAdvanced();
    await user.selectOptions(screen.getByLabelText('Saved setup'), 'nina-digitakt');
    await user.selectOptions(screen.getByLabelText('Profile audio input'), 'input-b');
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.clear(screen.getByLabelText('Lowest note'));
    await user.type(screen.getByLabelText('Lowest note'), '50');
    await user.selectOptions(screen.getByLabelText('Saved setup'), 'ableton');
    await user.selectOptions(screen.getByLabelText('Profile audio input'), 'input-a');
    await user.clear(screen.getByLabelText('Lowest note'));
    await user.type(screen.getByLabelText('Lowest note'), '70');
    await user.selectOptions(screen.getByLabelText('Saved setup'), 'nina-digitakt');
    expect(screen.getByLabelText('Profile audio input')).toHaveValue('input-b');
    expect(screen.getByLabelText('Notes go to (MIDI)')).toHaveValue('virtual');
    expect(screen.getByLabelText('Lowest note')).toHaveValue(50);
    await waitFor(() => {
      const writes = vi
        .mocked(localStorage.setItem)
        .mock.calls.filter(([key]) => key === 'op-patchstudio:auto-sampling:v1');
      const stored = JSON.parse(String(writes.at(-1)?.[1]));
      expect(stored.routes['nina-digitakt']).toMatchObject({
        audioDeviceId: 'input-b',
        outputId: 'virtual',
        settings: { startNote: 50 },
      });
    });
  });

  it('remains mounted after StrictMode effect replay and enables MIDI from the explicit action', async () => {
    const user = userEvent.setup();
    render(
      <StrictMode>
        <AutoSamplingPanel
          onAuditionCheck={async () => true}
          audioDeviceId=""
          disabled={false}
          retainedCount={0}
          retainedBytes={0}
          existingRoots={[]}
          createCapture={vi.fn()}
          onTake={vi.fn()}
          onRunningChange={vi.fn()}
        />
      </StrictMode>,
    );
    await user.click(connectRoute());
    expect(midi.enable).toHaveBeenCalledOnce();
    expect(screen.getByText('MIDI: connected')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
  });

  describe('MIDI recovery guidance', () => {
    const originalMidiApi = Object.getOwnPropertyDescriptor(navigator, 'requestMIDIAccess');
    const setMidiApi = (value: unknown) =>
      Object.defineProperty(navigator, 'requestMIDIAccess', { value });
    afterEach(() => {
      if (originalMidiApi) Object.defineProperty(navigator, 'requestMIDIAccess', originalMidiApi);
      else Reflect.deleteProperty(navigator, 'requestMIDIAccess');
    });
    const panel = () => (
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={vi.fn()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />
    );

    it('explains manual alternatives without promising permission when the browser has no MIDI API', () => {
      setMidiApi(undefined);
      render(panel());
      const note = screen.getByRole('note');
      expect(note).toHaveTextContent(/This browser cannot send MIDI/);
      expect(note).toHaveTextContent(/browser that supports Web MIDI/);
      expect(note).toHaveTextContent(
        /choose “Play the notes yourself”, or close this window and add audio files/,
      );
      expect(note).not.toHaveTextContent(/allow MIDI/i);
      expect(midi.enable).not.toHaveBeenCalled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      // Asking again would not help, so nothing offers it.
      expect(screen.getByText('MIDI: not possible in this browser')).toBeVisible();
      expect(screen.queryByRole('button', { name: /^(Connect|Try again)/ })).toBeNull();
    });

    it('offers a retry and manual alternatives when a supported browser refuses MIDI permission', async () => {
      const requestMidi = vi.fn();
      setMidiApi(requestMidi);
      midi.enable.mockRejectedValueOnce(new Error('Permission refused.'));
      const user = userEvent.setup();
      render(panel());
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
      expect(requestMidi).not.toHaveBeenCalled();
      expect(midi.enable).not.toHaveBeenCalled();
      await user.click(connectRoute());
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/Permission refused\./);
      expect(alert).toHaveTextContent(
        /allow MIDI access for this site in the browser, then try again/i,
      );
      expect(alert).toHaveTextContent(
        /choose “Play the notes yourself”, or close this window and add audio files/,
      );
      const again = screen.getByRole('button', { name: 'Try again: MIDI' });
      expect(again).toHaveFocus();
      await user.click(again);
      expect(await screen.findByText('MIDI: connected')).toBeVisible();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('drops the unsupported note once MIDI is already enabled', () => {
      setMidiApi(undefined);
      midi.enabled = true;
      render(panel());
      expect(screen.queryByRole('note')).not.toBeInTheDocument();
    });
  });

  it('lists connected outputs when MIDI was enabled before the panel mounted', async () => {
    midi.enabled = true;
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={vi.fn()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    expect(
      await screen.findByRole('option', { name: 'Synthetic MIDI output' }),
    ).toBeInTheDocument();
    expect(midi.enable).not.toHaveBeenCalled();
  });

  it('blocks capture when a saved audio device is missing until the input is explicitly selected', async () => {
    const stored = {
      profile: 'nina-digitakt',
      routes: {
        custom: { audioDeviceId: '', outputId: '', settings: {} },
        'nina-digitakt': { audioDeviceId: 'missing-input', outputId: '', settings: {} },
        ableton: { audioDeviceId: '', outputId: '', settings: {} },
      },
    };
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(stored));
    const createCapture = vi.fn(),
      user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId=""
        audioDevices={[{ deviceId: 'input-a', label: 'Input A' }]}
        onAudioDeviceChange={vi.fn()}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/saved input is not connected/i);
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(screen.getAllByRole('alert').at(-1)).toHaveTextContent(
      /choose where the sound comes from/i,
    );
    expect(createCapture).not.toHaveBeenCalled();
  });

  it('falls back to the Custom profile for prototype property names in stored preferences', () => {
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        profile: 'constructor',
        routes: { custom: { audioDeviceId: '', outputId: '', settings: {} } },
      }),
    );
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={vi.fn()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    expect(screen.getByLabelText('Saved setup')).toHaveValue('custom');
    expect(screen.getByLabelText('Lowest note')).toHaveValue(48);
  });

  it('preserves an unresolved saved input while switching profiles', async () => {
    const stored = {
      profile: 'nina-digitakt',
      routes: {
        custom: { audioDeviceId: '', outputId: '', settings: {} },
        'nina-digitakt': { audioDeviceId: 'missing-input', outputId: 'virtual', settings: {} },
        ableton: { audioDeviceId: '', outputId: '', settings: {} },
      },
    };
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(stored));
    const createCapture = vi.fn(),
      user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId=""
        audioDevices={[{ deviceId: 'input-a', label: 'Input A' }]}
        onAudioDeviceChange={vi.fn()}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/saved input is not connected/i);
    openAdvanced();
    await user.selectOptions(screen.getByLabelText('Saved setup'), 'ableton');
    await user.selectOptions(screen.getByLabelText('Saved setup'), 'nina-digitakt');
    expect(screen.getByRole('alert')).toHaveTextContent(/saved input is not connected/i);
    await user.click(connectRoute());
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(screen.getAllByRole('alert').at(-1)).toHaveTextContent(
      /choose where the sound comes from/i,
    );
    expect(createCapture).not.toHaveBeenCalled();
  });

  it.each(['custom', 'nina-digitakt', 'ableton'])(
    'starts in setup %s only after the present test note was heard',
    async (setup) => {
      remember();
      const recorded = vi.fn(),
        listened: Array<(heard: boolean) => void> = [],
        user = userEvent.setup();
      render(
        <AutoSamplingPanel
          audioDeviceId=""
          disabled={false}
          retainedCount={0}
          retainedBytes={0}
          existingRoots={[]}
          createCapture={recorder()}
          onTake={recorded}
          onRunningChange={vi.fn()}
          onAuditionCheck={() => new Promise((resolve) => listened.push(resolve))}
        />,
      );
      openAdvanced();
      const reason = () => document.querySelector('[data-starts-after]')!.textContent,
        onlyFirst = () => screen.getByRole('button', { name: 'Record first note only' }),
        isClosed = (because: RegExp) => {
          expect(startAutomatic()).toBeDisabled();
          expect(startAutomatic()).toHaveAccessibleName('Start recording');
          expect(onlyFirst()).toBeDisabled();
          expect(reason()).toMatch(because);
        },
        play = async () => {
          await user.click(screen.getByRole('button', { name: 'Play a test note' }));
          await waitFor(() => expect(screen.getByRole('button', { name: 'Listen to it' })).toBeEnabled()); // prettier-ignore
        },
        listen = async (heard: boolean) => {
          await user.click(screen.getByRole('button', { name: 'Listen to it' }));
          expect(startAutomatic()).toBeDisabled();
          await act(async () => listened.pop()!(heard));
        };
      isClosed(/^Connect first\./);
      await user.click(connectRoute());
      await user.selectOptions(screen.getByLabelText('Saved setup'), setup);
      isClosed(/^Play the test note first/);
      await play();
      isClosed(/^Listen to the test note first/);
      // It could not be played, so nobody has heard it.
      await listen(false);
      isClosed(/^Listen to the test note first/);
      await listen(true);
      expect(startAutomatic()).toHaveAccessibleName('This is the right sound. Start recording');
      expect(reason()).toBe('You can start now.');
      expect(screen.queryByRole('checkbox', { name: /heard|instrument/ })).toBeNull();
      // The highest note only chooses how far the recording goes.
      const change = (label: string, value: number) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value: String(value) } });
      change('Highest note', 60);
      change('Note step', 12);
      expect(startAutomatic()).toBeEnabled();
      for (const [label, value, before] of [
        ['MIDI channel', 2, 1],
        ['Lowest note', 49, 48],
        ['Velocity', 90, 100],
        ['Hold duration', 0.1, 0],
      ] as const) {
        change(label, value);
        isClosed(/^Play the test note first/);
        // Also when it is as it was before.
        change(label, before);
        isClosed(/^Play the test note first/);
        await play();
        await listen(true);
        expect(startAutomatic()).toBeEnabled();
      }
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), '');
      isClosed(/^Choose where the notes go to first/);
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
      await play();
      await listen(true);
      expect(recorded).not.toHaveBeenCalled();
      await user.click(startAutomatic());
      await waitFor(() => expect(recorded).toHaveBeenCalledTimes(2));
      // The same route and sound need no other test.
      await waitFor(() => expect(startAutomatic()).toBeEnabled());
    },
  );

  it.each([
    ['a chosen input', 'input-a'],
    ['the default input', ''],
  ])('closes Start again when %s was unplugged', async (_, chosen) => {
    remember();
    const user = userEvent.setup(),
      input = { deviceId: 'input-a', label: 'Input A' },
      other = { deviceId: 'input-b', label: 'Input B' };
    let setDevices!: (devices: (typeof input)[]) => void;
    function Harness() {
      const [audio, setAudio] = useState(chosen),
        [devices, set] = useState([input, other]);
      setDevices = set;
      return (
        <AutoSamplingPanel
          audioDeviceId={audio}
          audioSelectionVersion={chosen ? 1 : 0}
          audioDevices={devices}
          onAudioDeviceChange={setAudio}
          disabled={false}
          retainedCount={0}
          retainedBytes={0}
          existingRoots={[]}
          createCapture={recorder()}
          onTake={vi.fn()}
          onRunningChange={vi.fn()}
          onAuditionCheck={async () => true}
        />
      );
    }
    render(<Harness />);
    await user.click(connectRoute());
    await hearTestNote(user);
    // One more changes nothing for a chosen input. The default input may be that one now.
    act(() => setDevices([input, other, { deviceId: 'input-c', label: 'Input C' }]));
    if (chosen) expect(startAutomatic()).toBeEnabled();
    else {
      expect(startAutomatic()).toBeDisabled();
      await hearTestNote(user);
    }
    act(() => setDevices([other]));
    expect(startAutomatic()).toBeDisabled();
    if (chosen) {
      expect(screen.getByRole('alert')).toHaveTextContent(/saved input is not connected/);
      expect(screen.getByLabelText('Sound comes from')).toHaveDisplayValue(
        'Saved input, not connected',
      );
    }
    act(() => setDevices([other, input]));
    // It is back, but nobody has heard it since.
    if (chosen) expect(screen.getByLabelText('Sound comes from')).toHaveValue('input-a');
    expect(startAutomatic()).toBeDisabled();
  });

  it('is not opened, or disturbed, by the late end of listening to a check that has fallen', async () => {
    remember();
    const listened: Array<(heard: boolean) => void> = [],
      user = userEvent.setup();
    render(
      <AutoSamplingPanel
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={recorder()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
        onAuditionCheck={() => new Promise((resolve) => listened.push(resolve))}
      />,
    );
    const play = async () => {
        await user.click(screen.getByRole('button', { name: 'Play a test note' }));
        await user.click(await screen.findByRole('button', { name: 'Listen to it' }));
      },
      velocity = (value: number) =>
        fireEvent.change(screen.getByLabelText('Velocity'), { target: { value: String(value) } });
    await user.click(connectRoute());
    await play();
    velocity(90);
    expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull();
    await play();
    expect(listened).toHaveLength(2);
    await act(async () => listened[0](true));
    // The second one can still be heard, so it can still be stopped.
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    expect(startAutomatic()).toBeDisabled();
    velocity(100);
    await act(async () => listened[1](true));
    expect(startAutomatic()).toBeDisabled();
    await play();
    await act(async () => listened[2](true));
    expect(startAutomatic()).toBeEnabled();
  });

  it('is not kept in memory once it has fallen, also when it was heard', async () => {
    remember();
    const user = userEvent.setup();
    let audio: AudioBuffer | undefined;
    render(
      <AutoSamplingPanel
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={recorder()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
        onAuditionCheck={async (buffer) => {
          audio = buffer;
          return true;
        }}
      />,
    );
    await user.click(connectRoute());
    await hearTestNote(user);
    expect(isHeld(audio)).toBe(true);
    fireEvent.change(screen.getByLabelText('Velocity'), { target: { value: '90' } });
    expect(isHeld(audio)).toBe(false);
  });

  it('does not restore check evidence after an unchanged-output ports change during cleanup', async () => {
    const settings = {
      startNote: 48,
      endNote: 72,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0.25,
      readinessTimeoutSeconds: 2,
    };
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: '', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    let releaseDispose!: () => void, portsChanged!: () => void;
    const bytes = vi.fn();
    midi.addListener.mockImplementation((event: string, listener: () => void) => {
      if (event === 'portschanged') portsChanged = listener;
    });
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => ({
      enableInput: vi.fn(async () => true),
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: async () => {
        const audioBuffer = new AudioContext().createBuffer(1, 4, 8_000);
        audioBuffer.copyToChannel(Float32Array.from([0.2, -0.2, 0.2, -0.2]), 0);
        cb.onTake({
          id: 'pending-check',
          audioBuffer,
          frames: 4,
          sampleRate: 8_000,
          channels: 1,
          actualPreRollFrames: 0,
          completionReason: 'manual',
        });
      },
      dispose: () =>
        new Promise((resolve) => {
          releaseDispose = resolve;
        }),
    });
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
        onCheckBytesChange={bytes}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(releaseDispose).toBeTypeOf('function'));
    act(() => portsChanged());
    releaseDispose();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
    expect(bytes).toHaveBeenLastCalledWith(0);
    expect(startAutomatic()).toBeDisabled();
  });

  it('does not publish a completed check after Stop wins delayed cleanup', async () => {
    const settings = {
      startNote: 48,
      endNote: 72,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0.25,
      readinessTimeoutSeconds: 2,
    };
    vi.mocked(localStorage.getItem).mockReturnValue(
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: '', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    let releaseDispose!: () => void;
    const createCapture = (cb: AutoCaptureCallbacks): AutoCapture => ({
      enableInput: vi.fn(async () => true),
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: async () => {
        const audioBuffer = new AudioContext().createBuffer(1, 4, 8_000);
        audioBuffer.copyToChannel(Float32Array.from([0.2, -0.2, 0.2, -0.2]), 0);
        cb.onTake({
          id: 'cancelled-check',
          audioBuffer,
          frames: 4,
          sampleRate: 8_000,
          channels: 1,
          actualPreRollFrames: 0,
          completionReason: 'manual',
        });
      },
      dispose: () =>
        new Promise((resolve) => {
          releaseDispose = resolve;
        }),
    });
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    await waitFor(() => expect(releaseDispose).toBeTypeOf('function'));
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    releaseDispose();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
    expect(startAutomatic()).toBeDisabled();
  });

  it('accounts an in-flight check reservation before creating capture', async () => {
    const createCapture = vi.fn(),
      user = userEvent.setup();
    render(
      <AutoSamplingPanel
        onAuditionCheck={async () => true}
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={0}
        retainedBytes={256 * 1024 * 1024 - 1}
        existingRoots={[]}
        createCapture={createCapture}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/room for a test note/i);
    expect(createCapture).not.toHaveBeenCalled();
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
  });

  it('keeps a warned recording when its retry is stopped, and needs no other test note for the next', async () => {
    remember({ endNote: 48 });
    let stuck = false;
    const results: Array<{ result: AutoSampleResult; replaces?: string }> = [],
      record = recorder((number) => number === 2),
      user = userEvent.setup();
    render(
      <AutoSamplingPanel
        audioDeviceId="synthetic"
        audioSelectionVersion={1}
        audioDevices={[{ deviceId: 'synthetic', label: 'Synthetic input' }]}
        disabled={false}
        retainedCount={1}
        retainedBytes={16}
        existingRoots={[]}
        createCapture={(callbacks) => ({
          ...record(callbacks),
          ...(stuck && { start: vi.fn(), stop: vi.fn(async () => {}) }),
        })}
        onTake={(result, replaces) => results.push({ result, replaces })}
        onRunningChange={vi.fn()}
        onAuditionCheck={async () => true}
      />,
    );
    await user.click(connectRoute());
    await hearTestNote(user);
    await user.click(startAutomatic());
    await waitFor(() => expect(results).toHaveLength(1));
    expect(results[0]).toMatchObject({
      replaces: undefined,
      result: { rootNote: 48, selected: false },
    });
    const again = () => screen.getByRole('button', { name: 'Record MIDI note 48 again' });
    await waitFor(() => expect(again()).toBeEnabled());
    stuck = true;
    await user.click(again());
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));
    await waitFor(() => expect(again()).toBeEnabled());
    expect(results).toHaveLength(1);
    expect(midiRoutes.current('virtual')).toBeUndefined();
    // With another channel it could be another sound.
    fireEvent.change(screen.getByLabelText('MIDI channel'), { target: { value: '2' } });
    expect(screen.queryByRole('button', { name: 'Record MIDI note 48 again' })).toBeNull();
    expect(
      screen.getByText(/^Still open: 1 note on Synthetic MIDI output, MIDI channel 1\./),
    ).toBeVisible();
  });

  it('brings all three setups back whole', async () => {
    const setups = {
        custom: ['input-a', 'virtual', { startNote: 40, velocity: 80 }],
        'nina-digitakt': ['input-b', '', { startNote: 41, tailSeconds: 3 }],
        ableton: ['', 'virtual', { startNote: 42, channel: 5, stopWhenFaded: false }],
      } as const,
      stored = {
        profile: 'ableton',
        routes: Object.fromEntries(
          Object.entries(setups).map(([name, [audioDeviceId, outputId, settings]]) => [
            name,
            { audioDeviceId, outputId, settings: { ...usual, stopWhenFaded: true, ...settings } },
          ]),
        ),
      };
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify(stored));
    const user = userEvent.setup();
    function Harness() {
      const [audio, setAudio] = useState('');
      return (
        <AutoSamplingPanel
          audioDeviceId={audio}
          audioDevices={[
            { deviceId: 'input-a', label: 'Input A' },
            { deviceId: 'input-b', label: 'Input B' },
          ]}
          onAudioDeviceChange={setAudio}
          disabled={false}
          retainedCount={0}
          retainedBytes={0}
          existingRoots={[]}
          createCapture={vi.fn()}
          onTake={vi.fn()}
          onRunningChange={vi.fn()}
        />
      );
    }
    midi.enabled = true;
    render(<Harness />);
    openAdvanced();
    const setup = () => screen.getByLabelText('Saved setup');
    expect(setup()).toHaveDisplayValue('Setup 3 (music software)');
    for (const name of ['custom', 'nina-digitakt', 'ableton', 'custom'] as const) {
      await user.selectOptions(setup(), name);
      const [input, output, { startNote }] = setups[name];
      expect(screen.getByLabelText('Sound comes from')).toHaveValue(input);
      expect(screen.getByLabelText('Notes go to (MIDI)')).toHaveValue(output);
      expect(screen.getByLabelText('Lowest note')).toHaveValue(startNote);
    }
    expect(JSON.parse(vi.mocked(localStorage.setItem).mock.calls.at(-1)![1])).toEqual({
      ...stored,
      profile: 'custom',
    });
  });

  it('counts on the closed line what is not standard', async () => {
    remember({ holdSeconds: 1, tailSeconds: 6, settleSeconds: 0.25 });
    const user = userEvent.setup();
    render(
      <AutoSamplingPanel
        audioDeviceId=""
        disabled={false}
        retainedCount={0}
        retainedBytes={0}
        existingRoots={[]}
        createCapture={vi.fn()}
        onTake={vi.fn()}
        onRunningChange={vi.fn()}
      />,
    );
    const line = () => document.querySelector('details[data-advanced] summary small')!.textContent,
      details = document.querySelector<HTMLDetailsElement>('details[data-advanced]')!;
    expect(details.open).toBe(false);
    expect(line()).toBe('standard settings');
    fireEvent.change(screen.getByLabelText('Velocity'), { target: { value: '90' } });
    await user.click(screen.getByLabelText('Stop when the sound fades'));
    expect(line()).toBe('2 changed');
    // The range is in view, so it is not counted.
    fireEvent.change(screen.getByLabelText('Highest note'), { target: { value: '60' } });
    expect(line()).toBe('2 changed');
  });
});
