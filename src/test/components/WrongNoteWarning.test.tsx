import JSZip from 'jszip';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, type AppAction } from '../../context/AppContext';
import { RecordingModal, type RecordingTarget } from '../../components/common/RecordingModal';
import type { SessionTake } from '../../audio/recording/captureSession';
import type { QuietResult } from '../../audio/recording/listening';
import { generateMultisamplePatch } from '../../utils/patchGeneration';

const midi = vi.hoisted(() => ({
  supported: true,
  enabled: true,
  outputs: [
    { id: 'virtual', name: 'Synth', state: 'connected', connection: 'open', send: vi.fn() },
  ],
  enable: vi.fn(),
  addListener: vi.fn(),
  removeListener: vi.fn(),
  getOutputById: (id: string) => midi.outputs.find((output) => output.id === id),
}));
vi.mock('webmidi', () => ({ WebMidi: midi }));
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/test.js' }));

/** The estimate for imported files. It would say something else about every take here. */
vi.mock('../../utils/noteSuggestion', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/noteSuggestion')>()),
  suggestOriginalNote: vi.fn(async () => ({ midiNote: 69, confidence: 1 })),
}));

/** The real detector, which a test can hold back. */
const listening = vi.hoisted(() => ({
  gate: undefined as Promise<void> | undefined,
  calls: [] as { note: number; signal?: AbortSignal; notesSent: number }[],
  /** Audio that was listened to until the end, for an answer that is still wanted. */
  heard: new Set<unknown>(),
}));
vi.mock('../../utils/heardNote', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/heardNote')>();
  return {
    ...actual,
    compareWithSentNote: vi.fn(async (...args: Parameters<typeof actual.compareWithSentNote>) => {
      listening.calls.push({
        note: args[1],
        signal: args[2]?.signal,
        notesSent: midi.outputs[0].send.mock.calls.length,
      });
      const result = await actual.compareWithSentNote(args[0], args[1], { section: args[2]?.section }); // prettier-ignore
      await listening.gate;
      if (!args[2]?.signal?.aborted) listening.heard.add(args[0]);
      return result;
    }),
  };
});

/** The note that the instrument plays for a sent one, or nothing recognizable. */
let sounds: (sent: number) => number | 'noise' = (sent) => sent;
let failing = new Set<number>();
/** Levels of the next takes; after that all are good. */
let levels: number[] = [];
let heardBefore: QuietResult | undefined;
let sequence = 0;
/** The audio of every take that the recorder delivered. */
let delivered: AudioBuffer[] = [];
/** Stops the instrument between the note and its take until the test lets it go on. */
let hold: Promise<void> | undefined;
const RATE = 22050;
function sound(note: number | 'noise', level: number) {
  const buffer = new AudioContext().createBuffer(1, RATE * 0.9, RATE),
    data = buffer.getChannelData(0),
    turn = note === 'noise' ? 0 : (2 * Math.PI * 440 * 2 ** ((note - 69) / 12)) / RATE;
  let seed = 7;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 48271) % 2147483647;
    data[i] = level * (turn ? Math.sin(turn * i) + 0.3 * Math.sin(2 * turn * i) : (seed / 2147483647 - 0.5) * 2); // prettier-ignore
  }
  return buffer;
}
interface Deps {
  onStatus: (status: { state: string; elapsedFrames?: number }) => void;
  onTake: (take: SessionTake) => void;
  onError?: (message: string) => void;
}
vi.mock('../../audio/recording/captureSession', () => ({
  RECORDING_LIMITS: { takes: 32, ownedBytes: 256 * 1024 * 1024, flushMs: 500 },
  CaptureSession: class {
    status = { state: 'idle' };
    deps: Deps;
    started = false;
    awaitQuiet?: () => Promise<QuietResult>;
    finishWhenFaded?: () => void;
    constructor(deps: Deps) {
      this.deps = deps;
      const before = heardBefore;
      if (!before) return;
      this.awaitQuiet = async () => before;
      this.finishWhenFaded = () => {};
    }
    set(state: string) {
      this.status = { state };
      this.deps.onStatus({ ...this.status, elapsedFrames: state === 'recording' ? 128 : 0 });
    }
    async enableInput() {
      this.set('monitoring');
      return true;
    }
    async enumerateInputs() {
      return [];
    }
    start() {
      this.started = true;
      this.set('recording');
    }
    async stop() {
      const note = midi.outputs[0].send.mock.calls.map(([data]) => data).filter(([status]) => status === 0x90).at(-1)?.[1]; // prettier-ignore
      await hold;
      if (this.started && note !== undefined) {
        this.started = false;
        if (failing.has(note)) this.deps.onError?.('The input was lost.');
        else {
          const audioBuffer = sound(sounds(note), levels.shift() ?? 0.3);
          delivered.push(audioBuffer);
          this.deps.onTake({
            id: `take-${++sequence}`,
            audioBuffer,
            frames: audioBuffer.length,
            sampleRate: RATE,
            channels: 1,
            actualPreRollFrames: 0,
            completionReason: 'manual',
          } as SessionTake);
        }
      }
      this.set('stopped');
    }
    async dispose() {
      this.status = { state: 'closed' };
    }
  },
}));

let context: ReturnType<typeof useAppContext>;
function Probe() {
  context = useAppContext();
  return null;
}
const dispatch = (action: AppAction) => act(() => context.dispatch(action));
function addZone(rootNote: number, name: string, included = true) {
  const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000),
    file = new File(['zone'], name);
  dispatch({
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: { file, audioBuffer, rootNoteOverride: rootNote, metadata: { format: 'wav', sampleRate: 8_000, bitDepth: 16, channels: 1, duration: audioBuffer.duration, audioBuffer, fileSize: file.size, midiNote: rootNote, loopStart: 0, loopEnd: 0, hasLoopData: false } }, // prettier-ignore
  });
  const index = context.state.multisampleFiles.findIndex((zone) => zone.name === name);
  if (!included)
    dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index, updates: { included } } });
}
function open(target: RecordingTarget = { kind: 'multisample' }) {
  const user = userEvent.setup();
  const page = (isOpen: boolean) => (
    <StrictMode>
      <AppContextProvider>
        <Probe />
        <RecordingModal
          isOpen={isOpen}
          onClose={vi.fn()}
          instrument="multisample"
          target={target}
        />
      </AppContextProvider>
    </StrictMode>
  );
  const view = render(page(true));
  return { user, show: (isOpen: boolean) => view.rerender(page(isOpen)) };
}
const settings = {
  startNote: 48,
  endNote: 72,
  step: 12,
  velocity: 100,
  channel: 1,
  holdSeconds: 0,
  tailSeconds: 0,
  settleSeconds: 0,
  readinessTimeoutSeconds: 2,
};
let stored: string | null = null;
function range(startNote: number, endNote: number, step = 12) {
  const route = {
    audioDeviceId: '',
    outputId: 'virtual',
    settings: { ...settings, startNote, endNote, step },
  };
  stored = JSON.stringify({
    profile: 'custom',
    routes: { custom: route, 'nina-digitakt': route, ableton: route },
  });
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }),
  start = () => button('Start automatic recording'),
  move = (note: string) => screen.getAllByRole('button', { name: `Move to ${note}` })[0],
  allButton = /^Move \d+ takes? /,
  moveAll = () => button(allButton),
  offersAll = () => screen.queryByRole('button', { name: allButton }) !== null,
  refusals = () =>
    [...document.querySelectorAll('.studio-heard-notes, .studio-heard-note')].flatMap((box) =>
      within(box as HTMLElement)
        .queryAllByRole('alert')
        .map((alert) => alert.textContent),
    ),
  keys = () =>
    screen
      .queryAllByLabelText(/^Root note for take/)
      .map((input) => Number((input as HTMLInputElement).value)),
  rows = () => screen.getAllByRole('group', { name: /^Take / }),
  warnings = () => [...document.querySelectorAll('[data-wrong-note]')].map((el) => el.querySelector('p')!.textContent), // prettier-ignore
  announced = () => document.querySelector('.studio-heard-announcement')!.textContent,
  notesOn = () =>
    midi.outputs[0].send.mock.calls
      .map(([data]) => data)
      .filter(([status]) => status === 0x90)
      .map(([, note]) => note);
const pause = (ms = 50) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
/** Until the recorder is idle again with this number of takes. */
async function recorded(takes: number) {
  await waitFor(() => expect(keys()).toHaveLength(takes), { timeout: 10_000 });
  await waitFor(() => expect(start()).toBeEnabled());
}
/** Until every recording was listened to as well, so that silence means an answer. */
async function settled(takes: number) {
  await recorded(takes);
  await waitFor(
    () => expect(delivered.filter((audio) => !listening.heard.has(audio))).toHaveLength(0),
    { timeout: 20_000 },
  );
  await pause(0);
}
async function record(takes: number, target?: RecordingTarget) {
  const view = open(target);
  await view.user.click(start());
  await settled(takes);
  return view;
}
async function apply(user: ReturnType<typeof userEvent.setup>, zones: number) {
  await user.click(button('Add selected takes'));
  await waitFor(() => expect(context.state.multisampleFiles).toHaveLength(zones));
}
/** Key, lowest and highest key of every region in the exported patch. */
async function exported() {
  const state = {
      ...context.state,
      multisampleSettings: { ...context.state.multisampleSettings, sampleRate: 0, bitDepth: 0 },
    },
    zip = await JSZip.loadAsync(await generateMultisamplePatch(state, 'Heard')),
    patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: { 'pitch.keycenter': number; lokey: number; hikey: number }[];
    };
  return patch.regions.map((region) => [region['pitch.keycenter'], region.lokey, region.hikey]);
}

beforeEach(() => {
  vi.mocked(localStorage.getItem).mockImplementation((key) =>
    key === 'op-patchstudio:auto-sampling:v1' ? stored : null,
  );
  vi.stubGlobal('AudioWorkletNode', class {});
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(),
    enumerateDevices: vi.fn().mockResolvedValue([]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  range(48, 72);
  sounds = (sent) => sent;
  failing = new Set();
  levels = [];
  heardBefore = hold = listening.gate = undefined;
  listening.calls.length = 0;
  listening.heard.clear();
  delivered = [];
  sequence = 0;
  midi.outputs[0].send.mockClear();
});
afterEach(() => {
  cleanup();
  vi.mocked(localStorage.getItem).mockReset();
  vi.unstubAllGlobals();
});

describe(
  'a take that sounds at another note than the one that was sent',
  { timeout: 30_000 },
  () => {
    it('shows both notes and how far apart, changes nothing by itself, and is corrected at once', async () => {
      range(60, 60);
      sounds = (sent) => sent - 12;
      const { user } = await record(1);
      expect(warnings()).toEqual(['C3 was sent, but this take sounds like C2, 1 octave lower.']);
      expect(screen.getByText(/octave or transpose setting of your instrument/)).toBeVisible();
      expect(offersAll()).toBe(false);
      expect(keys()).toEqual([60]);
      await user.click(move('C2'));
      expect(keys()).toEqual([48]);
      expect(warnings()).toEqual([]);
      // The button has gone, so the focus is on what took its place.
      expect(document.activeElement).toHaveTextContent(
        'This take is on C2, the note it sounds like. C3 was sent.',
      );
      expect(screen.getByLabelText(/^Name for take/)).toHaveValue('MIDI 48');
      await apply(user, 1);
      expect(await exported()).toEqual([[48, 0, 127]]);
    });

    it.each([
      ['is right', (sent: number) => sent],
      ['cannot be named', () => 'noise' as const],
    ])('stays silent when the note %s', async (_case, plays) => {
      sounds = plays;
      await record(3);
      expect(warnings()).toEqual([]);
      expect(announced()).toBe('');
      expect(document.querySelector('.studio-heard-notes')).toBeNull();
    });

    it('stays silent when the previous sound may still have been in the take', async () => {
      sounds = (sent) => sent - 12;
      heardBefore = { settled: false, level: 0.01 };
      const { user } = open();
      await user.click(start());
      await recorded(3);
      await pause();
      expect(screen.getAllByText(/^Good to know:/).length).toBeGreaterThan(2);
      expect(listening.calls).toEqual([]);
      expect(warnings()).toEqual([]);
      expect(announced()).toBe('');
      expect(document.querySelector('.studio-heard-notes')).toBeNull();
    });

    it('corrects a whole run together, over its own old keys', async () => {
      sounds = (sent) => sent - 12;
      const { user } = await record(3);
      expect(warnings()).toHaveLength(3);
      // One at a time, the second has nowhere to go while the first is still there.
      await user.click(move('C2'));
      expect(refusals()).toEqual([
        'Nothing was changed. “MIDI 60” would go to C2, and “MIDI 48” in review already uses that key.',
      ]);
      expect(keys()).toEqual([48, 60, 72]);
      act(() => {
        const all = moveAll();
        all.click();
        all.click();
      });
      expect(keys()).toEqual([36, 48, 60]);
      expect(refusals()).toEqual([]);
      expect(offersAll()).toBe(false);
      expect(screen.getByRole('heading', { name: 'Review tray' })).toHaveFocus();
      expect(screen.getByText('3 takes were moved 1 octave lower.')).toBeVisible();
      await apply(user, 3);
      expect(await exported()).toEqual([
        [36, 0, 36],
        [48, 37, 48],
        [60, 49, 127],
      ]);
    });

    it('moves takes without a clear note too, says so, and leaves keys that were chosen', async () => {
      range(48, 84);
      sounds = (sent) => (sent === 72 ? 'noise' : sent - 12);
      const { user } = await record(4);
      expect(document.querySelector('.studio-heard-notes')).toHaveTextContent(
        /heard clearly in 3 takes\. 1 other take has no clear note\. The button moves it too/,
      );
      expect(document.querySelector('.studio-heard-notes')).not.toHaveTextContent(/you chose/);
      fireEvent.change(screen.getAllByLabelText(/^Root note for take/)[3], { target: { value: '90' } }); // prettier-ignore
      expect(warnings()).toHaveLength(2);
      expect(document.querySelector('.studio-heard-notes')).toHaveTextContent(
        '1 take stays on the key you chose.',
      );
      await user.click(button('Move 3 takes 1 octave lower'));
      expect(keys()).toEqual([36, 48, 60, 90]);
      expect(warnings()).toEqual([]);
    });

    it('offers no common correction when takes differ in different ways', async () => {
      sounds = (sent) => (sent === 72 ? sent : sent - 12);
      const { user } = await record(3);
      expect(warnings()).toHaveLength(2);
      expect(offersAll()).toBe(false);
      expect(announced()).toMatch(/^2 takes do not sound like the keys they are on\./);
      // What was told is no longer true once one of them is on its note.
      await user.click(button('Remove take take-3'));
      expect(warnings()).toHaveLength(2);
      await user.click(move('C1'));
      expect(warnings()).toHaveLength(1);
      expect(announced()).toBe('');
    });

    it('changes nothing at all when one key is taken, and explains it only while that is so', async () => {
      sounds = (sent) => sent - 12;
      const { user } = open();
      addZone(36, 'Piano.wav');
      await user.click(start());
      await settled(3);
      await user.click(moveAll());
      const refusal =
        'Nothing was changed. “MIDI 48” would go to C1, and “Piano.wav” in your instrument already uses that key.';
      expect(refusals()).toEqual([refusal]);
      expect(keys()).toEqual([48, 60, 72]);
      expect(moveAll()).toHaveFocus();
      // An excluded zone holds no key, here as when takes are added.
      dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { included: false } } }); // prettier-ignore
      expect(refusals()).toEqual([]);
      dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { included: true } } }); // prettier-ignore
      expect(refusals()).toEqual([]);
      dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { included: false } } }); // prettier-ignore
      await user.click(moveAll());
      await apply(user, 4);
      expect(await exported()).toEqual([
        [36, 0, 36],
        [48, 37, 48],
        [60, 49, 127],
      ]);
    });

    it('refuses a common move below the lowest key, and changes nothing', async () => {
      range(12, 108, 48);
      sounds = (sent) => (sent === 12 ? 'noise' : sent - 24);
      const { user } = await record(3);
      await user.click(moveAll());
      expect(refusals()).toHaveLength(1);
      expect(refusals()[0]).toMatch(/0 to 127/);
      expect(keys()).toEqual([12, 60, 108]);
    });

    it('is told once for a run of 24 takes', async () => {
      range(48, 71, 1);
      sounds = (sent) => sent - 12;
      const { user } = open(),
        said: string[] = [];
      const watch = new MutationObserver(() => {
        const text = announced();
        if (text) said.push(text);
      });
      watch.observe(document.querySelector('.studio-heard-announcement')!, { childList: true, characterData: true, subtree: true }); // prettier-ignore
      await user.click(start());
      await settled(24);
      await waitFor(() => expect(warnings()).toHaveLength(24), { timeout: 20_000 });
      await waitFor(() => expect(said).toHaveLength(1));
      expect(said[0]).toBe('24 takes do not sound like the keys they are on. See the review tray.');
      for (const warning of document.querySelectorAll('[data-wrong-note]'))
        expect(warning.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
      watch.disconnect();
    });
  },
);

describe('the identity of a take', { timeout: 30_000 }, () => {
  it('keeps the corrected key through a retry, sends the same note, and listens again', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    levels = [0.3, 1.2];
    const { user } = await record(2);
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48]);
    await user.click(screen.getByRole('checkbox', { name: 'Select take take-1' }));
    midi.outputs[0].send.mockClear();
    await user.click(button(/^Retry C3 \(MIDI 60\) \(take 2 of 2/));
    await screen.findByLabelText('Root note for take take-3');
    await settled(2);
    expect(notesOn()).toEqual([60]);
    expect(keys()).toEqual([36, 48]);
    expect(warnings()).toEqual([]);
    await user.click(screen.getByRole('checkbox', { name: 'Select take take-1' }));
    await apply(user, 2);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 127],
    ]);
  });

  it('warns again when the retry sounds different on the corrected key', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    levels = [1.2];
    const { user } = await record(1);
    await user.click(move('C2'));
    sounds = (sent) => sent;
    await user.click(button(/^Retry C3/));
    await screen.findByLabelText('Root note for take take-2');
    await settled(1);
    expect(keys()).toEqual([48]);
    expect(warnings()).toEqual([
      'C3 was sent and this take sounds like it, but the take is on C2.',
    ]);
    await user.click(move('C3'));
    expect(keys()).toEqual([60]);
  });

  it('leaves the take whole when the retry fails', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    levels = [1.2, 1.2];
    const { user } = await record(1);
    await user.click(move('C2'));
    await user.click(button(/^Retry C3/));
    expect(await screen.findByText(/^The new attempt for C3/)).toBeVisible();
    await recorded(1);
    expect(screen.getByLabelText('Root note for take take-1')).toHaveValue(48);
    expect(screen.getByText(/This take is on C2, the note it sounds like/)).toBeVisible();
  });

  it('still lists a note that was not captured when a corrected take has its key', async () => {
    range(48, 72);
    sounds = (sent) => sent + 12;
    failing = new Set([60]);
    const { user } = open();
    await user.click(start());
    await settled(1);
    expect(button(/^Record missing C3 \(MIDI 60\)/)).toBeEnabled();
    await user.click(move('C3'));
    expect(keys()).toEqual([60]);
    failing.clear();
    const missing = button(/^Record missing C3 \(MIDI 60\)/);
    expect(button(/^Record missing C4 \(MIDI 72\)/)).toBeEnabled();
    await user.click(missing);
    await settled(2);
    expect(new Set(keys()).size).toBe(2);
    // It has no key yet: its own is taken, and nothing is decided for the user.
    expect(screen.queryByRole('button', { name: /^Record missing C3/ })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /The new take for C3 has no key yet, because another recording uses that key/,
      ),
    ).toBeVisible();
    expect(button('Add selected takes')).toBeDisabled();
    expect(warnings()).toEqual([]);
    await user.click(within(rows()[1]).getByRole('button', { name: 'Yes, assign to C4' }));
    expect(keys()).toEqual([60, 72]);
    await apply(user, 2);
    expect(await exported()).toEqual([
      [60, 0, 60],
      [72, 61, 127],
    ]);
  });

  it('finishes an interrupted run whose first takes were corrected', async () => {
    sounds = (sent) => sent - 12;
    failing = new Set([72]);
    const { user } = open();
    await user.click(start());
    await settled(2);
    await user.click(moveAll());
    failing.clear();
    await user.click(button(/^Record missing C4/));
    await settled(3);
    expect(warnings()).toEqual(['C4 was sent, but this take sounds like C3, 1 octave lower.']);
    await user.click(move('C3'));
    await apply(user, 3);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 48],
      [60, 49, 127],
    ]);
  });

  it('forgets a take that was removed, and judges the others without it', async () => {
    sounds = (sent) => (sent === 72 ? sent : sent - 12);
    const { user } = await record(3);
    expect(offersAll()).toBe(false);
    await user.click(button('Remove take take-3'));
    expect(moveAll()).toHaveTextContent('Move 2 takes 1 octave lower');
    await user.click(button('Remove take take-1'));
    expect(offersAll()).toBe(false);
    expect(warnings()).toHaveLength(1);
    await user.click(button('Remove take take-2'));
    expect(document.querySelector('.studio-heard-notes')).toBeNull();
    expect(announced()).toBe('');
  });
});

describe('what was heard and what the user decides', { timeout: 30_000 }, () => {
  it('never comes back after the user chose a key, also when it arrives late', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    let release!: () => void;
    listening.gate = new Promise((resolve) => (release = resolve));
    const { user } = open();
    await user.click(start());
    await recorded(1);
    await waitFor(() => expect(listening.calls.length).toBeGreaterThan(0));
    expect(warnings()).toEqual([]);
    const key = screen.getByLabelText(/^Root note for take/);
    await user.clear(key);
    await user.type(key, '55');
    await act(async () => release());
    await pause();
    expect(keys()).toEqual([55]);
    expect(warnings()).toEqual([]);
    expect(announced()).toBe('');
  });

  it('belongs to the section that was heard, and is one proposal, not two', async () => {
    range(60, 60);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    sounds = (sent) => sent - 12;
    const { user } = await record(1);
    expect(warnings()).toHaveLength(1);
    await user.click(button('Choose a section of take take-1'));
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
    await user.click(button('Use this section'));
    expect(warnings()).toEqual([]);
    const calls = listening.calls.length;
    await user.click(await screen.findByRole('button', { name: 'Yes, assign to C2' }));
    expect(calls).toBeGreaterThan(1);
    expect(warnings()).toEqual([]);
    expect(screen.queryByText(/Move to/)).not.toBeInTheDocument();
    await apply(user, 1);
    expect(await exported()).toEqual([[48, 0, 127]]);
    expect(context.state.multisampleFiles[0].inPoint).toBeCloseTo(0.1);
  });

  it('is dropped when the recorder was closed and opened again', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    let release!: () => void;
    listening.gate = new Promise((resolve) => (release = resolve));
    const { user, show } = open();
    await user.click(start());
    await recorded(1);
    await waitFor(() => expect(listening.calls.length).toBeGreaterThan(0));
    const { signal } = listening.calls.at(-1)!;
    show(false);
    expect(signal!.aborted).toBe(true);
    show(true);
    sounds = (sent) => sent;
    sequence = 0; // The new take even has the same number.
    listening.gate = undefined;
    delivered = [];
    await user.click(start());
    await settled(1);
    await act(async () => release());
    expect(warnings()).toEqual([]);
    expect(announced()).toBe('');
  });

  it('is not looked for while notes are recorded, and stops when recording begins', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(2);
    expect(notesOn()).toEqual([48, 60]);
    // On and off for both notes had been sent before the first take was listened to.
    expect(Math.min(...listening.calls.map(({ notesSent }) => notesSent))).toBe(4);
    let release!: () => void, goOn!: () => void;
    listening.gate = new Promise((resolve) => (release = resolve));
    await user.click(button('Choose a section of take take-1'));
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
    await user.click(button('Use this section'));
    const { signal } = listening.calls.at(-1)!,
      before = listening.calls.length;
    expect(signal!.aborted).toBe(false);
    range(72, 72);
    for (const label of ['End note', 'Start note'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: '72' } });
    hold = new Promise((resolve) => (goOn = resolve));
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48, 60, 72]));
    expect(signal!.aborted).toBe(true);
    await act(async () => release());
    expect(listening.calls).toHaveLength(before);
    listening.gate = undefined;
    await act(async () => goOn());
    await settled(3);
    expect(listening.calls.length).toBeGreaterThan(before);
  });

  it('keeps the Replace choice honest when the take leaves that key', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    const { user } = open({ kind: 'multisample', rootNote: 55 });
    addZone(55, 'Old.wav');
    await user.click(start());
    await settled(1);
    await user.click(screen.getByRole('radio', { name: 'Replace' }));
    // The user put the take on the key of the sound that it replaces, so nothing else is proposed.
    expect(keys()).toEqual([55]);
    expect(warnings()).toEqual([]);
    expect(screen.getByRole('radio', { name: 'Replace' })).toBeChecked();
  });
});
