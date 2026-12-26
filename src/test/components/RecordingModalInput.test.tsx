import { StrictMode, useState } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecorderReservation, recordingLeases } from '../../audio/recording/recordingLease';
import { RecordingModal, type RecordingStart } from '../../components/common/RecordingModal';
import { AppContextProvider } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';
import { connectInput, connectRoute } from '../connect';

// The recorder with its real session. Only what the browser does is made up.
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/test.js' }));

const midi = vi.hoisted(() => {
  const output = {
    id: 'synth',
    name: 'Synth',
    state: 'connected',
    send: vi.fn(),
  };
  const midi = {
    enabled: false,
    outputs: [output],
    enable: vi.fn(async () => void (midi.enabled = true)),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    getOutputById: (id: string) => midi.outputs.find((output) => output.id === id),
  };
  return midi;
});
vi.mock('webmidi', () => ({ WebMidi: midi }));

/** Counts how often the recorder is drawn: each time, it draws this once. */
const drawn = vi.hoisted(() => ({ recorder: 0 }));
vi.mock('../../components/common/AdvancedSection', async (importOriginal) => {
  const { AdvancedSection } =
    await importOriginal<typeof import('../../components/common/AdvancedSection')>();
  return {
    AdvancedSection: (props: Parameters<typeof AdvancedSection>[0]) => {
      drawn.recorder += 1;
      return AdvancedSection(props);
    },
  };
});

const tracks: Array<EventTarget & { readyState: string }> = [];
/** What the recorder asked of its processor. */
const posted: string[] = [];
/** Says something to the recorder as its processor does. */
let say: ((data: unknown) => void) | undefined;
/** What an input waits for before it is open, and when it is closed. */
let holdOpen: Promise<void> | undefined, holdClose: Promise<void> | undefined;
function gate() {
  let open!: () => void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}
const live = () => tracks.filter(({ readyState }) => readyState === 'live'),
  button = (name: string) => screen.getByRole('button', { name }),
  alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent),
  state = () => document.querySelector<HTMLElement>('[data-capture-state]')?.dataset.captureState,
  isOn = () => waitFor(() => expect(state()).toBe('monitoring')),
  /** Lets everything happen that waits for nothing. */
  settle = () => act(() => new Promise<void>((resolve) => void setTimeout(resolve, 30)));

beforeEach(() => {
  tracks.length = posted.length = 0;
  midi.enabled = false;
  midi.enable.mockReset().mockImplementation(async () => void (midi.enabled = true));
  holdOpen = holdClose = undefined;
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(async () => {
      const track = Object.assign(new EventTarget(), {
        readyState: 'live',
        getSettings: () => ({ sampleRate: 48_000, channelCount: 1 }),
        stop: () => {
          track.readyState = 'ended';
        },
      });
      tracks.push(track);
      return { getAudioTracks: () => [track], getTracks: () => [track] };
    }),
    enumerateDevices: vi.fn(async () => []),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal(
    'AudioWorkletNode',
    class extends EventTarget {
      port = {
        onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
        postMessage: ({ type }: { type: string }) => {
          posted.push(type);
          if (type === 'stop')
            queueMicrotask(() => this.port.onmessage?.({ data: { type: 'stopped' } }));
        },
        close: () => undefined,
      };
      connect() {
        say = (data) => this.port.onmessage?.({ data });
      }
      disconnect() {}
    },
  );
  vi.spyOn(audioContextManager, 'createContext').mockImplementation(
    () =>
      Object.assign(new EventTarget(), {
        sampleRate: 48_000,
        state: 'running',
        destination: {},
        audioWorklet: { addModule: async () => undefined },
        createMediaStreamSource: () => ({ connect: () => undefined, disconnect: () => undefined }),
        suspend: async () => undefined,
        resume: () => holdOpen ?? Promise.resolve(),
        close: () => holdClose ?? Promise.resolve(),
      }) as unknown as AudioContext,
  );
});
afterEach(async () => {
  cleanup();
  await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function Recorder({ start }: { start: RecordingStart }) {
  const [isOpen, setOpen] = useState(true);
  return (
    <RecordingModal
      isOpen={isOpen}
      onClose={() => setOpen(false)}
      instrument="multisample"
      target={{ kind: 'multisample' }}
      start={start}
    />
  );
}
function open(start: RecordingStart = 'one') {
  render(
    <StrictMode>
      <AppContextProvider>
        <Recorder start={start} />
      </AppContextProvider>
    </StrictMode>,
  );
  document.querySelector<HTMLDetailsElement>('details[data-advanced]')!.open = true;
  return userEvent.setup();
}

describe('an input that is asked for again while the one before it still closes', () => {
  it.each(['Connect', 'Start recording'])(
    'is opened once, for the last request: %s',
    async (last) => {
      const user = open();
      await user.click(connectInput());
      await isOn();
      const closing = gate();
      holdClose = closing.closed;
      // This lets go of the input that is open, and waits until it is closed.
      await user.click(button('Disconnect'));
      await user.click(last === 'Connect' ? connectInput() : button(last));
      await settle();
      closing.open();
      holdClose = undefined;
      await settle();
      expect(live()).toHaveLength(1);
      expect(state()).toBe(last === 'Start recording' ? 'recording' : 'monitoring');
      expect(alerts()).toEqual([]);
      await user.click(button(last === 'Connect' ? 'Disconnect' : 'Stop recording'));
      await waitFor(() => expect(live()).toEqual([]));
      // Nothing is left of the requests that were replaced, so another recorder can begin.
      await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
      new RecorderReservation('tracks').use()();
    },
  );
});

describe('an input that fails while the one before it still closes', () => {
  it('stays failed, with its reason, when that is closed', async () => {
    const user = open();
    await user.click(connectInput());
    await isOn();
    const closing = gate();
    holdClose = closing.closed;
    await user.click(button('Disconnect'));
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(
      new DOMException('No', 'NotFoundError'),
    );
    await user.click(connectInput());
    await waitFor(() => expect(state()).toBe('error'));
    expect(alerts()).toEqual([expect.stringMatching(/No audio input was found/)]);
    closing.open();
    await settle();
    expect(state()).toBe('error');
    expect(alerts()).toEqual([expect.stringMatching(/No audio input was found/)]);
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });
});

describe('stopping while the input opens', () => {
  it.each(['Start recording', 'Wait for sound'])(
    'ends “%s” as well, without an error',
    async (name) => {
      const user = open();
      if (name === 'Wait for sound')
        await user.selectOptions(screen.getByLabelText('Recording starts'), 'sound');
      holdOpen = gate().closed;
      await user.click(button(name));
      await waitFor(() => expect(live()).toHaveLength(1));
      await user.click(button('Stop recording'));
      await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
      await settle();
      expect(alerts()).toEqual([]);
      expect(live()).toEqual([]);
      expect(posted).not.toContain(name === 'Wait for sound' ? 'arm' : 'start');
      // It can be started again.
      holdOpen = undefined;
      await user.click(button(name));
      await waitFor(() => expect(state()).toBe(name === 'Wait for sound' ? 'armed' : 'recording'));
      await user.click(button('Stop recording'));
    },
  );

  it('ends it also when only the list of inputs is still missing', async () => {
    const user = open(),
      list = gate();
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockImplementation(async () => {
      await list.closed;
      return [];
    });
    await user.click(button('Start recording'));
    await isOn();
    await user.click(button('Stop recording'));
    list.open();
    await settle();
    expect(alerts()).toEqual([]);
    expect(posted).not.toContain('start');
    expect(live()).toEqual([]);
  });
});

describe('the level of the input', () => {
  it('is drawn without drawing the recorder again', async () => {
    const user = open();
    await user.click(button('Start recording'));
    await waitFor(() => expect(state()).toBe('recording'));
    const meter = screen.getByRole('meter', { name: 'Input level' }),
      hear = (state: string, block: number, level: number) =>
        act(async () =>
          say!({ type: 'meter', state, recordedFrames: block * 128, peaks: [level, level / 2] }),
        );
    await hear('recording', 1, 0);
    drawn.recorder = 0;
    posted.length = 0;
    for (let block = 2; block <= 375; block += 1) await hear('recording', block, block / 500);
    expect(posted.filter((type) => type === 'ack-meter')).toHaveLength(374);
    expect(drawn.recorder).toBe(0);
    expect(meter).toHaveAttribute('value', '0.75');
    expect(meter.parentElement).toHaveTextContent('Level 75%');
    expect(screen.getByText(/s of up to/)).toHaveTextContent('1.00 s of up to 20 s');
    await hear('recording', 376, 1);
    expect(meter.parentElement).toHaveTextContent('Level 100%, too loud: turn the source down');
    // What else it tells is still drawn.
    await hear('waiting-for-quiet', 377, 0.1);
    expect(state()).toBe('waiting-for-quiet');
    expect(drawn.recorder).toBeGreaterThan(0);
    await user.click(button('Stop recording'));
  });
});

describe('the input for one sound', () => {
  it('stays on for the level, and Disconnect turns it off', async () => {
    const user = open();
    await user.click(connectInput());
    await isOn();
    expect(live()).toHaveLength(1);
    await user.click(button('Disconnect'));
    await waitFor(() => expect(live()).toEqual([]));
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
    expect(connectInput()).toHaveTextContent('Connect');
    expect(alerts()).toEqual([]);
  });

  it.each(['Stop recording', 'Close'])('is off after %s', async (way) => {
    const user = open();
    await user.click(button('Start recording'));
    await waitFor(() => expect(state()).toBe('recording'));
    await user.click(button(way));
    if (way === 'Close') await user.click(button('Stop and discard'));
    await waitFor(() => expect(live()).toEqual([]));
  });

  it('is not left open by an answer that comes after Disconnect', async () => {
    const user = open(),
      answer = gate(),
      ask = vi.mocked(navigator.mediaDevices.getUserMedia).getMockImplementation()!;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(async (wanted) => {
      await answer.closed;
      return ask(wanted);
    });
    await user.click(connectInput());
    await waitFor(() => expect(state()).toBe('requesting-permission'));
    await user.click(button('Disconnect'));
    answer.open();
    await waitFor(() => expect(tracks).toHaveLength(1));
    await waitFor(() => expect(live()).toEqual([]));
    expect(alerts()).toEqual([]);
  });
});

describe('Connect for notes that the app plays', () => {
  const asked = () => vi.mocked(navigator.mediaDevices.getUserMedia).mock.calls.length,
    refuse = (name: string) =>
      vi
        .mocked(navigator.mediaDevices.getUserMedia)
        .mockRejectedValueOnce(new DOMException('No', name)),
    tryAgain = (part: string) => screen.queryByRole('button', { name: `Try again: ${part}` });

  it('asks for the sound, closes the input at once, and then asks for MIDI', async () => {
    const user = open('instrument'),
      question = gate();
    midi.enable.mockImplementation(async () => {
      // Only one of them at a time, and nothing listens while the other question is open.
      expect(live()).toEqual([]);
      expect(tracks).toHaveLength(1);
      await question.closed;
      midi.enabled = true;
    });
    await user.click(connectRoute());
    await waitFor(() => expect(midi.enable).toHaveBeenCalledOnce());
    expect(screen.getByText('Sound: connected')).toBeVisible();
    expect(screen.getByText('MIDI: waiting for your answer in the browser')).toBeVisible();
    question.open();
    expect(await screen.findByText('MIDI: connected')).toBeVisible();
    expect(alerts()).toEqual([]);
    await waitFor(() => expect(screen.getByLabelText('Notes go to (MIDI)')).toHaveFocus());
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });

  it('keeps the sound when MIDI is refused, and asks again for MIDI only', async () => {
    const user = open('instrument');
    midi.enable.mockRejectedValueOnce(new Error('Permission refused.'));
    await user.click(connectRoute());
    expect(await screen.findByText(/^MIDI: Permission refused\./)).toBeVisible();
    expect(screen.getByText('Sound: connected')).toBeVisible();
    expect(tryAgain('Sound')).toBeNull();
    expect(tryAgain('MIDI')).toHaveFocus();
    expect(live()).toEqual([]);
    await user.click(tryAgain('MIDI')!);
    expect(await screen.findByText('MIDI: connected')).toBeVisible();
    expect(asked()).toBe(1);
  });

  it('keeps MIDI when the sound is refused, and asks again for the sound only', async () => {
    const user = open('instrument');
    refuse('NotAllowedError');
    await user.click(connectRoute());
    expect(await screen.findByText('MIDI: connected')).toBeVisible();
    expect(alerts()).toEqual([expect.stringMatching(/^Sound: .*NotAllowedError/)]);
    expect(tryAgain('Sound')).toHaveFocus();
    await user.click(tryAgain('Sound')!);
    expect(await screen.findByText('Sound: connected')).toBeVisible();
    expect(alerts()).toEqual([]);
    expect(midi.enable).toHaveBeenCalledOnce();
    await waitFor(() => expect(live()).toEqual([]));
  });

  it('asks only for MIDI when the browser tells the names of the inputs already', async () => {
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([
      { kind: 'audioinput', deviceId: 'line', label: 'Line in' } as MediaDeviceInfo,
    ]);
    const user = open('instrument');
    expect(await screen.findByText('Sound: connected')).toBeVisible();
    await user.click(connectRoute());
    expect(await screen.findByText('MIDI: connected')).toBeVisible();
    expect(asked()).toBe(0);
  });

  it.each([
    ['is refused', () => Promise.reject(new Error('No list.'))],
    ['never comes', () => new Promise<MediaDeviceInfo[]>(() => {})],
  ])('goes on with MIDI, with the input closed, when the list of inputs %s', async (_, list) => {
    const user = open('instrument');
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockImplementation(list);
    await user.click(connectRoute());
    expect(await screen.findByText('MIDI: connected', {}, { timeout: 15_000 })).toBeVisible();
    expect(tracks).toHaveLength(1);
    expect(live()).toEqual([]);
    expect(alerts()).toEqual([
      expect.stringMatching(/^Sound: The browser did not tell which inputs there are\./),
    ]);
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
    // It can be asked for again.
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([]);
    await user.click(tryAgain('Sound')!);
    expect(await screen.findByText('Sound: connected')).toBeVisible();
    expect(alerts()).toEqual([]);
  });

  it('opens one sound also when the browser does not tell which inputs there are', async () => {
    const user = open();
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockRejectedValue(new Error('No list.'));
    await user.click(button('Start recording'));
    await waitFor(() => expect(state()).toBe('recording'));
    expect(alerts()).toEqual([]);
    await user.click(button('Stop recording'));
    await waitFor(() => expect(live()).toEqual([]));
  });

  it('does not come back for MIDI in a browser that has none, and says why nothing starts', async () => {
    const { requestMIDIAccess } = navigator;
    Object.assign(navigator, { requestMIDIAccess: undefined });
    try {
      const user = open('instrument'),
        reason = () => document.querySelector('[data-starts-after]')!.textContent;
      expect(reason()).toMatch(/^This browser cannot send MIDI/);
      await user.click(connectRoute());
      expect(await screen.findByText('Sound: connected')).toBeVisible();
      expect(screen.getByText('MIDI: not possible in this browser')).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
      expect(reason()).toMatch(/^This browser cannot send MIDI/);
      expect(midi.enable).not.toHaveBeenCalled();
    } finally {
      Object.assign(navigator, { requestMIDIAccess });
    }
  });

  it('leaves nothing open when the window is closed during the question about the sound', async () => {
    const user = open('instrument'),
      answer = gate(),
      ask = vi.mocked(navigator.mediaDevices.getUserMedia).getMockImplementation()!;
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementation(async (wanted) => {
      await answer.closed;
      return ask(wanted);
    });
    await user.click(connectRoute());
    await waitFor(() => expect(asked()).toBe(1));
    await user.click(button('Close'));
    if (screen.queryByRole('alertdialog')) await user.click(button('Stop and discard'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    answer.open();
    await waitFor(() => expect(tracks).toHaveLength(1));
    await waitFor(() => expect(live()).toEqual([]));
    await settle();
    expect(midi.enable).not.toHaveBeenCalled();
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });
});

describe('a saved setup', () => {
  const KEY = 'op-patchstudio:auto-sampling:v1',
    settings = { startNote: 48, endNote: 48, step: 1, velocity: 100, channel: 1, holdSeconds: 0, tailSeconds: 0, settleSeconds: 0 }, // prettier-ignore
    input = (deviceId: string) =>
      ({ kind: 'audioinput', deviceId, label: `Input ${deviceId}` }) as MediaDeviceInfo;
  let stored: string;
  const saved = () => JSON.parse(stored) as { routes: Record<string, unknown> };
  beforeEach(() => {
    vi.mocked(localStorage.getItem).mockImplementation((key) => (key === KEY ? stored : null));
    vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
      if (key === KEY) stored = value;
    });
  });

  it('records with its input as soon as that is back while the recorder is open', async () => {
    stored = JSON.stringify({
      profile: 'custom',
      routes: { custom: { audioDeviceId: 'interface', outputId: 'synth', settings } },
    });
    midi.enabled = true;
    const list = vi.mocked(navigator.mediaDevices.enumerateDevices);
    list.mockResolvedValue([input('built-in')]);
    const user = open('instrument');
    expect(
      await screen.findByText(/saved input is not connected\. Connect it again/),
    ).toBeVisible();
    await user.click(button('Play a test note'));
    expect(alerts().join()).toMatch(/Choose where the sound comes from/);
    list.mockResolvedValue([input('built-in'), input('interface')]);
    const [, changed] = vi
      .mocked(navigator.mediaDevices.addEventListener)
      .mock.calls.filter(([type]) => type === 'devicechange')
      .at(-1)!;
    act(() => (changed as () => void)());
    await waitFor(() => expect(screen.getByLabelText('Sound comes from')).toHaveValue('interface'));
    expect(screen.queryByText(/saved input is not connected\. Connect it again/)).toBeNull();
    await user.click(button('Play a test note'));
    await waitFor(() =>
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
        audio: expect.objectContaining({ deviceId: { exact: 'interface' } }),
      }),
    );
    expect(alerts()).toEqual([]);
    await user.click(button('Stop'));
  });

  it('is looked for again as long as the browser names no input, or gives way to the default', async () => {
    stored = JSON.stringify({
      profile: 'custom',
      routes: { custom: { audioDeviceId: 'interface', outputId: 'synth', settings } },
    });
    midi.enabled = true;
    const user = open('instrument'),
      source = () => screen.getByLabelText('Sound comes from'),
      reason = () => document.querySelector('[data-starts-after]')!.textContent,
      connect = async (times: number) => {
        await user.click(connectRoute());
        await waitFor(() => expect(tracks).toHaveLength(times));
        await waitFor(() => expect(live()).toEqual([]));
        await settle();
      };
    await connect(1);
    expect(connectRoute()).toBeEnabled();
    expect(reason()).toBe('Connect first.');
    expect(source()).toHaveDisplayValue('Saved input, not found yet');
    expect(alerts()).toEqual([expect.stringMatching(/^The browser names no inputs, /)]);
    const list = vi.mocked(navigator.mediaDevices.enumerateDevices);
    list.mockResolvedValue([input('interface')]);
    await connect(2);
    expect(source()).toHaveValue('interface');
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(alerts()).toEqual([]);
  });

  it('gives way to the default input when that is chosen while the browser names none', async () => {
    stored = JSON.stringify({
      profile: 'custom',
      routes: { custom: { audioDeviceId: 'interface', outputId: 'synth', settings } },
    });
    midi.enabled = true;
    const user = open('instrument');
    await user.click(connectRoute());
    await screen.findByText(/^The browser names no inputs, /);
    await user.selectOptions(screen.getByLabelText('Sound comes from'), '');
    expect(screen.getByText('Sound: connected')).toBeVisible();
    expect(saved().routes.custom).toMatchObject({ audioDeviceId: '' });
    expect(document.querySelector('[data-starts-after]')).toHaveTextContent(/^Play the test note/);
  });

  it('gives way to an input that was chosen before the app plays the notes', async () => {
    stored = JSON.stringify({
      profile: 'custom',
      routes: { custom: { audioDeviceId: 'interface', outputId: 'synth', settings } },
    });
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([
      input('built-in'),
      input('interface'),
    ]);
    const user = open('one');
    await screen.findByRole('option', { name: 'Input built-in' });
    await user.selectOptions(screen.getByLabelText('Sound comes from'), 'built-in');
    await user.click(button('Let the app play the notes'));
    expect(screen.getByLabelText('Sound comes from')).toHaveValue('built-in');
    expect(saved().routes.custom).toMatchObject({ audioDeviceId: 'built-in' });
  });

  it('keeps the output of an interface that is unplugged when another setup is chosen', async () => {
    const routes = {
      custom: { audioDeviceId: 'interface', outputId: 'interface', settings },
      'nina-digitakt': { audioDeviceId: 'built-in', outputId: 'synth', settings },
      ableton: { audioDeviceId: '', outputId: '', settings },
    };
    stored = JSON.stringify({ profile: 'custom', routes });
    midi.enabled = true;
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([input('built-in')]);
    const user = open('instrument'),
      choose = (value: string) => user.selectOptions(screen.getByLabelText('Saved setup'), value);
    await screen.findByText(/saved MIDI output is not connected/);
    await choose('nina-digitakt');
    await waitFor(() => expect(screen.getByLabelText('Sound comes from')).toHaveValue('built-in'));
    await choose('ableton');
    await choose('custom');
    expect(
      await screen.findByText(/saved input is not connected\. Connect it again/),
    ).toBeVisible();
    expect(saved().routes).toMatchObject(routes);
  });
});
