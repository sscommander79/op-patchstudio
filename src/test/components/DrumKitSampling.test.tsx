import JSZip from 'jszip';
import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext, type AppAction } from '../../context/AppContext';
import { RecordingModal, type RecordingTarget } from '../../components/common/RecordingModal';
import type { SessionTake } from '../../audio/recording/captureSession';
import type { ExpectedAssetIdentity } from '../../utils/recordingApplication';
import { DRUM_LAYOUT } from '../../utils/drumLayout';
import { audioContextManager } from '../../utils/audioContext';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { buttonEnabled } from '../buttonEnabled';
import { hearTestNote, startAutomatic } from '../connect';

const midi = vi.hoisted(() => ({
  supported: true,
  enabled: true,
  outputs: [
    { id: 'virtual', name: 'Drums', state: 'connected', connection: 'open', send: vi.fn() },
  ],
  enable: vi.fn(),
  addListener: vi.fn(),
  removeListener: vi.fn(),
  getOutputById: (id: string) => midi.outputs.find((output) => output.id === id),
}));
vi.mock('webmidi', () => ({ WebMidi: midi }));
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/test.js' }));
const compareWithSentNote = vi.hoisted(() => vi.fn());
vi.mock('../../utils/heardNote', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/heardNote')>()),
  compareWithSentNote,
}));

/** What happens between the preparation of the takes and their way into the project. */
let onPrepared: (() => void) | undefined;
vi.mock('../../utils/recordingApplication', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../utils/recordingApplication')>();
  return {
    ...real,
    prepareRecordingApplication: async (
      ...request: Parameters<typeof real.prepareRecordingApplication>
    ) => {
      const prepared = await real.prepareRecordingApplication(...request);
      onPrepared?.();
      return prepared;
    },
  };
});

const RATE = 8_000;
/** What the instrument does with a note. Everything else sounds. */
let silent: Set<number>, lost: Set<number>, clipped: Set<number>;
let sequence = 0;
/** Holds the instrument back between a note and its take. */
let hold: Promise<void> | undefined;
/** What the input says when it is opened, which is when it is known how much space takes need. */
let inputRate: number;
/** Why the input does not open. */
let inputError: string | undefined;
/** Each note has a length of its own, by which it is recognised in the export. */
const framesOf = (note: number) => 4_000 + note;
const isNoteOn = ([status]: number[]) => (status & 0xf0) === 0x90;
const notesOn = () =>
  midi.outputs[0].send.mock.calls
    .map(([data]) => data as number[])
    .filter(isNoteOn)
    .map(([, note]) => note);
interface Deps {
  capture: { maxSeconds: number };
  onStatus: (status: { state: string; elapsedFrames?: number }) => void;
  onTake: (take: SessionTake) => void;
  onSilence?: (silence: { frames: number; sampleRate: number }) => void;
  onError?: (message: string) => void;
}
const devicesUsed: string[] = [];
vi.mock('../../audio/recording/captureSession', () => ({
  RECORDING_LIMITS: { takes: 32, ownedBytes: 256 * 1024 * 1024, flushMs: 500 },
  CaptureSession: class {
    status = { state: 'idle' };
    deps: Deps;
    started = false;
    constructor(deps: Deps) {
      this.deps = deps;
    }
    set(state: string) {
      this.status = { state };
      this.deps.onStatus({ ...this.status, elapsedFrames: state === 'recording' ? 128 : 0 });
    }
    async enableInput(deviceId: string, admit?: (sampleRate: number) => boolean) {
      devicesUsed.push(deviceId);
      if (inputError) {
        this.deps.onError?.(inputError);
        return false;
      }
      if (admit && !admit(inputRate)) return false;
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
      const note = notesOn().at(-1) ?? 0;
      await hold;
      if (this.started) {
        this.started = false;
        const frames = framesOf(note);
        if (lost.has(note)) this.deps.onError?.('The input was lost.');
        else if (silent.has(note)) this.deps.onSilence?.({ frames, sampleRate: RATE });
        else {
          const audioBuffer = new AudioContext().createBuffer(1, frames, RATE);
          audioBuffer.getChannelData(0).fill(clipped.has(note) ? 1 : 0.3);
          this.deps.onTake({
            id: `take-${++sequence}`,
            audioBuffer,
            frames,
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
/** Puts a sound on a pad, counted from 1. */
function load(pad: number, name: string, frames: number) {
  const audioBuffer = new AudioContext().createBuffer(1, frames, RATE),
    file = new File([name], name);
  dispatch({
    type: 'LOAD_DRUM_SAMPLE',
    payload: { index: pad - 1, file, audioBuffer, metadata: { format: 'wav', sampleRate: RATE, bitDepth: 16, channels: 1, duration: audioBuffer.duration, audioBuffer, fileSize: file.size, midiNote: 60, loopStart: 0, loopEnd: 0, hasLoopData: false } }, // prettier-ignore
  });
}
type User = ReturnType<typeof userEvent.setup>;
const button = (name: string | RegExp) => screen.getByRole('button', { name }),
  start = startAutomatic,
  addButton = () => button(/^(Add( \d+)? sounds?|Adding the sounds…)$/),
  field = (label: string) => screen.getByLabelText(label) as HTMLInputElement,
  set = (label: string, value: number) =>
    fireEvent.change(field(label), { target: { value: String(value) } }),
  mapping = () =>
    within(screen.getByRole('list', { name: 'Notes and pads' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  alerts = () => screen.queryAllByRole('alert').map((alert) => alert.textContent),
  rows = () => screen.queryAllByRole('group', { name: /^Recording .* of \d+$/ }),
  isFrom = (group: HTMLElement, note: number) => !!group.textContent?.includes(`(MIDI ${note}).`),
  row = (note: number, nth = 0) => within(rows().filter((group) => isFrom(group, note))[nth]),
  selected = () =>
    screen
      .queryAllByLabelText(/^Select .* of \d+$/)
      .map((control) => (control as HTMLInputElement).checked),
  startProblem = () => document.querySelector('[data-start-problem]')?.textContent ?? '',
  silentPads = () => screen.queryByRole('region', { name: 'Silent notes' })?.textContent ?? '',
  /** What is told beside Start, and what the line tells that the settings are behind. */
  plan = () => document.querySelector('[data-studio-range-summary]')?.textContent ?? '',
  closedLine = () => advanced().querySelector('summary')!.textContent;

/** The buttons for recordings with a problem, in their row or, once they were removed, below. */
const AGAIN = /^Record (?!the ).* again$/;
const retry = (pad: number) =>
  screen
    .getAllByRole('button', { name: AGAIN })
    .find((found) =>
      found.closest('[data-take-row]')
        ? found.closest('[data-take-row]')!.querySelector(`[data-pad-take="${pad}"]`)
        : found.textContent!.startsWith(`Record pad ${pad}, `),
    )!;

/** Opens the recorder, puts these sounds on pads first, and shows the automatic recording. */
function open(
  loaded: Array<[number, string, number]> = [],
  target: RecordingTarget = { kind: 'drum' },
  onLoaded?: () => void,
) {
  let show!: (isOpen: boolean) => void;
  function Recorder() {
    const [isOpen, setOpen] = useState(false);
    show = (next) => act(() => setOpen(next));
    return (
      <RecordingModal
        isOpen={isOpen}
        onClose={() => setOpen(false)}
        instrument="drum"
        start="one"
        target={target}
      />
    );
  }
  render(
    <StrictMode>
      <AppContextProvider>
        <Probe />
        <Recorder />
      </AppContextProvider>
    </StrictMode>,
  );
  for (const sound of loaded) load(...sound);
  onLoaded?.();
  show(true);
  return { user: userEvent.setup(), show: (isOpen: boolean) => show(isOpen) };
}
const advanced = () => document.querySelector<HTMLDetailsElement>('details[data-advanced]')!;
/** Lets the app play the notes, and shows all settings. */
async function choose(user: User) {
  await user.click(button('Let the app play the notes'));
  advanced().open = true;
}
/** Hears the test note, which is not counted afterwards, whatever the instrument does later. */
async function hear(user: User) {
  const later = { silent, lost, clipped, hold, inputRate };
  silent = lost = clipped = new Set();
  hold = undefined;
  inputRate = RATE;
  await hearTestNote(user);
  ({ silent, lost, clipped, hold, inputRate } = later);
  midi.outputs[0].send.mockClear();
  devicesUsed.length = 0;
}
const isHeard = () => /^This is the right/.test(start().textContent ?? '');
async function openKit(
  pads: number,
  loaded?: Array<[number, string, number]>,
  target?: RecordingTarget,
) {
  const view = open(loaded, target);
  await choose(view.user);
  await hear(view.user);
  set('Number of pads', pads);
  return view;
}
async function finished(takes: number) {
  await waitFor(() => expect(start()).toBeEnabled());
  expect(rows()).toHaveLength(takes);
}
async function run(user: User, takes: number) {
  if (!isHeard()) await hear(user);
  await user.click(start());
  await finished(takes);
}
async function add(user: User) {
  await user.click(addButton());
  await waitFor(() => expect(screen.queryByText('Adding the sounds…')).toBeNull());
}
/** Pad and length of everything the device will play. */
async function exported() {
  const state = {
      ...context.state,
      drumSettings: { ...context.state.drumSettings, sampleRate: 0, bitDepth: 0 },
    },
    zip = await JSZip.loadAsync(await (await generateDrumPatch(state, 'Kit')).arrayBuffer()),
    patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ lokey: number; hikey: number; framecount: number }>;
    };
  return patch.regions
    .map(({ lokey, framecount }) => [lokey - 52, framecount])
    .sort(([a], [b]) => a - b);
}
const kit = (...pairs: Array<[pad: number, note: number]>) =>
  pairs.map(([pad, note]) => [pad, framesOf(note)]);

const KEY = 'op-patchstudio:auto-sampling-drums:v1';
let stored: Record<string, string>;
const saved = () =>
  JSON.parse(
    vi
      .mocked(localStorage.setItem)
      .mock.calls.filter(([key]) => key === KEY)
      .at(-1)![1],
  ).routes.custom;
function remember(route: Record<string, unknown> = {}, settings: Record<string, unknown> = {}) {
  const custom = {
    audioDeviceId: '',
    outputId: 'virtual',
    pads: 16,
    layout: { inOrder: true },
    ...route,
    settings: { startNote: 36, velocity: 100, channel: 1, holdSeconds: 0, tailSeconds: 0, settleSeconds: 0, ...settings }, // prettier-ignore
  };
  const { layout } = custom,
    other = { layout };
  stored[KEY] = JSON.stringify({
    profile: 'custom',
    routes: { custom, 'nina-digitakt': other, ableton: other },
  });
}
beforeEach(() => {
  stored = {};
  remember();
  vi.mocked(localStorage.getItem).mockImplementation((key) => stored[key] ?? null);
  vi.mocked(localStorage.setItem).mockClear();
  vi.stubGlobal('AudioWorkletNode', class {});
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(),
    enumerateDevices: vi.fn().mockResolvedValue([
      { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' },
      { kind: 'audioinput', deviceId: 'line', label: 'Line in' },
    ]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  silent = new Set();
  lost = new Set();
  clipped = new Set();
  hold = undefined;
  inputRate = RATE;
  inputError = undefined;
  onPrepared = undefined;
  sequence = 0;
  devicesUsed.length = 0;
  compareWithSentNote.mockClear();
  midi.outputs[0].send.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('recording a drum kit', () => {
  it('shows which note goes to which pad, and starts with notes from 36', async () => {
    stored = {};
    const { user } = open();
    await choose(user);
    expect(screen.getByRole('radio', { name: /^In order/ })).toBeChecked();
    expect(closedLine()).toBe('Advanced standard settings');
    expect(field('First note').value).toBe('36');
    expect(field('Number of pads').value).toBe('24');
    expect(field('First pad').value).toBe('1');
    expect(mapping()).toHaveLength(24);
    expect(mapping()[0]).toMatch(/^Pad 1.*MIDI 36.*empty/);
    expect(mapping()[23]).toMatch(/^Pad 24.*MIDI 59.*empty/);
    expect(plan()).toMatch(/^Notes C1 to B2 go to pads 1 to 24, in order\. At most about/);
    set('Number of pads', 16);
    set('First pad', 9);
    set('First note', 60);
    expect(mapping()[0]).toMatch(/^Pad 9.*MIDI 60/);
    expect(mapping()[15]).toMatch(/^Pad 24.*MIDI 75/);
  });

  it.each([
    ['C3', 'C1 to B2'],
    ['C4', 'C2 to B3'],
  ] as const)(
    'tells the notes beside Start as the user knows them, with %s',
    async (mapped, told) => {
      stored = {};
      const { user } = open();
      dispatch({ type: 'SET_MIDI_NOTE_MAPPING', payload: mapped });
      await choose(user);
      expect(plan()).toContain(`Notes ${told} go to pads 1 to 24, in order.`);
      set('Number of pads', 1);
      expect(plan()).toContain(`Note ${told.slice(0, 2)} goes to pad 1.`);
      expect(closedLine()).toBe('Advanced 1 changed');
      await user.click(screen.getByRole('radio', { name: /^Match the OP-XY layout/ }));
      expect(plan()).toContain(
        `24 pads, OP-XY layout: each pad gets the note of its own sound, such as ${told.slice(0, 2)} for pad 1, kick.`,
      );
    },
  );

  it.each([
    ['in order', { inOrder: true }, /^In order/, 'Advanced standard settings'],
    [
      'the layout of the OP-XY',
      { inOrder: false },
      /^Match the OP-XY layout/,
      'Advanced 1 changed',
    ],
    ['no choice at all', undefined, /^In order/, 'Advanced standard settings'],
  ])('keeps the choice of a saved setup: %s', async (_, layout, name, line) => {
    stored[KEY] = JSON.stringify({ profile: 'custom', routes: { custom: { layout } } });
    const { user } = open();
    await choose(user);
    expect(screen.getByRole('radio', { name })).toBeChecked();
    expect(closedLine()).toBe(line);
  });

  it('leaves the pad of a silent note alone, and the others where they belong', async () => {
    silent.add(37);
    const { user } = await openKit(4);
    await run(user, 3);
    expect(notesOn()).toEqual([36, 37, 38, 39]);
    expect(silentPads()).toMatch(/pad 2, .*MIDI 37/);
    expect(silentPads()).not.toMatch(/MIDI 36/);
    expect(alerts()).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    await add(user);
    const added = kit([1, 36], [3, 38], [4, 39]);
    expect(await exported()).toEqual(added);
    dispatch({ type: 'UNDO' });
    expect(context.state.drumSamples.some((pad) => pad?.isLoaded)).toBe(false);
    dispatch({ type: 'REDO' });
    expect(await exported()).toEqual(added);
  });

  it('fills all 24 pads', async () => {
    const { user } = await openKit(24);
    await run(user, 24);
    await add(user);
    expect(await exported()).toEqual(
      kit(...Array.from({ length: 24 }, (_, i): [number, number] => [i + 1, 36 + i])),
    );
  });

  it('does not shift anything when a take is removed or not selected', async () => {
    const { user } = await openKit(4);
    await run(user, 4);
    await user.click(row(36).getByRole('button', { name: /^Remove .* of \d+$/ }));
    await user.click(row(38).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await add(user);
    expect(await exported()).toEqual(kit([2, 37], [4, 39]));
    expect(rows()).toHaveLength(1);
  });

  it.each([
    ['16 notes past 127', 'First note', 120, 36, /MIDI 127/],
    ['16 pads past 24', 'First pad', 20, 1, /past pad 24/],
  ])('refuses %s, and does not choose another number', async (_, label, value, fits, message) => {
    const { user } = open();
    await choose(user);
    expect(field('Number of pads').value).toBe('16');
    set(label, value);
    expect(field('Number of pads').value).toBe('16');
    // It is told beside Start, before anything was pressed.
    expect(startProblem()).toMatch(message);
    expect(start()).toBeDisabled();
    advanced().open = false;
    await user.click(button('Open it'));
    expect(field(label)).toHaveFocus();
    expect(field(label).closest('details')).toHaveAttribute('open');
    set(label, fits);
    await user.tab();
    expect(startProblem()).toBe('');
    expect(mapping()).toHaveLength(16);
    expect(saved().pads).toBe(16);
  });

  it('cuts a remembered number to what fits when it is loaded, and still remembers it', async () => {
    remember({}, { startNote: 120 });
    const { user } = open([], { kind: 'drum', padIndex: 19 });
    await choose(user);
    expect(field('First pad').value).toBe('20');
    expect(field('Number of pads').value).toBe('5');
    expect(saved().pads).toBe(16);
    set('First pad', 1);
    expect(field('Number of pads').value).toBe('5');
    await user.selectOptions(field('Saved setup'), 'ableton');
    expect(field('Number of pads').value).toBe('24');
    await user.selectOptions(field('Saved setup'), 'custom');
    expect(field('Number of pads').value).toBe('8');
  });

  it.each([
    ['notes past 127', { 'First note': 120, 'Number of pads': 9 }, /MIDI 127/],
    ['pads past 24', { 'First pad': 20, 'Number of pads': 6 }, /past pad 24/],
    [
      'pads and notes past both',
      { 'First pad': 21, 'First note': 126, 'Number of pads': 8 },
      /past pad 24, .* past MIDI 127, .*Record at most 2, /,
    ],
  ])('refuses %s before a message is sent, and stops saying so', async (_, values, message) => {
    const { user } = await openKit(4);
    for (const [label, value] of Object.entries(values)) set(label, value);
    fireEvent.click(start());
    expect(startProblem()).toMatch(message);
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    expect(devicesUsed).toEqual([]);
    set('Number of pads', 2);
    expect(startProblem()).toBe('');
    expect(alerts()).toEqual([]);
    await run(user, 2);
  });

  it.each([
    ['First note', '128', /First note.*whole number from 0 to 127/],
    ['First note', '', /First note.*0 to 127/],
    ['First note', '36.5', /First note.*whole number/],
    ['Number of pads', '25', /Number of pads.*1 to 24/],
    ['Number of pads', '0', /Number of pads.*1 to 24/],
    ['First pad', '25', /First pad.*1 to 24/],
    ['Velocity', '200', /Velocity.*1 to 127/],
    ['MIDI channel', '17', /MIDI channel.*1 to 16/],
    ['Hold duration', '18', /Hold duration.*0 to 17\.9/],
    ['Release tail', '-1', /Release tail.*0 to 17\.9/],
  ])('refuses %s “%s” as it was typed, and changes nothing', async (label, typed, message) => {
    const { user } = await openKit(2);
    const before = field(label).value;
    field(label).focus();
    fireEvent.change(field(label), { target: { value: typed } });
    fireEvent.blur(field(label));
    expect(field(label).value).toBe(typed);
    expect(field(label)).toBeInvalid();
    expect(field(label)).toHaveAccessibleDescription(message);
    // No other plan is shown than the one that was typed.
    if (/First|pads/.test(label))
      expect(screen.queryByRole('list', { name: 'Notes and pads' })).toBeNull();
    else expect(mapping()).toHaveLength(2);
    fireEvent.click(button('Play a test note'));
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(message)]);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    expect(devicesUsed).toEqual([]);
    fireEvent.change(field(label), { target: { value: before } });
    expect(alerts()).toEqual([]);
    expect(field(label)).toBeValid();
    await run(user, 2);
  });

  it('records no note again either while a number is refused', async () => {
    silent = new Set([37]);
    clipped = new Set([36]);
    const { user } = await openKit(2);
    await run(user, 1);
    set('Velocity', 200);
    midi.outputs[0].send.mockClear();
    fireEvent.click(retry(1));
    for (const name of ['Record the silent note again', 'Play a test note'])
      fireEvent.click(button(name));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    expect(alerts().join()).toMatch(/Velocity.*1 to 127/);
    // Another routing example brings its own numbers.
    await user.selectOptions(field('Saved setup'), 'ableton');
    expect(field('Velocity').value).toBe('100');
    expect(alerts().join()).not.toMatch(/Velocity/);
  });

  it.each([
    ['notes past 127', 'First note', 127, /MIDI 127/],
    ['pads past 24', 'First pad', 24, /past pad 24/],
  ])('records no note again either while the kit has %s', async (_, label, value, message) => {
    silent = new Set([37]);
    clipped = new Set([36]);
    const { user } = await openKit(2);
    await run(user, 1);
    const before = field(label).value;
    const reasons = () => alerts().filter((text) => !/clipped/.test(text!));
    midi.outputs[0].send.mockClear();
    for (const again of [() => retry(1), () => button('Record the silent note again')]) {
      set(label, value);
      expect(reasons()).toEqual([]);
      await user.click(again());
      await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
      expect(midi.outputs[0].send).not.toHaveBeenCalled();
      expect(reasons()).toEqual([expect.stringMatching(message)]);
      set(label, Number(before));
      expect(reasons()).toEqual([]);
    }
    silent.clear();
    await user.click(button('Record the silent note again'));
    await finished(2);
    expect(notesOn()).toEqual([37]);
  });

  it.each([
    ['First note', ''],
    ['First note', '-'],
    ['First note', '1e'],
    ['Hold duration', ''],
    ['Release tail', ' '],
    ['Between-note settling', ''],
  ])('shows the stored 0 of %s after “%s” and a change of profile', async (label, typed) => {
    remember({}, { startNote: 0 });
    const { user } = await openKit(2);
    const profile = (name: string) => user.selectOptions(field('Saved setup'), name);
    await profile('ableton');
    set(label, 3);
    fireEvent.change(field(label), { target: { value: typed } });
    expect(field(label)).toBeInvalid();
    await profile('custom');
    expect(field(label).value).toBe('0');
    expect(field(label)).toBeValid();
    // As it is stored, not as a number was typed for another profile.
    fireEvent.change(field(label), { target: { value: '00' } });
    await profile('ableton');
    expect(field(label).value).toBe('3');
    await profile('custom');
    expect(field(label).value).toBe('0');
  });

  it('says beside Start when the times are too long together, and opens one of them', async () => {
    remember({}, { holdSeconds: 9, tailSeconds: 9, readinessTimeoutSeconds: 2 });
    const { user } = open();
    await choose(user);
    expect(startProblem()).toBe('');
    await hear(user);
    set('Audio readiness timeout', 4);
    expect(field('Audio readiness timeout')).toBeValid();
    expect(startProblem()).toMatch(
      /^Hold duration, Release tail and Audio readiness timeout are 22 seconds together\. They must fit within the 20 seconds /,
    );
    fireEvent.click(button('Play a test note'));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    advanced().open = false;
    await user.click(button('Open it'));
    expect(field('Hold duration')).toHaveFocus();
    expect(advanced()).toHaveAttribute('open');
    await user.clear(field('Hold duration'));
    await user.type(field('Hold duration'), '0');
    await user.tab();
    expect(startProblem()).toBe('');
  });

  it('says before the run that the takes would not fit', async () => {
    const { user } = await openKit(24);
    await run(user, 24);
    set('First note', 60);
    await hear(user);
    await user.click(start());
    expect(alerts()).toEqual([
      expect.stringMatching(
        /no room for 24 notes.*at most 32 recordings fit here, and there are 24 now/,
      ),
    ]);
    expect(notesOn()).toEqual([]);
  });

  it('records a double click once', async () => {
    await openKit(2);
    const pressed = start();
    act(() => {
      pressed.click();
      pressed.click();
    });
    await finished(2);
    expect(notesOn()).toEqual([36, 37]);
    fireEvent.click(addButton());
    fireEvent.click(addButton());
    await waitFor(() => expect(rows()).toHaveLength(0));
    dispatch({ type: 'UNDO' });
    expect(context.state.drumSamples.some((pad) => pad?.isLoaded)).toBe(false);
  });

  it('asks nothing about keys and listens for no wrong note', async () => {
    // What a multisample would be warned about, with a proposal to move the takes.
    compareWithSentNote.mockResolvedValue({ kind: 'different', heardNote: 24, semitones: -12, cents: 0 }); // prettier-ignore
    const { user } = await openKit(4);
    await run(user, 4);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(compareWithSentNote).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/^Note number of/)).toBeNull();
    expect(screen.queryByLabelText(/^Assign key/)).toBeNull();
    expect(screen.queryByLabelText('Highest note')).toBeNull();
    expect(screen.queryByLabelText('Note step')).toBeNull();
    expect(document.querySelector('[data-takes-without-key]')?.textContent).toBe('');
    expect(document.querySelector('.studio-note-suggestion')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Notes that differ' })).toBeNull();
    expect(screen.queryByText(/octave|semitone/)).toBeNull();
    expect(document.querySelector('.studio-heard-announcement')?.textContent).toBe('');
  });
});

describe('pads that already have a sound', () => {
  const snare: [number, string, number] = [2, 'snare.wav', 900];
  const keep = () => screen.getByRole('radio', { name: /^Keep/ }) as HTMLInputElement,
    replace = () => screen.getByRole('radio', { name: /^Replace/ }) as HTMLInputElement;

  it('are asked about, with neither answer chosen', async () => {
    const { user } = await openKit(3, [snare]);
    expect([keep().checked, replace().checked]).toEqual([false, false]);
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(/pad 2, which already has a sound/)]);
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    await user.click(keep());
    expect(alerts()).toEqual([]);
  });

  it('are not asked about when none is in the range', async () => {
    const { user } = await openKit(1, [snare]);
    expect(screen.queryByRole('radio', { name: /^Keep/ })).toBeNull();
    await run(user, 1);
  });

  it('are not played when they are kept, and the text says which', async () => {
    const { user } = await openKit(3, [snare]);
    await user.click(keep());
    expect(mapping()[1]).toMatch(/snare\.wav.*kept/);
    expect(screen.getByText(/not recorded/).textContent).toMatch(/Pad 2 keeps/);
    await run(user, 2);
    expect(notesOn()).toEqual([36, 38]);
    await add(user);
    expect(await exported()).toEqual([
      [1, framesOf(36)],
      [2, 900],
      [3, framesOf(38)],
    ]);
  });

  it('get the new sound when that was chosen, and the old one waits unassigned', async () => {
    const { user } = await openKit(3, [snare]);
    await user.click(replace());
    expect(mapping()[1]).toMatch(/snare\.wav.*replaced/);
    await run(user, 3);
    expect(row(37).getByRole('checkbox', { name: /^Replace/ })).toBeChecked();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37], [3, 38]));
    expect(context.state.drumSamples[24]).toMatchObject({ name: 'snare.wav', isAssigned: false });
    dispatch({ type: 'UNDO' });
    expect(await exported()).toEqual([[2, 900]]);
    expect(context.state.drumSamples).toHaveLength(24);
  });

  it('can be decided about differently for one take', async () => {
    const { user } = await openKit(3, [snare]);
    await user.click(replace());
    await run(user, 3);
    await user.click(row(37).getByRole('checkbox', { name: /^Replace/ }));
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/Pad 2 already has a sound/)]);
    expect(context.state.drumSamples.filter((pad) => pad?.isLoaded)).toHaveLength(1);
    await user.click(row(37).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    expect(alerts()).toEqual([]);
    await add(user);
    expect(await exported()).toEqual([
      [1, framesOf(36)],
      [2, 900],
      [3, framesOf(38)],
    ]);
  });

  it('have to be chosen again when another sound is there before the run', async () => {
    const { user } = await openKit(3, [snare]);
    await user.click(replace());
    load(2, 'other.wav', 901);
    expect(replace().checked).toBe(false);
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(/pad 2/)]);
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
  });

  it('that changed after the run keep all takes from being added until it is decided', async () => {
    const { user } = await openKit(3);
    await run(user, 3);
    load(2, 'late.wav', 902);
    load(3, 'later.wav', 903);
    await user.click(addButton());
    expect(alerts()).toEqual([
      expect.stringMatching(/No recordings were added.*Pads 2 and 3 have changed/),
    ]);
    expect(await exported()).toEqual([
      [2, 902],
      [3, 903],
    ]);
    expect(rows()).toHaveLength(3);
    await user.click(row(37).getByRole('checkbox', { name: /^Replace “late\.wav”/ }));
    expect(alerts()).toEqual([expect.stringMatching(/Pad 3 has changed/)]);
    // The sound on pad 3 is taken away again, so nothing is left to decide about it.
    dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: 2 });
    expect(alerts()).toEqual([]);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37], [3, 38]));
  });

  it('and are emptied after the run need no answer any more', async () => {
    const { user } = await openKit(2, [snare]);
    await user.click(replace());
    await run(user, 2);
    dispatch({ type: 'CLEAR_DRUM_SAMPLE', payload: 1 });
    expect(row(37).queryByRole('checkbox', { name: /^Replace/ })).toBeNull();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('that change while the takes are being prepared refuse all of them, until it is decided', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    fireEvent.click(addButton());
    load(2, 'late.wav', 902);
    expect(await screen.findByText(/No recordings were added.*Pad 2 has changed/)).toBeVisible();
    expect(await exported()).toEqual([[2, 902]]);
    await user.click(row(37).getByRole('checkbox', { name: /^Replace/ }));
    expect(screen.queryByText(/No recordings were added/)).toBeNull();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('are looked at again when Undo and Redo change them while the takes wait', async () => {
    const { user } = await openKit(2, [snare]);
    await user.click(replace());
    await run(user, 2);
    dispatch({ type: 'UNDO' });
    expect(row(37).queryByRole('checkbox', { name: /^Replace/ })).toBeNull();
    dispatch({ type: 'REDO' });
    // Exactly the sound that was agreed to is back.
    expect(row(37).getByRole('checkbox', { name: /^Replace/ })).toBeChecked();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });
});

describe('the name of a recording for a pad', () => {
  const names = () =>
    screen.queryAllByLabelText(/^Name of \d/).map((input) => (input as HTMLInputElement).value);
  it('is that of the pad, and a retry keeps what the user wrote', async () => {
    remember({ layout: { inOrder: false, leftOut: [...Array(24).keys()].filter((pad) => ![2, 8].includes(pad)) } }); // prettier-ignore
    clipped = new Set([42]);
    const { user } = open();
    await choose(user);
    await run(user, 2);
    expect(names()).toEqual(['Snare', 'Closed hi-hat']);
    fireEvent.change(row(42).getByLabelText(/^Name of \d/), { target: { value: 'Tss' } });
    clipped = new Set();
    await user.click(retry(9));
    await finished(2);
    expect(names()).toEqual(['Snare', 'Tss']);
    await add(user);
    expect(context.state.drumSamples.map((sound) => sound?.name).filter(Boolean)).toEqual([
      'Snare.opfloat',
      'Tss.opfloat',
    ]);
  });
  it('is that of the note when the notes go to the pads in order', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    expect(names()).toEqual(['C1', 'C#1']);
  });
});

describe('the latest answer about the sound on a pad', () => {
  const snare: [number, string, number] = [2, 'snare.wav', 900];
  const radio = (name: RegExp) => screen.getByRole('radio', { name }) as HTMLInputElement,
    tick = (note = 37, nth = 0) => row(note, nth).getByRole('checkbox', { name: /^Replace/ }),
    remove = (user: User, note = 37, nth = 0) =>
      user.click(row(note, nth).getByRole('button', { name: /^Remove .* of \d+$/ }));
  /** Pads 1 and 2, where pad 2 has a sound that is to be replaced. */
  async function replacing() {
    const { user } = await openKit(2, [snare]);
    await user.click(radio(/^Replace/));
    return user;
  }
  /** Adding is refused because of pad 2, and its sound is still there. */
  async function isAskedAgain(user: User) {
    expect(tick()).not.toBeChecked();
    if (
      !(row(37).getByRole('checkbox', { name: /^Select .* of \d+$/ }) as HTMLInputElement).checked
    )
      await user.click(row(37).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/Pad 2 already has a sound/)]);
    expect(context.state.drumSamples[1]).toMatchObject({ name: 'snare.wav' });
  }

  it('holds for the retry of a take that was removed since', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    await user.click(tick());
    await remove(user);
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    await isAskedAgain(user);
  });

  it('holds for the retry of a take that is there', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    await user.click(tick());
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    await isAskedAgain(user);
  });

  it('is the same in the kit and in review, and a retry keeps it', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    for (const [choice, ticked] of [
      [/^Keep/, false],
      [/^Replace/, true],
      [/^Keep/, false],
    ] as const) {
      await user.click(radio(choice));
      expect(tick().matches(':checked')).toBe(ticked);
    }
    await user.click(row(37).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await user.click(addButton());
    expect(alerts().at(-1)).toMatch(/Pad 2 already has a sound/);
    expect(await exported()).toEqual([[2, 900]]);
    // Its note is skipped, as the answer says, until something else is chosen in either place.
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
    await user.click(tick());
    const place = rows().findIndex((group) => isFrom(group, 37));
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    expect(isFrom(rows()[place], 37)).toBe(true);
    expect(tick()).toBeChecked();
  });

  it.each([
    ['silent', 'Silent notes', 'Record the 2 silent notes again', 'Record the silent note again'],
    ['lost', 'Unfinished notes', 'Record the 2 missing notes', 'Record the missing note'],
  ])(
    'to keep leaves its %s note out when notes are recorded again',
    async (kind, region, two, one) => {
      const { user } = await openKit(3, [snare]);
      await user.click(radio(/^Replace/));
      if (kind === 'silent') silent = new Set([37, 38]);
      else lost = new Set([37]);
      await run(user, 1);
      const told = () => screen.queryByRole('region', { name: region })?.textContent ?? '';
      expect(button(two)).toBeVisible();
      expect(told()).toMatch(/pad 2, .*pad 3, /);
      await user.click(radio(/^Keep/));
      expect(told()).not.toMatch(/pad 2/);
      silent = new Set();
      lost = new Set();
      midi.outputs[0].send.mockClear();
      await user.click(button(one));
      await finished(2);
      expect(notesOn()).toEqual([38]);
      expect(told()).toBe('');
      // It was left out, not recorded.
      await user.click(radio(/^Replace/));
      await user.click(button(one));
      await finished(3);
      expect(notesOn()).toEqual([38, 37]);
      expect(told()).toBe('');
      await add(user);
      expect(await exported()).toEqual(kit([1, 36], [2, 37], [3, 38]));
    },
  );

  it('is asked for before notes go to pads that are not shown any more', async () => {
    silent = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 1);
    load(2, 'late.wav', 902);
    set('First pad', 9);
    midi.outputs[0].send.mockClear();
    await user.click(button('Record the silent note again'));
    expect(alerts()).toEqual([
      expect.stringMatching(/pad 2, which already has a sound.*Set First pad and Number of pads/),
    ]);
    expect(notesOn()).toEqual([]);
    set('First pad', 1);
    expect(alerts()).toEqual([expect.not.stringMatching(/Set First pad/)]);
    await user.click(radio(/^Replace/));
    expect(alerts()).toEqual([]);
    silent = new Set();
    await user.click(button('Record the silent note again'));
    await finished(2);
    expect(notesOn()).toEqual([37]);
  });

  it('to keep holds for a take in review that is added without a retry', async () => {
    const user = await replacing();
    await run(user, 2);
    await user.click(radio(/^Keep/));
    await isAskedAgain(user);
  });

  it('is one answer for two takes that are meant for the pad', async () => {
    const user = await replacing();
    await run(user, 2);
    await run(user, 4);
    await user.click(tick(37, 1));
    expect([tick(37, 0), tick(37, 1)].map((box) => box.matches(':checked'))).toEqual([
      false,
      false,
    ]);
    expect(radio(/^Replace/).checked).toBe(false);
    await user.click(tick(37, 0));
    expect(tick(37, 1)).toBeChecked();
    expect(radio(/^Replace/).checked).toBe(true);
    await user.click(radio(/^Keep/));
    expect(tick(37, 0)).not.toBeChecked();
    expect(tick(37, 1)).not.toBeChecked();
  });

  it('is only about the sound that is there now', async () => {
    const user = await replacing();
    await run(user, 2);
    load(2, 'other.wav', 901);
    expect(tick()).not.toBeChecked();
    await user.click(radio(/^Replace/));
    expect(tick()).toBeChecked();
    await user.click(radio(/^Keep/));
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/Pad 2 already has a sound/)]);
    await user.click(tick());
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
    expect(context.state.drumSamples.slice(24)).toMatchObject([{ name: 'other.wav' }]);
  });

  it('says nothing about a sound that was not there when it was given', async () => {
    const { user } = await openKit(3, [[3, 'hat.wav', 901], snare]);
    await user.click(radio(/^Replace/));
    await run(user, 3);
    dispatch({ type: 'UNDO' });
    await user.click(radio(/^Keep/));
    dispatch({ type: 'REDO' });
    expect(tick(37)).toBeChecked();
    expect(tick(38)).not.toBeChecked();
  });

  it('cannot be changed while a retry is being recorded', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    let go = () => {};
    hold = new Promise((resolve) => (go = resolve));
    await user.click(retry(2));
    await waitFor(() => expect(notesOn()).toHaveLength(3));
    expect(radio(/^Keep/)).toBeDisabled();
    expect(tick()).toBeDisabled();
    go();
    await finished(2);
  });

  it('is asked for by a retry after Undo, also when its first take is still there', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    clipped = new Set();
    await run(user, 4);
    await user.click(row(36, 1).getByRole('button', { name: /^Remove .* of \d+$/ }));
    await add(user);
    dispatch({ type: 'UNDO' });
    expect(context.state.drumSamples[1]).toMatchObject({ name: 'snare.wav' });
    await user.click(retry(2));
    await finished(1);
    await isAskedAgain(user);
  });

  it('is still to replace when only the take was removed', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    await remove(user);
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    expect(tick()).toBeChecked();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('can be given in review, and holds after that take is gone', async () => {
    clipped = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 2);
    load(2, 'late.wav', 902);
    await user.click(tick());
    await remove(user);
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    expect(tick()).toBeChecked();
  });

  it('can be to keep the sound, chosen for the next run', async () => {
    clipped = new Set([37]);
    const user = await replacing();
    await run(user, 2);
    await remove(user);
    await user.click(radio(/^Keep/));
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
    midi.outputs[0].send.mockClear();
    await run(user, 2);
    expect(notesOn()).toEqual([36]);
    expect(await exported()).toEqual([[2, 900]]);
  });

  it.each([
    ['silent', 'Record the silent note again'],
    ['lost', 'Record the missing note'],
  ])('holds for a %s note that is recorded again', async (kind, again) => {
    const user = await replacing();
    await run(user, 2);
    if (kind === 'silent') silent = new Set([37]);
    else lost = new Set([37]);
    await run(user, 3);
    await user.click(tick());
    await remove(user);
    silent = new Set();
    lost = new Set();
    midi.outputs[0].send.mockClear();
    await user.click(button(again));
    expect(alerts()).toEqual([expect.stringMatching(/pad 2, which already has a sound/)]);
    expect(notesOn()).toEqual([]);
    await user.click(radio(/^Replace/));
    expect(alerts()).toEqual([]);
    await user.click(button(again));
    await finished(3);
    expect(tick()).toBeChecked();
  });

  it('holds for a new run, which asks before it starts', async () => {
    const user = await replacing();
    await run(user, 2);
    await user.click(tick());
    expect([radio(/^Keep/).checked, radio(/^Replace/).checked]).toEqual([false, false]);
    midi.outputs[0].send.mockClear();
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(/pad 2, which already has a sound/)]);
    expect(notesOn()).toEqual([]);
  });

  it('is used up when a take was added, also after Undo', async () => {
    const user = await replacing();
    await run(user, 2);
    silent = new Set([37]);
    await run(user, 3);
    await add(user);
    dispatch({ type: 'UNDO' });
    expect(context.state.drumSamples[1]).toMatchObject({ name: 'snare.wav' });
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(/pad 2, which already has a sound/)]);
    silent = new Set();
    midi.outputs[0].send.mockClear();
    await user.click(button('Record the silent note again'));
    expect(alerts().join()).toMatch(/pad 2, which already has a sound/);
    expect(notesOn()).toEqual([]);
  });

  it('is forgotten when the recorder is closed', async () => {
    const { user, show } = await openKit(2, [snare]);
    await user.click(radio(/^Replace/));
    show(false);
    show(true);
    await choose(user);
    set('Number of pads', 2);
    expect([radio(/^Keep/).checked, radio(/^Replace/).checked]).toEqual([false, false]);
  });

  it('to keep holds for the sounds that were there, not for more pads', async () => {
    const { user } = await openKit(2, [snare, [4, 'hat.wav', 901]]);
    await user.click(radio(/^Keep/));
    set('Number of pads', 4);
    expect(mapping()[1]).toMatch(/snare\.wav.*kept/);
    expect(mapping()[3]).toMatch(/hat\.wav.*there now/);
    expect(radio(/^Keep/).checked).toBe(false);
    await user.click(start());
    expect(alerts()).toEqual([expect.stringMatching(/pad 4, which already has a sound/)]);
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    await user.click(radio(/^Keep/));
    load(2, 'other.wav', 903);
    expect(radio(/^Keep/).checked).toBe(false);
  });
});

describe('what happened to the takes', () => {
  /** How often a screen reader hears it: here in the recorder, and in the app's notifications. */
  const announced = (text: RegExp) => [
    [...document.querySelectorAll('[role="alert"], [role="status"], [aria-live="polite"]')].filter(
      (region) => text.test(region.textContent!) && region.getAttribute('aria-live') !== 'off',
    ).length,
    context.state.notifications.filter(({ message }) => text.test(message)).length,
  ];

  it('is announced once when they were added', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    await add(user);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(announced(/2 sounds added|2 assigned/)).toEqual([0, 1]);
  });

  it('is announced once when they were refused, here or by the project', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    onPrepared = () => load(2, 'late.wav', 902);
    fireEvent.click(addButton());
    expect(await screen.findByText(/No recordings were added.*Pad 2 has changed/)).toBeVisible();
    expect(announced(/Pad 2 has changed/)).toEqual([0, 1]);
    await user.click(addButton());
    expect(announced(/Pad 2 has changed/)).toEqual([1, 1]);
  });
});

it.each(['while the recording ends', 'between the takes'])(
  'keeps the takes when another project opens %s',
  async (when) => {
    const { user } = await openKit(2);
    await run(user, 2);
    const openOther = () =>
      dispatch({ type: 'RESTORE_SESSION', payload: { ...context.state, drumSamples: [] } });
    if (when === 'between the takes') onPrepared = openOther;
    fireEvent.click(addButton());
    if (when !== 'between the takes') openOther();
    expect(await screen.findByText(/^Another project was opened/)).toBeVisible();
    expect(context.state.drumSamples.filter(({ isLoaded }) => isLoaded)).toEqual([]);

    onPrepared = undefined;
    await user.click(addButton());
    await waitFor(() =>
      expect(context.state.drumSamples.filter(({ isLoaded }) => isLoaded)).toHaveLength(2),
    );
  },
);

describe('after Add', () => {
  const left = () => screen.queryByRole('group', { name: 'What is left' });
  const told = () => context.state.notifications.at(-1)?.message;

  it('closes although a pad stayed silent, which is named before and after', async () => {
    silent = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 1);
    expect(silentPads()).toMatch(/pad 2, C#1 \(MIDI 37\)/);
    await add(user);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(told()).toMatch(/^1 sound added\. Pad 2, C#1 \(MIDI 37\) stayed silent\.$/);
  });

  it('stays and names a note that failed, until that is recorded or the user leaves', async () => {
    lost = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 1);
    await add(user);
    expect(left()).toHaveTextContent(
      /^1 sound added\. Still to be recorded: pad 2, C#1 \(MIDI 37\)\./,
    );
    expect(left()).toHaveFocus();
    lost = new Set();
    await user.click(button('Record the missing note'));
    await finished(1);
    expect(left()).toBeNull();
    await add(user);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('stays when a take needs another try, also after it was removed', async () => {
    clipped = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 2);
    await user.click(row(37).getByRole('button', { name: /^Remove .* of \d+$/ }));
    await add(user);
    expect(left()).toHaveTextContent(/Still to be recorded: pad 2, C#1 \(MIDI 37\)/);
    // Nothing would be lost, so nothing is asked.
    await user.click(button('Leave'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays when the last kit gave nothing at all to hear', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    silent = new Set([36, 37]);
    await run(user, 2);
    await add(user);
    expect(left()).toHaveTextContent(/^2 sounds added\. Still to be recorded: pad 1, .*pad 2, /);
    expect(silentPads()).toMatch(/No note was heard at all/);
  });

  it('tells a kit without any sound apart from a pad that stayed silent in another run', async () => {
    silent = new Set([36, 37, 39]);
    const { user } = await openKit(2);
    await run(user, 0);
    expect(silentPads()).toMatch(/No note was heard at all/);
    set('First pad', 3);
    set('First note', 38);
    await run(user, 1);
    expect(silentPads()).toMatch(/pad 1, .*pad 2, .*pad 4, /);
    expect(silentPads()).not.toMatch(/No note was heard at all/);
    await add(user);
    expect(left()).toHaveTextContent(/^1 sound added\. Pad 4, D#1 \(MIDI 39\) stayed silent\./);
    expect(left()).toHaveTextContent(
      'Still to be recorded: pad 1, C1 (MIDI 36); pad 2, C#1 (MIDI 37).',
    );
  });

  it('stays for a recording that was not selected, and asks before that is lost', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    await user.click(row(37).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await add(user);
    expect(left()).toHaveTextContent('1 sound added. 1 recording is still here.');
    await user.click(button('Leave'));
    expect(screen.getByRole('alertdialog')).toBeVisible();
  });
});

describe('silent and unfinished notes', () => {
  it('that stayed silent can be recorded again on their own', async () => {
    silent = new Set([37, 39]);
    const { user } = await openKit(4);
    await run(user, 2);
    midi.outputs[0].send.mockClear();
    silent = new Set([39]);
    await user.click(button('Record the 2 silent notes again'));
    await finished(3);
    expect(notesOn()).toEqual([37, 39]);
    expect(silentPads()).toMatch(/pad 4/);
    expect(silentPads()).not.toMatch(/pad 2/);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37], [3, 38]));
  });

  it('are the advice to check the instrument when nothing was heard at all', async () => {
    silent = new Set([36, 37]);
    const { user } = await openKit(2);
    let go = () => {};
    const wait = () => (hold = new Promise((resolve) => (go = resolve)));
    void wait();
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([36]));
    const goOn = go;
    void wait();
    goOn();
    await waitFor(() => expect(notesOn()).toEqual([36, 37]));
    // The second note may still be heard.
    expect(silentPads()).toMatch(/pad 1, /);
    expect(silentPads()).not.toMatch(/MIDI channel/);
    go();
    await finished(0);
    expect(silentPads()).toMatch(/MIDI channel/);
    expect(button('Record the 2 silent notes again')).toBeEnabled();
  });

  it('are settled by a new run on the right channel, which that advice led to', async () => {
    silent = new Set([36, 37]);
    const { user } = await openKit(2);
    await run(user, 0);
    expect(silentPads()).toMatch(/MIDI channel/);
    silent = new Set();
    set('MIDI channel', 2);
    await hear(user);
    await user.click(start());
    await finished(2);
    expect(silentPads()).toBe('');
  });

  it('of two instruments are never in one button, and stay when that could not start', async () => {
    const { user } = await openKit(14),
      record = (count: number) => button(`Record the ${count} silent notes again`),
      heard = (note: number) =>
        (silent = new Set(
          Array.from({ length: 24 }, (_, at) => 36 + at).filter((n) => n !== note),
        ));
    heard(36);
    await run(user, 1);
    set('MIDI channel', 2);
    await hear(user);
    heard(37);
    await run(user, 2);
    silent = new Set();
    midi.outputs[0].send.mockClear();
    inputError = 'The input did not open.';
    await user.click(record(13));
    await finished(2);
    expect(alerts()).toEqual(['The input did not open.']);
    // A new kit that did not begin takes nothing from them either, and leaves nothing unfinished.
    await user.click(start());
    await finished(2);
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    expect(notesOn()).toEqual([]);
    inputError = undefined;
    await user.click(record(13));
    await finished(15);
    expect(notesOn()).toHaveLength(13);
    expect(silentPads()).toBe('');
    set('MIDI channel', 1);
    expect(record(13)).toBeInTheDocument();
  });

  it('are not the advice when the run was stopped, although a pad is kept since', async () => {
    silent = new Set([36]);
    const { user } = await openKit(2);
    let go = () => {};
    const wait = () => (hold = new Promise((resolve) => (go = resolve)));
    void wait();
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([36]));
    const goOn = go;
    void wait();
    goOn();
    await waitFor(() => expect(notesOn()).toEqual([36, 37]));
    await user.click(button('Stop recording'));
    go();
    await finished(0);
    expect(silentPads()).toMatch(/pad 1, /);
    expect(silentPads()).not.toMatch(/No note was heard at all/);
    load(2, 'late.wav', 900);
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    expect(silentPads()).not.toMatch(/No note was heard at all/);
  });

  it('are that advice again when nothing was heard the second time either', async () => {
    silent = new Set([36, 37]);
    const { user } = await openKit(2);
    const again = () => user.click(button('Record the 2 silent notes again'));
    await run(user, 0);
    // The input is too fast to keep the takes, which only shows once it is open.
    inputRate = 8_000_000;
    await again();
    await finished(0);
    expect(alerts()).toEqual([expect.stringMatching(/not enough space/)]);
    expect(notesOn()).toEqual([36, 37]);
    expect(silentPads()).toMatch(/No note was heard at all/);
    inputRate = RATE;
    await again();
    await finished(0);
    expect(notesOn()).toEqual([36, 37, 36, 37]);
    expect(silentPads()).toMatch(/No note was heard at all/);
    silent = new Set([37]);
    await again();
    await finished(1);
    expect(silentPads()).toMatch(/pad 2, /);
    expect(silentPads()).not.toMatch(/No note was heard at all/);
    await user.click(button('Record the silent note again'));
    await finished(1);
    // Another note of that run was heard.
    expect(silentPads()).not.toMatch(/No note was heard at all/);
  });

  it('are that advice when what was unfinished stays silent too', async () => {
    silent = new Set([36]);
    lost = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 0);
    expect(silentPads()).not.toMatch(/No note was heard at all/);
    lost = new Set();
    silent = new Set([36, 37]);
    await user.click(button('Record the missing note'));
    await finished(0);
    expect(silentPads()).toMatch(/pad 1, .*pad 2, .*No note was heard at all/);
  });

  it('are unfinished when the recording is lost, which ends the run', async () => {
    silent = new Set([36]);
    lost = new Set([38]);
    const { user } = await openKit(4);
    await run(user, 1);
    expect(notesOn()).toEqual([36, 37, 38]);
    expect(silentPads()).toMatch(/pad 1/);
    expect(silentPads()).not.toMatch(/pad 3/);
    const missing = screen.getByRole('region', { name: 'Unfinished notes' });
    expect(missing.textContent).toMatch(/pad 3, .*pad 4, /);
    expect(missing.textContent).not.toMatch(/pad 1,/);
    expect(alerts().join()).toMatch(/input was lost/);
    lost = new Set();
    silent = new Set([39]);
    midi.outputs[0].send.mockClear();
    await user.click(button('Record the 2 missing notes'));
    await finished(2);
    expect(notesOn()).toEqual([38, 39]);
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    expect(silentPads()).toMatch(/pad 1, .*pad 4, /);
    await add(user);
    expect(await exported()).toEqual(kit([2, 37], [3, 38]));
  });

  it('that are interrupted when they are recorded again are unfinished, not silent', async () => {
    silent = new Set([36, 37]);
    const { user } = await openKit(2);
    await run(user, 0);
    lost = new Set([36]);
    await user.click(button('Record the 2 silent notes again'));
    await finished(0);
    expect(silentPads()).toBe('');
    expect(screen.getByRole('region', { name: 'Unfinished notes' }).textContent).toMatch(
      /pad 1, .*pad 2, /,
    );
  });

  it.each([
    ['in order', { inOrder: true }, [36, 37, 38]],
    [
      'on the layout',
      { inOrder: false, leftOut: Array.from({ length: 21 }, (_, i) => i + 3) },
      [36, 35, 38],
    ],
  ])('go by pad after two interruptions, %s', async (_, layout, [first, second, third]) => {
    remember({ layout, pads: 3 });
    silent = new Set([first]);
    lost = new Set([second]);
    const { user } = open();
    await choose(user);
    await run(user, 0);
    lost = new Set([first]);
    await user.click(button('Record the silent note again'));
    await finished(0);
    expect(screen.getByRole('region', { name: 'Unfinished notes' }).textContent).toMatch(
      /pad 1, .*pad 2, .*pad 3, /,
    );
    silent = new Set();
    lost = new Set();
    midi.outputs[0].send.mockClear();
    await user.click(button('Record the 3 missing notes'));
    await finished(3);
    expect(notesOn()).toEqual([first, second, third]);
  });

  it('that stay silent go by pad, also when one of them was kept for a while', async () => {
    silent = new Set([36, 37, 38]);
    const { user } = await openKit(3);
    await run(user, 0);
    load(2, 'new.wav', 300);
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    await user.click(button('Record the 2 silent notes again'));
    await finished(0);
    await user.click(screen.getByRole('radio', { name: /^Replace/ }));
    expect(silentPads()).toMatch(/pad 1, .*pad 2, .*pad 3, /);
  });

  it('go to the pads of their own run after the settings were changed', async () => {
    silent = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 1);
    silent = new Set();
    set('First pad', 10);
    set('First note', 50);
    // The note that was heard is not in this kit any more.
    expect(button('Record the silent note again')).toBeDisabled();
    await hear(user);
    await user.click(button('Record the silent note again'));
    await finished(2);
    expect(notesOn()).toEqual([37]);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('that failed stay open when other notes are recorded after them, until they are recorded', async () => {
    // Pads 13 to 18 get 48 to 53, and pad 19 gets 54, which fails.
    lost = new Set([54]);
    remember({ pads: 7 }, { startNote: 48 });
    const { user } = open([], { kind: 'drum', padIndex: 12 });
    await choose(user);
    await run(user, 6);
    lost = new Set();
    set('First pad', 1);
    set('Number of pads', 1);
    set('First note', 60);
    await run(user, 7);
    const missing = () => screen.queryByRole('region', { name: 'Unfinished notes' });
    expect(missing()).toHaveTextContent(/MIDI 54/);
    await add(user);
    expect(screen.getByRole('group', { name: 'What is left' })).toHaveTextContent(
      /^7 sounds added\. Still to be recorded: pad 19, .*MIDI 54\)\./,
    );
    await hear(user);
    await user.click(button('Record the missing note'));
    await finished(1);
    expect(missing()).toBeNull();
    await add(user);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect((await exported()).map(([pad]) => pad)).toEqual([1, 13, 14, 15, 16, 17, 18, 19]);
  });

  it('of a kit that was silent throughout stay open after a kit for other pads', async () => {
    silent = new Set([36, 37]);
    const { user } = await openKit(2);
    await run(user, 0);
    set('First pad', 3);
    set('First note', 40);
    await run(user, 2);
    expect(silentPads()).toMatch(/pad 1, .*pad 2, /);
    // It is no advice about the kit that was heard.
    expect(silentPads()).not.toMatch(/No note was heard at all/);
    await add(user);
    expect(screen.getByRole('group', { name: 'What is left' })).toHaveTextContent(
      /^2 sounds added\. Still to be recorded: pad 1, .*pad 2, /,
    );
  });

  it('go to their own pads together, also when two runs played one note for two pads', async () => {
    silent = new Set([36]);
    const { user } = await openKit(1);
    await run(user, 0);
    set('First pad', 3);
    await run(user, 0);
    expect(silentPads()).toMatch(/pad 1, .*pad 3, /);
    silent = new Set();
    midi.outputs[0].send.mockClear();
    await user.click(button('Record the 2 silent notes again'));
    await finished(2);
    expect(notesOn()).toEqual([36, 36]);
    expect(silentPads()).toBe('');
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [3, 36]));
  });

  it('are replaced by a new run for their pads, whatever notes it plays', async () => {
    silent = new Set([36]);
    lost = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 0);
    expect(silentPads()).toMatch(/pad 1/);
    expect(screen.getByRole('region', { name: 'Unfinished notes' })).toHaveTextContent(/pad 2/);
    set('First note', 40);
    await run(user, 2);
    expect(silentPads()).toBe('');
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    await add(user);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('leave nothing behind when the recorder is closed during them and opened again', async () => {
    const { user, show } = await openKit(3);
    let go = () => {};
    hold = new Promise((resolve) => (go = resolve));
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([36]));
    show(false);
    show(true);
    go();
    await choose(user);
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(rows()).toHaveLength(0);
    expect(notesOn()).toEqual([36]);
    expect(silentPads()).toBe('');
    expect(screen.queryByRole('region', { name: 'Unfinished notes' })).toBeNull();
    hold = undefined;
    midi.outputs[0].send.mockClear();
    set('Number of pads', 1);
    await run(user, 1);
    expect(notesOn()).toEqual([36]);
  });

  it('stop where the user stops them', async () => {
    const { user } = await openKit(3);
    let go = () => {};
    hold = new Promise((resolve) => (go = resolve));
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([36]));
    await user.click(button('Stop recording'));
    go();
    await finished(0);
    expect(screen.getByRole('region', { name: 'Unfinished notes' }).textContent).toMatch(
      /pad 1, .*pad 2, .*pad 3, /,
    );
  });
});

describe('a kit after several sounds were recorded', () => {
  /** Has the instrument select a program, and ends there. */
  async function selectAnother() {
    const { severalSounds } = await import('../../audio/recording/severalSounds');
    severalSounds.changeList((list) => ({
      ...list,
      rows: list.rows.map((sound, index) => ({ ...sound, name: `Sound ${index}` })),
    }));
    await act(async () => {
      await severalSounds.start(
        {
          settings: { startNote: 48, endNote: 48, step: 1, velocity: 100, channel: 1, holdSeconds: 0, tailSeconds: 0, settleSeconds: 0, readinessTimeoutSeconds: 1 }, // prettier-ignore
          audioDeviceId: '',
          outputId: 'other',
          midi: {
            isConnected: () => true,
            send: () => severalSounds.stop(),
            onDisconnect: () => () => undefined,
          },
          createCapture: () => ({
            enableInput: async () => true,
            start: () => undefined,
            stop: async () => undefined,
            dispose: async () => undefined,
          }),
          midiNoteMapping: 'C3',
        },
        async () => undefined,
      );
    });
  }

  it.each([
    ['silent', () => (silent = new Set([37])), /^Record the silent note again/],
    ['lost', () => (lost = new Set([37])), 'Record the 2 missing notes'],
    ['clipped', () => (clipped = new Set([37])), AGAIN],
  ] as const)('records a %s note only when its sound is confirmed', async (_, spoil, again) => {
    const { user } = await openKit(3);
    spoil();
    await user.click(start());
    await waitFor(() => expect(start()).toBeEnabled());
    silent = new Set();
    lost = new Set();
    clipped = new Set();
    await selectAnother();
    midi.outputs[0].send.mockClear();
    // Nothing is played before a test note was heard again, and that may be of the next sound.
    expect(button(again)).toBeDisabled();
    expect(start()).toBeDisabled();
    await hear(user);
    await user.click(button(again));
    expect(alerts()).toContainEqual(expect.stringMatching(/^Nothing was recorded, because/));
    expect(notesOn()).toEqual([]);
    const confirm = screen.getByRole('checkbox', { name: /^The right sound is selected/ });
    expect(confirm).toHaveFocus();
    await user.click(confirm);
    await user.click(button(again));
    await waitFor(() => expect(notesOn()).toContain(37));
  });

  it('keeps apart what two sounds left for one pad, also after both were recorded again', async () => {
    const { user } = await openKit(2),
      retries = () => screen.queryAllByRole('button', { name: AGAIN });
    silent = new Set([36]);
    await run(user, 1);
    await selectAnother();
    await hear(user);
    await run(user, 2);
    silent = new Set();
    clipped = new Set([36]);
    await user.click(screen.getByRole('checkbox', { name: /^The right sound is selected/ }));
    await user.click(button('Record the 2 silent notes again'));
    await finished(4);
    for (const remove of screen.getAllByRole('button', { name: /^Remove .* of \d+$/ }).reverse())
      await user.click(remove);
    clipped = new Set();
    await finished(0);
    expect(retries().map((one) => one.textContent)).toEqual([
      expect.stringMatching(/, run 1 of 2 again$/),
      expect.stringMatching(/, run 2 of 2 again$/),
    ]);
    midi.outputs[0].send.mockClear();
    await user.click(retries()[0]);
    await finished(1);
    expect(retries()).toHaveLength(1);
    await user.click(retries()[0]);
    await finished(2);
    expect(notesOn()).toEqual([36, 36]);
    expect(retries()).toEqual([]);
  });
});

describe('the sound check of a kit', () => {
  it('may be silent, and goes on to the next pad', async () => {
    silent = new Set([36]);
    const { user } = await openKit(3);
    midi.outputs[0].send.mockClear();
    expect(screen.queryByRole('button', { name: 'Try the next pad' })).toBeNull();
    await user.click(button('Play a test note'));
    await buttonEnabled('Try the next pad');
    expect(screen.getByText(/Pad 1, .* stayed silent/)).toHaveAttribute('role', 'status');
    expect(alerts()).toEqual([]);
    expect(start()).toBeDisabled();
    await user.click(button('Try the next pad'));
    await screen.findByText(/Sound received from pad 2, /);
    expect(notesOn()).toEqual([36, 37]);
    expect(rows()).toHaveLength(0);
    // It says nothing about what the run will do.
    await run(user, 2);
    expect(notesOn()).toEqual([36, 37, 38]);
  });

  it('is forgotten when its note leaves the kit, and only then', async () => {
    const { user } = await openKit(3, [[3, 'hat.wav', 900]]);
    const passed = () => screen.queryByText(/Sound received from pad 2, /),
      listen = () => screen.queryByRole('button', { name: 'Listen to it' });
    await user.selectOptions(field('Pad for the test note'), '37');
    await user.click(button('Play a test note'));
    await screen.findByText(/Sound received from pad 2, /);
    set('Number of pads', 2);
    // While it is being typed nobody knows the first note.
    fireEvent.change(field('First note'), { target: { value: '' } });
    set('First note', 37);
    expect(passed()).toBeVisible();
    expect(listen()).toBeVisible();
    set('First note', 38);
    expect(passed()).toBeNull();
    expect(listen()).toBeNull();
    set('First note', 37);
    expect(listen()).toBeNull();
  });

  it('is of one pad, and falls when another one is chosen for it', async () => {
    const { user } = await openKit(4),
      pad = () => field('Pad for the test note');
    expect(start()).toBeEnabled();
    // Pads that were not checked say nothing about it.
    set('Number of pads', 3);
    load(3, 'hat.wav', 900);
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    expect(start()).toBeEnabled();
    await user.selectOptions(pad(), '37');
    expect(start()).toBeDisabled();
    expect(screen.queryByText(/Sound received/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
    await user.selectOptions(pad(), '36');
    expect(start()).toBeDisabled();
    await hear(user);
    expect(start()).toBeEnabled();
  });

  it('stays with the pad that was heard when another one comes before it', async () => {
    const { user } = await openKit(4),
      pad = () => field('Pad for the test note').value;
    const changed = () => Number(/(\d+) changed$/.exec(closedLine()!)?.[1]),
      before = changed();
    set('First note', 35);
    expect(pad()).toBe('36');
    expect(start()).toBeEnabled();
    // Another one than the first is a choice too, which the closed line counts.
    expect(changed()).toBe(before + 2);
    await user.selectOptions(field('Pad for the test note'), '35');
    expect(start()).toBeDisabled();
    expect(changed()).toBe(before + 1);
    await hear(user);
    set('First note', 36);
    expect(pad()).toBe('36');
    expect(start()).toBeDisabled();
  });

  it('stays with the pad that was heard when one before it is recorded after all', async () => {
    remember({ layout: { inOrder: false, leftOut: [0] } });
    const { user } = open(),
      pad = () => field('Pad for the test note').value;
    await choose(user);
    expect(pad()).toBe('1');
    await hear(user);
    await user.click(screen.getByRole('checkbox', { name: /^Record pad 1, / }));
    expect(pad()).toBe('1');
    expect(start()).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: /^Record pad 2, / }));
    expect(pad()).toBe('0');
    expect(start()).toBeDisabled();
  });

  it('is not heard when the browser has no way to play it, and can be tried again', async () => {
    const { user } = open();
    await choose(user);
    await user.click(button('Play a test note'));
    await buttonEnabled('Listen to it');
    const create = vi.spyOn(audioContextManager, 'createContext').mockImplementationOnce(() => {
      throw new Error('No more audio contexts.');
    });
    await user.click(button('Listen to it'));
    await screen.findByText('No more audio contexts.');
    await buttonEnabled('Listen to it');
    expect(start()).toBeDisabled();
    create.mockRestore();
    await hear(user);
    expect(start()).toBeEnabled();
  });

  it('is forgotten for a pad that is kept, but what a run told stays', async () => {
    const { user } = await openKit(2);
    await user.click(button('Play a test note'));
    await screen.findByText(/Sound received from pad 1, /);
    await run(user, 2);
    load(1, 'kick.wav', 900);
    expect(button('Listen to it')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
    expect(screen.getByText(/^2 of 2 recorded/)).toBeVisible();
  });

  it.each(['custom', 'nina-digitakt', 'ableton'])(
    'asks for no confirmation that a kit does not have (%s)',
    async (profile) => {
      const { user } = await openKit(2);
      await user.selectOptions(field('Saved setup'), profile);
      set('Number of pads', 2);
      await user.selectOptions(field('Notes go to (MIDI)'), 'virtual');
      if (profile !== 'custom') {
        expect(start()).toBeDisabled();
        expect(document.querySelector('[data-starts-after]')).toHaveTextContent(
          'Play the test note first, then listen to it.',
        );
      }
      for (const label of ['Hold duration', 'Release tail', 'Between-note settling']) set(label, 0);
      await user.click(button('Play a test note'));
      await screen.findByText(/Sound received from pad 1, /);
      const panel = screen.getByRole('group', { name: 'Let the app play the notes' });
      expect(within(panel).queryByText(/\bconfirm\b/i)).toBeNull();
      expect(within(panel).queryByRole('checkbox')).toBeNull();
    },
  );

  it('can use any pad that is recorded, and starts again after the last', async () => {
    const { user } = await openKit(3, [[2, 'snare.wav', 900]]);
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    const pads = () => within(field('Pad for the test note')).getAllByRole('option');
    expect(pads().map((option) => option.textContent)).toEqual([
      expect.stringMatching(/^Pad 1, /),
      expect.stringMatching(/^Pad 3, /),
    ]);
    await user.selectOptions(field('Pad for the test note'), pads()[1]);
    silent = new Set([38]);
    await user.click(button('Play a test note'));
    await screen.findByText(/^Pad 3, .* stayed silent/);
    await buttonEnabled('Try the next pad');
    await user.click(button('Try the next pad'));
    await screen.findByText(/Sound received from pad 1, /);
    expect(notesOn()).toEqual([38, 36]);
  });
});

describe('the name of one sound', () => {
  const names = () =>
      context.state.drumSamples.flatMap((sample, index) =>
        sample?.isLoaded ? [[index + 1, sample.name.replace('.opfloat', '')]] : [],
      ),
    record = async (user: User) => {
      const before = rows().length;
      await user.click(button('Start recording'));
      await buttonEnabled('Stop recording');
      await user.click(button('Stop recording'));
      await waitFor(() => expect(rows()).toHaveLength(before + 1));
    };

  it('is that of the pad where it lands, unless a person has given it one', async () => {
    const { user } = open([[1, 'kick.wav', 900]]);
    await record(user);
    await record(user);
    await record(user);
    await user.click(screen.getAllByRole('button', { name: /^Change / })[1]);
    await user.clear(field('Name of 2 of 3'));
    await user.type(field('Name of 2 of 3'), 'Recording 2');
    await add(user);
    expect(names()).toEqual([
      [1, 'kick.wav'],
      [2, 'Kick alt'],
      // Typed by a person, whatever it is.
      [3, 'Recording 2'],
      [4, 'Snare alt'],
    ]);
    expect(context.state.drumSamples[1].file!.name).toBe('Kick alt.opfloat');
  });

  it('is that of the empty pad that it went to in place of its own', async () => {
    const { user } = open([[1, 'kick.wav', 900]], { kind: 'drum', padIndex: 0 });
    await record(user);
    await user.click(screen.getByRole('radio', { name: 'Choose empty pad' }));
    await add(user);
    expect(names()).toEqual([
      [1, 'kick.wav'],
      [2, 'Kick alt'],
    ]);
  });
});

describe('a take recorded by hand for a pad with a sound', () => {
  const radio = (name: RegExp | string) => screen.getByRole('radio', { name }) as HTMLInputElement,
    byHand = {
      replace: () => radio('Replace'),
      empty: () => radio('Choose empty pad'),
      cancel: () => radio('Keep it'),
    },
    inKit = { keep: () => radio(/^Keep it and/), replace: () => radio(/^Replace it/) };
  /** The recorder is opened for pad 1, which has a sound, and one take is recorded by hand. */
  async function byHandFirst(replace: boolean) {
    // As the editor opens it: with what is on the pad at that moment.
    const target = { kind: 'drum' as const, padIndex: 0, expected: { audioBuffer: null, file: null } as ExpectedAssetIdentity }, // prettier-ignore
      { user } = open([[1, 'kick.wav', 900]], target, () => {
        const { audioBuffer, file } = context.state.drumSamples[0];
        target.expected = { audioBuffer, file };
      });
    await user.click(button('Start recording'));
    await waitFor(() => expect(button('Stop recording')).toBeEnabled());
    await user.click(button('Stop recording'));
    await waitFor(() => expect(rows()).toHaveLength(1));
    if (replace) await user.click(byHand.replace());
    await choose(user);
    set('Number of pads', 2);
    return user;
  }

  it('does not replace it when the kit is told to keep it after that', async () => {
    const user = await byHandFirst(true);
    // Replace for the take counts for the kit as well.
    expect(inKit.replace()).toBeChecked();
    await user.click(inKit.keep());
    expect(byHand.replace()).not.toBeChecked();
    await run(user, 2);
    expect(notesOn()).toEqual([37]);
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/Choose first what happens/)]);
    expect(await exported()).toEqual([[1, 900]]);
    await user.click(byHand.empty());
    expect(inKit.keep()).toBeChecked();
    await add(user);
    expect((await exported()).slice(0, 2)).toEqual([
      [1, 900],
      [2, framesOf(37)],
    ]);
    expect(await exported()).toHaveLength(3);
  });

  it('replaces it when that was chosen after the kit was told to keep it', async () => {
    const user = await byHandFirst(false);
    await user.click(inKit.keep());
    await run(user, 2);
    await user.click(byHand.replace());
    expect(inKit.keep()).not.toBeChecked();
    expect(inKit.replace()).toBeChecked();
    await add(user);
    expect(alerts()).toEqual([]);
    // The take by hand has the length that goes with no note at all.
    expect(await exported()).toEqual([
      [1, framesOf(0)],
      [2, framesOf(37)],
    ]);
  });

  it('asks again when the answer is taken back for a take of the kit', async () => {
    const user = await byHandFirst(true);
    await run(user, 3);
    const forPad = row(36).getByRole('checkbox', { name: /^Replace/ });
    expect(forPad).toBeChecked();
    await user.click(forPad);
    expect(byHand.replace()).not.toBeChecked();
    expect(inKit.replace()).not.toBeChecked();
    await user.click(addButton());
    expect(alerts()).toHaveLength(1);
    expect(await exported()).toEqual([[1, 900]]);
  });

  it.each(['empty', 'cancel'] as const)(
    'asks the kit again when it goes elsewhere after all: %s',
    async (other) => {
      const user = await byHandFirst(true);
      await user.click(byHand[other]());
      expect(inKit.replace()).not.toBeChecked();
      expect(inKit.keep()).not.toBeChecked();
      await hear(user);
      await user.click(start());
      expect(alerts()).toEqual([expect.stringMatching(/pad 1, which already has a sound/)]);
      expect(notesOn()).toEqual([]);
    },
  );

  it('leaves an answer that was given in the kit when it goes elsewhere', async () => {
    const user = await byHandFirst(false);
    await user.click(inKit.replace());
    expect(byHand.replace()).not.toBeChecked();
    await user.click(byHand.empty());
    expect(inKit.replace()).toBeChecked();
  });
});

describe('a pad that only an exported sound uses', () => {
  /** Shown on pad 5, but the export puts it on this pad. */
  const exportTo = (pad: number) =>
      dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 4, updates: { isAssigned: true, assignedKey: pad - 1 } },
      }),
    elsewhere: Array<[number, string, number]> = [[5, 'elsewhere.wav', 900]],
    reason = /Pad 2 is used by “elsewhere\.wav”, which is shown on pad 5\./;

  it('is not played, and the reason stands beside Start', async () => {
    const { user } = open(elsewhere, undefined, () => exportTo(2));
    await choose(user);
    await hear(user);
    set('Number of pads', 3);
    expect(document.querySelector('[data-kit-unseen]')?.textContent).toMatch(reason);
    expect(mapping()[1]).toMatch(/used by a sound that is shown elsewhere/);
    await run(user, 2);
    expect(notesOn()).toEqual([36, 38]);
  });

  it('is refused by name when that happens between the recording and Add', async () => {
    const { user } = await openKit(3, elsewhere);
    await run(user, 3);
    exportTo(2);
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(reason)]);
    expect(rows()).toHaveLength(3);
    expect(context.state.drumSamples.filter((sample) => sample?.isLoaded)).toHaveLength(1);
    // The others go on their pads once it is not ticked any more.
    await user.click(row(37).getByRole('checkbox', { name: /^Select / }));
    await add(user);
    expect((await exported()).map(([pad]) => pad)).toEqual([1, 2, 3]);
  });

  it('cannot be chosen for one sound either, which goes to an empty pad instead', async () => {
    const { user } = open(elsewhere, { kind: 'drum', padIndex: 1 }, () => exportTo(2));
    const question = screen.getByRole('group', { name: 'This pad cannot be used' });
    expect(question.textContent).toMatch(
      /Pad 2, kick alt, is used by “elsewhere\.wav”, which is shown on pad 5, rim\./,
    );
    expect(within(question).queryByRole('radio', { name: 'Replace' })).toBeNull();
    await user.click(within(question).getByRole('radio', { name: 'Choose empty pad' }));
    expect(within(question).getByRole('radio', { name: 'Choose empty pad' })).toBeChecked();
  });

  describe('beside the sound that is shown on it', () => {
    const both: typeof elsewhere = [[2, 'mine.wav', 800], ...elsewhere];

    it('is not played when that one is to be replaced, and the reason stands beside Start', async () => {
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('Number of pads', 3);
      await user.click(screen.getByRole('radio', { name: /^Replace it/ }));
      expect(screen.getByRole('radio', { name: /^Replace it/ })).toBeChecked();
      expect(document.querySelector('[data-kit-unseen]')?.textContent).toMatch(reason);
      expect(mapping()[1]).toMatch(/used by a sound that is shown elsewhere/);
      await run(user, 2);
      expect(notesOn()).toEqual([36, 38]);
    });

    it('is not played once the run ends before the pad of the other sound', async () => {
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('Number of pads', 5);
      await user.click(screen.getByRole('radio', { name: /^Replace them/ }));
      expect(document.querySelector('[data-kit-unseen]')).toBeNull();
      set('Number of pads', 3);
      expect(document.querySelector('[data-kit-unseen]')?.textContent).toMatch(reason);
      await run(user, 2);
      expect(notesOn()).toEqual([36, 38]);
    });

    it('is played when the recording for the other pad is ticked, so both are replaced', async () => {
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('First pad', 5);
      set('Number of pads', 1);
      await user.click(screen.getByRole('radio', { name: /^Replace it/ }));
      await run(user, 1);
      set('First pad', 2);
      set('First note', 37);
      await user.click(screen.getByRole('radio', { name: /^Replace it/ }));
      expect(document.querySelector('[data-kit-unseen]')).toBeNull();
      await user.click(row(36).getByRole('checkbox', { name: /^Select / }));
      expect(document.querySelector('[data-kit-unseen]')?.textContent).toMatch(reason);
      await user.click(row(36).getByRole('checkbox', { name: /^Select / }));
      await run(user, 2);
      await add(user);
      expect(await exported()).toEqual(kit([2, 37], [5, 36]));
    });

    it('is played as well when a recording by hand replaces the sound of the other pad', async () => {
      const target: RecordingTarget = { kind: 'drum', padIndex: 4 };
      const { user } = open(both, target, () => {
        exportTo(2);
        const { audioBuffer, file } = context.state.drumSamples[4];
        target.expected = { audioBuffer, file };
      });
      await user.click(button('Start recording'));
      await waitFor(() => expect(button('Stop recording')).toBeEnabled());
      await user.click(button('Stop recording'));
      await waitFor(() => expect(rows()).toHaveLength(1));
      const question = () => within(screen.getByRole('group', { name: /^This pad already has/ }));
      await user.click(question().getByRole('radio', { name: 'Replace' }));
      await choose(user);
      await hear(user);
      set('First pad', 2);
      set('First note', 37);
      set('Number of pads', 1);
      await user.click(screen.getByRole('radio', { name: /^Replace it/ }));
      const why = () => document.querySelector('[data-kit-unseen]');
      expect(why()).toBeNull();
      // Only as long as that recording is added too, in the place of the sound.
      const byHand = screen.getByRole('checkbox', { name: /^Select .* of 1$/ });
      await user.click(byHand);
      expect(why()?.textContent).toMatch(reason);
      await user.click(byHand);
      clipped = new Set([37]);
      await run(user, 2);
      clipped = new Set();
      expect(retry(2)).toBeEnabled();
      await user.click(retry(2));
      await finished(2);
      expect(notesOn()).toEqual([37, 37]);
      await add(user);
      expect((await exported()).map(([pad]) => pad)).toEqual([2, 5]);
    });

    it('is not recorded again while it is undecided, but the reason is told at once', async () => {
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('Number of pads', 5);
      await user.click(screen.getByRole('radio', { name: /^Replace them/ }));
      clipped = new Set([37]);
      await run(user, 5);
      clipped = new Set();
      expect(retry(2)).toBeEnabled();
      const replace = (note: number) => row(note).getByRole('checkbox', { name: /^Replace “/ });
      await user.click(replace(37));
      expect(retry(2)).toBeEnabled();
      await user.click(replace(40));
      expect(retry(2)).toBeDisabled();
      expect(retry(2)).toHaveAccessibleDescription(reason);
      // Both can still be decided, in any order, since both can be replaced together.
      await user.click(replace(37));
      expect(replace(37)).toBeChecked();
      await user.click(replace(37));
      await user.click(row(37).getByRole('button', { name: /^Remove .* of \d+$/ }));
      expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
      expect(document.querySelector('[data-again-unseen]')?.textContent).toMatch(reason);
      await user.click(replace(40));
      expect(document.querySelector('[data-again-unseen]')).toBeNull();
      expect(retry(2)).toBeEnabled();
    });

    it('is recorded again only once the recording for the other pad is there to replace its sound', async () => {
      clipped = new Set([37, 40]);
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('Number of pads', 5);
      await user.click(screen.getByRole('radio', { name: /^Replace them/ }));
      await run(user, 5);
      expect(selected()).toEqual([true, false, true, true, false]);
      clipped = new Set();
      expect(retry(2)).toBeDisabled();
      expect(retry(2)).toHaveAccessibleDescription(reason);
      // Also when that recording is not better, but wanted.
      const other = row(40).getByRole('checkbox', { name: /^Select / });
      await user.click(other);
      expect(retry(2)).toBeEnabled();
      await user.click(other);
      expect(retry(2)).toBeDisabled();
      await user.click(retry(5));
      await finished(5);
      await user.click(retry(2));
      await finished(5);
      await add(user);
      expect((await exported()).map(([pad]) => pad)).toEqual([1, 2, 3, 4, 5]);
    });

    it('is not offered, with the reason, while the other pad stayed silent or its recording is gone', async () => {
      clipped = new Set([37]);
      silent = new Set([40]);
      const { user } = open(both, undefined, () => exportTo(2));
      await choose(user);
      await hear(user);
      set('Number of pads', 5);
      await user.click(screen.getByRole('radio', { name: /^Replace them/ }));
      await run(user, 4);
      clipped = silent = new Set();
      await user.click(row(37).getByRole('button', { name: /^Remove .* of \d+$/ }));
      const why = () => document.querySelector('[data-again-unseen]')?.textContent ?? '';
      expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
      expect(why()).toMatch(reason);
      await user.click(button(/^Record the silent note again/));
      await finished(4);
      expect(why()).toBe('');
      await user.click(retry(2));
      await finished(5);
      await add(user);
      expect(await exported()).toEqual(kit([1, 36], [2, 37], [3, 38], [4, 39], [5, 40]));
    });

    it('is told with the recording when that happens before Add, and refused by Add', async () => {
      const { user } = open(both);
      await choose(user);
      await hear(user);
      set('Number of pads', 3);
      await user.click(screen.getByRole('radio', { name: /^Replace it/ }));
      await run(user, 3);
      expect(row(37).queryByText(reason)).toBeNull();
      exportTo(2);
      expect(row(37).getByText(reason)).toBeVisible();
      await user.click(addButton());
      expect(alerts()).toEqual([expect.stringMatching(reason)]);
      expect(context.state.drumSamples.filter((sample) => sample?.isLoaded)).toHaveLength(2);
    });

    it('cannot be replaced by one sound either', async () => {
      open(both, { kind: 'drum', padIndex: 1 }, () => exportTo(2));
      const question = screen.getByRole('group', { name: 'This pad cannot be used' });
      expect(question.textContent).toMatch(/Pad 2, kick alt, is used by “elsewhere\.wav”/);
      expect(within(question).queryByRole('radio', { name: 'Replace' })).toBeNull();
    });
  });
});

describe('takes for the same pad', () => {
  it('from two runs: the later one waits unselected, and both together are refused', async () => {
    const { user } = await openKit(2);
    await run(user, 2);
    set('First note', 50);
    await run(user, 4);
    expect(selected()).toEqual([true, true, false, false]);
    expect(row(50).getByText(/^Another recording is meant for this pad/)).toBeVisible();
    await user.click(row(50).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/meant for pad 1\. Tick only one/)]);
    expect(context.state.drumSamples.some((pad) => pad?.isLoaded)).toBe(false);
    await user.click(row(36).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    expect(alerts()).toEqual([]);
    await add(user);
    expect(await exported()).toEqual(kit([1, 50], [2, 37]));
  });

  it('stays undecided for what waits when the first of them was added', async () => {
    const { user } = await openKit(1);
    await run(user, 1);
    set('First note', 50);
    await run(user, 2);
    await add(user);
    await user.click(row(50).getByRole('checkbox', { name: /^Select .* of \d+$/ }));
    await user.click(addButton());
    expect(alerts()).toEqual([expect.stringMatching(/Pad 1 has changed/)]);
    expect(await exported()).toEqual(kit([1, 36]));
    await user.click(row(50).getByRole('checkbox', { name: /^Replace/ }));
    await add(user);
    expect(await exported()).toEqual(kit([1, 50]));
  });

  it('and one recorded by hand for the pad that the recorder was opened for', async () => {
    const { user } = open([], {
      kind: 'drum',
      padIndex: 1,
      expected: { audioBuffer: null, file: null },
    });
    await user.click(button('Start recording'));
    await waitFor(() => expect(button('Stop recording')).toBeEnabled());
    await user.click(button('Stop recording'));
    await waitFor(() => expect(rows()).toHaveLength(1));
    await choose(user);
    set('Number of pads', 2);
    expect(field('First pad').value).toBe('2');
    await run(user, 3);
    expect(selected()).toEqual([true, false, true]);
    await add(user);
    expect((await exported()).map(([pad]) => pad)).toEqual([2, 3]);
  });
});

describe('a take that needs a retry', () => {
  it('is replaced on its own pad, with what was decided for it since', async () => {
    clipped = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 2);
    expect(selected()).toEqual([true, false]);
    load(2, 'late.wav', 902);
    await user.click(row(37).getByRole('checkbox', { name: /^Replace/ }));
    clipped = new Set();
    await user.click(retry(2));
    await finished(2);
    expect(notesOn()).toEqual([36, 37, 37]);
    expect(selected()).toEqual([true, true]);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [2, 37]));
  });

  it('needs none once it was removed and a later run recorded its pad', async () => {
    clipped = new Set([36]);
    const { user } = await openKit(1);
    await run(user, 1);
    clipped = new Set();
    await run(user, 2);
    expect(retry(1)).toBeEnabled();
    await user.click(screen.getAllByRole('button', { name: /^Remove .* of \d+$/ })[0]);
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
  });

  it('is offered for each pad when one note was recorded for two of them', async () => {
    clipped = new Set([36]);
    const { user } = await openKit(1);
    await run(user, 1);
    set('First pad', 5);
    await run(user, 2);
    for (const remove of screen.getAllByRole('button', { name: /^Remove .* of \d+$/ }))
      await user.click(remove);
    expect(screen.getAllByRole('button', { name: AGAIN })).toHaveLength(2);
    clipped = new Set();
    await user.click(retry(1));
    await finished(1);
    await user.click(retry(5));
    await finished(2);
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [5, 36]));
  });

  it('is kept with its pad when it was removed and the new one is no better', async () => {
    clipped = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 2);
    await user.click(row(37).getByRole('button', { name: /^Remove .* of \d+$/ }));
    await user.click(retry(2));
    await finished(2);
    expect(selected()).toEqual([true, false]);
    expect(screen.getByText(/new recording of pad 2, .* has a problem too/)).toBeVisible();
    silent = new Set([37]);
    await user.click(row(37).getByRole('button', { name: /^Remove .* of \d+$/ }));
    await user.click(retry(2));
    await finished(1);
    expect(screen.getByText(/This time pad 2, .* stayed silent/)).toBeVisible();
    expect(silentPads()).toBe('');
  });

  it('stays when the retry is silent, which is said and is no silent pad', async () => {
    clipped = new Set([37]);
    const { user } = await openKit(2);
    await run(user, 2);
    clipped = new Set();
    silent = new Set([37]);
    await user.click(retry(2));
    await finished(2);
    expect(alerts().join()).toMatch(/pad 2, .* was not used.*silent/);
    expect(silentPads()).toBe('');
    expect(retry(2)).toBeEnabled();
  });
});

describe('the input and output that are wanted, and those that are there', () => {
  type Input = { deviceId: string; label: string; groupId?: string };
  const mic: Input = { deviceId: 'mic', label: 'Microphone' },
    line: Input = { deviceId: 'line', label: 'Line in' },
    drums = midi.outputs[0],
    synth = { ...drums, id: 'synth', name: 'Synth', send: vi.fn() },
    list = (...inputs: Input[]) =>
      vi
        .mocked(navigator.mediaDevices.enumerateDevices)
        .mockResolvedValue(
          inputs.map((input) => ({ kind: 'audioinput', ...input }) as MediaDeviceInfo),
        ),
    /** The browser tells that inputs were connected or unplugged. */
    inputsChange = async (...inputs: Input[]) => {
      list(...inputs);
      const [, changed] = vi
        .mocked(navigator.mediaDevices.addEventListener)
        .mock.calls.filter(([type]) => type === 'devicechange')
        .at(-1)!;
      await act(async () => (changed as () => void)());
    },
    outputsChange = (...outputs: typeof midi.outputs) => {
      midi.outputs = outputs;
      act(() => (midi.addListener.mock.calls.at(-1)![1] as () => void)());
    },
    input = () => field('Sound comes from').value,
    output = () => field('Notes go to (MIDI)').value;
  afterEach(() => {
    midi.outputs = [drums];
  });

  it('are the input that is chosen now, also when the saved one is missing', async () => {
    remember({ audioDeviceId: 'line' });
    const other = { deviceId: 'other', label: 'Other' };
    list(mic, other);
    const { user } = open();
    await choose(user);
    await screen.findByText(/saved input is not connected/);
    await user.selectOptions(field('Sound comes from'), 'other');
    expect(input()).toBe('other');
    expect(screen.queryByText(/saved input is not connected/)).toBeNull();
    expect(saved().audioDeviceId).toBe('other');
    // The one from before is no longer waited for either.
    await inputsChange(mic, other, line);
    expect(input()).toBe('other');
    set('Number of pads', 1);
    await run(user, 1);
    expect(devicesUsed).toEqual(['other']);
  });

  it('are both used again when the interface comes back while the recorder is open', async () => {
    remember({ audioDeviceId: 'line', outputId: 'synth' });
    list(mic);
    const { user } = open();
    await choose(user);
    await screen.findByText(/saved input is not connected/);
    expect(screen.getByText(/saved MIDI output is not connected/)).toBeVisible();
    // Another setup in between forgets neither.
    await user.selectOptions(field('Saved setup'), 'ableton');
    await user.selectOptions(field('Saved setup'), 'custom');
    expect(saved()).toMatchObject({ audioDeviceId: 'line', outputId: 'synth' });
    await inputsChange(mic, line);
    outputsChange(drums, synth);
    expect([input(), output()]).toEqual(['line', 'synth']);
    expect(alerts()).toEqual([]);
    set('Number of pads', 1);
    synth.send.mockClear();
    await hearTestNote(user);
    devicesUsed.length = 0;
    expect(start()).toBeEnabled();
    await user.click(start());
    await finished(1);
    expect(devicesUsed).toEqual(['line']);
    expect(synth.send).toHaveBeenCalled();
    expect(notesOn()).toEqual([]);
  });

  it('are the default input when that is chosen while the saved one is missing', async () => {
    remember({ audioDeviceId: 'line' });
    list(mic);
    const { user } = open();
    await choose(user);
    await screen.findByText(/saved input is not connected/);
    await user.selectOptions(field('Sound comes from'), '');
    expect(input()).toBe('');
    expect(saved().audioDeviceId).toBe('');
    await inputsChange(mic, line);
    expect(input()).toBe('');
  });

  it.each(['', 'default', 'communications'])(
    'need another check when another device is behind “%s”',
    async (alias) => {
      remember({ audioDeviceId: alias });
      const behind = (name: string, groupId: string): Input[] => [
        { deviceId: 'default', label: `Default - ${name}`, groupId },
        { deviceId: 'communications', label: `Communications - ${name}`, groupId },
        { ...mic, groupId: 'computer' },
        { ...line, groupId: 'interface' },
      ];
      list(...behind('Line in', 'interface'));
      const { user } = open();
      await choose(user);
      await screen.findByRole('option', { name: 'Default - Line in' });
      await hear(user);
      expect(start()).toBeEnabled();
      // Told once more, but nothing is different.
      await inputsChange(...behind('Line in', 'interface'));
      expect(start()).toBeEnabled();
      await inputsChange(...behind('Microphone', 'computer'));
      expect(input()).toBe(alias);
      expect(start()).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
      await inputsChange(...behind('Line in', 'interface'));
      expect(start()).toBeDisabled();
      await hear(user);
      // The same name, and another device.
      await inputsChange(...behind('Line in', 'second interface'));
      expect(start()).toBeDisabled();
    },
  );

  it('are those of the setup again in a new visit, not an input that was chosen in the last', async () => {
    remember({ audioDeviceId: 'line' });
    const { user, show } = open();
    await screen.findByRole('option', { name: 'Microphone' });
    await user.selectOptions(field('Sound comes from'), 'mic');
    show(false);
    show(true);
    await choose(user);
    await waitFor(() => expect(input()).toBe('line'));
    expect(saved().audioDeviceId).toBe('line');
    set('Number of pads', 1);
    await run(user, 1);
    expect(devicesUsed).toEqual(['line']);
  });

  describe('while the browser has not told which inputs there are after a change', () => {
    const answers = () => vi.mocked(navigator.mediaDevices.enumerateDevices),
      reason = () => document.querySelector('[data-starts-after]')!.textContent,
      waiting = /^The inputs of this computer have changed\. /,
      told = (...inputs: Input[]) =>
        inputs.map((one) => ({ kind: 'audioinput', ...one }) as MediaDeviceInfo),
      changes = () => {
        const [, changed] = vi
          .mocked(navigator.mediaDevices.addEventListener)
          .mock.calls.filter(([type]) => type === 'devicechange')
          .at(-1)!;
        act(() => (changed as () => void)());
      },
      /** The next answers of the browser come when a test gives them. */
      hold = () => {
        const held: Array<{ tell: (...inputs: Input[]) => Promise<void>; fail: () => Promise<void> }> = []; // prettier-ignore
        answers().mockImplementation(
          () =>
            new Promise((resolve, reject) =>
              held.push({
                tell: (...inputs) => act(async () => resolve(told(...inputs))),
                fail: () => act(async () => reject(new Error('No list.'))),
              }),
            ),
        );
        return held;
      };

    it('nothing starts, neither a test note nor a retry, and the check stays when all is as it was', async () => {
      clipped = new Set([36]);
      const { user } = await openKit(1);
      await run(user, 1);
      const again = () => button(/^Record (?!the ).* again$/);
      expect(again()).toBeEnabled();
      midi.outputs[0].send.mockClear();
      const held = hold();
      changes();
      expect(reason()).toMatch(waiting);
      for (const closed of [start(), again(), button('Play a test note')]) {
        expect(closed).toBeDisabled();
        await user.click(closed);
      }
      expect(notesOn()).toEqual([]);
      await held[0].tell(mic, line);
      expect(reason()).toBe('You can start now.');
      for (const opened of [start(), again()]) expect(opened).toBeEnabled();
    });

    it.each([
      ['fails', '', false],
      ['fails', 'line', true],
      ['is empty', '', false],
      ['is empty', 'default', false],
      ['is empty', 'line', true],
      ['never comes', '', false],
    ])('its answer %s: the check of “%s” is kept: %s', async (how, wanted, isKept) => {
      remember({ audioDeviceId: wanted });
      list({ deviceId: 'default', label: 'Default - Line in' }, mic, line);
      const { user } = open();
      await choose(user);
      await waitFor(() => expect(input()).toBe(wanted));
      const options = () =>
          within(field('Sound comes from')).getAllByRole('option').map((one) => one.textContent), // prettier-ignore
        before = options();
      await hear(user);
      const held = hold();
      changes();
      expect(start()).toBeDisabled();
      if (how === 'fails') await held[0].fail();
      if (how === 'is empty') await held[0].tell();
      await waitFor(() => expect(reason()).not.toMatch(waiting), { timeout: 15_000 });
      expect(input()).toBe(wanted);
      expect(options()).toEqual(before);
      if (isKept) expect(start()).toBeEnabled();
      else {
        expect(start()).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
      }
      expect(button('Play a test note')).toBeEnabled();
    });

    it('it is waited for once, however many changes follow, and the last answer still counts', async () => {
      const { user } = open(),
        sleep = (ms: number) => act(() => new Promise<void>((resolve) => void setTimeout(resolve, ms))); // prettier-ignore
      await choose(user);
      await hear(user);
      const held = hold();
      changes();
      await sleep(2_500);
      changes();
      expect(reason()).toMatch(waiting);
      // 4 seconds after the first change, and not after the second.
      await waitFor(() => expect(reason()).not.toMatch(waiting), { timeout: 3_400 });
      expect(start()).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Listen to it' })).toBeNull();
      await hear(user);
      expect(start()).toBeEnabled();
      // It is the same wait, which is over. What was heard before another change says nothing.
      changes();
      expect(reason()).toMatch(/^Play the test note/);
      await held[1].tell(mic);
      expect(within(field('Sound comes from')).getAllByRole('option')).toHaveLength(3);
      await held[2].tell(mic);
      expect(within(field('Sound comes from')).getAllByRole('option')).toHaveLength(2);
      // After an answer the next change is waited for again.
      changes();
      expect(reason()).toMatch(waiting);
      await held[3].tell(mic);
      expect(reason()).not.toMatch(waiting);
    });

    it.each([
      ['an empty list', async () => []],
      ['no list', undefined],
    ])('%s tells nothing, so the check of the default input falls', async (_, answer) => {
      Object.assign(navigator.mediaDevices, { enumerateDevices: answer });
      const { user } = open();
      await choose(user);
      await hear(user);
      expect(start()).toBeEnabled();
      changes();
      await waitFor(() => expect(reason()).not.toMatch(waiting));
      expect(start()).toBeDisabled();
      expect(input()).toBe('');
      expect(field('Sound comes from')).toHaveDisplayValue('Default input');
    });

    it('the first question of a visit takes nothing away when it fails after a newer answer', async () => {
      const held = hold(),
        { user } = open();
      await choose(user);
      const first = held.length;
      changes();
      await held[first].tell(mic, line);
      for (const early of held.slice(0, first)) await early.fail();
      expect(within(field('Sound comes from')).getAllByRole('option')).toHaveLength(3);
    });

    it('an answer from before the last change takes the place of no newer one', async () => {
      const { user } = open(),
        other = { deviceId: 'other', label: 'Other' },
        options = () => within(field('Sound comes from')).getAllByRole('option').map((one) => one.textContent); // prettier-ignore
      await choose(user);
      await hear(user);
      const held = hold();
      changes();
      changes();
      await held[0].tell(mic, line);
      expect(reason()).toMatch(waiting);
      await held[1].tell(mic, other);
      expect(options()).toEqual(['Default input', 'Microphone', 'Other']);
      expect(start()).toBeDisabled();
      changes();
      changes();
      await held[3].tell(mic, other);
      await held[2].tell(mic, line);
      expect(options()).toEqual(['Default input', 'Microphone', 'Other']);
    });
  });

  it('need no other check for a chosen input when something else is connected', async () => {
    remember({ audioDeviceId: 'line' });
    const { user } = open();
    await choose(user);
    await waitFor(() => expect(input()).toBe('line'));
    await hear(user);
    await inputsChange(mic, line, { deviceId: 'other', label: 'Other' });
    expect(start()).toBeEnabled();
  });

  it('wait for an output that was unplugged alone, and a new check follows', async () => {
    midi.outputs = [drums, synth];
    remember({ audioDeviceId: 'line' });
    const { user } = open();
    await choose(user);
    await hear(user);
    outputsChange(synth);
    expect(field('Notes go to (MIDI)')).toHaveDisplayValue('Saved output, not connected');
    expect(screen.getByText(/saved MIDI output is not connected/)).toHaveAttribute('role', 'alert');
    expect(saved()).toMatchObject({ audioDeviceId: 'line', outputId: 'virtual' });
    expect(start()).toBeDisabled();
    outputsChange(drums, synth);
    expect(output()).toBe('virtual');
    expect(screen.queryByText(/saved MIDI output is not connected/)).toBeNull();
    expect(start()).toBeDisabled();
    await hear(user);
    expect(start()).toBeEnabled();
  });

  it('both come back when the MIDI of an interface returns before its sound', async () => {
    midi.outputs = [drums, synth];
    remember({ audioDeviceId: 'line' });
    const { user } = open();
    await choose(user);
    await waitFor(() => expect(input()).toBe('line'));
    outputsChange(synth);
    await inputsChange(mic);
    outputsChange(drums, synth);
    expect(output()).toBe('virtual');
    expect(saved()).toMatchObject({ audioDeviceId: 'line', outputId: 'virtual' });
    await inputsChange(mic, line);
    expect(input()).toBe('line');
    expect(output()).toBe('virtual');
    expect(saved()).toMatchObject({ audioDeviceId: 'line', outputId: 'virtual' });
  });

  it('are kept when the recorder is closed while the chosen input is unplugged', async () => {
    const { user, show } = open();
    await choose(user);
    await screen.findByRole('option', { name: 'Line in' });
    await user.selectOptions(field('Sound comes from'), 'line');
    await inputsChange(mic);
    await screen.findByText(/saved input is not connected/);
    show(false);
    stored[KEY] = vi.mocked(localStorage.setItem).mock.calls.filter(([key]) => key === KEY).at(-1)![1]; // prettier-ignore
    show(true);
    await choose(user);
    await screen.findByText(/saved input is not connected/);
    await inputsChange(mic, line);
    expect(input()).toBe('line');
  });

  it('are another output once that was chosen, whatever comes back', async () => {
    midi.outputs = [drums, synth];
    const { user } = open();
    await choose(user);
    outputsChange(synth);
    await user.selectOptions(field('Notes go to (MIDI)'), 'synth');
    outputsChange(drums, synth);
    expect(output()).toBe('synth');
    expect(saved().outputId).toBe('synth');
  });
});

describe('beside recording by hand', () => {
  it('changes nothing until it is chosen, not even the input', async () => {
    remember({ audioDeviceId: 'line' });
    const { user, show } = open();
    await screen.findByRole('option', { name: 'Line in' });
    expect(field('Sound comes from').value).toBe('');
    expect(screen.queryByRole('group', { name: 'Let the app play the notes' })).toBeNull();
    await choose(user);
    await waitFor(() => expect(field('Sound comes from').value).toBe('line'));
    show(false);
    show(true);
    expect(screen.queryByRole('group', { name: 'Let the app play the notes' })).toBeNull();
    expect(button('Let the app play the notes')).toBeVisible();
  });

  it('keeps the input that was picked already', async () => {
    remember({ audioDeviceId: 'line' });
    const { user } = open();
    await screen.findByRole('option', { name: 'Microphone' });
    await user.selectOptions(field('Sound comes from'), 'mic');
    await choose(user);
    set('Number of pads', 1);
    await run(user, 1);
    expect(field('Sound comes from').value).toBe('mic');
    expect(devicesUsed).toEqual(['mic']);
  });

  it('keeps the note from before while a wrong one is typed over it', async () => {
    remember({ layout: { inOrder: false, notes: { 8: 43 } } });
    const { user } = open(),
      note = () => screen.getByRole('spinbutton', { name: /^Note for pad 9, / }),
      box = () => screen.getByRole('checkbox', { name: /^Record pad 9, / }),
      kept = () => (saved().layout as { notes: Record<string, number> }).notes[8];
    await choose(user);
    expect(note()).toHaveValue(43);
    await user.clear(note());
    for (const key of '128') {
      await user.type(note(), key);
      // Not 1 or 12, which are only on the way.
      expect(kept()).toBe(43);
    }
    expect(note()).toHaveAttribute('aria-invalid', 'true');
    await user.click(box());
    await user.click(box());
    expect(note()).toHaveValue(43);
    expect(note()).toHaveAttribute('aria-invalid', 'false');
    await user.clear(note());
    await user.type(note(), '12');
    expect(kept()).toBe(43);
    await user.tab();
    expect(kept()).toBe(12);
    await user.clear(note());
    await user.type(note(), '44{Enter}');
    expect(kept()).toBe(44);
  });

  it('moves nothing under the pointer: a number that a button is pressed for counts on release', async () => {
    const { user } = await openKit(4),
      kept = () => saved().pads;
    await user.clear(field('Number of pads'));
    await user.type(field('Number of pads'), '2');
    await user.pointer({ keys: '[MouseLeft>]', target: start() });
    expect(field('Number of pads')).not.toHaveFocus();
    // The page looks as it did, so the button is still there when it is released.
    expect(kept()).toBe(4);
    await user.pointer({ keys: '[/MouseLeft]', target: start() });
    expect(kept()).toBe(2);
    await finished(2);
    expect(notesOn()).toEqual([36, 37]);
    // Released elsewhere, so no button was used. The number is finished all the same.
    await user.clear(field('Number of pads'));
    await user.type(field('Number of pads'), '3');
    await user.pointer({ keys: '[MouseLeft>]', target: start() });
    await user.pointer({ keys: '[/MouseLeft]', target: document.body });
    expect(kept()).toBe(3);
    expect(notesOn()).toEqual([36, 37]);
  });

  it('records with the number that was just typed when Start is pressed from its field', async () => {
    const { user } = await openKit(4),
      kept = () => saved().pads;
    await user.clear(field('Number of pads'));
    await user.type(field('Number of pads'), '12');
    expect(kept()).toBe(4);
    await user.clear(field('Number of pads'));
    await user.type(field('Number of pads'), '2');
    expect(kept()).toBe(4);
    await user.click(start());
    await finished(2);
    expect(kept()).toBe(2);
    expect(notesOn()).toEqual([36, 37]);
  });

  it('remembers what is changed while the saved input is missing, and the input as well', async () => {
    const inputs = vi.mocked(navigator.mediaDevices.enumerateDevices),
      mic = { kind: 'audioinput', deviceId: 'mic', label: 'Microphone' } as MediaDeviceInfo,
      line = { ...mic, deviceId: 'line', label: 'Line in' } as MediaDeviceInfo;
    inputs.mockResolvedValue([mic]);
    remember({ audioDeviceId: 'line', layout: { inOrder: false } });
    const { user, show } = open(),
      note = () => screen.getByRole('spinbutton', { name: /^Note for pad 9, / }),
      snare = () => screen.getByRole('checkbox', { name: /^Record pad 3, / });
    await choose(user);
    await screen.findByText(/saved input is not connected/);
    fireEvent.change(note(), { target: { value: '44' } });
    await user.click(snare());
    set('Velocity', 90);
    expect(saved()).toMatchObject({
      audioDeviceId: 'line',
      outputId: 'virtual',
      settings: { velocity: 90 },
      layout: { notes: { 8: 44 }, leftOut: [2] },
    });
    const reopen = async () => {
      show(false);
      stored[KEY] = vi.mocked(localStorage.setItem).mock.calls.filter(([key]) => key === KEY).at(-1)![1]; // prettier-ignore
      show(true);
      await choose(user);
      expect(note()).toHaveValue(44);
      expect(snare()).not.toBeChecked();
      expect(field('Velocity').value).toBe('90');
    };
    await reopen();
    await screen.findByText(/saved input is not connected/);
    expect(saved().audioDeviceId).toBe('line');
    inputs.mockResolvedValue([mic, line]);
    await reopen();
    await waitFor(() => expect(field('Sound comes from').value).toBe('line'));
    expect(saved().audioDeviceId).toBe('line');
  });

  it('remembers the output of an interface that is unplugged, with its input', async () => {
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([]);
    remember({ audioDeviceId: 'line', outputId: 'unplugged' });
    const { user } = open();
    await choose(user);
    await screen.findByText(/saved MIDI output is not connected/);
    set('Velocity', 90);
    expect(saved()).toMatchObject({
      audioDeviceId: 'line',
      outputId: 'unplugged',
      settings: { velocity: 90 },
    });
    // What is chosen now takes the place of the one that is missing.
    await user.selectOptions(field('Notes go to (MIDI)'), 'virtual');
    expect(saved()).toMatchObject({ audioDeviceId: 'line', outputId: 'virtual' });
  });

  it('does not ask about the pad it was opened for when only kit takes are added', async () => {
    const { user } = open([[1, 'kick.wav', 900]], {
      kind: 'drum',
      padIndex: 0,
      expected: { audioBuffer: null, file: null },
    });
    await user.click(screen.getByRole('radio', { name: 'Keep it' }));
    await choose(user);
    set('First pad', 5);
    set('Number of pads', 1);
    await run(user, 1);
    expect(screen.queryByText('This pad already has a sound')).toBeNull();
    await add(user);
    expect(await exported()).toEqual([
      [1, 900],
      [5, framesOf(36)],
    ]);
  });

  it('brings all three setups back whole', async () => {
    const setups = {
      custom: ['mic', 'virtual', 6, { startNote: 40, velocity: 80 }, true],
      'nina-digitakt': ['line', '', 7, { startNote: 41, tailSeconds: 3 }, true],
      ableton: ['', 'virtual', 8, { startNote: 42, channel: 5, stopWhenFaded: false }, false],
    } as const;
    remember();
    const usual = JSON.parse(stored[KEY]).routes.custom.settings;
    stored[KEY] = JSON.stringify({
      profile: 'ableton',
      routes: Object.fromEntries(
        Object.entries(setups).map(([name, [audioDeviceId, outputId, pads, settings, inOrder]]) => [
          name,
          { audioDeviceId, outputId, pads, layout: { inOrder }, settings: { ...usual, ...settings } }, // prettier-ignore
        ]),
      ),
    });
    const { user } = open();
    await choose(user);
    expect(field('Saved setup').value).toBe('ableton');
    for (const name of ['custom', 'nina-digitakt', 'ableton', 'custom'] as const) {
      await user.selectOptions(field('Saved setup'), name);
      const [input, output, pads, settings, inOrder] = setups[name];
      expect(field('Sound comes from').value).toBe(input);
      expect(field('Notes go to (MIDI)').value).toBe(output);
      const ordered = screen.getByRole('radio', { name: /^In order/ }) as HTMLInputElement;
      expect(ordered.checked).toBe(inOrder);
      if (inOrder) {
        expect(field('First note').value).toBe(String(settings.startNote));
        expect(field('Number of pads').value).toBe(String(pads));
      }
    }
    const { routes } = JSON.parse(vi.mocked(localStorage.setItem).mock.calls.filter(([key]) => key === KEY).at(-1)![1]); // prettier-ignore
    for (const [name, [audioDeviceId, outputId, pads, settings, inOrder]] of Object.entries(setups))
      expect(routes[name]).toMatchObject({
        audioDeviceId,
        outputId,
        pads,
        layout: { inOrder },
        settings,
      });
    // Those for instruments are another matter.
    expect(vi.mocked(localStorage.setItem).mock.calls.every(([key]) => key === KEY)).toBe(true);
  });

  it('remembers its settings apart from those for multisamples', async () => {
    const { user } = open([], {
      kind: 'drum',
      padIndex: 19,
      expected: { audioBuffer: null, file: null },
    });
    await choose(user);
    // Fits from here on, which is not what the user asked to remember.
    expect(field('Number of pads').value).toBe('5');
    set('First note', 40);
    expect(saved()).toMatchObject({ pads: 16, settings: { startNote: 40 } });
    set('Number of pads', 3);
    expect(saved()).toMatchObject({ pads: 3 });
    expect(
      vi.mocked(localStorage.setItem).mock.calls.some(([key]) => /auto-sampling:v1/.test(key)),
    ).toBe(false);
  });
});

describe('the keyboard focus', () => {
  /** What a browser does for each repeat of a key that stays down. */
  const heldEnter = () => {
    const focused = document.activeElement!;
    if (fireEvent.keyDown(focused, { key: 'Enter', repeat: true })) fireEvent.click(focused);
  };
  it('goes to what comes next after each step', async () => {
    silent = new Set([36]);
    let go = () => {};
    const later = () => (hold = new Promise((resolve) => (go = resolve)));
    const { user } = open();
    await waitFor(() => expect(field('Sound comes from')).toHaveFocus());
    await choose(user);
    set('Number of pads', 3);
    later();
    button('Play a test note').focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button('Stop')).toHaveFocus());
    go();
    await waitFor(() => expect(button('Try the next pad')).toHaveFocus());
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button('Listen to it')).toHaveFocus());
    await user.keyboard('{Enter}');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(isHeard()).toBe(true));
    // It stays there, and what is possible now is told.
    expect(button('Listen to it')).toHaveFocus();
    expect(screen.getByText('You can start now.')).toHaveAttribute('role', 'status');
    later();
    start().focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button('Stop recording')).toHaveFocus());
    go();
    await finished(2);
    await waitFor(() => expect(button('Add 2 sounds')).toHaveFocus());
    expect(screen.getByText(/^2 of 3 recorded, 1 stayed silent\./)).toHaveAttribute(
      'role',
      'status',
    );
    button('Record the silent note again').focus();
    later();
    await user.keyboard('{Enter}');
    // It takes as long as its sound would, and its button is gone from the note on.
    await waitFor(() => expect(silentPads()).toBe(''));
    go();
    // Nothing came of it, so the sound is to be looked at first.
    await waitFor(() => expect(button('Play a test note')).toHaveFocus());
  });

  it.each([
    ['Play a test note', 'Listen to it'],
    ['Try the next pad', 'Listen to it'],
  ])('goes from “%s” to “%s” without playing a note while Enter is held', async (name, next) => {
    let go = () => {};
    if (name === 'Try the next pad') silent = new Set([36]);
    const { user } = open();
    await choose(user);
    set('Number of pads', 3);
    if (name === 'Try the next pad') {
      await user.click(button('Play a test note'));
      await buttonEnabled(name);
      midi.outputs[0].send.mockClear();
    }
    hold = new Promise((resolve) => (go = resolve));
    button(name).focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(notesOn()).toHaveLength(1));
    await waitFor(() => expect(button('Stop')).toHaveFocus());
    heldEnter();
    go();
    await waitFor(() => expect(button(next)).toHaveFocus());
    heldEnter();
    heldEnter();
    expect(button(next)).toHaveFocus();
    expect(start()).toBeDisabled();
    expect(notesOn()).toHaveLength(1);
  });

  it('comes back to “Play a test note” after the test was stopped', async () => {
    let go = () => {};
    const { user } = open();
    await choose(user);
    hold = new Promise((resolve) => (go = resolve));
    button('Play a test note').focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(button('Stop')).toHaveFocus());
    await user.keyboard('{Enter}');
    go();
    await waitFor(() => expect(button('Play a test note')).toHaveFocus());
    heldEnter();
    heldEnter();
    await buttonEnabled('Play a test note');
    expect(notesOn()).toHaveLength(1);
    // A new press counts.
    await user.keyboard('{Enter}');
    await waitFor(() => expect(notesOn()).toHaveLength(2));
  });
});

describe('a kit in order, of which nobody knows the sounds', () => {
  /** All that can be read or heard in the window, and what is told once it has closed. */
  const said = () =>
    [
      document.body.textContent,
      ...[...document.querySelectorAll('[aria-label]')].map((item) => item.getAttribute('aria-label')),
      ...context.state.notifications.map(({ message }) => message),
    ].join(' '); // prettier-ignore
  const noSoundIsNamed = () => {
    for (const { name } of DRUM_LAYOUT)
      expect(said()).not.toMatch(new RegExp(`\\bpad \\d+, ${name}\\b`, 'i'));
  };

  it('calls its pads by number and note, before, during and after the recording', async () => {
    silent = new Set([37]);
    clipped = new Set([38]);
    lost = new Set([39]);
    const { user } = await openKit(5, [[5, 'mine.wav', 900]]);
    noSoundIsNamed();
    expect(screen.getByText(/^Choose what happens to pad 5, which already has a sound/)).toBeVisible(); // prettier-ignore
    await user.click(screen.getByRole('radio', { name: /^Replace/ }));
    expect(mapping()[1]).toBe('Pad 2, C#1 (MIDI 37): empty');
    expect(within(field('Pad for the test note')).getAllByRole('option')[1]).toHaveTextContent(
      /^Pad 2, C#1 \(MIDI 37\)$/,
    );
    await user.selectOptions(field('Pad for the test note'), '37');
    await user.click(button('Play a test note'));
    await screen.findByText(/^Pad 2, C#1 \(MIDI 37\) stayed silent/);
    noSoundIsNamed();
    await user.selectOptions(field('Pad for the test note'), '36');
    await hear(user);
    await run(user, 2);
    expect(silentPads()).toMatch(/Nothing was heard for pad 2, C#1 \(MIDI 37\)\./);
    expect(screen.getByRole('region', { name: 'Unfinished notes' })).toHaveTextContent(
      /before pad 4, D#1 \(MIDI 39\); pad 5, E1 \(MIDI 40\)\./,
    );
    expect(row(36).getByText('Pad 1', { selector: 'small' })).toBeVisible();
    expect(row(36).getByText(/recorded from C1 \(MIDI 36\)/)).toHaveTextContent(/^Pad 1, recorded/);
    noSoundIsNamed();
    await add(user);
    const left = screen.getByRole('group', { name: 'What is left' });
    expect(left).toHaveTextContent('Pad 2, C#1 (MIDI 37) stayed silent.');
    expect(left).toHaveTextContent(
      'Still to be recorded: pad 4, D#1 (MIDI 39); pad 5, E1 (MIDI 40); pad 3, D1 (MIDI 38).',
    );
    noSoundIsNamed();
    lost = clipped = new Set();
    await user.click(button('Record the 2 missing notes'));
    await finished(3);
    noSoundIsNamed();
    // The answer about the sound there is taken back, and the reason names the pad as well.
    await user.click(row(40).getByRole('checkbox', { name: /^Replace/ }));
    await user.click(addButton());
    expect(alerts().join()).toMatch(/Pad 5 already has a sound\./);
    noSoundIsNamed();
  });

  it('says so of a pad that cannot be used, and of one that is kept', async () => {
    const { user } = open([[5, 'mine.wav', 900]], undefined, () =>
      dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: { index: 4, updates: { isAssigned: true, assignedKey: 1 } },
      }),
    );
    await choose(user);
    expect(screen.getByText(/^Pad 2 is used by “mine\.wav”, which is shown on pad 5\. /)).toBeVisible(); // prettier-ignore
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    expect(plan()).toMatch(/Pad 5 keeps its sound and is not recorded\./);
    set('First pad', 20);
    expect(startProblem()).toMatch(
      /^16 pads from pad 20 would go past pad 24, the last one, so there is no pad for MIDI 41 to 51\./,
    );
    noSoundIsNamed();
  });
});

describe('a kit recorded onto the layout of the OP-XY', () => {
  beforeEach(() => remember({ layout: { inOrder: false } }));
  const noteField = (pad: number) =>
      screen.getByRole('spinbutton', { name: new RegExp(`^Note for pad ${pad}, `) }),
    noteOf = (pad: number) => (noteField(pad) as HTMLInputElement).value,
    setNote = (pad: number, value: string | number) =>
      fireEvent.change(noteField(pad), { target: { value: String(value) } }),
    pad = (number: number) =>
      screen.getByRole('checkbox', { name: new RegExp(`^Record pad ${number}, `) }),
    /** Leaves out all pads but these. */
    only = (...numbers: number[]) => {
      for (let number = 1; number <= 24; number += 1)
        if (!numbers.includes(number)) fireEvent.click(pad(number));
    },
    inOrder = () => screen.getByRole('radio', { name: /^In order/ }),
    matched = () => screen.getByRole('radio', { name: /^Match the OP-XY layout/ }),
    openLayout = async (loaded?: Array<[number, string, number]>, target?: RecordingTarget) => {
      const view = open(loaded, target);
      await choose(view.user);
      await hear(view.user);
      return view;
    };

  it('has a row for each pad once it is chosen', async () => {
    stored = {};
    const { user } = open();
    await choose(user);
    expect(matched()).not.toBeChecked();
    await user.click(matched());
    expect(screen.getByRole('group', { name: 'Where should each sound go?' })).toBeVisible();
    expect(matched()).toBeChecked();
    for (const label of ['First note', 'Number of pads', 'First pad'])
      expect(screen.queryByLabelText(label)).toBeNull();
    expect(mapping()).toHaveLength(24);
    DRUM_LAYOUT.forEach(({ name, note }, index) => {
      const row = within(
        within(screen.getByRole('list', { name: 'Notes and pads' })).getAllByRole('listitem')[
          index
        ],
      );
      expect(row.getByText(`Pad ${index + 1}, ${name}`)).toBeVisible();
      expect(row.getByRole('checkbox', { name: `Record pad ${index + 1}, ${name}` })).toBeChecked();
      expect(
        row.getByRole('spinbutton', { name: `Note for pad ${index + 1}, ${name}` }),
      ).toHaveValue(note);
      expect(row.getByText('empty')).toBeVisible();
    });
    expect(screen.getByText(/silent notes are normal/)).toBeVisible();
    await user.click(inOrder());
    expect(field('First note').value).toBe('36');
    expect(mapping()[8]).toBe('Pad 9, G#1 (MIDI 44): empty');
    expect(screen.queryByText(/silent notes are normal/)).toBeNull();
  });

  it('plays the note of each pad, by pad, and exports each sound on its own key', async () => {
    const { user } = await openLayout();
    await run(user, 24);
    expect(notesOn()).toEqual(DRUM_LAYOUT.map(({ note }) => note));
    await add(user);
    expect(await exported()).toEqual(
      kit(...DRUM_LAYOUT.map(({ note }, index): [number, number] => [index + 1, note])),
    );
    dispatch({ type: 'UNDO' });
    expect(context.state.drumSamples.some((sample) => sample?.isLoaded)).toBe(false);
  });

  it('with a changed note, a pad left out, a silent note and a pad that is kept', async () => {
    silent.add(70);
    const { user } = await openLayout([
      [2, 'old.wav', 100],
      [5, 'rim.wav', 200],
    ]);
    setNote(9, 44);
    await user.click(pad(5));
    expect(noteField(5)).toBeDisabled();
    expect(mapping()[4]).toMatch(/left out.*“rim.wav” stays/);
    await user.click(start());
    // Nothing is asked about a pad that is left out.
    expect(alerts()).toEqual([expect.stringMatching(/pad 2, kick alt, which already has a sound/)]);
    expect(notesOn()).toEqual([]);
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    expect(mapping()[1]).toMatch(/“old.wav” is kept/);
    expect(screen.getByText(/^22 pads, OP-XY layout/).textContent).toMatch(
      /Pad 2, kick alt, keeps its sound.*Pad 5, rim, is left out/,
    );
    await run(user, 21);
    expect(notesOn()).toEqual(
      DRUM_LAYOUT.flatMap(({ note }) =>
        note === 35 || note === 37 ? [] : [note === 42 ? 44 : note],
      ),
    );
    expect(silentPads()).toMatch(/pad 8, shaker, .*MIDI 70/);
    await add(user);
    const result = new Map((await exported()).map(([key, frames]) => [key, frames]));
    expect(result.size).toBe(23);
    expect([1, 2, 5, 8, 9, 24].map((key) => result.get(key))).toEqual([
      framesOf(36),
      100,
      200,
      undefined,
      framesOf(44),
      framesOf(73),
    ]);
  });

  it('refuses one note for two pads before anything is sent, also for a test note', async () => {
    const { user } = await openLayout();
    setNote(9, 36);
    for (const number of [1, 9]) {
      expect(noteField(number)).toBeInvalid();
      expect(noteField(number)).toHaveAccessibleDescription(/other pad has this note/);
    }
    expect(alerts()).toEqual([]);
    for (const name of ['Play a test note', /Start recording$/]) {
      await user.click(button(name));
      expect(alerts()).toEqual([
        expect.stringMatching(/MIDI note 36 is chosen for pads 1 and 9\. Give each pad/),
      ]);
    }
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
    expect(devicesUsed).toEqual([]);
    await user.click(pad(1));
    expect(alerts()).toEqual([]);
    expect(noteField(9)).toBeValid();
    await run(user, 23);
    expect(notesOn()).toContain(36);
  });

  it.each(['128', '', '36.5'])(
    'refuses “%s” as it was typed, until it is corrected or its pad is left out',
    async (typed) => {
      const { user } = await openLayout();
      only(1, 9);
      setNote(9, typed);
      expect(noteOf(9)).toBe(typed);
      expect(noteField(9)).toHaveAccessibleDescription(/whole number from 0 to 127/);
      await user.click(start());
      expect(alerts()).toEqual([
        expect.stringMatching(/^Note for pad 9, closed hi-hat must be a whole number/),
      ]);
      expect(midi.outputs[0].send).not.toHaveBeenCalled();
      expect(noteOf(9)).toBe(typed);
      // The other choice has nothing to do with it, and it is still there after that.
      await user.click(inOrder());
      expect(alerts()).toEqual([]);
      set('Number of pads', 25);
      await user.click(matched());
      expect(noteOf(9)).toBe(typed);
      await user.click(pad(9));
      expect(noteOf(9)).toBe('42');
      await run(user, 1);
      expect(notesOn()).toEqual([36]);
    },
  );

  it('counts every pad that is left out on the closed line, also the first and the last', async () => {
    remember({ layout: { inOrder: false } });
    const { user } = open();
    await choose(user);
    const line = () => Number(/(\d+) changed$/.exec(closedLine()!)?.[1] ?? 0),
      before = line(),
      box = (pad: number) => screen.getByRole('checkbox', { name: new RegExp(`^Record pad ${pad}, `) }); // prettier-ignore
    await user.click(box(1));
    expect(line()).toBe(before + 1);
    await user.click(box(24));
    expect(line()).toBe(before + 2);
    await user.click(box(1));
    expect(line()).toBe(before + 1);
  });

  it('gets its standard notes back at once, and leaves out the same pads', async () => {
    const { user } = await openLayout();
    setNote(1, 24);
    setNote(9, 200);
    await user.click(pad(3));
    expect(screen.getByText(/1 note is changed/)).toBeVisible();
    await user.click(button('Put the standard notes back'));
    expect([noteOf(1), noteOf(9)]).toEqual(['36', '42']);
    expect(noteField(9)).toBeValid();
    expect(pad(3)).not.toBeChecked();
    expect(saved().layout).toEqual({ inOrder: false, notes: {}, leftOut: [2] });
  });

  it('remembers all of it with the route', async () => {
    const { user } = await openLayout();
    setNote(9, 44);
    await user.click(pad(3));
    const mine = { inOrder: false, notes: { 8: 44 }, leftOut: [2] };
    expect(saved()).toMatchObject({ pads: 16, layout: mine });
    await user.selectOptions(field('Saved setup'), 'ableton');
    expect(noteOf(9)).toBe('42');
    expect(pad(3)).toBeChecked();
    await user.click(inOrder());
    await user.selectOptions(field('Saved setup'), 'custom');
    expect(matched()).toBeChecked();
    expect(noteOf(9)).toBe('44');
    expect(pad(3)).not.toBeChecked();
    await user.click(inOrder());
    expect(saved().layout).toEqual({ ...mine, inOrder: true });
    cleanup();
    remember({ layout: mine });
    await openLayout();
    expect([noteOf(9), noteOf(1)]).toEqual(['44', '36']);
    expect(pad(3)).not.toBeChecked();
  });

  it('is not held up by a stored first note that cannot be used', async () => {
    remember(
      { layout: { inOrder: false, notes: { 8: 'x', 9: 300 }, leftOut: 'all' }, pads: 99 },
      { startNote: 200 },
    );
    const { user } = await openLayout();
    expect([noteOf(9), noteOf(10)]).toEqual(['42', '75']);
    await run(user, 24);
  });

  it('retries a take and records missing notes with what was played for their pads', async () => {
    clipped = new Set([36]);
    lost = new Set([42]);
    const { user } = await openLayout();
    only(1, 9, 11);
    await user.click(start());
    await screen.findByRole('region', { name: 'Unfinished notes' });
    await waitFor(() => expect(start()).toBeEnabled());
    clipped = new Set();
    lost = new Set();
    setNote(1, 24);
    setNote(9, 44);
    await hear(user);
    await user.click(retry(1));
    await finished(1);
    expect(screen.getByRole('region', { name: 'Unfinished notes' }).textContent).toMatch(
      /pad 9, closed hi-hat, .*MIDI 42.*pad 11, open hi-hat, .*MIDI 46/,
    );
    await user.click(button('Record the 2 missing notes'));
    await finished(3);
    expect(notesOn()).toEqual([36, 42, 46]);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [9, 42], [11, 46]));
  });

  it('records a silent note again for its own pad', async () => {
    silent = new Set([42]);
    const { user } = await openLayout();
    only(1, 9);
    await run(user, 1);
    silent = new Set();
    await user.click(button('Record the silent note again'));
    await finished(2);
    await add(user);
    expect(await exported()).toEqual(kit([1, 36], [9, 42]));
  });

  it('names one pad with its sound, and several with their numbers', async () => {
    const { user } = await openLayout([[9, 'hat.wav', 300]]);
    only(1, 2, 9);
    const summary = () => screen.getByText(/^\d+ pads?, OP-XY layout/).textContent;
    expect(screen.getByText('What happens to the sound on pad 9, closed hi-hat?')).toBeVisible();
    await user.click(screen.getByRole('radio', { name: /^Keep/ }));
    fireEvent.click(pad(24));
    expect(summary()).toMatch(
      /Pad 9, closed hi-hat, keeps its sound and is not recorded\. Pads 3,/,
    );
    for (let number = 3; number <= 23; number += 1) if (number !== 9) fireEvent.click(pad(number));
    fireEvent.click(pad(24));
    expect(summary()).toMatch(/Pad 24, guiro, is left out\./);
    await user.click(screen.getByRole('radio', { name: /^Replace/ }));
    for (let number = 1; number <= 23; number += 1) if (number !== 9) fireEvent.click(pad(number));
    await run(user, 1);
    expect(
      screen.getByRole('checkbox', { name: 'Replace “hat.wav” on pad 9, closed hi-hat' }),
    ).toBeChecked();
  });

  it('asks about a pad that is left out by now, and says how to answer', async () => {
    silent = new Set([42]);
    const { user } = await openLayout();
    only(1, 9);
    await run(user, 1);
    load(9, 'new.wav', 300);
    await user.click(pad(9));
    await user.click(button('Record the silent note again'));
    expect(alerts()).toEqual([
      expect.stringMatching(/pad 9, closed hi-hat, which already has a sound.*Tick the box/),
    ]);
    expect(notesOn()).toEqual([36, 42]);
  });

  it('checks the sound of the chosen pad, also after its note was changed', async () => {
    const { user } = await openLayout();
    await user.selectOptions(
      field('Pad for the test note'),
      screen.getByRole('option', { name: /^Pad 9, closed hi-hat, .*MIDI 42/ }),
    );
    await user.click(button('Play a test note'));
    await screen.findByText(/Sound received from pad 9, closed hi-hat, /);
    // On the way to its new note the field has that of another pad.
    setNote(9, 36);
    setNote(9, 3);
    setNote(9, 44);
    expect(screen.queryByText(/Sound received/)).toBeNull();
    await user.click(button('Play a test note'));
    await screen.findByText(/Sound received from pad 9, closed hi-hat, .*MIDI 44/);
    silent = new Set([44]);
    await user.click(button('Play a test note'));
    await buttonEnabled('Try the next pad');
    await user.click(button('Try the next pad'));
    await screen.findByText(/Sound received from pad 10, clave, .*MIDI 75/);
    expect(notesOn()).toEqual([42, 44, 44, 75]);
  });

  it('ends the sound check of a pad that is left out, and only that', async () => {
    const { user } = await openLayout();
    const listen = () => screen.queryByRole('button', { name: 'Listen to it' }),
      check = async () => {
        await user.click(button('Play a test note'));
        await screen.findByText(/Sound received from pad 1, kick, /);
        await waitFor(() => expect(listen()).toBeVisible());
      };
    await check();
    // Neither another pad nor a number that is being typed has to do with it.
    fireEvent.click(pad(2));
    setNote(1, '');
    setNote(9, 200);
    expect(listen()).toBeVisible();
    setNote(1, 36);
    setNote(9, 42);
    expect(listen()).toBeVisible();
    fireEvent.click(pad(2));
    only(1);
    expect(listen()).toBeVisible();
    // It was the last pad, so nothing at all is planned for a moment.
    await user.click(pad(1));
    expect(screen.queryByText(/Sound received/)).toBeNull();
    await user.click(pad(1));
    expect(listen()).toBeNull();
    // Also when another pad has got its note.
    await check();
    await user.click(pad(9));
    setNote(9, 36);
    await user.click(pad(1));
    expect(listen()).toBeNull();
  });

  it('advises to look at the notes when nothing was heard, and to leave pads out for space', async () => {
    silent = new Set([36, 42]);
    const { user } = await openLayout();
    only(1, 9);
    await run(user, 0);
    expect(silentPads()).toMatch(
      /Check the MIDI channel, the notes of the pads and where the sound/,
    );
    for (let number = 1; number <= 24; number += 1)
      if (number !== 1 && number !== 9) fireEvent.click(pad(number));
    set('Hold duration', 17);
    // The test note of 17 seconds is over at once here.
    const wait = globalThis.setTimeout;
    const shorter = vi
      .spyOn(globalThis, 'setTimeout')
      .mockImplementation(((run: () => void, time = 0) => wait(run, time > 1000 ? 0 : time)) as typeof setTimeout); // prettier-ignore
    silent = new Set();
    await hear(user);
    shorter.mockRestore();
    inputRate = 192_000;
    await user.click(start());
    await waitFor(() => expect(alerts().join()).toMatch(/at a time by leaving pads out/));
  });
});
