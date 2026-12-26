import 'fake-indexeddb/auto';
import { StrictMode, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionTake } from '../../audio/recording/captureSession';
import { recordingLeases } from '../../audio/recording/recordingLease';
import { severalSounds } from '../../audio/recording/severalSounds';
import { LONGEST_TEXT, loadSoundList, newSoundList } from '../../audio/recording/soundList';
import { RecordingModal, type RecordingStart } from '../../components/common/RecordingModal';
import { AppContextProvider, useAppContext, useProjectHistory } from '../../context/AppContext';
import { midiRoutes } from '../../midi/routeLease';
import { audioContextManager } from '../../utils/audioContext';
import type { NoteComparison } from '../../utils/heardNote';
import { collectGarbage } from '../fixtures/garbage';
import { indexedDB as database } from '../../utils/indexedDB';
import type { LibraryPresetData } from '../../utils/libraryUtils';
import { buttonEnabled } from '../buttonEnabled';
import { connectInput, hearTestNote, startAutomatic as start } from '../connect';

const midi = vi.hoisted(() => ({
  supported: true,
  enabled: true,
  outputs: [{ id: 'synth', name: 'Synth', state: 'connected', send: vi.fn() }],
  listeners: new Set<() => void>(),
  enable: vi.fn(),
  addListener: (_: string, listener: () => void) => midi.listeners.add(listener),
  removeListener: (_: string, listener: () => void) => midi.listeners.delete(listener),
  getOutputById: (id: string) => midi.outputs.find((output) => output.id === id),
}));
vi.mock('webmidi', () => ({ WebMidi: midi }));
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/test.js' }));
const compareWithSentNote = vi.hoisted(() => vi.fn());
vi.mock('../../utils/heardNote', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/heardNote')>()),
  compareWithSentNote,
}));

const RATE = 8_000;
const send = midi.outputs[0].send,
  sent = () => send.mock.calls.map(([message]) => message as number[]),
  notesOn = () =>
    sent()
      .filter(([status]) => (status & 0xf0) === 0x90)
      .map(([, note]) => note),
  programs = () =>
    sent()
      .filter(([status]) => status === 0xc0)
      .map(([, program]) => program);
/** What the instrument does with a note of a program, counted from 0. Everything else sounds. */
let silent: (program: number, note: number) => boolean;
/** Whether its takes come back too loud, so that they ask for a retry. */
let clipped = false;
/** Holds the instrument back between a note and its take, and an input before it opens. */
let holdNote: Promise<void> | undefined, holdInput: Promise<void> | undefined;
/** Why an input does not open, and what holds it back when it is closed. */
let inputError: string | undefined, holdClose: Promise<void> | undefined;
let sequence = 0;
interface Deps {
  onStatus: (status: { state: string; elapsedFrames?: number }) => void;
  onTake: (take: SessionTake) => void;
  onSilence?: (silence: { frames: number; sampleRate: number }) => void;
  onError?: (message: string) => void;
}
const sessions: Array<{ deps: Deps; status: { state: string } }> = [];
vi.mock('../../audio/recording/captureSession', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../audio/recording/captureSession')>()),
  CaptureSession: class {
    status = { state: 'idle' };
    deps: Deps;
    started = false;
    constructor(deps: Deps) {
      this.deps = deps;
      sessions.push(this);
    }
    set(state: string) {
      this.status = { state };
      this.deps.onStatus({ ...this.status, elapsedFrames: state === 'recording' ? 128 : 0 });
    }
    async enableInput(_device: string, admit?: (rate: number) => boolean) {
      this.set('requesting-permission');
      await holdInput;
      if (inputError) {
        this.set('error');
        this.deps.onError?.(inputError);
        return false;
      }
      if (admit?.(RATE) === false) return false;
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
      const note = notesOn().at(-1) ?? 0,
        program = programs().at(-1) ?? 0;
      await holdNote;
      if (this.started && this.status.state !== 'closed') {
        this.started = false;
        if (silent(program, note)) this.deps.onSilence?.({ frames: 400, sampleRate: RATE });
        else {
          const audioBuffer = new AudioContext().createBuffer(1, 400, RATE);
          audioBuffer.getChannelData(0).fill(clipped ? 1 : 0.3);
          this.deps.onTake({
            id: `take-${++sequence}`,
            audioBuffer,
            frames: 400,
            sampleRate: RATE,
            channels: 1,
            actualPreRollFrames: 0,
            completionReason: 'manual',
          } as SessionTake);
        }
      }
      if (this.status.state !== 'closed') this.set('stopped');
    }
    async dispose() {
      await holdClose;
      this.set('closed');
    }
  },
}));

let context: ReturnType<typeof useAppContext>, edits: ReturnType<typeof useProjectHistory>;
function Probe() {
  context = useAppContext();
  edits = useProjectHistory();
  return (
    <output aria-label="Notifications">
      {context.state.notifications.map(({ message }) => message).join(' ')}
    </output>
  );
}
interface Opening {
  start?: RecordingStart;
}
function App({ start = 'instrument' }: Opening) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Probe />
      <button onClick={() => setOpen(true)}>Open recorder</button>
      <RecordingModal
        isOpen={open}
        onClose={() => setOpen(false)}
        instrument="multisample"
        target={{ kind: 'multisample' }}
        start={start}
      />
    </>
  );
}
const button = (name: string | RegExp) => screen.getByRole('button', { name }),
  field = (label: string) => screen.getByLabelText(label) as HTMLInputElement,
  type = (label: string, value: string | number) =>
    fireEvent.change(field(label), { target: { value: String(value) } }),
  /** What is told there, without the buttons beside it. */
  words = (told: Element | null) => {
    const copy = told?.cloneNode(true) as Element | undefined;
    copy?.querySelectorAll('button').forEach((one) => one.remove());
    return copy?.textContent?.trim() ?? '';
  },
  text = (selector: string) => words(document.querySelector(selector)),
  alerts = () => screen.queryAllByRole('alert').map(words),
  summary = () => screen.queryByRole('region', { name: 'Result of the last recording' }),
  results = () =>
    within(summary()!)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  nameFields = () => screen.getAllByLabelText(/^Name of sound/) as HTMLInputElement[],
  names = () => nameFields().map(({ value }) => value),
  /** Why Start is closed, or that it is open. */
  startsAfter = () => text('[data-starts-after]'),
  first = () => button('Record first note only'),
  AGAIN = /^Record (?!the ).* again$/,
  row = () => screen.findByRole('group', { name: /^Recording .* of \d+$/ }),
  goOn = () => screen.queryByRole('button', { name: 'I have changed it, go on' });

/** Opens the recorder. */
function open(opening: Opening = {}) {
  render(
    <StrictMode>
      <AppContextProvider>
        <App {...opening} />
      </AppContextProvider>
    </StrictMode>,
  );
  showAll();
  return userEvent.setup();
}
/** Shows the settings behind Advanced. */
function showAll() {
  document.querySelector<HTMLDetailsElement>('details[data-advanced]')!.open = true;
}
type User = ReturnType<typeof userEvent.setup>;
const chooseSeveral = (user: User) => user.click(screen.getByRole('radio', { name: /^Several/ }));
async function check(user: User) {
  await hearTestNote(user);
  send.mockClear();
}
/** Opens the recorder with a list that can be recorded. */
async function openList(sounds: string[], { byHand = false } = {}) {
  const user = open();
  await chooseSeveral(user);
  for (let more = sounds.length - nameFields().length; more > 0; more -= 1)
    await user.click(button('Add a sound'));
  sounds.forEach((name, index) => type(`Name of sound ${index + 1}`, name));
  if (byHand) await user.click(screen.getByRole('radio', { name: /by hand/ }));
  else type('Loading time', 0);
  await check(user);
  return user;
}
const finished = () => waitFor(() => expect(summary()).not.toBeNull());
const library = async () =>
  Object.fromEntries(
    (await database.getAllPresets()).map(({ name, data }) => [
      name,
      (data as LibraryPresetData).multisampleFiles.map((zone) => zone.rootNote),
    ]),
  );
const portsChanged = () => act(() => [...midi.listeners].forEach((listener) => listener()));
function gate() {
  let open!: () => void;
  const closed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { closed, open };
}

let stored: Record<string, string>;
beforeEach(async () => {
  vi.restoreAllMocks();
  await database.clearAll();
  stored = {
    'op-patchstudio:auto-sampling:v1': JSON.stringify({
      profile: 'custom',
      routes: {
        custom: {
          audioDeviceId: '',
          outputId: 'synth',
          settings: { startNote: 48, endNote: 60, step: 12, velocity: 100, channel: 1, holdSeconds: 0, tailSeconds: 0, settleSeconds: 0, stopWhenFaded: false }, // prettier-ignore
        },
      },
    }),
  };
  vi.mocked(localStorage.getItem).mockImplementation((key) => stored[key] ?? null);
  vi.mocked(localStorage.setItem).mockImplementation((key, value) => {
    stored[key] = value;
  });
  vi.stubGlobal('AudioWorkletNode', class {});
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  Object.assign(navigator.mediaDevices, {
    getUserMedia: vi.fn(),
    enumerateDevices: vi.fn().mockResolvedValue([]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  silent = () => false;
  clipped = false;
  holdNote = holdInput = holdClose = inputError = undefined;
  sessions.length = 0;
  midi.outputs[0].state = 'connected';
  send.mockReset();
  compareWithSentNote
    .mockReset()
    .mockImplementation(async (_, sentNote: number): Promise<NoteComparison> => ({ kind: 'same', heardNote: sentNote }) as NoteComparison); // prettier-ignore
  severalSounds.closeSummary();
  severalSounds.choose(false);
  severalSounds.changeList(newSoundList);
  // Each test is a page of its own.
  severalSounds.answerFor();
});
afterEach(async () => {
  severalSounds.stop();
  await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
  cleanup();
  vi.unstubAllGlobals();
});

describe('choosing several sounds', () => {
  it('records one sound as always until several are chosen', async () => {
    const user = open();
    expect(screen.getByRole('radio', { name: /^One sound/ })).toBeChecked();
    expect(screen.queryByRole('region', { name: 'Several sounds' })).toBeNull();
    expect(first()).toBeVisible();
    await chooseSeveral(user);
    expect(screen.queryByRole('button', { name: 'Record first note only' })).toBeNull();
    expect(names()).toEqual(['', '']);
    expect(field('Program of sound 2').value).toBe('2');
  });

  it('is offered whatever is recorded, and stays chosen', async () => {
    severalSounds.choose(true);
    open();
    expect(screen.getByRole('radio', { name: /^Several/ })).toBeChecked();
  });
});

describe('stopping what the panel itself records while several sounds are chosen', () => {
  const stops = () => screen.queryAllByRole('button', { name: /^Stop( recording)?$/ }),
    released = () => waitFor(() => expect(recordingLeases.current()).toBeUndefined());

  it('stops the sound check while the permission is asked for', async () => {
    const user = open();
    await chooseSeveral(user);
    expect(stops()).toHaveLength(0);
    holdInput = gate().closed;
    await user.click(button('Play a test note'));
    expect(stops()).toHaveLength(1);
    await user.click(button('Stop'));
    await released();
    expect(stops()).toHaveLength(0);
    expect(sent()).toEqual([]);
    expect(button('Play a test note')).toHaveFocus();
  });

  it('stops the test note while it sounds', async () => {
    const user = open();
    await chooseSeveral(user);
    type('Hold duration', 5);
    await user.click(button('Play a test note'));
    await waitFor(() => expect(notesOn()).toEqual([48]));
    expect(start()).toBeDisabled();
    expect(stops()).toHaveLength(1);
    expect(stops()[0]).toHaveFocus();
    await user.click(button('Stop'));
    await released();
    expect(sent()).toEqual([
      [0x90, 48, 100],
      [0x80, 48, 0],
    ]);
    expect(screen.queryByText(/^Sound received/)).toBeNull();
    expect(start()).toBeDisabled();
  });

  it('stops a missing note, and the note is still missing then', async () => {
    const user = open();
    await check(user);
    const stopNote = async (began: number) => {
      await waitFor(() => expect(notesOn()).toHaveLength(began));
      expect(stops()).toHaveLength(1);
      await user.click(button('Stop recording'));
    };
    let note = gate();
    holdNote = note.closed;
    await user.click(start());
    await stopNote(1);
    note.open();
    await released();
    await chooseSeveral(user);
    note = gate();
    holdNote = note.closed;
    await user.click(button(/^Record missing .*48/));
    await stopNote(2);
    note.open();
    await released();
    expect(notesOn()).toEqual([48, 48]);
    expect(button(/^Record missing .*48/)).toBeEnabled();
  });

  it('is not pressed by the Enter that began it and is still held', async () => {
    const user = open();
    await chooseSeveral(user);
    const input = gate();
    holdInput = input.closed;
    await user.click(button('Play a test note'));
    expect(button('Stop')).toHaveFocus();
    // False: the browser does not press the button for it.
    expect(fireEvent.keyDown(document.activeElement!, { key: 'Enter', repeat: true })).toBe(false);
    input.open();
    await screen.findByText(/^Sound received/);
  });

  it('leaves the other buttons that get the focus alone for a held Enter too', async () => {
    const user = await openList(['Bass', 'Lead']),
      held = (name: string | RegExp) =>
        fireEvent.keyDown(button(name), { key: 'Enter', repeat: true });
    await user.click(start());
    await finished();
    expect(held('Open the Library')).toBe(false);
    await user.click(screen.getByRole('radio', { name: /^One sound/ }));
    await check(user);
    clipped = true;
    await user.click(first());
    await screen.findByRole('button', { name: AGAIN });
    expect(held(AGAIN)).toBe(false);
    clipped = false;
    type('Highest note', 72);
    type('Lowest note', 60);
    await check(user);
    const note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([60]));
    await user.click(button('Stop recording'));
    note.open();
    const missing = await screen.findAllByRole('button', { name: /^Record missing/ });
    expect(fireEvent.keyDown(missing[0], { key: 'Enter', repeat: true })).toBe(false);
    await user.click(button('Close'));
    expect(held('Resume recording')).toBe(false);
  });
});

describe('the numbers that all sounds share', () => {
  /** Several sounds are chosen, and a test note was heard. */
  async function openHeard() {
    const user = open();
    await chooseSeveral(user);
    await check(user);
    return user;
  }
  const shared = [
    ['MIDI channel', '17', /whole number from 1 to 16/],
    ['MIDI channel', '', /whole number from 1 to 16/],
    ['Velocity', '0', /whole number from 1 to 127/],
    ['Lowest note', '128', /^Lowest note must be a whole number from 0 to 127/],
    ['Hold duration', '', /number from 0 to 17.9/],
    ['Release tail', '20', /number from 0 to 17.9/],
    ['Between-note settling', '6', /number from 0 to 5/],
    ['Audio readiness timeout', '0', /number from 0.1 to 10/],
  ] as const;

  it.each(shared)('are refused for a test note too: %s “%s”', async (label, wrong, reason) => {
    const user = await openHeard();
    type(label, wrong);
    fireEvent.blur(field(label));
    expect(field(label).value).toBe(wrong);
    expect(field(label)).toHaveAccessibleDescription(reason);
    await user.click(button('Play a test note'));
    expect(alerts()).toEqual([expect.stringMatching(reason)]);
    expect(sent()).toEqual([]);
    expect(recordingLeases.current()).toBeUndefined();
  });

  it('stay as they were typed, and nothing starts with them', async () => {
    const user = await openHeard();
    ['Bass', 'Lead'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
    type('MIDI channel', 17);
    type('Lowest note', 200);
    expect(field('Lowest note').value).toBe('200');
    expect(field('Lowest note')).toHaveAttribute('aria-invalid', 'true');
    type('Lowest note', 48);
    await user.click(start());
    expect(alerts()).toEqual(['MIDI channel must be a whole number from 1 to 16.']);
    expect(sent()).toEqual([]);
    expect(field('MIDI channel').value).toBe('17');
    type('MIDI channel', 1);
    expect(alerts()).toEqual([]);
    type('Loading time', 0);
    await user.click(start());
    await finished();
    expect(programs()).toEqual([0, 1]);
  });

  it.each([
    ['Highest note', '', 60],
    ['Highest note', '128', 60],
    ['Note step', '0', 12],
    ['Note step', '1.5', 12],
  ] as const)(
    'can be corrected without another test note: %s “%s”',
    async (label, wrong, right) => {
      const user = await openHeard();
      ['Bass', 'Lead'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
      type(label, wrong);
      // It is told beside Start, and leads there.
      expect(text('[data-start-problem]')).toMatch(new RegExp(`^${label} must be`));
      await user.click(button('Open it'));
      expect(field(label)).toHaveFocus();
      expect(field(label).value).toBe(wrong);
      for (const pressed of [button('Play a test note'), start()]) {
        await user.click(pressed);
        expect(alerts()).toEqual([expect.stringMatching(`^${label} must be`)]);
      }
      expect(sent()).toEqual([]);
      type(label, right);
      expect(alerts()).toEqual([]);
      expect(text('[data-start-problem]')).toBe('');
      expect(start()).toBeEnabled();
      expect(startsAfter()).not.toMatch(/test note/);
    },
  );

  const refusesEndNote = async (user: User) => {
    expect(field('Highest note').value).toBe('60.5');
    expect(field('Highest note')).toHaveAccessibleDescription(
      /^Highest note must be a whole number/,
    );
    await user.click(button('Play a test note'));
    expect(alerts()).toContainEqual(expect.stringMatching(/^Highest note must be a whole number/));
    expect(sent()).toEqual([]);
    expect(sessions).toHaveLength(0);
  };
  it('are looked at when they come from one sound', async () => {
    const user = open();
    type('Highest note', 60.5);
    fireEvent.blur(field('Highest note'));
    await chooseSeveral(user);
    await refusesEndNote(user);
    type('Highest note', 60);
    expect(field('Highest note')).toHaveAttribute('aria-invalid', 'false');
    await check(user);
  });

  it('are looked at when they come with a profile', async () => {
    const preferences = JSON.parse(stored['op-patchstudio:auto-sampling:v1']);
    preferences.routes.ableton = structuredClone(preferences.routes.custom);
    preferences.routes.ableton.settings.endNote = 60.5;
    stored['op-patchstudio:auto-sampling:v1'] = JSON.stringify(preferences);
    const user = open();
    await chooseSeveral(user);
    type('Highest note', 62);
    await user.selectOptions(field('Saved setup'), 'ableton');
    await refusesEndNote(user);
    await user.selectOptions(field('Saved setup'), 'custom');
    expect(field('Highest note').value).toBe('62');
    await check(user);
  });

  it('are corrected as always for one sound', async () => {
    open();
    type('MIDI channel', 17);
    fireEvent.blur(field('MIDI channel'));
    expect(field('MIDI channel').value).toBe('16');
    type('Velocity', '');
    fireEvent.blur(field('Velocity'));
    expect(field('Velocity').value).toBe('100');
  });
});

describe('the list of sounds', () => {
  it('shows each problem at its field, and never changes what was typed', async () => {
    const user = open();
    await chooseSeveral(user);
    // Nobody has typed anything yet, so no field complains.
    expect(field('Name of sound 1')).toHaveAttribute('aria-invalid', 'false');
    expect(text('[data-sounds-problem]')).toBe('Give sound 1 a name.');
    type('Name of sound 1', 'Bass');
    type('Name of sound 2', 'bass ');
    expect(field('Name of sound 2')).toHaveAccessibleDescription(/have the same name/);
    type('Name of sound 2', 'Lead');
    for (const wrong of ['', '0', '129', '1.5', '1e1', 'x']) {
      type('Program of sound 1', wrong);
      expect(field('Program of sound 1').value).toBe(wrong);
      expect(field('Program of sound 1')).toHaveAccessibleDescription(/from 1 to 128/);
      fireEvent.blur(field('Program of sound 1'));
      expect(field('Program of sound 1').value).toBe(wrong);
    }
    type('Program of sound 1', 2);
    expect(field('Program of sound 2')).toHaveAccessibleDescription(/select the same program/);
    type('Program of sound 1', 1);
    type('Loading time', '');
    expect(field('Loading time')).toHaveAccessibleDescription(/must be 0 to 30 seconds/);
    type('Loading time', '1,5');
    expect(screen.queryByLabelText(/^Bank/)).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: 'Select a bank as well' }));
    type('Bank MSB of sound 1', 128);
    expect(field('Bank MSB of sound 1')).toHaveAccessibleDescription(/from 0 to 127/);
    // What is not sent is not wrong either.
    await user.click(screen.getByRole('checkbox', { name: 'Select a bank as well' }));
    expect(text('[data-sounds-problem]')).toBe('');
  });

  it('takes no text that would not come back in a new visit', async () => {
    const user = open();
    await chooseSeveral(user);
    for (const label of ['Name of sound 1', 'Program of sound 1', 'Loading time']) {
      await user.clear(field(label));
      await user.click(field(label));
      await user.paste('7'.repeat(600));
      expect(field(label).value).toBe('7'.repeat(LONGEST_TEXT));
    }
    const { rows, loading } = loadSoundList();
    expect([rows[0].name, rows[0].program, loading]).toEqual(
      Array(3).fill('7'.repeat(LONGEST_TEXT)),
    );
  });

  it('adds and removes sounds, and keeps the focus in the list', async () => {
    const user = open();
    await chooseSeveral(user);
    expect(button('Remove sound 1')).toBeDisabled();
    await user.click(button('Add a sound'));
    expect(field('Name of sound 3')).toHaveFocus();
    await user.keyboard('Third');
    expect(field('Program of sound 3').value).toBe('3');
    await user.click(button('Remove sound 3, Third'));
    expect(field('Name of sound 2')).toHaveFocus();
    for (let more = 0; more < 14; more += 1) await user.click(button('Add a sound'));
    expect(nameFields()).toHaveLength(16);
    expect(button('Add a sound')).toBeDisabled();
    // A held Enter adds or removes no second one.
    expect(fireEvent.keyDown(button('Remove sound 1'), { key: 'Enter', repeat: true })).toBe(false);
  });

  it('is still there after the recorder was closed, with another profile, and in a new visit', async () => {
    const user = open();
    await chooseSeveral(user);
    type('Name of sound 1', 'Bass');
    type('Program of sound 1', 'wrong');
    fireEvent.change(field('Saved setup'), { target: { value: 'ableton' } });
    expect(names()).toEqual(['Bass', '']);
    await user.click(button('Close'));
    await user.click(button('Open recorder'));
    expect(names()).toEqual(['Bass', '']);
    expect(field('Program of sound 1').value).toBe('wrong');
    const { loadSoundList } = await import('../../audio/recording/soundList');
    expect(loadSoundList().rows.map(({ name, program }) => [name, program])).toEqual([
      ['Bass', 'wrong'],
      ['', '2'],
    ]);
  });

  it('tells before the start what will happen', async () => {
    const user = open();
    await chooseSeveral(user);
    type('Name of sound 1', 'Bass');
    type('Name of sound 2', 'Lead');
    type('Hold duration', 5);
    expect(text('[data-sounds-plan]')).toMatch(
      /^Records 2 sounds with 2 notes each, from .*MIDI 48.* to .*MIDI 60.*about 24 seconds/,
    );
    const several = screen.getByRole('region', { name: 'Several sounds' });
    expect(several).toHaveTextContent('a preset of its own in the Library');
    expect(several).toHaveTextContent('The open project is not changed');
    expect(several).toHaveTextContent('Keep this window visible');
    await user.click(screen.getByRole('radio', { name: /by hand/ }));
    expect(several).toHaveTextContent('Select “Bass” on your instrument before you start.');
    expect(screen.queryByLabelText(/^Program of/)).toBeNull();
  });
});

describe('starting several sounds', () => {
  it('is refused with a reason, at the field where there is one, and sends nothing', async () => {
    const user = open();
    await chooseSeveral(user);
    expect(start()).toBeDisabled();
    expect(startsAfter()).toBe('Connect first.');
    await check(user);
    // The list is behind Advanced, so its problem is told here and opens it.
    document.querySelector<HTMLDetailsElement>('details[data-advanced]')!.open = false;
    expect(alerts()).toEqual([]);
    await user.click(start());
    expect(alerts()).toEqual(['Give sound 1 a name.']);
    expect(field('Name of sound 1')).toHaveFocus();
    expect(field('Name of sound 1')).toBeVisible();
    type('Name of sound 1', 'Bass');
    type('Name of sound 2', 'Lead');
    expect(alerts()).toEqual([]);
    type('Highest note', 200);
    fireEvent.blur(field('Highest note'));
    expect(field('Highest note').value).toBe('200');
    await user.click(start());
    expect(alerts()).toEqual(['Highest note must be a whole number from 0 to 127.']);
    type('Highest note', 60);
    expect(alerts()).toEqual([]);
    midi.outputs[0].state = 'disconnected';
    await user.click(start());
    expect(alerts()).toEqual(['Choose where the notes go to first.']);
    expect(sent()).toEqual([]);
    expect(await library()).toEqual({});
  });

  it('is refused while something else uses the output, and can be started after that', async () => {
    const user = await openList(['Bass', 'Lead']),
      other = midiRoutes.acquire('synth', 'stem-capture')!;
    await user.click(start());
    await waitFor(() => expect(alerts()).toEqual(['Something else is using this MIDI output.']));
    expect(recordingLeases.current()).toBeUndefined();
    // The focus went with the Stop button.
    expect(screen.getByRole('region', { name: 'Several sounds' })).toHaveFocus();
    other.release();
    await user.click(start());
    await finished();
    expect(alerts()).toEqual([]);
  });
});

describe('recording several sounds', () => {
  it('saves each as a preset of its own and leaves the project alone', async () => {
    const user = await openList(['Bass', 'Lead', 'Pad']),
      before = context.state;
    await user.click(start());
    await finished();
    expect(programs()).toEqual([0, 1, 2]);
    expect(await library()).toEqual({ Bass: [60, 48], Lead: [60, 48], Pad: [60, 48] });
    expect(results()).toEqual([
      expect.stringContaining('Saved as “Bass” with 2 notes.'),
      expect.stringContaining('Saved as “Lead” with 2 notes.'),
      expect.stringContaining('Saved as “Pad” with 2 notes.'),
    ]);
    expect(screen.getByRole('heading', { name: 'All 3 sounds are saved in the Library' })).toHaveFocus(); // prettier-ignore
    expect(text('[data-sounds-result]')).toBe('All 3 sounds are saved in the Library.');
    expect(context.state.multisampleFiles).toBe(before.multisampleFiles);
    expect(context.state.notifications).toEqual([]);
    expect(recordingLeases.current()).toBeUndefined();
    expect(midiRoutes.current('synth')).toBeUndefined();
  });

  it('locks the recorder and shows where it is, but does not announce every note', async () => {
    const user = await openList(['Bass', 'Lead']),
      told: string[] = [],
      region = document.querySelector('[data-sounds-announcement]')!,
      observer = new MutationObserver(() => told.push(region.textContent!));
    observer.observe(region, { childList: true, characterData: true, subtree: true });
    const note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-step]')).toMatch(/^Recording note 1 of 2, .*48/));
    expect(button('Stop recording')).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Start recording$/ })).toBeNull();
    for (const control of [
      field('Name of sound 1'),
      field('Lowest note'),
      field('Notes go to (MIDI)'),
      field('Sound comes from'),
      button('Add a sound'),
      button('Play a test note'),
      screen.getByRole('radio', { name: /^One sound/ }),
    ])
      expect(control).toBeDisabled();
    note.open();
    await finished();
    observer.disconnect();
    expect(new Set(told)).toEqual(
      new Set(['Recording sound 1 of 2, “Bass”.', 'Recording sound 2 of 2, “Lead”.', '']),
    );
    expect(told).toHaveLength(3);
  });

  it('tells each sound once, and nothing in between, in any live region', async () => {
    const user = await openList(['Bass', 'Lead']),
      dialog = screen.getByRole('dialog'),
      selector = '[aria-live]:not([aria-live="off"]), [role="status"], [role="alert"]',
      live = () => [...dialog.querySelectorAll(selector)],
      known = new Map(live().map((region) => [region, region.textContent])),
      told: string[] = [];
    const observer = new MutationObserver((changes) => {
      const turnedOn = changes.flatMap(({ type, target }) =>
        type === 'attributes' ? [target as Element] : [],
      );
      for (const region of live()) {
        const { textContent } = region;
        if (textContent && textContent !== known.get(region) && !turnedOn.includes(region))
          told.push(textContent);
        known.set(region, textContent);
      }
    });
    observer.observe(dialog, {
      attributeFilter: ['aria-live', 'role'],
      characterData: true,
      childList: true,
      subtree: true,
    });
    await user.click(start());
    await finished();
    observer.disconnect();
    expect(notesOn()).toEqual([48, 60, 48, 60]);
    expect(told.filter((text) => !/^Play the test note again and listen to it/.test(text))).toEqual(
      [
        // prettier-ignore
        'Recording sound 1 of 2, “Bass”.',
        'Recording sound 2 of 2, “Lead”.',
        'Both sounds are saved in the Library.',
      ],
    );
    // That is only told when all is over.
    expect(told.slice(0, 2).join()).not.toContain('test note');
  });

  it('tells why an input did not open at once, not only when it is cleaned up', async () => {
    const user = await openList(['Bass', 'Brass']),
      closing = gate();
    inputError = 'The audio input could not be used.';
    holdClose = closing.closed;
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-step]')).toContain(inputError));
    expect(text('[data-sounds-step]')).not.toMatch(/Opening/);
    expect(text('[data-sounds-announcement]')).toContain(inputError);
    // Nothing else can record or use the output before that.
    expect(recordingLeases.current()).toBe('several-sounds');
    expect(midiRoutes.acquire('synth', 'autosampling')).toBeUndefined();
    expect(summary()).toBeNull();
    closing.open();
    await finished();
    expect(summary()).toHaveTextContent(inputError);
    expect(recordingLeases.current()).toBeUndefined();
  });

  it('announces that reason once, and does not cut it off when all is over', async () => {
    const user = await openList(['Bass', 'Brass']),
      closing = gate();
    inputError = 'The audio input could not be used.';
    holdClose = closing.closed;
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-announcement]')).toBe(inputError));
    closing.open();
    await finished();
    expect(text('[data-sounds-announcement]')).toBe(inputError);
    expect(text('[data-sounds-result]')).toBe('None of 2 sounds are saved in the Library.');
    expect(summary()).toHaveTextContent(inputError);
    // The next run is told as always.
    inputError = undefined;
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-announcement]')).toMatch(/^Recording sound/));
    await finished();
    expect(text('[data-sounds-announcement]')).toBe('');
  });

  it('announces it with the result when a question was in front of it', async () => {
    const user = await openList(['Bass', 'Brass']),
      input = gate(),
      closing = gate();
    holdInput = input.closed;
    await user.click(start());
    await user.click(button('Close'));
    const resume = await screen.findByRole('button', { name: 'Resume recording' });
    inputError = 'The audio input could not be used.';
    holdClose = closing.closed;
    input.open();
    await waitFor(() => expect(severalSounds.get().running?.ending).toBe(inputError));
    closing.open();
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    await user.click(resume);
    await waitFor(() => expect(text('[data-sounds-result]')).toContain(inputError));
    expect(text('[data-sounds-announcement]')).toBe('');
  });

  it('waits until the user has changed the sound by hand', async () => {
    const user = await openList(['Bass', 'Lead'], { byHand: true });
    await user.click(start());
    await waitFor(() => expect(goOn()).toHaveFocus());
    expect(text('[data-sounds-step]')).toBe('Change the sound on your instrument to “Lead”.');
    expect(text('[data-sounds-announcement]')).toMatch(/^Change the sound .*“Lead”/);
    const group = screen.getByRole('group', { name: 'Recording several sounds' });
    expect(group).toHaveTextContent('1 sound is saved so far.');
    expect(group).toHaveTextContent('stops when this window or tab is hidden');
    expect(notesOn()).toEqual([48, 60]);
    expect(fireEvent.keyDown(goOn()!, { key: 'Enter', repeat: true })).toBe(false);
    expect(notesOn()).toEqual([48, 60]);
    await user.keyboard('{Enter}');
    await finished();
    expect(notesOn()).toEqual([48, 60, 48, 60]);
    expect(programs()).toEqual([]);
    expect(await library()).toEqual({ Bass: [60, 48], Lead: [60, 48] });
  });

  it('can be stopped in that wait, and gives back what was not saved', async () => {
    const user = await openList(['Bass', 'Lead', 'Pad'], { byHand: true });
    await user.click(start());
    await waitFor(() => expect(goOn()).not.toBeNull());
    await user.click(button('Stop recording'));
    await finished();
    expect(results()).toEqual([
      expect.stringContaining('Saved as “Bass”'),
      expect.stringContaining('Not finished. 0 of 2 notes were recorded'),
      expect.stringContaining('Not started.'),
    ]);
    expect(summary()).toHaveTextContent('The recording was stopped.');
    expect(screen.getByRole('heading', { name: '1 of 3 sounds is saved in the Library' })).toHaveFocus(); // prettier-ignore
    await user.click(button('Put 2 sounds that were not saved back into the list'));
    expect(names()).toEqual(['Lead', 'Pad']);
    expect(field('Name of sound 1')).toHaveFocus();
    // The summary stays until the next run ends.
    expect(summary()).not.toBeNull();
    // The check was for the sound that the instrument had then.
    await check(user);
    await user.click(start());
    expect(summary()).toBeNull();
    await waitFor(() => expect(goOn()).not.toBeNull());
    await user.click(goOn()!);
    await finished();
    expect(await library()).toEqual({ Bass: [60, 48], Lead: [60, 48], Pad: [60, 48] });
  });

  it('gives nothing back into a list that is too full, and loses nothing at a reload', async () => {
    const user = await openList(['Bass', 'Lead', 'Pad'], { byHand: true });
    await user.click(start());
    await waitFor(() => expect(goOn()).not.toBeNull());
    await user.click(button('Stop recording'));
    await finished();
    const mine = Array.from({ length: 16 }, (_, index) => `Mine ${index + 1}`),
      { soundRow, loadSoundList } = await import('../../audio/recording/soundList'),
      reloaded = () => loadSoundList().rows.map(({ name }) => name);
    act(() =>
      severalSounds.changeList((list) => ({
        ...list,
        rows: mine.map((name) => soundRow({ name })),
      })),
    );
    const putBack = button('Put 2 sounds that were not saved back into the list'),
      refused = () => alerts().join();
    await user.click(putBack);
    expect(refused()).toMatch(/at most 16 sounds.*it would have 18.*Remove 2 sounds/);
    expect(putBack).toHaveFocus();
    expect(names()).toEqual(mine);
    expect(reloaded()).toEqual(mine);
    expect(summary()).not.toBeNull();
    await user.click(button('Remove sound 1, Mine 1'));
    expect(refused()).toMatch(/Remove 1 sound /);
    await user.click(putBack);
    expect(names()).toEqual(mine.slice(1));
    await user.click(button('Remove sound 1, Mine 2'));
    expect(refused()).toBe('');
    await user.click(putBack);
    expect(names()).toEqual(['Lead', 'Pad', ...mine.slice(2)]);
    expect(reloaded()).toEqual(names());
  });

  it('is closed only after a question, and then ends properly and tells what came of it', async () => {
    const user = await openList(['Bass', 'Lead'], { byHand: true });
    await user.click(start());
    await waitFor(() => expect(goOn()).not.toBeNull());
    await user.click(button('Close'));
    const question = screen.getByRole('alertdialog');
    expect(question).toHaveTextContent('already saved stay in the Library');
    await user.click(within(question).getByRole('button', { name: 'Resume recording' }));
    expect(goOn()).toBeEnabled();
    await user.click(button('Close'));
    await user.click(button('Stop and discard'));
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    expect(recordingLeases.current()).toBeUndefined();
    expect(midiRoutes.current('synth')).toBeUndefined();
    await user.click(button('Open recorder'));
    expect(results()[0]).toContain('Saved as “Bass”');
    await user.click(button('Close this summary'));
    expect(summary()).toBeNull();
    expect(document.body).not.toHaveFocus();
    await user.click(button('Close'));
    await user.click(button('Open recorder'));
    expect(summary()).toBeNull();
  });

  it('leads to the question by hand that came up behind the one about closing', async () => {
    const user = await openList(['Bass', 'Lead'], { byHand: true }),
      note = gate(),
      behind = () => text('[data-sounds-announcement]');
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    await user.click(button('Close'));
    const resume = button('Resume recording');
    await waitFor(() => expect(resume).toHaveFocus());
    note.open();
    await waitFor(() => expect(severalSounds.get().running?.progress.step).toBe('change-by-hand'));
    expect(resume).toHaveFocus();
    // Nobody can hear it yet.
    expect(behind()).toBe('Recording sound 1 of 2, “Bass”.');
    await user.click(resume);
    await waitFor(() => expect(goOn()).toHaveFocus());
    expect(behind()).toMatch(/^Change the sound on your instrument to “Lead”/);
    // It leads there once. After that the focus goes back to where it was.
    await user.click(button('Close'));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(button('Close')).toHaveFocus());
    await user.click(goOn()!);
    await finished();
  });

  it('tells the result that came behind the question about closing', async () => {
    const user = await openList(['Bass', 'Lead']),
      note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    act(() => button('Stop recording').focus());
    // The question goes back to the button that had the focus, which has gone by then.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    const resume = await screen.findByRole('button', { name: 'Resume recording' });
    note.open();
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    expect(resume).toHaveFocus();
    expect(text('[data-sounds-result]')).toBe('');
    await user.click(resume);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: /^Both sounds are saved/ })).toHaveFocus(),
    );
    expect(text('[data-sounds-result]')).toBe('Both sounds are saved in the Library.');
  });

  it('leads to the result that came behind it although Close has the focus again', async () => {
    const user = await openList(['Bass', 'Lead']),
      note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    await user.click(button('Close'));
    note.open();
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    await user.click(button('Resume recording'));
    const heading = screen.getByRole('heading', { name: /^Both sounds are saved/ });
    await waitFor(() => expect(heading).toHaveFocus());
    // Once: after that the user goes where they like.
    await user.click(button('Recording help'));
    await user.click(button('Close this summary'));
    expect(heading).not.toHaveFocus();
  });

  it('leaves the focus alone when the result comes after the question', async () => {
    const user = await openList(['Bass', 'Lead']),
      note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    await user.click(button('Close'));
    await user.click(button('Resume recording'));
    await waitFor(() => expect(button('Close')).toHaveFocus());
    note.open();
    await finished();
    expect(button('Close')).toHaveFocus();
  });

  it('tells why it failed, and a note that still sounds, also when the recorder was closed', async () => {
    const user = await openList(['Bass', 'Lead']);
    // Long enough that the note still sounds when the output goes.
    type('Hold duration', 0.5);
    await check(user);
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    midi.outputs[0].state = 'disconnected';
    portsChanged();
    await finished();
    expect(summary()).toHaveTextContent('The selected MIDI output disconnected.');
    expect(alerts().join()).toContain('MIDI note 48 could not be released');
    expect(screen.getByLabelText('Notifications')).toHaveTextContent('');
    midi.outputs[0].state = 'connected';
    portsChanged();
    fireEvent.change(field('Notes go to (MIDI)'), { target: { value: 'synth' } });
    await check(user);
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    send.mockImplementation(([status]: number[]) => {
      if (status === 0x80) throw new Error('unplugged');
    });
    await user.click(button('Close'));
    await user.click(button('Stop and discard'));
    await waitFor(() =>
      expect(screen.getByLabelText('Notifications')).toHaveTextContent(
        'MIDI note 48 could not be released',
      ),
    );
    expect(context.state.notifications).toHaveLength(1);
  });

  it('lists what was left out and why, and names that were taken', async () => {
    const user = await openList(['Bass', 'Lead', 'Pad']);
    silent = (program, note) => program === 1 || (program === 0 && note === 48);
    await user.click(start());
    await finished();
    expect(results()).toEqual([
      expect.stringMatching(/Saved as “Bass” with 1 note\..*Left out .*: No sound was heard\./),
      expect.stringMatching(/Not saved, because none of its notes could be used\..*Left out/),
      expect.stringContaining('Saved as “Pad” with 2 notes.'),
    ]);
    expect(summary()).toHaveTextContent('needs at least two');
    await user.click(button('Put 1 sound that was not saved back into the list'));
    expect(names()).toEqual(['Lead', '']);
    type('Name of sound 2', 'Pad');
    silent = () => false;
    await check(user);
    await user.click(start());
    await finished();
    expect(results()[1]).toContain(
      'Saved as “Pad 2” with 2 notes. “Pad” was in the Library already.',
    );
  });

  it('leaves Undo and Redo of the open project as they were', async () => {
    const user = await openList(['Bass', 'Lead']),
      named = (presetName: string) =>
        act(() => context.dispatch({ type: 'SET_MULTISAMPLE_PRESET_NAME', payload: presetName })),
      name = () => context.state.multisampleSettings.presetName;
    named('First');
    named('Second');
    act(() => context.dispatch({ type: 'UNDO' }));
    expect([name(), edits.canUndo, edits.canRedo]).toEqual(['First', true, true]);
    await user.click(start());
    await finished();
    expect([name(), edits.canUndo, edits.canRedo]).toEqual(['First', true, true]);
    act(() => context.dispatch({ type: 'REDO' }));
    expect(name()).toBe('Second');
  });

  it('stops when the window is hidden, and says so', async () => {
    const user = await openList(['Bass', 'Lead'], { byHand: true });
    await user.click(start());
    await waitFor(() => expect(goOn()).not.toBeNull());
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    await finished();
    hidden.mockRestore();
    expect(summary()).toHaveTextContent('stopped because this window or tab was hidden');
    expect(alerts()).toEqual([]);
  });

  it('goes to the Library, and asks first when recordings were not added', async () => {
    const opened = vi.fn();
    window.addEventListener('opstudio-open-workspace', opened);
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    await user.click(button('Open the Library'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(opened).toHaveBeenCalledOnce());
    expect(opened.mock.calls[0][0].detail).toBe('library');
    // With a recording that was not added the question comes first, and Resume leads nowhere.
    await user.click(button('Open recorder'));
    await user.click(screen.getByRole('radio', { name: /^One sound/ }));
    await check(user);
    await user.click(first());
    await row();
    await waitFor(() => expect(button('Open the Library')).toBeEnabled());
    await user.click(button('Open the Library'));
    await user.click(button('Resume recording'));
    await user.click(button('Close'));
    await user.click(button('Stop and discard'));
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(opened).toHaveBeenCalledOnce();
    window.removeEventListener('opstudio-open-workspace', opened);
  });
});

describe('an earlier recording after several sounds', () => {
  const confirm = () => screen.getByRole('checkbox', { name: /^The right sound is selected/ }),
    asks = () => screen.queryByRole('region', { name: 'Sound on the instrument' }),
    chooseOne = (user: User) => user.click(screen.getByRole('radio', { name: /^One sound/ })),
    missing = () => screen.queryAllByRole('button', { name: /^Record missing/ }),
    refusal = /^Nothing was recorded, because the instrument may be on another sound/,
    anotherSound = /^Play the test note again .* may be on another sound now/;
  /** Records a range of one sound that is stopped at its first note. */
  async function stopRange(user: User, open = 2) {
    await check(user);
    const note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48]));
    await user.click(button('Stop recording'));
    note.open();
    holdNote = undefined;
    await waitFor(() => expect(missing()).toHaveLength(open));
    await waitFor(() => expect(start()).toBeEnabled());
  }
  async function recordSeveral(
    user: User,
    { byHand = false, held = undefined as typeof holdNote } = {},
  ) {
    if (byHand) await user.click(screen.getByRole('radio', { name: /by hand/ }));
    else type('Loading time', 0);
    ['Bass', 'Brass'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
    await check(user);
    holdNote = held;
    await user.click(start());
  }

  it('records nothing before the right sound was confirmed, once for all', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    expect(asks()).toBeNull();
    await recordSeveral(user);
    await finished();
    send.mockClear();
    // The missing notes can be recorded here too, but nothing is played without a test note.
    expect(asks()).toHaveTextContent('The instrument may be on another sound now');
    expect(startsAfter()).toMatch(anotherSound);
    expect(missing()).toHaveLength(2);
    for (const closed of [...missing(), start()]) expect(closed).toBeDisabled();
    // A good one is no answer. It may have been for the next sound.
    await check(user);
    expect(confirm()).not.toBeChecked();
    await user.click(missing()[0]);
    expect(alerts()).toEqual([expect.stringMatching(refusal)]);
    expect(confirm()).toHaveFocus();
    await chooseOne(user);
    await user.click(missing()[1]);
    expect(alerts()).toEqual([expect.stringMatching(refusal)]);
    expect(sent()).toEqual([]);
    expect(recordingLeases.current()).toBeUndefined();
    expect(missing()).toHaveLength(2);
    await user.click(confirm());
    expect(alerts()).toEqual([]);
    await user.click(missing()[0]);
    await waitFor(() => expect(missing()).toHaveLength(1));
    await waitFor(() => expect(missing()[0]).toBeEnabled());
    await user.click(missing()[0]);
    await waitFor(() => expect(missing()).toHaveLength(0));
    expect(notesOn()).toEqual([48, 60]);
  });

  it('is not settled by the same note of another sound, only by one of its own', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    type('Lowest note', 60);
    await check(user);
    await user.click(start());
    await row();
    await waitFor(() => expect(start()).toBeEnabled());
    expect(notesOn()).toEqual([60]);
    expect(missing().map((one) => one.textContent)).toEqual([
      expect.stringMatching(/48/),
      expect.stringMatching(/60/),
    ]);
    await user.click(confirm());
    await user.click(missing()[1]);
    await waitFor(() => expect(missing()).toHaveLength(1));
    expect(notesOn()).toEqual([60, 60]);
  });

  it('that was clipped and removed is not settled by the same note of another sound, in review or added', async () => {
    const user = open(),
      recordFirst = async (isClipped = false) => {
        await check(user);
        clipped = isClipped;
        await user.click(first());
        await row();
        await waitFor(() => expect(first()).toBeEnabled());
      };
    await recordFirst(true);
    clipped = false;
    await user.click(button(/^Remove .* of 1$/));
    expect(button(AGAIN)).toBeEnabled();
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await recordFirst();
    expect(button(AGAIN)).toBeInTheDocument();
    await user.click(button(/^Add .*sounds?/));
    await screen.findByRole('group', { name: 'What is left' });
    expect(button(AGAIN)).toBeInTheDocument();
    // The one of its own settles it.
    await check(user);
    await user.click(confirm());
    await user.click(button(AGAIN));
    await waitFor(() => expect(screen.queryByRole('button', { name: AGAIN })).toBeNull());
  });

  it('is settled by a new range once the user says that its sound is back', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await check(user);
    await user.click(confirm());
    await user.click(start());
    await waitFor(() => expect(missing()).toHaveLength(0));
    await waitFor(() => expect(start()).toBeEnabled());
  });

  it('is settled alone by that new range: the notes of the sound after it stay open', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await stopRange(user, 4);
    await check(user);
    await user.click(confirm());
    await user.click(start());
    await waitFor(() => expect(missing()).toHaveLength(2));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(notesOn()).toEqual([48, 60]);
    // They belong to the sound that nobody has to be asked about.
    expect(asks()).toBeNull();
  });

  it('is not settled by a new range of nobody knows which sound, and neither is a later one', async () => {
    const user = open();
    await stopRange(user);
    for (const open of [4, 6]) {
      await chooseSeveral(user);
      await recordSeveral(user);
      await finished();
      await chooseOne(user);
      await stopRange(user, open);
    }
    await check(user);
    await user.click(confirm());
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48, 60]));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(missing()).toHaveLength(6);
  });

  it('that was removed is asked for once for each sound, and told apart', async () => {
    const user = open(),
      recordClipped = async () => {
        await check(user);
        clipped = true;
        await user.click(first());
        await row();
        await waitFor(() => expect(first()).toBeEnabled());
        clipped = false;
        await user.click(button(/^Remove .* of 1$/));
      };
    await recordClipped();
    expect(button(AGAIN)).not.toHaveTextContent('run');
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await recordClipped();
    expect(screen.getAllByRole('button', { name: AGAIN }).map((one) => one.textContent)).toEqual([
      expect.stringMatching(/48\), run 1 of 2 again$/),
      expect.stringMatching(/48\), run 2 of 2 again$/),
    ]);
    type('Lowest note', 60);
    await check(user);
    await user.click(first());
    await row();
    await waitFor(() => expect(first()).toBeEnabled());
    await user.click(button(/^Add .*sounds?/));
    expect(await screen.findByRole('group', { name: 'What is left' })).toHaveTextContent(
      /run 1 of 2; .*run 2 of 2\./,
    );
  });

  it('is not settled by a new range when two earlier sounds wait, of which only one can be back', async () => {
    const user = open();
    await stopRange(user);
    for (const open of [4, 0]) {
      await chooseSeveral(user);
      await recordSeveral(user);
      await finished();
      await chooseOne(user);
      if (open) await stopRange(user, open);
    }
    await check(user);
    await user.click(confirm());
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48, 60]));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(missing()).toHaveLength(4);
    await user.click(missing()[0]);
    await waitFor(() => expect(missing()).toHaveLength(3));
  });

  it('is not settled by a new range either when the other earlier sound waits with a retry', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await check(user);
    clipped = true;
    await user.click(first());
    await screen.findByRole('button', { name: AGAIN });
    clipped = false;
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    type('Lowest note', 60);
    await check(user);
    await user.click(confirm());
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([60]));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(missing()).toHaveLength(2);
    expect(button(AGAIN)).toBeEnabled();
  });

  it('is not settled by a new range after the other sound, which was the one that is back, is done', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await check(user);
    clipped = true;
    await user.click(first());
    await screen.findByRole('button', { name: AGAIN });
    clipped = false;
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    type('Lowest note', 60);
    await check(user);
    await user.click(confirm());
    await user.click(button(AGAIN));
    await waitFor(() => expect(screen.queryByRole('button', { name: AGAIN })).toBeNull());
    await waitFor(() => expect(start()).toBeEnabled());
    // Only one sound waits now, but it is not the one that was meant.
    expect(confirm()).toBeChecked();
    await user.click(start());
    await waitFor(() => expect(notesOn()).toEqual([48, 60]));
    await waitFor(() => expect(start()).toBeEnabled());
    expect(missing()).toHaveLength(2);
  });

  it('is not played either when the confirmation is there without a test note', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    send.mockClear();
    await user.click(confirm());
    for (const closed of [...missing(), start()]) {
      expect(closed).toBeDisabled();
      await user.click(closed);
    }
    expect(sent()).toEqual([]);
  });

  it('asks again after the next run, also when that was stopped at its first sound', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await user.click(confirm());
    await check(user);
    const note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(programs()).toEqual([0]));
    await user.click(button('Stop recording'));
    note.open();
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    holdNote = undefined;
    expect(confirm()).not.toBeChecked();
    await check(user);
    await user.click(missing()[0]);
    expect(alerts()).toContainEqual(expect.stringMatching(refusal));
    expect(sent()).toEqual([]);
  });

  it('takes no sound check for an answer, which may have been for the next sound', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    await check(user);
    await user.click(missing()[0]);
    expect(alerts()).toEqual([expect.stringMatching(refusal)]);
    expect(sent()).toEqual([]);
  });

  it('asks before a recording from before is made again', async () => {
    const user = open();
    await check(user);
    clipped = true;
    await user.click(first());
    await screen.findByRole('button', { name: AGAIN });
    clipped = false;
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    // It can be recorded again from its row, whatever is chosen.
    expect(asks()).not.toBeNull();
    expect(button(AGAIN)).toBeDisabled();
    await chooseOne(user);
    await check(user);
    await user.click(button(AGAIN));
    expect(alerts()).toContainEqual(expect.stringMatching(refusal));
    expect(sent()).toEqual([]);
    await user.click(confirm());
    await user.click(button(AGAIN));
    await waitFor(() => expect(screen.queryByRole('button', { name: AGAIN })).toBeNull());
    expect(notesOn()).toEqual([48]);
    await row();
  });

  it('does not ask before a recording is made again that came after a new sound check', async () => {
    const user = open();
    await check(user);
    clipped = true;
    await user.click(first());
    await screen.findByRole('button', { name: AGAIN });
    clipped = false;
    await chooseSeveral(user);
    await recordSeveral(user);
    await finished();
    await chooseOne(user);
    // The key of the first recording is taken, so this one is recorded on another.
    type('Lowest note', 50);
    await check(user);
    clipped = true;
    await user.click(first());
    await waitFor(() => expect(screen.getAllByRole('button', { name: AGAIN })).toHaveLength(2));
    clipped = false;
    await waitFor(() => expect(start()).toBeEnabled());
    send.mockClear();
    const [before, after] = screen.getAllByRole('button', { name: AGAIN });
    await user.click(before);
    expect(alerts()).toContainEqual(expect.stringMatching(refusal));
    expect(sent()).toEqual([]);
    await user.click(after);
    await waitFor(() => expect(notesOn()).toEqual([50]));
    await waitFor(() => expect(screen.getAllByRole('button', { name: AGAIN })).toHaveLength(1));
    // What is from before is still to be asked about.
    expect(asks()).not.toBeNull();
  });

  it('needs a new sound check for a new recording, and then asks for nothing else', async () => {
    const user = await openList(['Bass', 'Brass']);
    await user.click(start());
    await finished();
    send.mockClear();
    expect(start()).toBeDisabled();
    expect(startsAfter()).toMatch(anotherSound);
    await chooseOne(user);
    for (const closed of [start(), first()]) {
      expect(closed).toBeDisabled();
      await user.click(closed);
    }
    expect(sent()).toEqual([]);
    await check(user);
    expect(asks()).toBeNull();
    await user.click(first());
    await row();
    expect(notesOn()).toEqual([48]);
  });

  it('asks as soon as the user was told to change the sound by hand, and not before', async () => {
    const user = open();
    await stopRange(user);
    await chooseSeveral(user);
    const note = gate();
    await recordSeveral(user, { byHand: true, held: note.closed });
    await waitFor(() => expect(notesOn()).toEqual([48]));
    await user.click(button('Stop recording'));
    note.open();
    await finished();
    // Nobody was told to change anything, so the check still counts.
    expect(asks()).toBeNull();
    expect(start()).toBeEnabled();
    holdNote = undefined;
    await user.click(start());
    await waitFor(() => expect(goOn()).not.toBeNull());
    await user.click(button('Stop recording'));
    await finished();
    expect(asks()).not.toBeNull();
    expect(start()).toBeDisabled();
    expect(startsAfter()).toMatch(anotherSound);
  });

  /** Everything that remembers the instrument is still there, but the recorder is a new one. */
  const reopen = async (user: User) => {
    await user.click(button('Close'));
    await user.click(button('Open recorder'));
    showAll();
    await chooseOne(user);
    send.mockClear();
  };

  it('is still thought of after the recorder was closed and opened again, until a test note was heard', async () => {
    // Access was given before, so the browser names the inputs.
    vi.mocked(navigator.mediaDevices.enumerateDevices).mockResolvedValue([
      { deviceId: 'line', kind: 'audioinput', label: 'Line in', groupId: '' } as MediaDeviceInfo,
    ]);
    const user = await openList(['Bass', 'Brass']);
    await user.click(start());
    await finished();
    for (let visit = 0; visit < 2; visit += 1) {
      await reopen(user);
      expect(startsAfter()).toMatch(anotherSound);
      for (const closed of [first(), start()]) {
        expect(closed).toBeDisabled();
        await user.click(closed);
      }
      expect(sent()).toEqual([]);
    }
    await check(user);
    await reopen(user);
    // Heard in a visit before, so nothing speaks of another sound. A new window needs its own.
    expect(startsAfter()).toBe('Play the test note first, then listen to it.');
    expect(asks()).toBeNull();
    await check(user);
    await user.click(first());
    await row();
    expect(notesOn()).toEqual([48]);
  });
});

describe('an earlier recording after another instrument was chosen', () => {
  const missing = () => screen.queryAllByRole('button', { name: /^Record missing/ }),
    elsewhere = () => text('[data-open-elsewhere]'),
    second = { ...midi.outputs[0], id: 'other', name: 'Other synth' };
  beforeEach(() => void midi.outputs.push(second));
  afterEach(() => void midi.outputs.pop());

  it.each([
    ['MIDI channel', 1, 2, 'Synth, MIDI channel 1'],
    ['Notes go to (MIDI)', 'synth', 'other', 'Synth, MIDI channel 1'],
  ])(
    'is offered for and settled by its own instrument only: %s',
    async (label, one, other, name) => {
      const user = open(),
        range = async (left: number) => {
          await check(user);
          await user.click(start());
          await waitFor(() => expect(notesOn()).toEqual([48, 60]));
          await waitFor(() => expect(start()).toBeEnabled());
          expect(missing()).toHaveLength(left);
          for (const take of screen.getAllByRole('button', { name: /^Remove .* of \d$/ }).reverse())
            await user.click(take);
        };
      expect(field(label).value).toBe(String(one));
      await check(user);
      const note = gate();
      holdNote = note.closed;
      await user.click(start());
      await waitFor(() => expect(notesOn()).toHaveLength(1));
      await user.click(button('Stop recording'));
      note.open();
      holdNote = undefined;
      await waitFor(() => expect(missing()).toHaveLength(2));
      await waitFor(() => expect(start()).toBeEnabled());
      type(label, other);
      expect(missing()).toEqual([]);
      expect(elsewhere()).toBe(
        `Still open: 2 notes on ${name}. Choose that output and channel to record them.`,
      );
      await range(0);
      expect(elsewhere()).toMatch(/^Still open: 2 notes/);
      type(label, one);
      expect(missing()).toHaveLength(2);
      expect(elsewhere()).toBe('');
      await range(0);
      type(label, other);
      expect(elsewhere()).toBe('');
    },
  );

  it('is not made again on another one, in its row and after that', async () => {
    const user = open(),
      why =
        /This recording comes from Synth, MIDI channel 1\. Choose that output and channel to record it again\./;
    await check(user);
    clipped = true;
    await user.click(first());
    await row();
    await waitFor(() => expect(button(AGAIN)).toBeEnabled());
    clipped = false;
    type('MIDI channel', 2);
    await check(user);
    expect(button(AGAIN)).toBeDisabled();
    expect(button(AGAIN)).toHaveAccessibleDescription(why);
    expect(screen.getByText(why)).toBeVisible();
    await user.click(button(/^Remove .* of 1$/));
    expect(screen.queryByRole('button', { name: AGAIN })).toBeNull();
    expect(elsewhere()).toMatch(/^Still open: 1 note on Synth, MIDI channel 1\./);
    type('MIDI channel', 1);
    expect(button(AGAIN)).toBeInTheDocument();
    expect(sent()).toEqual([]);
  });

  /** Leaves both notes of a range open. */
  async function stopRange(user: User) {
    await check(user);
    const note = gate();
    holdNote = note.closed;
    await user.click(start());
    await waitFor(() => expect(notesOn()).toHaveLength(1));
    await user.click(button('Stop recording'));
    note.open();
    holdNote = undefined;
    await waitFor(() => expect(start()).toBeEnabled());
  }
  const connected = (...outputs: typeof midi.outputs) => {
    midi.outputs.splice(0, midi.outputs.length, ...outputs);
    portsChanged();
  };

  it('is offered again when its output comes back under another id', async () => {
    const synth = midi.outputs[0],
      back = { ...synth, id: 'back' },
      user = open();
    try {
      await stopRange(user);
      // As long as its own output is there, another one of that name is another instrument.
      connected(synth, second, back);
      type('Notes go to (MIDI)', 'back');
      expect(missing()).toEqual([]);
      expect(elsewhere()).toBe(
        'Still open: 2 notes on Synth, MIDI channel 1. Choose that output and channel to record them.',
      );
      connected(second);
      type('Notes go to (MIDI)', 'other');
      expect(missing()).toEqual([]);
      expect(elsewhere()).toBe(
        'Still open: 2 notes on Synth, MIDI channel 1 (not connected). Connect that output again, then choose it and its channel to record them.',
      );
      connected(second, back);
      expect(elsewhere()).toMatch(/^Still open: 2 notes on Synth, MIDI channel 1\. Choose/);
      type('Notes go to (MIDI)', 'back');
      expect(elsewhere()).toBe('');
      expect(missing()).toHaveLength(2);
      // It is the same instrument for what is recorded now, too.
      await check(user);
      await user.click(start());
      await waitFor(() => expect(notesOn()).toEqual([48, 60]));
      await waitFor(() => expect(start()).toBeEnabled());
      expect(missing()).toEqual([]);
    } finally {
      midi.outputs.splice(0, midi.outputs.length, synth, second);
    }
  });

  it('is told for each of two outputs with one name, and stays with its own', async () => {
    const synth = midi.outputs[0],
      twin = { ...synth, id: 'twin' },
      user = open();
    try {
      connected(synth, twin, second);
      await stopRange(user);
      type('Notes go to (MIDI)', 'twin');
      await stopRange(user);
      type('Notes go to (MIDI)', 'other');
      expect(elsewhere()).toBe(
        'Still open: 2 notes on Synth, MIDI channel 1; 2 notes on Synth, MIDI channel 1. Choose that output and channel to record them.',
      );
      // The other one was there all the time, so it is not the one that comes back.
      connected(twin, second);
      type('Notes go to (MIDI)', 'twin');
      expect(missing()).toHaveLength(2);
      expect(elsewhere()).toMatch(
        /^Still open: 2 notes on Synth, MIDI channel 1 \(not connected\)/,
      );
    } finally {
      midi.outputs.splice(0, midi.outputs.length, synth, second);
    }
  });

  it('has the same number of its run on its button as in the summary', async () => {
    const user = open(),
      recordClipped = async (takes: number) => {
        await check(user);
        clipped = true;
        await user.click(first());
        await waitFor(() => expect(screen.getAllByRole('group', { name: /^Recording .* of \d+$/ })).toHaveLength(takes)); // prettier-ignore
        await waitFor(() => expect(first()).toBeEnabled());
        clipped = false;
      };
    await recordClipped(1);
    await user.click(button(/^Remove .* of 1$/));
    await chooseSeveral(user);
    type('Loading time', 0);
    ['Bass', 'Brass'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
    await check(user);
    await user.click(start());
    await finished();
    await user.click(screen.getByRole('radio', { name: /^One sound/ }));
    // The second one stays in review, where its row offers it.
    await recordClipped(1);
    expect(button(/48\), run 1 of 2 again$/)).toBeInTheDocument();
  });

  it('is asked about for each instrument when several sounds were recorded since', async () => {
    const user = open(),
      confirm = () => screen.queryByRole('checkbox', { name: /^The right sound is selected/ });
    await stopRange(user);
    type('MIDI channel', 2);
    await stopRange(user);
    await chooseSeveral(user);
    type('Loading time', 0);
    ['Bass', 'Brass'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
    await check(user);
    await user.click(start());
    await finished();
    await user.click(screen.getByRole('radio', { name: /^One sound/ }));
    await user.click(confirm()!);
    expect(confirm()).toBeChecked();
    type('MIDI channel', 1);
    expect(confirm()).not.toBeChecked();
    type('MIDI channel', 3);
    expect(confirm()).toBeNull();
    expect(elsewhere()).toBe(
      'Still open: 2 notes on Synth, MIDI channel 1; 2 notes on Synth, MIDI channel 2. Choose that output and channel to record them.',
    );
  });
});

describe('the question about closing', () => {
  it.each(['Resume', 'Escape'])('forgets the Library after %s', async (way) => {
    const opened = vi.fn();
    window.addEventListener('opstudio-open-workspace', opened);
    const user = open();
    await chooseSeveral(user);
    type('Loading time', 0);
    ['Bass', 'Lead'].forEach((name, index) => type(`Name of sound ${index + 1}`, name));
    await check(user);
    await user.click(start());
    await finished();
    await user.click(screen.getByRole('radio', { name: /^One sound/ }));
    await check(user);
    await user.click(first());
    await row();
    await waitFor(() => expect(button('Open the Library')).toBeEnabled());
    await user.click(button('Open the Library'));
    if (way === 'Resume') await user.click(button('Resume recording'));
    else await user.keyboard('{Escape}');
    await buttonEnabled('Add 1 sound');
    await user.click(button('Add 1 sound'));
    // This closes the recorder without a question.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(opened).not.toHaveBeenCalled();
    window.removeEventListener('opstudio-open-workspace', opened);
  });

  it('says what becomes of the sound that is being saved', async () => {
    const user = await openList(['Bass', 'Lead']),
      saving = gate(),
      onStored = vi.fn(),
      add = database.addNamedPreset.bind(database),
      promise = /A sound that is being saved may still be finished.*summary/;
    // The browser has stored it, but has not said so yet.
    vi.spyOn(database, 'addNamedPreset').mockImplementation(async (...request) => {
      const answer = await add(...request);
      onStored();
      await saving.closed;
      return answer;
    });
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-step]')).toBe('Saving “Bass” in the Library…'));
    await waitFor(() => expect(onStored).toHaveBeenCalled());
    expect(screen.getByRole('group', { name: 'Recording several sounds' })).toHaveTextContent(promise); // prettier-ignore
    await user.click(button('Close'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(promise);
    await user.click(button('Stop and discard'));
    saving.open();
    await waitFor(() => expect(severalSounds.get().running).toBeUndefined());
    await user.click(button('Open recorder'));
    expect(results()).toEqual([
      expect.stringContaining('Saved as “Bass” with 2 notes.'),
      expect.stringContaining('Not started.'),
    ]);
  });
});

describe('correcting a saved sound', () => {
  /** What the instrument sounds at when this note is sent. */
  let heard: (note: number) => number | undefined;
  beforeEach(() => {
    heard = (note) => note - 12;
    compareWithSentNote.mockImplementation(async (_, sentNote: number) => {
      const heardNote = heard(sentNote),
        semitones = (heardNote ?? 0) - sentNote;
      if (heardNote === undefined) return { kind: 'unclear' };
      return { kind: semitones ? 'different' : 'same', heardNote, semitones, cents: 0 };
    });
  });
  const saved = (index: number) => within(within(summary()!).getAllByRole('listitem')[index]);

  it('has the focus where it belongs in Safari, which gives a pressed button none', async () => {
    await openList(['Bass', 'Lead'], { byHand: true });
    const press = (pressed: HTMLElement) => {
      pressed.parentElement!.closest<HTMLElement>('[tabindex="-1"]')!.focus();
      expect(document.activeElement).not.toBe(document.body);
      fireEvent.click(pressed);
    };
    const note = gate();
    holdNote = note.closed;
    press(start());
    await waitFor(() => expect(button('Stop recording')).toHaveFocus());
    note.open();
    await waitFor(() => expect(goOn()).toHaveFocus());
    press(button('Stop recording'));
    await finished();
    expect(screen.getByRole('heading', { name: '1 of 2 sounds is saved in the Library' })).toHaveFocus(); // prettier-ignore
    press(saved(0).getByRole('button', { name: 'Move 2 recordings 1 octave lower' }));
    expect(await screen.findByText('2 recordings were moved 1 octave lower.')).toHaveFocus();
  });

  it('moves all takes of exactly that preset, once', async () => {
    const refreshed = vi.fn();
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    expect(screen.getByRole('heading', { name: 'Both sounds are saved in the Library' })).toBeVisible(); // prettier-ignore
    expect(results()[0]).toMatch(
      /The recordings sound 1 octave lower than the notes that were sent\./,
    );
    window.addEventListener('library-refresh', refreshed);
    const correct = vi.spyOn(database, 'changePresetAtRevision'),
      move = saved(1).getByRole('button', { name: 'Move 2 recordings 1 octave lower' });
    move.focus();
    fireEvent.click(move);
    // A second press while the first is saved, also in another sound, does nothing.
    fireEvent.click(move);
    fireEvent.click(saved(0).getByRole('button', { name: 'Move 2 recordings 1 octave lower' }));
    expect(await screen.findByText('2 recordings were moved 1 octave lower.')).toHaveFocus();
    expect(correct).toHaveBeenCalledOnce();
    expect(await library()).toEqual({ Bass: [60, 48], Lead: [48, 36] });
    expect(refreshed).toHaveBeenCalledOnce();
    window.removeEventListener('library-refresh', refreshed);
    expect(saved(1).queryByRole('button')).toBeNull();
    expect(saved(1).getAllByText(/the note it sounds like/)).toHaveLength(2);
    expect(
      saved(0).getByRole('button', { name: 'Move 2 recordings 1 octave lower' }),
    ).toBeEnabled();
  });

  it('keeps to the note names that the preset was saved with', async () => {
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    const before = results()[0];
    expect(before).toMatch(/C2/);
    act(() => context.dispatch({ type: 'SET_MIDI_NOTE_MAPPING', payload: 'C4' }));
    expect(results()[0]).toBe(before);
    await user.click(saved(0).getByRole('button', { name: /^Move 2/ }));
    await screen.findByText('2 recordings were moved 1 octave lower.');
    const preset = (await database.getAllPresets()).find(({ name }) => name === 'Bass')!,
      { multisampleFiles } = preset.data as { multisampleFiles: { name: string; note: string }[] };
    expect(multisampleFiles.map(({ name, note }) => [name, note])).toEqual([
      ['C2.opfloat', 'C2'],
      ['C1.opfloat', 'C1'],
    ]);
  });

  it('moves one take after another, also after the recorder was closed in between', async () => {
    // Different distances, so there is nothing to correct for all at once.
    heard = (note) => (note === 48 ? 50 : 72);
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    expect(saved(0).queryByRole('button', { name: /^Move 2/ })).toBeNull();
    expect(results()[0]).toContain('2 recordings do not sound like the keys they are on.');
    const [low, high] = saved(0).getAllByRole('button', { name: /^Move to/ });
    expect(high).toBeEnabled();
    fireEvent.click(low);
    await user.click(button('Close'));
    await user.click(button('Open recorder'));
    await waitFor(() => expect(saved(0).getAllByRole('button')).toHaveLength(1));
    await user.click(saved(0).getByRole('button', { name: /^Move to/ }));
    await waitFor(() => expect(saved(0).queryByRole('button')).toBeNull());
    expect(await library()).toEqual({ Bass: [72, 50], Lead: [60, 48] });
    // What was corrected last says so, and has the focus.
    expect(document.activeElement).toHaveTextContent('the note it sounds like');
  });

  it('is refused with the reason when the preset was changed or deleted, and offered no more', async () => {
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    const presets = await database.getAllPresets(),
      called = (name: string) => presets.find((preset) => preset.name === name)!;
    await database.deletePreset(called('Lead').id);
    await user.click(saved(1).getByRole('button', { name: /^Move 2/ }));
    expect(await saved(1).findByRole('alert')).toHaveTextContent(
      '“Lead” is no longer in the Library',
    );
    expect(saved(1).queryByRole('button')).toBeNull();
    await database.savePreset({ ...called('Bass'), name: 'Mine' });
    await user.click(saved(0).getByRole('button', { name: /^Move 2/ }));
    expect(await saved(0).findByRole('alert')).toHaveTextContent('was changed somewhere else');
    expect(await library()).toEqual({ Mine: [60, 48] });
  });

  it('can be tried again when the storage was full', async () => {
    const user = await openList(['Bass', 'Lead']);
    await user.click(start());
    await finished();
    vi.spyOn(database, 'changePresetAtRevision').mockResolvedValueOnce({
      status: 'failed',
      error: new DOMException('full', 'QuotaExceededError'),
    });
    await user.click(saved(0).getByRole('button', { name: /^Move 2/ }));
    expect(await saved(0).findByRole('alert')).toHaveTextContent('storage of this browser is full');
    await user.click(saved(0).getByRole('button', { name: /^Move 2/ }));
    await screen.findByText('2 recordings were moved 1 octave lower.');
    expect(saved(0).queryByRole('alert')).toBeNull();
    expect(await library()).toEqual({ Bass: [48, 36], Lead: [60, 48] });
  });

  it('says which takes nobody has listened to', async () => {
    const listening = gate();
    const user = await openList(['Bass', 'Lead']);
    compareWithSentNote.mockImplementation((_, __, { signal }: { signal: AbortSignal }) =>
      Promise.race([
        listening.closed.then(() => ({ kind: 'unclear' })),
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(new Error('stopped')));
        }),
      ]),
    );
    await user.click(start());
    await waitFor(() => expect(text('[data-sounds-step]')).toContain('Listening to its notes'));
    await user.click(button('Stop recording'));
    await finished();
    expect(results()[0]).toContain('The recording ended before 2 recordings were listened to.');
    expect(saved(0).queryByRole('button')).toBeNull();
  });
});

describe('the audio of an input', () => {
  it.each(['Connect', 'Record first note only'])(
    'is let go when the recorder is closed: %s',
    async (name) => {
      const user = open({ start: name === 'Connect' ? 'one' : 'instrument' });
      if (name === 'Connect') await user.click(connectInput());
      else {
        await check(user);
        await user.click(first());
        await row();
        await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
      }
      expect(sessions).toHaveLength(name === 'Connect' ? 1 : 2);
      const left = sessions.map((session) => new WeakRef(session));
      sessions.length = 0;
      await user.click(button('Close'));
      if (name !== 'Connect') await user.click(button('Stop and discard'));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(async () => {
        await collectGarbage();
        expect(left.map((session) => session.deref())).toEqual(left.map(() => undefined));
      });
    },
  );
});

describe('the reservation of recording', () => {
  it('is held by the recorder while its input is open, and by a run from start to end', async () => {
    const user = open({ start: 'one' });
    await user.click(connectInput());
    expect(recordingLeases.current()).toBe('recorder');
    await user.click(button('Disconnect'));
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
    await user.click(button('Let the app play the notes'));
    const input = gate();
    holdInput = input.closed;
    await user.click(button('Play a test note'));
    expect(recordingLeases.current()).toBe('recorder');
    input.open();
    await screen.findByText(/^Sound received/);
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });

  /** One sound was recorded by hand, and its input is off again. */
  async function openRecorded() {
    const user = open({ start: 'one' });
    await user.click(button('Start recording'));
    await user.click(await screen.findByRole('button', { name: 'Stop recording' }));
    await row();
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
    return user;
  }

  it.each(['Start recording', 'Wait for sound'])(
    'is not taken by “%s” when Stop came while a take that played was closing',
    async (name) => {
      const user = await openRecorded(),
        closing = gate(),
        createContext = audioContextManager.createContext.bind(audioContextManager);
      if (name === 'Wait for sound')
        await user.selectOptions(screen.getByLabelText('Recording starts'), 'sound');
      await user.click(connectInput());
      const opened = sessions.length;
      vi.spyOn(audioContextManager, 'createContext').mockImplementation((options) =>
        Object.assign(createContext(options), {
          close: () => closing.closed,
          createBufferSource: () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }), // prettier-ignore
        }),
      );
      await user.click(button(/^Listen to Recording/));
      await user.click(button(name));
      await user.click(button('Stop recording'));
      closing.open();
      await act(() => new Promise<void>((resolve) => void setTimeout(resolve, 30)));
      expect(sessions).toHaveLength(opened);
      expect(sessions.at(-1)!.status.state).toBe('stopped');
      expect(recordingLeases.current()).toBeUndefined();
      // The next request is as good as any.
      await user.click(connectInput());
      await waitFor(() => expect(sessions.at(-1)!.status.state).toBe('monitoring'));
      expect(sessions).toHaveLength(opened + 1);
    },
  );

  it.each(['Start recording', 'Wait for sound'])(
    'is not taken by “%s” when Stop came before any input was open',
    async (name) => {
      const user = await openRecorded(),
        closing = gate(),
        createContext = audioContextManager.createContext.bind(audioContextManager);
      if (name === 'Wait for sound')
        await user.selectOptions(screen.getByLabelText('Recording starts'), 'sound');
      const opened = sessions.length;
      vi.spyOn(audioContextManager, 'createContext').mockImplementation((options) =>
        Object.assign(createContext(options), {
          close: () => closing.closed,
          createBufferSource: () => ({ connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() }), // prettier-ignore
        }),
      );
      await user.click(button(/^Listen to Recording/));
      expect(screen.queryByRole('button', { name: 'Stop recording' })).toBeNull();
      await user.click(button(name));
      expect(button('Stop recording')).toBeEnabled();
      await user.click(button('Stop recording'));
      expect(button(name)).toBeEnabled();
      closing.open();
      await act(() => new Promise<void>((resolve) => void setTimeout(resolve, 30)));
      expect(sessions).toHaveLength(opened);
      expect(recordingLeases.current()).toBeUndefined();
      expect(alerts()).toEqual([]);
      expect(button(name)).toBeEnabled();
    },
  );

  it('is given back when an input does not open, once that is closed', async () => {
    const user = open({ start: 'one' }),
      closing = gate();
    inputError = 'Microphone permission was denied.';
    holdClose = closing.closed;
    await user.click(connectInput());
    expect(alerts()).toEqual([inputError]);
    expect(recordingLeases.current()).toBe('recorder');
    closing.open();
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
    // It still says what went wrong, and can be tried again.
    expect(alerts()).toEqual([inputError]);
    expect(screen.getByText('Sound: problem, see the message below')).toBeVisible();
    expect(button('Start recording')).toBeDisabled();
    inputError = undefined;
    await user.click(connectInput());
    expect(recordingLeases.current()).toBe('recorder');
    expect(alerts()).toEqual([]);
    await user.click(button('Start recording'));
    expect(sessions.at(-1)!.status.state).toBe('recording');
  });

  it('is given back when an open input fails, but never that of a newer one', async () => {
    const user = open({ start: 'one' }),
      fail = ({ deps }: (typeof sessions)[number]) =>
        act(async () => {
          deps.onStatus({ state: 'error' });
          deps.onError?.('The selected input disconnected.');
        });
    await user.click(connectInput());
    const [first] = sessions;
    await fail(first);
    expect(recordingLeases.current()).toBeUndefined();
    expect(alerts()).toEqual(['The selected input disconnected.']);
    await user.click(connectInput());
    expect(sessions).toHaveLength(2);
    await fail(first);
    expect(recordingLeases.current()).toBe('recorder');
    expect(sessions[1].status.state).toBe('monitoring');
    await user.click(button('Disconnect'));
    await waitFor(() => expect(recordingLeases.current()).toBeUndefined());
  });

  it('refuses an input with the reason while something else records', async () => {
    const user = open();
    await check(user);
    sessions.length = 0;
    const other = recordingLeases.acquire('several-sounds')!,
      isRefused = async (pressed: HTMLElement) => {
        await user.click(pressed);
        await waitFor(() =>
          expect(alerts().join()).toContain('Several sounds are being recorded already.'),
        );
      };
    await isRefused(start());
    await isRefused(button('Play a test note'));
    await user.click(button('Play the notes yourself'));
    expect(alerts()).toEqual([]);
    await isRefused(connectInput());
    await isRefused(button('Start recording'));
    expect(sessions).toHaveLength(0);
    expect(sent()).toEqual([]);
    other.release();
    await user.click(connectInput());
    expect(sessions).toHaveLength(1);
  });
});
