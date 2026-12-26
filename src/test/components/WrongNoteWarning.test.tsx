import JSZip from 'jszip';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, type AppAction } from '../../context/AppContext';
import { RecordingModal, type RecordingTarget } from '../../components/common/RecordingModal';
import { buttonEnabled } from '../buttonEnabled';
import { hearTestNote, startAutomatic as start } from '../connect';
import type { SessionTake } from '../../audio/recording/captureSession';
import type { QuietResult } from '../../audio/recording/listening';
import { midiNoteToString } from '../../utils/audio';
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
  /** The same for the takes of one sent note. */
  gates: new Map<number, Promise<void>>(),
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
      await listening.gates.get(args[1]);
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
  let current = target;
  const page = (isOpen: boolean) => (
    <StrictMode>
      <AppContextProvider>
        <Probe />
        <RecordingModal
          isOpen={isOpen}
          onClose={vi.fn()}
          instrument="multisample"
          target={current}
          start="instrument"
        />
      </AppContextProvider>
    </StrictMode>
  );
  const view = render(page(true));
  return {
    user,
    show: (isOpen: boolean, next = current) => {
      current = next;
      view.rerender(page(isOpen));
    },
  };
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
  /** What records a note once more, from its recording or, when that was removed, by its note. */
  AGAIN = /^Record (?!missing ).* again$/,
  ADD = /^Add (\d+ )?sounds?$/,
  move = (note: string) => screen.getAllByRole('button', { name: `Move to ${note}` })[0],
  allButton = /^Move \d+ recordings? /,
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
      .queryAllByLabelText(/^Note number of/)
      .map((input) => Number((input as HTMLInputElement).value)),
  rows = () => screen.getAllByRole('group', { name: /^Recording .* of \d+$/ }),
  warnings = () => [...document.querySelectorAll('[data-wrong-note]')].map((el) => el.querySelector('p')!.textContent), // prettier-ignore
  announced = () => document.querySelector('.studio-heard-announcement')!.textContent,
  notesOn = () =>
    midi.outputs[0].send.mock.calls
      .map(([data]) => data)
      .filter(([status]) => status === 0x90)
      .map(([, note]) => note);
const pause = (ms = 50) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
/** Hears a test note when one is needed. Nothing else of the test notices it. */
async function heard(user: User) {
  if (!(start() as HTMLButtonElement).disabled) return;
  const { calls } = midi.outputs[0].send.mock,
    sent = calls.length,
    before = { sequence, levels, failing, hold, heardBefore, sounds, count: delivered.length };
  levels = [];
  failing = new Set();
  hold = heardBefore = undefined;
  await hearTestNote(user);
  ({ sequence, levels, failing, hold, heardBefore, sounds } = before);
  delivered.length = before.count;
  calls.length = sent;
}
async function begin(user: User) {
  await heard(user);
  await user.click(start());
}
/** Until the recorder is idle again with this number of takes. */
async function recorded(takes: number) {
  await waitFor(() => expect(keys()).toHaveLength(takes), { timeout: 60_000 });
  await buttonEnabled(/Start recording$/);
}
/** Until every recording was listened to as well, so that silence means an answer. */
async function settled(takes: number) {
  await recorded(takes);
  await waitFor(
    () => expect(delivered.filter((audio) => !listening.heard.has(audio))).toHaveLength(0),
    { timeout: 60_000 },
  );
  await pause(0);
}
async function record(takes: number, target?: RecordingTarget) {
  const view = open(target);
  await begin(view.user);
  await settled(takes);
  return view;
}
async function apply(user: User, zones: number) {
  await buttonEnabled(ADD);
  await user.click(button(ADD));
  await waitFor(() => expect(context.state.multisampleFiles).toHaveLength(zones), {
    timeout: 60_000,
  });
}
type User = ReturnType<typeof userEvent.setup>;
/** Records another range with the same settings, and waits until every take was listened to. */
async function recordAlso(
  user: User,
  startNote: number,
  endNote: number,
  takes: number,
  press = start,
) {
  for (const [label, note] of [
    ['Highest note', endNote],
    ['Lowest note', startNote],
  ] as const)
    fireEvent.change(screen.getByLabelText(label), { target: { value: String(note) } });
  await heard(user);
  await user.click(press());
  await settled(takes);
}
/** Records what a run could not, or the note of a take again. */
async function continueWith(user: User, name: RegExp, takes: number) {
  await user.click(button(name));
  await settled(takes);
}
/** Opens the part of a recording under Change, unless it is open already. */
async function openSection(user: User, take: string) {
  const change = row(take).getByRole('button', { name: /^Change .* of \d+$/ });
  if (change.getAttribute('aria-expanded') !== 'true') await user.click(change);
  await user.click(row(take).getByRole('button', { name: /^Choose a section of/ }));
}
async function trim(user: User, take: string) {
  await openSection(user, take);
  fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
  await user.click(button('Use this section'));
  await waitFor(() => expect(screen.queryByText(/^Listening for/)).toBeNull(), { timeout: 60_000 });
}
const row = (take: string) => within(rows().find((group) => group.dataset.takeRow === take)!),
  accept = (take: string) => row(take).getByRole('button', { name: /^Yes, assign to / }),
  choose = (take: string, key: number) =>
    fireEvent.change(row(take).getByLabelText(/^Note number of/), {
      target: { value: String(key) },
    }),
  differences = () =>
    [...document.querySelectorAll('.studio-heard-notes strong')].map((line) =>
      line.textContent!.trim(),
    ),
  moves = () => screen.queryAllByRole('button', { name: allButton }).map((el) => el.textContent),
  withoutKey = () => document.querySelector('[data-takes-without-key]')?.textContent ?? '',
  retryOffers = () => screen.queryAllByRole('button', { name: AGAIN }).map((el) => el.textContent), // prettier-ignore
  undo = () => dispatch({ type: 'UNDO' });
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
  listening.gates.clear();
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
  { timeout: 120_000 },
  () => {
    it('shows both notes and how far apart, changes nothing by itself, and is corrected at once', async () => {
      range(60, 60);
      sounds = (sent) => sent - 12;
      const { user } = await record(1);
      expect(warnings()).toEqual([
        'C3 was sent, but this recording sounds like C2, 1 octave lower.',
      ]);
      expect(screen.getByText(/octave or transpose setting of your instrument/)).toBeVisible();
      expect(offersAll()).toBe(false);
      expect(keys()).toEqual([60]);
      await user.click(move('C2'));
      expect(keys()).toEqual([48]);
      expect(warnings()).toEqual([]);
      // The button has gone, so the focus is on what took its place.
      expect(document.activeElement).toHaveTextContent(
        'This recording is on C2, the note it sounds like. C3 was sent.',
      );
      expect(screen.getByLabelText(/^Name of/)).toHaveValue('C2');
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
      await begin(user);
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
        'Nothing was changed. “C3” would go to C2, and “C2” here already uses that key.',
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
      expect(screen.getByRole('heading', { name: 'What was recorded' })).toHaveFocus();
      expect(screen.getByText('3 recordings were moved 1 octave lower.')).toBeVisible();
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
        /heard clearly in 3 recordings\. 1 other recording has no clear note\. The button moves it too/,
      );
      expect(document.querySelector('.studio-heard-notes')).not.toHaveTextContent(/you chose/);
      fireEvent.change(screen.getAllByLabelText(/^Note number of/)[3], { target: { value: '90' } }); // prettier-ignore
      expect(warnings()).toHaveLength(2);
      expect(document.querySelector('.studio-heard-notes')).toHaveTextContent(
        '1 recording stays on the key you chose.',
      );
      await user.click(button('Move 3 recordings 1 octave lower'));
      expect(keys()).toEqual([36, 48, 60, 90]);
      expect(warnings()).toEqual([]);
    });

    it('offers no common correction when takes differ in different ways', async () => {
      sounds = (sent) => (sent === 72 ? sent : sent - 12);
      const { user } = await record(3);
      expect(warnings()).toHaveLength(2);
      expect(offersAll()).toBe(false);
      expect(announced()).toMatch(/^2 recordings do not sound like the keys they are on\./);
      // What was told is no longer true once one of them is on its note.
      await user.click(row('take-3').getByRole('button', { name: /^Remove/ }));
      expect(warnings()).toHaveLength(2);
      await user.click(move('C1'));
      expect(warnings()).toHaveLength(1);
      expect(announced()).toBe('');
    });

    it('changes nothing at all when one key is taken, and explains it only while that is so', async () => {
      sounds = (sent) => sent - 12;
      const { user } = open();
      addZone(36, 'Piano.wav');
      await begin(user);
      await settled(3);
      await user.click(moveAll());
      const refusal =
        'Nothing was changed. “C2” would go to C1, and “Piano.wav” in your instrument already uses that key.';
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
      await begin(user);
      await settled(24);
      await waitFor(() => expect(warnings()).toHaveLength(24), { timeout: 60_000 });
      await waitFor(() => expect(said).toHaveLength(1));
      expect(said[0]).toBe(
        '24 recordings do not sound like the keys they are on. Look at what was recorded.',
      );
      for (const warning of document.querySelectorAll('[data-wrong-note]'))
        expect(warning.closest('[aria-live], [role="status"], [role="alert"]')).toBeNull();
      watch.disconnect();
    });
  },
);

describe('the name of a recording', { timeout: 120_000 }, () => {
  const name = (take: string) => row(take).getByLabelText(/^Name of/);
  it.each([
    ['C3', 'C3', 'C2'],
    ['C4', 'C4', 'C3'],
  ] as const)(
    'is its note where %s is the middle one, and follows a correction',
    async (mapping, sent, heard) => {
      range(60, 60);
      sounds = (note) => note - 12;
      const { user } = open();
      dispatch({ type: 'SET_MIDI_NOTE_MAPPING', payload: mapping });
      await begin(user);
      await settled(1);
      expect(name('take-1')).toHaveValue(sent);
      await user.click(move(heard));
      expect(name('take-1')).toHaveValue(heard);
      choose('take-1', 72);
      expect(name('take-1')).toHaveValue(midiNoteToString(72, mapping));
    },
  );
  it.each(['Bass', 'MIDI 60', 'C3'])(
    'stays %s once the user wrote that, through a correction and a retry',
    async (written) => {
      range(60, 60);
      sounds = (note) => note - 12;
      levels = [1.2];
      const { user } = await record(1);
      fireEvent.change(name('take-1'), { target: { value: 'x' } });
      fireEvent.change(name('take-1'), { target: { value: written } });
      await user.click(button(AGAIN));
      await waitFor(() => row('take-2'));
      await settled(1);
      expect(name('take-2')).toHaveValue(written);
      await user.click(move('C2'));
      expect(name('take-2')).toHaveValue(written);
    },
  );
  it('of the app still follows a correction after a retry', async () => {
    range(60, 60);
    sounds = (note) => note - 12;
    levels = [1.2];
    const { user } = await record(1);
    await user.click(button(AGAIN));
    await waitFor(() => row('take-2'));
    await settled(1);
    await user.click(move('C2'));
    expect(name('take-2')).toHaveValue('C2');
  });
});

describe('the identity of a take', { timeout: 120_000 }, () => {
  it('keeps the corrected key through a retry, sends the same note, and listens again', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    levels = [0.3, 1.2];
    const { user } = await record(2);
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48]);
    await user.click(row('take-1').getByRole('checkbox', { name: /^Select/ }));
    midi.outputs[0].send.mockClear();
    await user.click(button(/^Record C2, 2 of 2 again$/));
    await waitFor(() => row('take-3'));
    await settled(2);
    expect(notesOn()).toEqual([60]);
    expect(keys()).toEqual([36, 48]);
    expect(warnings()).toEqual([]);
    await user.click(row('take-1').getByRole('checkbox', { name: /^Select/ }));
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
    await user.click(button(AGAIN));
    await waitFor(() => row('take-2'));
    await settled(1);
    expect(keys()).toEqual([48]);
    expect(warnings()).toEqual(['C3 was sent and this recording sounds like it, but it is on C2.']);
    await user.click(move('C3'));
    expect(keys()).toEqual([60]);
  });

  it('leaves the take whole when the retry fails', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    levels = [1.2, 1.2];
    const { user } = await record(1);
    await user.click(move('C2'));
    await user.click(button(AGAIN));
    expect(
      await screen.findByText(/^The new recording of C3.* was not used, and the first one stays\./),
    ).toBeVisible();
    await recorded(1);
    expect(row('take-1').getByLabelText(/^Note number of/)).toHaveValue(48);
    expect(screen.getByText(/This recording is on C2, the note it sounds like/)).toBeVisible();
  });

  it('still lists a note that was not captured when a corrected take has its key', async () => {
    range(48, 72);
    sounds = (sent) => sent + 12;
    failing = new Set([60]);
    const { user } = open();
    await begin(user);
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
        /The new recording of C3 has no key yet, because another recording uses that key/,
      ),
    ).toBeVisible();
    expect(button(ADD)).toBeDisabled();
    expect(warnings()).toEqual([]);
    await user.click(within(rows()[1]).getByRole('button', { name: 'Yes, assign to C4' }));
    expect(keys()).toEqual([60, 72]);
    expect(screen.queryByText(/has no key yet/)).toBeNull();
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
    await begin(user);
    await settled(2);
    await user.click(moveAll());
    failing.clear();
    await user.click(button(/^Record missing C4/));
    await settled(3);
    expect(warnings()).toEqual(['C4 was sent, but this recording sounds like C3, 1 octave lower.']);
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
    await user.click(row('take-3').getByRole('button', { name: /^Remove/ }));
    expect(moveAll()).toHaveTextContent('Move 2 recordings 1 octave lower');
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    expect(offersAll()).toBe(false);
    expect(warnings()).toHaveLength(1);
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(document.querySelector('.studio-heard-notes')).toBeNull();
    expect(announced()).toBe('');
  });
});

describe('what was heard and what the user decides', { timeout: 120_000 }, () => {
  it('never comes back after the user chose a key, also when it arrives late', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    let release!: () => void;
    listening.gate = new Promise((resolve) => (release = resolve));
    const { user } = open();
    await begin(user);
    await recorded(1);
    await waitFor(() => expect(listening.calls.length).toBeGreaterThan(0));
    expect(warnings()).toEqual([]);
    await user.click(row('take-1').getByRole('button', { name: /^Change/ }));
    const key = screen.getByLabelText(/^Note number of/);
    await user.clear(key);
    await user.type(key, '55');
    await user.tab();
    await act(async () => release());
    await pause();
    expect(keys()).toEqual([55]);
    expect(warnings()).toEqual([]);
    expect(announced()).toBe('');
    await apply(user, 1);
    expect(await exported()).toEqual([[55, 0, 127]]);
  });

  it('belongs to the section that was heard, and is one proposal, not two', async () => {
    range(60, 60);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    sounds = (sent) => sent - 12;
    const { user } = await record(1);
    expect(warnings()).toHaveLength(1);
    await openSection(user, 'take-1');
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
    await begin(user);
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
    await begin(user);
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
    await openSection(user, 'take-1');
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
    await user.click(button('Use this section'));
    range(72, 72);
    for (const label of ['Highest note', 'Lowest note'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: '72' } });
    await heard(user);
    await waitFor(() => expect(listening.calls.at(-1)!.signal!.aborted).toBe(false));
    const { signal } = listening.calls.at(-1)!,
      before = listening.calls.length;
    hold = new Promise((resolve) => (goOn = resolve));
    await begin(user);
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
    await begin(user);
    await settled(1);
    await user.click(screen.getByRole('radio', { name: 'Replace' }));
    // The user put the take on the key of the sound that it replaces, so nothing else is proposed.
    expect(keys()).toEqual([55]);
    expect(warnings()).toEqual([]);
    expect(screen.getByRole('radio', { name: 'Replace' })).toBeChecked();
  });
});

describe('takes of different runs', { timeout: 120_000 }, () => {
  it.each([
    ['cannot be named', () => 'noise' as const],
    ['is right', (sent: number) => sent],
  ])('moves only the run that differs, when a later take %s', async (_case, later) => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(2);
    // The instrument is set right, and then plays one more note.
    sounds = later;
    await recordAlso(user, 84, 84, 3);
    expect(warnings()).toHaveLength(2);
    expect(differences()).toEqual([
      'The recordings for C2 and C3 sound 1 octave lower than the notes that were sent.',
    ]);
    expect(moves()).toEqual(['Move 2 recordings for C2 and C3 1 octave lower']);
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48, 84]);
    expect(document.querySelector('.studio-heard-notes')).toBeNull();
    await apply(user, 3);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 48],
      [84, 49, 127],
    ]);
  });

  it('gives two runs that differ their own line and button, and one announcement', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = open();
    addZone(96, 'Bell.wav');
    await begin(user);
    await settled(2);
    expect(announced()).toMatch(/^2 recordings do not sound like the keys they are on\./);
    sounds = (sent) => sent + 12;
    await recordAlso(user, 72, 84, 4);
    expect(differences()).toEqual([
      'The recordings for C2 and C3 sound 1 octave lower than the notes that were sent.',
      'The recordings for C4 and C5 sound 1 octave higher than the notes that were sent.',
    ]);
    expect(announced()).toMatch(/^4 recordings do not sound like the keys they are on\./);
    const second = button('Move 2 recordings for C4 and C5 1 octave higher');
    await user.click(second);
    // The reason is at the run that it is about.
    expect(refusals()).toHaveLength(1);
    expect(within(second.parentElement!).getByRole('alert')).toHaveTextContent(
      '“C5” would go to C6, and “Bell.wav” in your instrument already uses that key.',
    );
    expect(keys()).toEqual([48, 60, 72, 84]);
    await user.click(button('Move 2 recordings for C2 and C3 1 octave lower'));
    expect(keys()).toEqual([36, 48, 72, 84]);
    expect(moves()).toEqual(['Move 2 recordings for C4 and C5 1 octave higher']);
    dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { included: false } } }); // prettier-ignore
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48, 84, 96]);
    expect(announced()).toBe('');
    await apply(user, 5);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 48],
      [84, 49, 84],
      [96, 85, 127],
    ]);
  });

  it('starts a new run each time, and continues one with its missing notes and retries', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    failing = new Set([60]);
    levels = [1.2];
    const { user } = open();
    await begin(user);
    await settled(1);
    failing.clear();
    // One note with the same settings, but a run of its own: neither says anything about the other.
    await recordAlso(user, 84, 84, 2, () => button('Record first note only'));
    expect(warnings()).toHaveLength(2);
    expect(moves()).toEqual([]);
    await continueWith(user, /^Record missing C3/, 3);
    expect(moves()).toEqual(['Move 2 recordings for C2 and C3 1 octave lower']);
    await continueWith(user, AGAIN, 3);
    expect(moves()).toEqual(['Move 2 recordings for C2 and C3 1 octave lower']);
    await user.click(moveAll());
    expect(new Set(keys())).toEqual(new Set([36, 48, 84]));
    expect(warnings()).toHaveLength(1);
  });
});

describe('a key that the app proposes', { timeout: 120_000 }, () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  it('is refused at once after a trim when a sound in the instrument has it', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    const { user } = open();
    addZone(48, 'Old.wav');
    await begin(user);
    await settled(1);
    await trim(user, 'take-1');
    await user.click(accept('take-1'));
    expect(refusals()).toEqual([
      'Nothing was changed. “C3” would go to C2, and “Old.wav” in your instrument already uses that key.',
    ]);
    expect(keys()).toEqual([60]);
    // Still without a key, so it cannot be added, and the question is still there.
    expect(accept('take-1')).toHaveFocus();
    expect(button(ADD)).toBeDisabled();
    dispatch({ type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { included: false } } }); // prettier-ignore
    expect(refusals()).toEqual([]);
    await user.click(accept('take-1'));
    expect(keys()).toEqual([48]);
    expect(row('take-1').getByText('Assigned to C2')).toBeVisible();
    expect(document.activeElement).not.toBe(document.body);
    await apply(user, 2);
    expect(await exported()).toEqual([[48, 0, 127]]);
  });

  it('is refused at once when another take has it, until that one leaves', async () => {
    range(48, 60);
    // Only one of them is wrong, so no correction for both covers it.
    sounds = () => 48;
    const { user } = await record(2);
    await trim(user, 'take-2');
    await user.click(accept('take-2'));
    expect(refusals()).toEqual([
      'Nothing was changed. “C3” would go to C2, and “C2” here already uses that key.',
    ]);
    expect(keys()).toEqual([48, 60]);
    choose('take-1', 36);
    expect(refusals()).toEqual([]);
    await user.click(accept('take-2'));
    expect(keys()).toEqual([36, 48]);
  });

  it('gives way to the one for the whole run, and tells what was heard', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(2);
    await trim(user, 'take-2');
    const take = row('take-2');
    expect(moves()).toEqual(['Move 2 recordings 1 octave lower']);
    expect(take.queryByRole('button', { name: /^Yes, assign to/ })).toBeNull();
    expect(take.getByText(/sounds like/)).toHaveTextContent(
      'C3 was sent, but this recording sounds like C2, 1 octave lower. Which key should play this recording?',
    );
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48]);
    expect(row('take-2').getByText('Assigned to C2')).toBeVisible();
    await apply(user, 2);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 127],
    ]);
  });

  it('takes its refusal along when it gives way', async () => {
    range(60, 72);
    sounds = (sent) => sent - 12;
    failing = new Set([72]);
    const { user } = open();
    addZone(48, 'Old.wav');
    await begin(user);
    await settled(1);
    failing.clear();
    await trim(user, 'take-1');
    await user.click(accept('take-1'));
    expect(refusals()).toHaveLength(1);
    await continueWith(user, /^Record missing C4/, 2);
    expect(moves()).toEqual(['Move 2 recordings 1 octave lower']);
    expect(refusals()).toEqual([]);
    // The common one is refused for itself, and only once it was asked for.
    await user.click(moveAll());
    expect(refusals()).toHaveLength(1);
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(accept('take-1')).toBeVisible();
    expect(refusals()).toEqual([]);
  });

  it('is refused at once for a note that was recorded late', async () => {
    // The takes do not differ in the same way, so there is no correction for all of them.
    sounds = (sent) => (sent === 72 ? 72 : sent + 12);
    failing = new Set([60]);
    const { user } = open();
    await begin(user);
    await settled(1);
    failing.clear();
    await user.click(move('C3'));
    await continueWith(user, /^Record missing C4/, 2);
    await continueWith(user, /^Record missing C3/, 3);
    const late = 'take-3';
    await user.click(accept(late));
    expect(refusals()).toEqual([
      'Nothing was changed. “C3” would go to C4, and “C4” here already uses that key.',
    ]);
    expect(withoutKey()).toMatch(/^The new recording of C3 has no key yet/);
    choose('take-2', 84);
    await user.click(accept(late));
    expect(keys()).toEqual([60, 84, 72]);
    expect(withoutKey()).toBe('');
    await apply(user, 3);
    expect(await exported()).toEqual([
      [60, 0, 60],
      [72, 61, 72],
      [84, 73, 127],
    ]);
  });

  it('tells which note was sent and how far the sound is from it, with one action', async () => {
    range(60, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(1);
    await trim(user, 'take-1');
    const take = row('take-1');
    expect(take.getByText(/sounds like/)).toHaveTextContent(
      'C3 was sent, but this recording sounds like C2, 1 octave lower. Assign it to the C2 key?',
    );
    expect(take.queryByRole('button', { name: /^Move to/ })).toBeNull();
    await user.click(accept('take-1'));
    sounds = (sent) => sent;
    await recordAlso(user, 72, 72, 2);
    await trim(user, 'take-2');
    expect(row('take-2').getByText(/sounds like/)).toHaveTextContent(
      'This recording sounds like C4. Assign it to the C4 key?',
    );
  });

  it('is only the common one for a take without a clear note, as long as there is one', async () => {
    sounds = (sent) => (sent === 72 ? 'noise' : sent - 12);
    const { user } = await record(3);
    await trim(user, 'take-3');
    const last = row('take-3');
    // The estimate for imported files would say A3 here.
    expect(last.queryByText(/sounds like|suggests/)).toBeNull();
    expect(last.getByText(/^We couldn’t identify a clear note/)).toBeVisible();
    expect(moves()).toEqual(['Move 3 recordings 1 octave lower']);
    await user.click(moveAll());
    expect(keys()).toEqual([36, 48, 60]);
    await apply(user, 3);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 48],
      [60, 49, 127],
    ]);
  });

  it('gives way to a common one that comes later, and returns when that has gone', async () => {
    sounds = (sent) => (sent === 72 ? 'noise' : sent - 12);
    failing = new Set([60]);
    const { user } = open();
    await begin(user);
    await settled(1);
    failing.clear();
    await continueWith(user, /^Record missing C4/, 2);
    await trim(user, 'take-2');
    await waitFor(() => expect(accept('take-2')).toBeVisible());
    await continueWith(user, /^Record missing C3/, 3);
    expect(moves()).toEqual(['Move 3 recordings 1 octave lower']);
    expect(row('take-2').queryByText(/sounds like|suggests/)).toBeNull();
    await user.click(row('take-3').getByRole('button', { name: /^Remove/ }));
    expect(moves()).not.toContain('Move 3 recordings 1 octave lower');
    await waitFor(() => expect(accept('take-2')).toBeVisible());
  });

  it('may be that of a take which replaces a sound that is not exported, as Add allows it', async () => {
    range(48, 72, 24);
    sounds = (sent) => (sent === 72 ? 60 : sent);
    const { user, show } = open();
    addZone(60, 'Out.wav', false);
    show(false);
    show(true, { kind: 'multisample', rootNote: 60, zone: context.state.multisampleFiles[0] });
    await begin(user);
    await settled(2);
    choose('take-1', 60);
    await user.click(move('C3'));
    expect(refusals()).toHaveLength(1);
    await user.click(screen.getByRole('radio', { name: 'Replace' }));
    // Now the first take goes into the zone that holds no key, so the reason has gone.
    expect(refusals()).toEqual([]);
    await user.click(move('C3'));
    expect(keys()).toEqual([60, 60]);
    await apply(user, 2);
    expect(await exported()).toEqual([[60, 0, 127]]);
    expect(
      context.state.multisampleFiles.map(({ rootNote, included }) => [rootNote, included !== false]),
    ).toEqual(expect.arrayContaining([[60, false], [60, true]])); // prettier-ignore
  });

  it('leaves the rule for a key that is chosen by hand: Add says what is wrong', async () => {
    range(60, 60);
    const { user } = open();
    addZone(48, 'Old.wav');
    await begin(user);
    await settled(1);
    choose('take-1', 48);
    expect(keys()).toEqual([48]);
    expect(refusals()).toEqual([]);
    await user.click(button(ADD));
    await pause();
    expect(context.state.multisampleFiles).toHaveLength(1);
    expect(keys()).toEqual([48]);
  });
});

describe('a run that is finished after a correction', { timeout: 120_000 }, () => {
  /** 48, 60 and 72 sound an octave high, and only 48 could be recorded. */
  async function interrupted() {
    sounds = (sent) => sent + 12;
    failing = new Set([60]);
    const view = open();
    await begin(view.user);
    await settled(1);
    failing.clear();
    return view;
  }
  const finish = async (user: User) => {
    await continueWith(user, /^Record missing C3/, 2);
    await continueWith(user, /^Record missing C4/, 3);
  };
  const raised = [
    [60, 0, 60],
    [72, 61, 72],
    [84, 73, 127],
  ];

  it('still has its common correction, also for a take without a key', async () => {
    const { user } = await interrupted();
    await user.click(move('C3'));
    await finish(user);
    expect(keys()[0]).toBe(60);
    expect(withoutKey()).toMatch(/^The new recording of C3 has no key yet/);
    expect(moves()).toEqual(['Move 2 recordings 1 octave higher']);
    await user.click(moveAll());
    expect(keys()).toEqual([60, 72, 84]);
    expect(withoutKey()).toBe('');
    expect(warnings()).toEqual([]);
    expect(rows().map((take) => within(take).getByLabelText(/^Name of/))).toMatchObject(
      [60, 72, 84].map((key) => ({ value: midiNoteToString(key, 'C3') })),
    );
    await apply(user, 3);
    expect(await exported()).toEqual(raised);
  });

  it('is corrected together when nothing was corrected before', async () => {
    const { user } = await interrupted();
    await finish(user);
    expect(keys()).toEqual([48, 60, 72]);
    await user.click(moveAll());
    expect(keys()).toEqual([60, 72, 84]);
    await apply(user, 3);
    expect(await exported()).toEqual(raised);
  });

  it('checks the whole move, and leaves a take without a key as it was', async () => {
    const { user } = await interrupted();
    addZone(84, 'Bell.wav');
    await user.click(move('C3'));
    await finish(user);
    const before = keys();
    await user.click(moveAll());
    expect(refusals()).toEqual([
      'Nothing was changed. “C4” would go to C5, and “Bell.wav” in your instrument already uses that key.',
    ]);
    expect(keys()).toEqual(before);
    expect(withoutKey()).toMatch(/^The new recording of C3 has no key yet/);
  });

  it('says that a take has no key only as long as that is so', async () => {
    const { user } = await interrupted();
    await user.click(move('C3'));
    await continueWith(user, /^Record missing C3/, 2);
    expect(withoutKey()).toMatch(/because another recording uses that key\. Choose one/);
    choose('take-2', 65);
    expect(withoutKey()).toBe('');
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    await continueWith(user, /^Record missing C4/, 2);
    expect(withoutKey()).toBe('');
  });

  it('forgets that message with the take', async () => {
    const { user } = await interrupted();
    await user.click(move('C3'));
    await continueWith(user, /^Record missing C3/, 2);
    expect(withoutKey()).not.toBe('');
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(withoutKey()).toBe('');
    expect(screen.queryByText(/has no key yet/)).toBeNull();
  });
});

describe('the offer to retry a note', { timeout: 120_000 }, () => {
  it('is settled by a good take of the note that was added, also after Undo', async () => {
    range(54, 54);
    levels = [1.2];
    const { user } = await record(1);
    expect(retryOffers()).toHaveLength(1);
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    expect(retryOffers()).toHaveLength(1);
    await begin(user);
    await settled(1);
    expect(retryOffers()).toEqual([]);
    await apply(user, 1);
    expect(retryOffers()).toEqual([]);
    undo();
    expect(context.state.multisampleFiles).toHaveLength(0);
    expect(retryOffers()).toEqual([]);
  });

  it('comes back when the good take was removed instead', async () => {
    range(54, 54);
    levels = [1.2];
    const { user } = await record(1);
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    await begin(user);
    await settled(1);
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(retryOffers()).toHaveLength(1);
  });

  it('is not settled by a take that was added before', async () => {
    range(54, 54);
    const { user } = await record(1);
    choose('take-1', 40);
    await apply(user, 1);
    levels = [1.2];
    await begin(user);
    await settled(1);
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(retryOffers()).toHaveLength(1);
  });
});

/** The four states in which something else can happen to a run of two that sounds an octave low. */
const corrections: [string, (user: User) => Promise<void>, number[]][] = [
  ['no correction', async () => {}, [48, 60]],
  ['a single correction', async (user) => user.click(move('C1')), [36, 60]],
  ['a common correction', async (user) => user.click(moveAll()), [36, 48]],
];
describe.each(corrections)('after %s', { timeout: 120_000 }, (_name, correct, now) => {
  async function corrected() {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(2);
    await correct(user);
    expect(keys()).toEqual(now);
    return user;
  }
  const left =
    now[1] === 60 ? ['C3 was sent, but this recording sounds like C2, 1 octave lower.'] : [];
  const regions = (low: number, high: number) => [
    [low, 0, low],
    [high, low + 1, 127],
  ];

  it('a removed take leaves the other as it is, through the export', async () => {
    const user = await corrected();
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    expect(keys()).toEqual([now[1]]);
    expect(warnings()).toEqual(left);
    expect(moves()).toEqual([]);
    expect(retryOffers()).toEqual([]);
    await apply(user, 1);
    expect(await exported()).toEqual([[now[1], 0, 127]]);
  });

  it('a trimmed take asks for its key again, and gets the one it sounds like', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const user = await corrected();
    await trim(user, 'take-1');
    expect(keys()).toEqual(now);
    expect(warnings()).toEqual(left);
    expect(button(ADD)).toBeDisabled();
    if (offersAll())
      fireEvent.change(row('take-1').getByLabelText(/^Assign key for/), {
        target: { value: '36' },
      });
    else {
      expect(accept('take-1')).toHaveTextContent('Yes, assign to C1');
      await user.click(accept('take-1'));
    }
    expect(keys()).toEqual([36, now[1]]);
    await apply(user, 2);
    expect(await exported()).toEqual(regions(36, now[1]));
    const trimmed = context.state.multisampleFiles.find(({ rootNote }) => rootNote === 36);
    expect(trimmed!.inPoint).toBeCloseTo(0.1);
  });

  it('a key that was chosen by hand stays, without a warning, through the export', async () => {
    const user = await corrected();
    choose('take-2', 65);
    expect(keys()).toEqual([now[0], 65]);
    expect(warnings()).toHaveLength(now[0] === 48 ? 1 : 0);
    expect(moves()).toEqual([]);
    await apply(user, 2);
    expect(await exported()).toEqual(regions(now[0], 65));
  });

  it('a second run changes nothing about the first', async () => {
    const user = await corrected(),
      before = [warnings(), moves().length];
    sounds = (sent) => sent;
    await recordAlso(user, 96, 96, 3);
    expect(keys()).toEqual([...now, 96]);
    expect([warnings(), moves().length]).toEqual(before);
    await apply(user, 3);
    expect(await exported()).toEqual([
      [now[0], 0, now[0]],
      [now[1], now[0] + 1, now[1]],
      [96, now[1] + 1, 127],
    ]);
  });

  it('Undo after Add takes the sounds back, and leaves nothing behind in the recorder', async () => {
    const user = await corrected();
    await apply(user, 2);
    expect(await exported()).toEqual(regions(now[0], now[1]));
    undo();
    expect(context.state.multisampleFiles).toHaveLength(0);
    expect([keys(), warnings(), moves(), retryOffers(), refusals()]).toEqual([[], [], [], [], []]);
    expect([withoutKey(), announced()]).toEqual(['', '']);
    // The keys are free again, and the next run is judged by itself.
    sounds = (sent) => sent;
    await recordAlso(user, 48, 60, 2);
    expect(warnings()).toEqual([]);
    await apply(user, 2);
    expect(await exported()).toEqual(regions(48, 60));
  });
});

describe('a retry', { timeout: 120_000 }, () => {
  it('before any correction is part of the common one', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    levels = [1.2];
    const { user } = await record(2);
    await continueWith(user, AGAIN, 2);
    expect(retryOffers()).toEqual([]);
    expect(moves()).toEqual(['Move 2 recordings 1 octave lower']);
    await user.click(moveAll());
    await apply(user, 2);
    expect(await exported()).toEqual([
      [36, 0, 36],
      [48, 37, 127],
    ]);
  });

  it('keeps a key that was chosen by hand, but says when its audio differs from it', async () => {
    range(48, 72);
    sounds = (sent) => sent - 12;
    levels = [1.2];
    const { user } = await record(3);
    choose('take-1', 40);
    expect(warnings()).toHaveLength(2);
    await continueWith(user, AGAIN, 3);
    expect(keys()).toEqual([40, 60, 72]);
    expect(warnings()[0]).toBe(
      'C2 was sent, but this recording sounds like C1, 1 octave lower. It is on E1.',
    );
    // The common correction does not touch it. Its own one does.
    await user.click(moveAll());
    expect(keys()).toEqual([40, 48, 60]);
    await user.click(move('C1'));
    expect(keys()).toEqual([36, 48, 60]);
  });
});

describe('adding takes', { timeout: 120_000 }, () => {
  /** Records a run, but the detector gives no answer until `release`. */
  async function heldBack(startNote: number, endNote: number, step = 12) {
    range(startNote, endNote, step);
    sounds = (sent) => sent - 12;
    let release!: () => void;
    listening.gate = new Promise((resolve) => (release = resolve));
    const view = open();
    await begin(view.user);
    await recorded((endNote - startNote) / step + 1);
    return { ...view, release: () => act(async () => release()) };
  }
  const add = () => button(ADD),
    reason = () => document.querySelector('#add-waits')?.textContent;

  it('waits until every selected take was listened to, also when it is pressed at once', async () => {
    const { user, release } = await heldBack(48, 71, 1);
    expect(add()).toBeDisabled();
    expect(add()).toHaveAccessibleDescription('Listening to 1 of 24…');
    expect(document.querySelector('#add-waits')!.closest('[aria-live], [role="status"]')).toBeNull(); // prettier-ignore
    // The way that a press takes when it was on its way already.
    add().removeAttribute('disabled');
    fireEvent.click(add());
    await pause();
    expect(context.state.multisampleFiles).toHaveLength(0);
    expect(keys()).toHaveLength(24);
    await release();
    await settled(24);
    expect(reason()).toBeUndefined();
    expect(warnings()).toHaveLength(24);
    await user.click(moveAll());
    await apply(user, 24);
    expect((await exported())[0]).toEqual([36, 0, 36]);
  });

  it('needs one press when nothing is wrong, or when the detector fails', async () => {
    const { compareWithSentNote } = await import('../../utils/heardNote');
    range(48, 60);
    vi.mocked(compareWithSentNote).mockRejectedValueOnce(new Error('No memory'));
    const { user } = open();
    await begin(user);
    await recorded(2);
    await buttonEnabled(ADD);
    expect(warnings()).toEqual([]);
    await apply(user, 2);
  });

  it('does not wait for a take that is no longer selected, or was removed', async () => {
    const { user, release } = await heldBack(48, 60);
    await user.click(row('take-1').getByRole('checkbox', { name: /^Select/ }));
    expect(reason()).toBe('Listening to 1 of 1…');
    await user.click(row('take-2').getByRole('checkbox', { name: /^Select/ }));
    expect(reason()).toBeUndefined();
    await user.click(row('take-2').getByRole('checkbox', { name: /^Select/ }));
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    expect(add()).toBeDisabled();
    await release();
    await buttonEnabled(ADD);
    await user.click(row('take-2').getByRole('button', { name: /^Remove/ }));
    expect(reason()).toBeUndefined();
  });

  it('listens to the selected takes first', async () => {
    const { user, release } = await heldBack(48, 72);
    await user.click(row('take-1').getByRole('checkbox', { name: /^Select/ }));
    await user.click(row('take-2').getByRole('checkbox', { name: /^Select/ }));
    expect(listening.calls.at(-1)!.note).toBe(72);
    const before = listening.calls.length;
    await release();
    await settled(3);
    expect(listening.calls.slice(before).map(({ note }) => note)).toEqual([48, 60]);
  });

  it('goes on after a trim, and after a manual recording that came in between', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const { user, release } = await heldBack(48, 60);
    await openSection(user, 'take-1');
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
    await user.click(button('Use this section'));
    expect(add()).toBeDisabled();
    await user.click(button('Play the notes yourself'));
    await user.click(button('Start recording'));
    await waitFor(() => expect(button('Stop recording')).toBeEnabled());
    expect(reason()).toMatch(/^These can be added once the recording has ended/);
    expect(add()).toBeDisabled();
    await release();
    await pause();
    expect(add()).toBeDisabled();
    await user.click(button('Stop recording'));
    await waitFor(() => expect(reason()).toBeUndefined(), { timeout: 60_000 });
    expect(moves()).toEqual(['Move 2 recordings 1 octave lower']);
    expect(warnings()).toHaveLength(1);
  });

  it('goes on listening while the dialog asks whether to close', async () => {
    const { user, release } = await heldBack(60, 60);
    await user.click(button('Close'));
    await release();
    await waitFor(() => expect(reason()).toBeUndefined(), { timeout: 60_000 });
    expect(warnings()).toHaveLength(1);
    // Nobody could hear it there, so it is announced when the recorder can be reached again.
    expect(announced()).toBe('');
    await user.click(button('Resume recording'));
    expect(announced()).toMatch(/^1 recording does not sound like the key it is on\./);
  });
});

describe('a selected take beside one that is not selected', { timeout: 120_000 }, () => {
  /** Holds back what is heard of this note, until the function that is returned is called. */
  function holdBack(note: number) {
    let release!: () => void;
    listening.gates.set(note, new Promise((resolve) => (release = resolve)));
    return () => act(async () => release());
  }
  /** Only the first take is selected, and the last one is still being listened to. */
  async function listeningToTheOther(heard: typeof sounds, lastNote = 60) {
    range(48, lastNote);
    sounds = heard;
    const release = holdBack(lastNote),
      { user } = open();
    await begin(user);
    await recorded((lastNote - 36) / 12);
    for (const box of screen.getAllByRole('checkbox', { name: /^Select/ }).slice(1))
      await user.click(box);
    return { user, release };
  }
  const unclear = (sent: number) => (sent === 48 ? ('noise' as const) : sent),
    unclearLower = (sent: number) => (sent === 48 ? ('noise' as const) : sent - 12),
    picker = () => row('take-1').queryByRole('combobox', { name: /key|note/i }),
    estimate = () => row('take-1').queryByText(/sounds like|suggests/);
  async function trimFirst(user: User) {
    await openSection(user, 'take-1');
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.1' } });
    await user.click(button('Use this section'));
  }

  it('without a clear note gets its picker at once, and can be added', async () => {
    const { user } = await listeningToTheOther(unclear);
    await trimFirst(user);
    await waitFor(() => expect(picker()).not.toBeNull());
    expect(row('take-1').getByText(/^We couldn’t identify a clear note/)).toBeVisible();
    expect(estimate()).toBeNull();
    fireEvent.change(picker()!, { target: { value: '50' } });
    await apply(user, 1);
    expect((await exported())[0][0]).toBe(50);
  });

  it('gets no estimate before it is clear that there is no common correction', async () => {
    const { user, release } = await listeningToTheOther(unclear);
    await trimFirst(user);
    await waitFor(() => expect(picker()).not.toBeNull());
    await pause();
    expect(estimate()).toBeNull();
    await release();
    await waitFor(() => expect(accept('take-1')).toBeVisible());
  });

  it('keeps only the picker when there is a common correction after all', async () => {
    const { user, release } = await listeningToTheOther(unclearLower, 72);
    await trimFirst(user);
    await waitFor(() => expect(picker()).not.toBeNull());
    await release();
    await waitFor(() => expect(moves()).toEqual(['Move 3 recordings 1 octave lower']));
    expect(estimate()).toBeNull();
    expect(picker()).not.toBeNull();
  });

  it('keeps the picker that the user is in when the estimate comes', async () => {
    const { user, release } = await listeningToTheOther(unclear);
    await trimFirst(user);
    await waitFor(() => expect(picker()).not.toBeNull());
    const before = picker()!;
    act(() => before.focus());
    await release();
    await pause();
    expect(picker()).toBe(before);
    expect(before).toHaveFocus();
  });

  it('has its warning announced when it was heard, and the other one after that', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const releaseFirst = holdBack(48),
      releaseSecond = holdBack(60),
      { user } = open();
    await begin(user);
    await recorded(2);
    await user.click(row('take-2').getByRole('checkbox', { name: /^Select/ }));
    await user.click(button('Close'));
    await releaseFirst();
    await waitFor(() => expect(warnings()).toHaveLength(1), { timeout: 60_000 });
    expect(announced()).toBe('');
    await user.click(button('Resume recording'));
    expect(announced()).toMatch(/^1 recording does not sound like the key it is on\./);
    const told: string[] = [],
      watching = new MutationObserver(() => told.push(announced()!));
    watching.observe(document.querySelector('.studio-heard-announcement')!, { childList: true, characterData: true, subtree: true }); // prettier-ignore
    await releaseSecond();
    await waitFor(() => expect(warnings()).toHaveLength(2), { timeout: 60_000 });
    await pause();
    watching.disconnect();
    expect(told.filter(Boolean)).toEqual([
      expect.stringMatching(/^2 recordings do not sound like/),
    ]);
  });
});

describe('small rules of a correction', { timeout: 120_000 }, () => {
  it('drops a refusal with the section that it was about', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    range(60, 60);
    sounds = (sent) => sent - 12;
    const { user } = open();
    addZone(48, 'Old.wav');
    await begin(user);
    await settled(1);
    await trim(user, 'take-1');
    await user.click(accept('take-1'));
    expect(refusals()).toHaveLength(1);
    await openSection(user, 'take-1');
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.2' } });
    await user.click(button('Use this section'));
    expect(refusals()).toEqual([]);
    await waitFor(() => expect(accept('take-1')).toBeEnabled());
    expect(refusals()).toEqual([]);
  });

  it('is not available while something is recorded, so the focus stays in the dialog', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    const { user } = await record(2);
    await user.click(button('Play the notes yourself'));
    await user.click(button('Start recording'));
    await waitFor(() => expect(button('Stop recording')).toBeEnabled());
    expect(moveAll()).toBeDisabled();
    expect(move('C1')).toBeDisabled();
    act(() => {
      move('C1').removeAttribute('disabled');
      move('C1').click();
    });
    expect(keys()).toEqual([48, 60]);
    await user.click(button('Stop recording'));
    await waitFor(() => expect(moveAll()).toBeEnabled());
    await user.click(moveAll());
    expect(keys().slice(0, 2)).toEqual([36, 48]);
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('is announced once for 24 takes', async () => {
    range(48, 71, 1);
    sounds = (sent) => sent - 12;
    const { user } = await record(24);
    const live = '[role="status"]:not([aria-live="off"]), [role="alert"], [aria-live="polite"]',
      texts = () => new Map([...document.querySelectorAll(live)].map((el) => [el, el.textContent])),
      before = texts();
    await user.click(moveAll());
    const told = [...texts()].filter(([el, text]) => text && before.get(el) !== text);
    expect(told.map(([, text]) => text)).toEqual(['24 recordings were moved 1 octave lower.']);
    // A key that is given to one take is still announced there.
    await user.click(row('take-1').getByRole('button', { name: /^Change .* 1 of 24$/ }));
    await user.click(row('take-1').getByRole('button', { name: 'Change' }));
    await user.selectOptions(row('take-1').getByLabelText(/^Assign key for/), '20');
    expect(row('take-1').getByRole('status')).toHaveTextContent('Assigned to');
  });
});

describe('a note that another run still misses', { timeout: 120_000 }, () => {
  /** The take of 60 is clipped and moved away, and then a second run cannot record 60 at all. */
  async function missing() {
    range(60, 60);
    levels = [1.2];
    const { user } = await record(1);
    choose('take-1', 40);
    failing = new Set([60]);
    await begin(user);
    await screen.findByRole('button', { name: /^Record missing C3/ });
    await waitFor(() => expect(start()).toBeEnabled());
    failing.clear();
    return user;
  }
  it.each([
    ['fails again', 1.2],
    ['is good', 0.3],
  ])('is still offered after a retry in the first run that %s', async (_case, level) => {
    const user = await missing();
    levels = [level];
    const sent = notesOn().length;
    await user.click(button(AGAIN));
    await waitFor(() => expect(notesOn()).toHaveLength(sent + 1));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(button(/^Record missing C3/)).toBeEnabled();
    await user.click(button(/^Record missing C3/));
    await waitFor(() => expect(keys()).toHaveLength(2));
    expect(screen.queryByRole('button', { name: /^Record missing/ })).toBeNull();
  });
});

describe('a note that is missing in two runs', { timeout: 120_000 }, () => {
  it('is listed for each, and recorded for the one that was chosen', async () => {
    range(48, 60);
    sounds = (sent) => sent - 12;
    failing = new Set([60]);
    const { user } = open();
    await begin(user);
    await settled(1);
    for (const label of ['Highest note', 'Lowest note'])
      fireEvent.change(screen.getByLabelText(label), { target: { value: '60' } });
    await heard(user);
    expect(button('Record missing C3 (MIDI 60)')).toBeEnabled();
    await user.click(button('Record first note only'));
    await screen.findByRole('button', { name: 'Record missing C3 (MIDI 60), run 2 of 2' });
    await buttonEnabled(/Start recording$/);
    expect(screen.getByText(/Run 1 is the earliest/)).toBeVisible();
    failing.clear();
    await user.click(button('Record missing C3 (MIDI 60), run 1 of 2'));
    await settled(2);
    // It went into the first run, which has two takes now that differ alike.
    expect(moves()).toEqual(['Move 2 recordings 1 octave lower']);
    expect(screen.queryByText(/Run 1 is the earliest/)).toBeNull();
    await user.click(button('Record missing C3 (MIDI 60)'));
    await settled(3);
    expect(screen.queryByRole('button', { name: /^Record missing/ })).toBeNull();
    expect(moves()).toEqual(['Move 2 recordings for C2 and C3 1 octave lower']);
  });
});

describe('a retry that review keeps although it needs another one', { timeout: 120_000 }, () => {
  const kept = () => screen.queryByText(/has a problem too\. It is not ticked/);
  it.each([
    [
      'removed',
      async (user: User) => user.click(row('take-2').getByRole('button', { name: /^Remove/ })),
    ],
    ['selected', async (user: User) => user.click(row('take-2').getByRole('checkbox', { name: /^Select/ }))], // prettier-ignore
  ])('is told only until the take was %s', async (_case, change) => {
    range(54, 54);
    levels = [1.2, 1.2];
    const { user } = await record(1);
    await user.click(row('take-1').getByRole('button', { name: /^Remove/ }));
    await user.click(button(AGAIN));
    await settled(1);
    expect(kept()).toBeVisible();
    expect(kept()!.closest('[role="status"]')).not.toBeNull();
    await change(user);
    expect(kept()).toBeNull();
  });
});
