import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import { AutoSamplingPanel, type OpenNotes } from '../../components/common/AutoSamplingPanel';
import type {
  AutoCapture,
  AutoCaptureCallbacks,
  AutoSampleResult,
  AutoSampleSettings,
} from '../../audio/recording/autoSampler';
import type { QuietResult } from '../../audio/recording/listening';
import type { CompletionReason } from '../../audio/recording/captureCore';
import { midiRoutes } from '../../midi/routeLease';
import { hearTestNote, startAutomatic as start } from '../connect';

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
  silent?: boolean;
  /** Level of the tone, 0.3 when left out. */
  level?: number;
  /** A sound of this level in the frames before the note, which then are 2,000. */
  beforeNote?: number;
  /** With fixed timing nothing asks it to finish. */
  fixed?: boolean;
  /** The capture with this number loses its input as soon as it starts. */
  fail?: number;
}
/** A capture that listens, as the real one does, and gives its take when asked to finish. */
function listeningCapture(script: Script = {}) {
  const awaitQuiet = vi.fn(script.quiet ?? (async () => ({ settled: true, noise: 0 }))),
    finishWhenFaded = vi.fn(),
    requests: unknown[] = [];
  let sequence = 0;
  const createCapture = (cb: AutoCaptureCallbacks, request: unknown): AutoCapture => {
    requests.push(request);
    const capture: AutoCapture = {
      enableInput: async (_id, admit) => admit?.(script.rate ?? 48_000) ?? true,
      start: () => {
        if (requests.length === script.fail) cb.onError('Input lost.');
        else cb.onStatus({ state: 'recording', elapsedFrames: 1 });
      },
      awaitQuiet,
      finishWhenFaded: (value) => {
        finishWhenFaded(value);
        const audioBuffer = new AudioContext().createBuffer(1, 8_000, 8_000);
        audioBuffer.copyToChannel(
          Float32Array.from({ length: 8_000 }, (_, frame) =>
            script.silent
              ? 0.0005
              : script.clipped
                ? 1
                : (script.beforeNote !== undefined && frame < 2_000
                    ? script.beforeNote
                    : frame < 4_000
                      ? (script.level ?? 0.3)
                      : (script.end ?? 0)) * Math.sin(frame * 0.7),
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
          ...(script.beforeNote === undefined ? {} : { framesBeforeNote: 2_000 }),
        });
      },
      stop: async () => {
        if (script.fixed) capture.finishWhenFaded!({} as never);
      },
      dispose: async () => {},
    };
    return capture;
  };
  return { createCapture, awaitQuiet, finishWhenFaded, requests };
}
function show(props: Partial<ComponentProps<typeof AutoSamplingPanel>>) {
  const onTake = vi.fn<(result: AutoSampleResult, replaces?: string) => void>();
  const all: ComponentProps<typeof AutoSamplingPanel> = {
    audioDeviceId: '',
    disabled: false,
    retainedCount: 0,
    retainedBytes: 0,
    existingRoots: [],
    onTake,
    onRunningChange: vi.fn(),
    onAuditionCheck: async () => true,
    ...props,
    createCapture: orTest(props.createCapture ?? vi.fn()),
  };
  return { ...render(<AutoSamplingPanel {...all} />), onTake };
}
/** A test note that was heard, with a capture of its own that counts for nothing else. */
async function hear(user: ReturnType<typeof userEvent.setup>, fixed = false) {
  testing = listeningCapture({ fixed });
  await hearTestNote(user);
  testing = undefined;
  midi.outputs[0].send.mockClear();
}
let testing: ReturnType<typeof listeningCapture> | undefined;
type Create = ComponentProps<typeof AutoSamplingPanel>['createCapture'];
const orTest =
  (create: Create): Create =>
  (...args) =>
    (testing?.createCapture ?? create)(...args);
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
    await hear(user, true);
    await user.click(start());
    await waitFor(() => expect(sent()).toHaveLength(2));
    // One look at what is there before the first note; nothing listens for the end.
    expect(capture.awaitQuiet).toHaveBeenCalledOnce();
    expect(capture.finishWhenFaded).not.toHaveBeenCalled();
  });

  it('asks for a new sound check when it changes', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture();
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByText(/Sound received/)).toBeInTheDocument();
    await waitFor(() => expect(fadeOption()).toBeEnabled());
    await user.click(fadeOption());
    expect(screen.queryByText(/Sound received/)).not.toBeInTheDocument();
  });

  it('hands the planned length and both ways of listening to the recorder', async () => {
    save({ tailSeconds: 3, holdSeconds: 0.1 });
    const user = userEvent.setup(),
      capture = listeningCapture(),
      { onTake } = show({ createCapture: capture.createCapture });
    await hear(user);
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
    await hear(user);
    await user.click(start());
    await waitFor(() => expect(onTake).toHaveBeenCalledOnce());
    expect(onTake.mock.calls[0][0]).toMatchObject({
      selected: true,
      diagnostics: [{ kind: 'tail-cut', severity: 'advisory' }],
    });
    await waitFor(() => expect(start()).toBeEnabled());
    expect(screen.queryByRole('button', { name: / again$/ })).not.toBeInTheDocument();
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
    await hear(user);
    await user.click(start());
    const retry = await screen.findByRole('button', { name: 'Record MIDI note 48 again' });
    expect(onTake.mock.calls[0][0].diagnostics.map((item) => item.kind)).toEqual([
      'clipped',
      'tail-cut',
    ]);
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(onTake).toHaveBeenCalledTimes(2));
    expect(onTake.mock.calls[1]).toMatchObject([
      { selected: true },
      onTake.mock.calls[0][0].take.id,
    ]);
    await waitFor(() => expect(retry).not.toBeInTheDocument());
  });

  it('shows what was wrong with a retry that was not used, and keeps the first take', async () => {
    save({});
    const user = userEvent.setup(),
      quietFirst = listeningCapture({ silent: true }),
      worse = listeningCapture({ clipped: true, reason: 'tail' }),
      good = listeningCapture();
    let run = 0;
    const { onTake } = show({
      createCapture: (...args) => [quietFirst, worse, good][run++].createCapture(...args),
    });
    await hear(user);
    await user.click(start());
    const retry = await screen.findByRole('button', { name: 'Record MIDI note 48 again' });
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    const notice = await screen.findByText(/^The new recording of/);
    expect(notice).toHaveTextContent(/MIDI note 48/);
    expect(notice).toHaveTextContent(/clipped/);
    expect(notice).toHaveTextContent(/before the sound had clearly ended/);
    expect(notice.closest('[role="alert"]')).not.toBeNull();
    expect(onTake).toHaveBeenCalledOnce();
    await waitFor(() => expect(retry).toBeEnabled());
    await user.click(retry);
    await waitFor(() => expect(onTake).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(screen.queryByText(/^The new recording of/)).not.toBeInTheDocument(),
    );
  });

  it('does not pass a sound check on a drone that ignores MIDI', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({
        // As loud before the note as during it.
        quiet: async () => ({ settled: false, level: 0.3 }),
        end: 0.3,
        reason: 'tail',
      });
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /not clearly louder than what was already sounding/,
    );
    expect(screen.queryByText(/Sound received/)).not.toBeInTheDocument();
  });

  it('passes a sound check that carries an advisory, and shows it', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({ end: 0.1, reason: 'tail' });
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByText(/Sound received/)).toHaveTextContent(/Raise Release tail/);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['passes', 0.3, /^Sound received, /],
    ['fails', 0.001, /not clearly louder/],
  ])('%s a test note by the level of the note alone', async (_name, level, said) => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({ beforeNote: 0.02, level });
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    expect(await screen.findByText(said)).toBeInTheDocument();
  });

  it('shows the advice of a sound check that fails on its level', async () => {
    save({});
    const user = userEvent.setup(),
      { createCapture } = listeningCapture({ level: 0.01, end: 0.01, reason: 'tail' });
    show({ createCapture });
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/too quiet.*stopped before the sound had clearly ended/);
  });

  it('says that it is waiting once the wait is noticeable', async () => {
    save({});
    const user = userEvent.setup();
    let settle!: (value: QuietResult) => void;
    const { createCapture } = listeningCapture({
        quiet: () => new Promise((resolve) => (settle = resolve)),
      }),
      { onTake } = show({ createCapture });
    await hear(user);
    await user.click(start());
    expect(
      await screen.findByText('Waiting for the input to become quiet before MIDI note 48...'),
    ).toBeInTheDocument();
    expect(sent()).toEqual([]);
    settle({ settled: true, noise: 0 });
    await waitFor(() => expect(onTake).toHaveBeenCalledOnce());
  });

  it.each(['a recording', 'a test note'])(
    'stops saying that it is waiting when the input fails, for %s',
    async (what) => {
      save({});
      const user = userEvent.setup();
      let lose!: () => void;
      const capture = listeningCapture({ quiet: () => new Promise(() => {}) });
      show({
        createCapture: (callbacks, request) => {
          lose = () => callbacks.onError('Input lost.');
          return capture.createCapture(callbacks, request);
        },
      });
      if (what === 'a recording') {
        await hear(user);
        await user.click(start());
      } else await user.click(screen.getByRole('button', { name: 'Play a test note' }));
      await screen.findByText(/^Waiting for the input to become quiet/);
      act(() => lose());
      expect(await screen.findByRole('alert')).toHaveTextContent('Input lost.');
      await waitFor(() =>
        expect(screen.getByRole('button', { name: 'Play a test note' })).toBeEnabled(),
      );
      expect(screen.queryByText(/^Waiting/)).not.toBeInTheDocument();
    },
  );

  describe('the notice about a retry that was not used', () => {
    async function failRetry() {
      save({});
      const user = userEvent.setup(),
        captures = [listeningCapture({ silent: true }), listeningCapture({ clipped: true })];
      let run = 0;
      const props: ComponentProps<typeof AutoSamplingPanel> = {
          audioDeviceId: '',
          disabled: false,
          retainedCount: 1,
          retainedBytes: 1_000,
          existingRoots: [48],
          createCapture: orTest((...args) => captures[run++].createCapture(...args)),
          onAuditionCheck: async () => true,
          onTake: vi.fn(),
          onRunningChange: vi.fn(),
          // As the list of recordings offers it.
          children: (again) => {
            const one = again('take-1');
            return (
              one && (
                <button onClick={one.onAgain} disabled={one.disabled}>
                  Record MIDI note 48 again
                </button>
              )
            );
          },
        },
        take = { id: 'take-1', rootNote: 48, bytes: 1_000 },
        view = render(
          <AutoSamplingPanel {...props} existingRoots={[]} retainedCount={0} reviewTakes={[]} />,
        );
      await hear(user);
      await user.click(start());
      await waitFor(() => expect(props.onTake).toHaveBeenCalledOnce());
      const review = (next: Partial<ComponentProps<typeof AutoSamplingPanel>>) =>
        view.rerender(<AutoSamplingPanel {...props} {...next} />);
      review({ reviewTakes: [take] });
      const retry = screen.getByRole('button', { name: /^Record MIDI note 48 .*again$/ });
      await waitFor(() => expect(retry).toBeEnabled());
      await user.click(retry);
      expect(await screen.findByText(/^The new recording of/)).toHaveTextContent(
        /MIDI note 48.*the first one stays/,
      );
      return { review, take };
    }
    it('stands alone: nothing says that the attempt was recorded', async () => {
      await failRetry();
      await waitFor(() => expect(start()).toBeEnabled());
      expect(screen.queryByText(/^Recorded/)).not.toBeInTheDocument();
    });
    it('goes when that take is removed', async () => {
      const { review } = await failRetry();
      review({ reviewTakes: [{ id: 'another', rootNote: 48, bytes: 1_000 }] });
      expect(screen.queryByText(/^The new recording of/)).not.toBeInTheDocument();
    });
    it('goes when that take is applied', async () => {
      const { review } = await failRetry();
      review({ reviewTakes: [], appliedTakeIds: ['take-1'] });
      expect(screen.queryByText(/^The new recording of/)).not.toBeInTheDocument();
    });
    it('stays, about the note that was played, when that take gets another note', async () => {
      const { review, take } = await failRetry();
      review({ reviewTakes: [{ ...take, rootNote: 50 }], existingRoots: [50] });
      expect(screen.getByText(/^The new recording of/)).toHaveTextContent(
        /MIDI note 48.*the first one stays/,
      );
    });
  });

  it('speaks of no sounding note when a capture fails after the panel has closed', async () => {
    save({});
    const user = userEvent.setup(),
      onStuckNote = vi.fn(),
      capture = listeningCapture();
    let failStop: ((reason: Error) => void) | undefined;
    const view = show({
      onStuckNote,
      createCapture: (callbacks, request) => ({
        ...capture.createCapture(callbacks, request),
        stop: () => new Promise((_, reject) => (failStop = reject)),
      }),
    });
    await hear(user);
    await user.click(start());
    await waitFor(() => expect(failStop).toBeDefined());
    expect(sent()).toHaveLength(2);
    view.unmount();
    failStop!(new Error('Recorded take preparation failed.'));
    await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
    expect(onStuckNote).not.toHaveBeenCalled();
  });

  describe('ending the wait for quiet early', () => {
    it.each([
      [
        'Stop',
        async () => {
          await userEvent.setup().click(screen.getByRole('button', { name: 'Stop recording' }));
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
      const user = userEvent.setup();
      await hear(user);
      await user.click(start());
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
      await hear(user);
      await user.click(start());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /24 notes at the 96 kHz input rate\. Lower Release tail from 6 to [\d.]+ seconds/,
      );
      await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
      expect(capture.awaitQuiet).not.toHaveBeenCalled();
      expect(sent()).toEqual([]);
      expect(onTake).not.toHaveBeenCalled();
    });

    it('starts a range that only fits at the real, lower input rate', async () => {
      save({ endNote: 71, step: 1, tailSeconds: 7.5 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 44_100 }),
        { onTake } = show({ createCapture: capture.createCapture });
      await hear(user);
      await user.click(start());
      await waitFor(() => expect(onTake).toHaveBeenCalledTimes(24));
    });

    it('can start again after the device was set to a lower rate', async () => {
      save({ endNote: 71, step: 1 });
      const user = userEvent.setup(),
        high = listeningCapture({ rate: 96_000 }),
        low = listeningCapture({ rate: 44_100 });
      let run = 0;
      const { onTake } = show({
        createCapture: (...args) => (++run === 1 ? high : low).createCapture(...args),
      });
      await hear(user);
      await user.click(start());
      await screen.findByRole('alert');
      await waitFor(() => expect(start()).toBeEnabled());
      await hear(user);
      await user.click(start());
      await waitFor(() => expect(onTake).toHaveBeenCalledTimes(24));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('adds no unfinished notes when nothing was played', async () => {
      save({ endNote: 71, step: 1 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 96_000 }),
        onOpenNotesChange = vi.fn<(open: OpenNotes) => void>();
      show({ createCapture: capture.createCapture, retainedCount: 1, retainedBytes: 32, onOpenNotesChange }); // prettier-ignore
      await hear(user);
      await user.click(start());
      expect(await screen.findByRole('alert')).toHaveTextContent(/96 kHz/);
      await waitFor(() => expect(midiRoutes.current('virtual')).toBeUndefined());
      expect(screen.queryByRole('button', { name: /^Record missing/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/^Preparing/)).not.toBeInTheDocument();
      expect(onOpenNotesChange.mock.calls.every(([{ missing }]) => !missing.length)).toBe(true);
      expect(start()).toBeEnabled();
    });

    it('keeps the earlier unfinished notes when a new range is refused', async () => {
      save({ endNote: 71, step: 1, tailSeconds: 1 });
      const user = userEvent.setup(),
        failing = listeningCapture({ fail: 2 }),
        high = listeningCapture({ rate: 96_000 });
      let run = 0;
      show({
        createCapture: (...args) => (++run <= 2 ? failing : high).createCapture(...args),
      });
      await hear(user);
      await user.click(start());
      await screen.findByText('Input lost.');
      const missing = () =>
        screen
          .queryAllByRole('button', { name: /^Record missing/ })
          .map((item) => item.textContent);
      await waitFor(() => expect(missing()).toHaveLength(23));
      const before = missing();
      await waitFor(() => expect(start()).toBeEnabled());
      act(() => void fadeOption());
      await user.clear(screen.getByLabelText('Release tail'));
      await user.type(screen.getByLabelText('Release tail'), '6');
      await hear(user);
      await user.click(start());
      expect(await screen.findByText(/96 kHz/)).toBeInTheDocument();
      await waitFor(() => expect(start()).toBeEnabled());
      expect(missing()).toEqual(before);
    });

    it('keeps a note that failed until it is recorded, when other notes are recorded first', async () => {
      save({ startNote: 48, endNote: 54, step: 6 });
      const user = userEvent.setup(),
        good = listeningCapture(),
        failing = listeningCapture({ fail: 1 }),
        onOpenNotesChange = vi.fn<(open: OpenNotes) => void>(),
        missing = () => onOpenNotesChange.mock.calls.at(-1)![0].missing;
      let number = 0;
      show({
        createCapture: (...args) => (++number === 2 ? failing : good).createCapture(...args),
        onOpenNotesChange,
      });
      const range = (from: number, to: number) => {
        for (const [label, note] of [['Highest note', to], ['Lowest note', from]] as const) // prettier-ignore
          fireEvent.change(screen.getByLabelText(label), { target: { value: String(note) } });
      };
      await hear(user);
      await user.click(start());
      await waitFor(() => expect(missing()).toEqual(['MIDI note 54']));
      await waitFor(() => expect(start()).toBeEnabled());
      range(60, 60);
      await hear(user);
      await user.click(start());
      await screen.findByText('1 of 1 recorded.');
      expect(missing()).toEqual(['MIDI note 54']);
      await waitFor(() => expect(start()).toBeEnabled());
      // A range that has it again takes its place.
      range(54, 54);
      await hear(user);
      await user.click(start());
      await waitFor(() => expect(missing()).toEqual([]));
    });

    it('suggests lowering Highest note when no step can make the range small enough', async () => {
      save({ startNote: 0, endNote: 127, step: 127, holdSeconds: 0, tailSeconds: 15 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 96_000 });
      show({
        createCapture: capture.createCapture,
        retainedCount: 1,
        retainedBytes: 130 * 1024 * 1024,
      });
      await hear(user);
      await user.click(start());
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/at most 1 at a time by lowering Highest note/);
      expect(alert).not.toHaveTextContent(/Note step/);
    });

    it('lets the times be changed where a guided sound check is refused for them', async () => {
      save({ holdSeconds: 0, tailSeconds: 17.9, readinessTimeoutSeconds: 10 });
      const user = userEvent.setup(),
        capture = listeningCapture();
      show({ createCapture: capture.createCapture });
      await user.click(screen.getByRole('button', { name: 'Play a test note' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(/within the 20 seconds/);
      expect(start()).toBeDisabled();
      act(() => void fadeOption());
      expect(screen.getByLabelText('Hold duration')).toBeEnabled();
      await user.clear(screen.getByLabelText('Release tail'));
      await user.type(screen.getByLabelText('Release tail'), '3');
      await user.click(screen.getByRole('button', { name: 'Play a test note' }));
      expect(await screen.findByText(/Sound received/)).toBeInTheDocument();
    });

    it('starts the same range at 48 kHz', async () => {
      save({ endNote: 71, step: 1 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 48_000 }),
        { onTake } = show({ createCapture: capture.createCapture });
      await hear(user);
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
      await hear(user);
      await user.click(start());
      expect(screen.getByRole('alert')).toHaveTextContent(/remove audio from the project/i);
      expect(createCapture).not.toHaveBeenCalled();
    });

    it('does not suggest adding takes that would leave no free zone', async () => {
      save({ tailSeconds: 15 });
      const user = userEvent.setup(),
        capture = listeningCapture({ rate: 96_000 }),
        props = { createCapture: capture.createCapture, retainedCount: 6 };
      show({ ...props, retainedBytes: 164 * 1024 * 1024, freeZones: 6 });
      await hear(user);
      await user.click(start());
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(/remove what was recorded/i);
      expect(alert).not.toHaveTextContent(/add or remove/i);
    });

    it('refuses an instrument that has no zone left for a new take', async () => {
      save({});
      const createCapture = vi.fn(),
        user = userEvent.setup();
      show({ createCapture, freeZones: 0 });
      await hear(user);
      await user.click(start());
      expect(screen.getByRole('alert')).toHaveTextContent(/instrument is full/);
      expect(createCapture).not.toHaveBeenCalled();
    });
  });
});
