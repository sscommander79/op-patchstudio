import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { AutoSamplingPanel } from '../../components/common/AutoSamplingPanel';
import type {
  AutoCapture,
  AutoCaptureCallbacks,
  AutoSampleResult,
  AutoSampleSettings,
} from '../../audio/recording/autoSampler';
import type { QuietResult } from '../../audio/recording/listening';
import type { CompletionReason } from '../../audio/recording/captureCore';
import { midiRoutes } from '../../midi/routeLease';

const midi = vi.hoisted(() => ({
  enabled: true,
  outputs: [{ id: 'virtual', name: 'Synthetic MIDI output', state: 'connected', send: vi.fn() }],
  enable: vi.fn(),
  portsChanged: undefined as (() => void) | undefined,
  addListener: vi.fn((_event: string, listener: () => void) => {
    midi.portsChanged = listener;
  }),
  removeListener: vi.fn(),
  getOutputById: vi.fn((id: string) => midi.outputs.find((output) => output.id === id)),
}));
vi.mock('webmidi', () => ({ WebMidi: midi }));

const storageKey = 'op-patchstudio:auto-sampling:v1';
const base: AutoSampleSettings = {
  startNote: 48,
  endNote: 48,
  step: 6,
  velocity: 100,
  channel: 1,
  holdSeconds: 0,
  tailSeconds: 6,
  settleSeconds: 0,
  readinessTimeoutSeconds: 2,
};
function save(settings: Partial<AutoSampleSettings>) {
  const route = { audioDeviceId: '', outputId: 'virtual', settings: { ...base, ...settings } };
  vi.mocked(localStorage.getItem).mockReturnValue(
    JSON.stringify({
      profile: 'custom',
      routes: { custom: route, 'nina-digitakt': route, ableton: route },
    }),
  );
}
interface Script {
  rate?: number;
  quiet?: () => Promise<QuietResult>;
  /** Level of the last half second; the rest of the one second take is a clean tone. */
  end?: number;
  reason?: CompletionReason;
  clipped?: boolean;
}
/** A capture that listens, as the real one does, and gives its take when asked to finish. */
function listeningCapture(script: Script = {}) {
  const awaitQuiet = vi.fn(script.quiet ?? (async () => ({ settled: true, noise: 0 }))),
    finishWhenFaded = vi.fn(),
    requests: unknown[] = [];
  let sequence = 0;
  const createCapture = (cb: AutoCaptureCallbacks, request: unknown): AutoCapture => {
    requests.push(request);
    return {
      enableInput: async (_id, admit) => admit?.(script.rate ?? 48_000) ?? true,
      start: () => cb.onStatus({ state: 'recording', elapsedFrames: 1 }),
      awaitQuiet,
      finishWhenFaded: (value) => {
        finishWhenFaded(value);
        const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
        audioBuffer.copyToChannel(
          Float32Array.from({ length: 8_000 }, (_, frame) =>
            script.clipped ? 1 : (frame < 4_000 ? 0.3 : (script.end ?? 0)) * Math.sin(frame * 0.7),
          ),
          0,
        );
        cb.onTake({
          id: `take-${++sequence}`,
          audioBuffer,
          frames: 8_000,
          sampleRate: 8_000,
          channels: 1,
          actualPreRollFrames: 0,
          completionReason: script.reason ?? 'fade',
        });
      },
      stop: async () => {},
      dispose: async () => {},
    };
  };
  return { createCapture, awaitQuiet, finishWhenFaded, requests };
}
function show(props: Partial<ComponentProps<typeof AutoSamplingPanel>>) {
  const onTake = vi.fn<(result: AutoSampleResult, replace: boolean) => void>();
  const all: ComponentProps<typeof AutoSamplingPanel> = {
    audioDeviceId: '',
    disabled: false,
    retainedCount: 0,
    retainedBytes: 0,
    existingRoots: [],
    createCapture: vi.fn(),
    onTake,
    onRunningChange: vi.fn(),
    ...props,
  };
  return { ...render(<AutoSamplingPanel {...all} />), onTake };
}
const start = () => screen.getByRole('button', { name: 'Start automatic recording' });
const sent = () => midi.outputs[0].send.mock.calls.map((call) => call[0]);
const saved = () => {
  const [, value] = vi
    .mocked(localStorage.setItem)
    .mock.calls.filter(([key]) => key === storageKey)
    .at(-1)!;
  return JSON.parse(value).routes.custom.settings as AutoSampleSettings;
};
function fadeOption() {
  const input = screen.getByLabelText('Stop when the sound fades');
  act(() => {
    input.closest('details')!.open = true;
  });
  return input;
}

describe('Stop when the sound fades', () => {
  beforeEach(() => {
    midi.outputs[0].send.mockReset();
    midi.outputs[0].state = 'connected';
    vi.mocked(localStorage.getItem).mockReset();
    vi.mocked(localStorage.setItem).mockClear();
  });
  afterEach(async () => {
    cleanup();
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
  });

  it('is on by default and for preferences saved before it existed, which keep their tail', () => {
    show({});
    expect(fadeOption()).toBeChecked();
    expect(screen.getByLabelText('Release tail')).toHaveValue(6);
    cleanup();
    save({ tailSeconds: 1.2 });
    show({});
    expect(fadeOption()).toBeChecked();
    expect(screen.getByLabelText('Release tail')).toHaveValue(1.2);
  });

  it('remembers that it was turned off, and gives fixed timing', async () => {
    const user = userEvent.setup();
    show({});
    await user.click(fadeOption());
    expect(saved().stopWhenFaded).toBe(false);
    cleanup();
    save({ stopWhenFaded: false, tailSeconds: 0 });
    const capture = listeningCapture();
    show({ createCapture: capture.createCapture });
    expect(fadeOption()).not.toBeChecked();
    await user.click(start());
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(capture.awaitQuiet).not.toHaveBeenCalled();
    expect(capture.finishWhenFaded).not.toHaveBeenCalled();
  });

  it('asks for a new sound check when it changes', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture();
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByText(/Sound check passed/)).toBeInTheDocument();
    await waitFor(() => expect(fadeOption()).toBeEnabled());
    await user.click(fadeOption());
    expect(screen.queryByText(/Sound check passed/)).not.toBeInTheDocument();
  });

  it('hands the planned length and both ways of listening to the recorder', async () => {
    save({ tailSeconds: 3, holdSeconds: 0.1 });
    const user = userEvent.setup(),
      capture = listeningCapture(),
      { onTake } = show({ createCapture: capture.createCapture });
    await user.click(start());
    await waitFor(() => expect(onTake).toHaveBeenCalledOnce());
    expect(capture.requests).toEqual([{ maxSeconds: 5.1 }]);
    expect(capture.awaitQuiet).toHaveBeenCalledOnce();
    expect(capture.finishWhenFaded).toHaveBeenCalledWith(
      expect.objectContaining({ maxSeconds: 3 }),
    );
    expect(onTake.mock.calls[0][0].diagnostics).toEqual([]);
  });

  it('keeps an advisory take selected and out of the retry queue', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({ end: 0.1, reason: 'tail' }),
      { onTake } = show({ createCapture });
    await user.click(start());
    await waitFor(() => expect(onTake).toHaveBeenCalledOnce());
    expect(onTake.mock.calls[0][0]).toMatchObject({
      selected: true,
      diagnostics: [{ kind: 'tail-cut', severity: 'advisory' }],
    });
    await waitFor(() => expect(start()).toBeEnabled());
    expect(screen.queryByRole('button', { name: /^Retry/ })).not.toBeInTheDocument();
  });

  it('queues a take with both kinds of diagnostic for retry, and accepts an advisory retry', async () => {
    save({});
    const user = userEvent.setup(),
      bad = listeningCapture({ clipped: true, reason: 'tail' }),
      good = listeningCapture({ end: 0.1, reason: 'tail' });
    let run = 0;
    const { onTake } = show({
      createCapture: (...args) => (++run === 1 ? bad : good).createCapture(...args),
    });
    await user.click(start());
    const retry = await screen.findByRole('button', { name: 'Retry MIDI note 48' });
    expect(onTake.mock.calls[0][0].diagnostics.map((item) => item.kind)).toEqual([
      'clipped',
      'tail-cut',
    ]);
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(onTake).toHaveBeenCalledTimes(2));
    expect(onTake.mock.calls[1]).toMatchObject([{ selected: true }, true]);
    await waitFor(() => expect(retry).not.toBeInTheDocument());
  });

  it('passes a sound check that carries an advisory, and shows it', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({ end: 0.1, reason: 'tail' });
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByText(/Sound check passed/)).toHaveTextContent(/Raise Release tail/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that it is waiting once the wait is noticeable', async () => {
    save({});
    const user = userEvent.setup();
    let settle!: (value: QuietResult) => void;
    const { createCapture } = listeningCapture({
        quiet: () => new Promise((resolve) => (settle = resolve)),
      }),
      { onTake } = show({ createCapture });
    await user.click(start());
    expect(
      await screen.findByText(
        'Waiting for the input to become quiet before MIDI note 48...',
        undefined,
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();
    expect(sent()).toEqual([]);
    settle({ settled: true, noise: 0 });
    await waitFor(() => expect(onTake).toHaveBeenCalledOnce());
  });

  describe('ending the wait for quiet early', () => {
    it.each([
      [
        'Stop',
        async () => {
          await userEvent
            .setup()
            .click(screen.getByRole('button', { name: 'Stop automatic recording' }));
        },
      ],
      [
        'a hidden page',
        async () => {
          Object.defineProperty(document, 'hidden', { value: true, configurable: true });
          act(() => void document.dispatchEvent(new Event('visibilitychange')));
          Reflect.deleteProperty(document, 'hidden');
        },
      ],
      [
        'a disconnected output',
        async () => {
          midi.outputs[0].state = 'disconnected';
          act(() => midi.portsChanged!());
        },
      ],
    ])('%s plays nothing and releases the route', async (_name, interrupt) => {
      save({ endNote: 60 });
      let settle!: (value: QuietResult) => void;
      const capture = listeningCapture({
          quiet: () => new Promise((resolve) => (settle = resolve)),
        }),
        { onTake } = show({ createCapture: capture.createCapture });
      await userEvent.setup().click(start());
      await waitFor(() => expect(capture.awaitQuiet).toHaveBeenCalledOnce());
      expect(midiRoutes.current('virtual')).toBe('autosampling');
      await interrupt();
      await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
      await act(async () => settle({ settled: true, noise: 0 }));
      expect(sent()).toEqual([]);
      expect(onTake).not.toHaveBeenCalled();
      expect(capture.awaitQuiet).toHaveBeenCalledOnce();
    });
  });

  describe('capacity', () => {
    it('refuses at the real input rate before any note, and names the setting', async () => {
      save({ endNote: 71, step: 1 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 96_000 }),
        { onTake } = show({ createCapture: capture.createCapture });
      await user.click(start());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /24 notes at the 96 kHz input rate\. Lower Release tail from 6 to [\d.]+ seconds/,
      );
      await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
      expect(capture.awaitQuiet).not.toHaveBeenCalled();
      expect(sent()).toEqual([]);
      expect(onTake).not.toHaveBeenCalled();
    });

    it('starts the same range at 48 kHz', async () => {
      save({ endNote: 71, step: 1 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 48_000 }),
        { onTake } = show({ createCapture: capture.createCapture });
      await user.click(start());
      await waitFor(() => expect(onTake).toHaveBeenCalledTimes(24));
    });

    it('does not open the input when the project has no room at any rate', async () => {
      save({});
      const createCapture = vi.fn(),
        user = userEvent.setup();
      show({
        createCapture,
        projectAudio: { decodedBytes: Infinity, archiveBytes: Infinity, samples: 1 },
      });
      await user.click(start());
      expect(screen.getByRole('alert')).toHaveTextContent(/remove audio from the project/i);
      expect(createCapture).not.toHaveBeenCalled();
    });

    it('refuses an instrument that has no zone left for a new take', async () => {
      save({});
      const createCapture = vi.fn(),
        user = userEvent.setup();
      show({ createCapture, freeZones: 0 });
      await user.click(start());
      expect(screen.getByRole('alert')).toHaveTextContent(/no free zone/);
      expect(createCapture).not.toHaveBeenCalled();
    });
  });
});
