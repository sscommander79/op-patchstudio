import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState, type ComponentProps } from 'react';
import {
  AppContextProvider,
  initialState,
  useAppContext,
  type MultisampleFile,
  type AppAction,
} from '../../context/AppContext';
import {
  RecordingModal,
  type RecordingStart,
  type RecordingTarget,
} from '../../components/common/RecordingModal';
import { StudioShell } from '../../components/common/StudioShell';
import type { SessionSilence, SessionTake } from '../../audio/recording/captureSession';
import type { QuietResult } from '../../audio/recording/listening';
import * as recordingApplication from '../../utils/recordingApplication';
import { buttonEnabled } from '../buttonEnabled';
import { connectInput, connectRoute, hearTestNote, startAutomatic } from '../connect';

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
vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({
  default: '/assets/capture-test.js',
}));
let sequence = 0,
  enableGate: Promise<void> | undefined,
  stopGate: Promise<void> | undefined,
  captureOnStart = true;
let enableError: string | undefined;
let capturedTone = false;
let capturedLevel = 0.3;
/** Levels of the next takes, in order; after that `capturedLevel` again. */
let nextLevels: number[] = [];
/** What a session that can listen hears before a note. Left out, sessions cannot listen. */
let heardBefore: QuietResult | undefined;
/** Rate of the input, when the page is asked whether it admits that. */
let inputRate: number | undefined;
/** Length of the next tones, in seconds, always in stereo. Left out, they last a second in mono. */
let longTake: number | undefined;
interface FakeDeps {
  addsTake?: boolean;
  onStatus: (status: { state: string; elapsedFrames?: number }) => void;
  onTake: (take: SessionTake) => void | Promise<void>;
  onSilence?: (silence: SessionSilence) => void;
  onError?: (message: string) => void;
}
const sessions: Array<{ disposed: boolean; deps: FakeDeps }> = [];
vi.mock('../../audio/recording/captureSession', () => ({
  RECORDING_LIMITS: { takes: 32, ownedBytes: 256 * 1024 * 1024, flushMs: 500 },
  CaptureSession: class {
    status = { state: 'idle' };
    deps: FakeDeps;
    disposed = false;
    awaitQuiet?: () => Promise<QuietResult>;
    finishWhenFaded?: () => void;
    constructor(deps: FakeDeps) {
      this.deps = deps;
      const before = heardBefore;
      if (before) {
        this.awaitQuiet = async () => before;
        this.finishWhenFaded = () => {};
      }
      sessions.push(this);
    }
    async enableInput(_id: string, admit?: (rate: number) => boolean) {
      await enableGate;
      if (inputRate !== undefined && admit && !admit(inputRate)) {
        this.status = { state: 'stopped' };
        this.deps.onStatus(this.status);
        return false;
      }
      if (enableError) {
        this.status = { state: 'error' };
        this.deps.onStatus(this.status);
        this.deps.onError?.(enableError);
        return false;
      }
      this.status = { state: 'monitoring' };
      this.deps.onStatus(this.status);
      return true;
    }
    async enumerateInputs() {
      return [{ deviceId: 'synthetic', label: 'Synthetic input' }];
    }
    start() {
      if (this.status.state === 'error') throw new Error('Enable input before recording');
      this.status = { state: 'recording' };
      this.deps.onStatus({ ...this.status, elapsedFrames: 128 });
      if (!captureOnStart) return;
      const rate = longTake ? inputRate! : 44100,
        buffer = new OriginalAudioContext().createBuffer(
          longTake ? 2 : 1,
          capturedTone ? (longTake ?? 1) * rate : 2,
          capturedTone ? rate : 8_000,
        );
      if (capturedTone) {
        const data = buffer.getChannelData(0),
          level = nextLevels.shift() ?? capturedLevel;
        for (let i = 0; i < data.length; i++)
          data[i] = level * Math.sin((2 * Math.PI * 440 * i) / 44100);
      } else buffer.copyToChannel(Float32Array.from([0.125, -0.25]), 0);
      void Promise.resolve(
        this.deps.onTake({
          id: 'take-' + ++sequence,
          audioBuffer: buffer,
          frames: buffer.length,
          sampleRate: buffer.sampleRate,
          channels: buffer.numberOfChannels,
          actualPreRollFrames: 0,
          completionReason: 'manual',
        }),
      ).catch((reason) =>
        this.deps.onError?.(reason instanceof Error ? reason.message : String(reason)),
      );
      this.status = { state: 'monitoring' };
      this.deps.onStatus(this.status);
    }
    arm() {
      this.start();
    }
    async stop() {
      await stopGate;
      this.status = { state: 'stopped' };
      this.deps.onStatus(this.status);
    }
    async dispose() {
      this.disposed = true;
      this.status = { state: 'closed' };
    }
  },
}));

const OriginalAudioContext = globalThis.AudioContext;
const autoSamplingKey = 'op-patchstudio:auto-sampling:v1';
let autoSamplingPreferences: string | null = null;
/** Shows the settings behind Advanced. */
function openAdvanced() {
  for (const details of document.querySelectorAll<HTMLDetailsElement>('details[data-advanced]'))
    act(() => {
      details.open = true;
    });
}
const ADD = /^Add (\d+ )?sounds?$/,
  rowOf = (id: string) => within(document.querySelector<HTMLElement>(`[data-take-row="${id}"]`)!),
  hasTake = (id: string) => !!document.querySelector(`[data-take-row="${id}"]`),
  nameField = (id: string) => rowOf(id).getByLabelText(/^Name of/),
  noteField = (id: string) => rowOf(id).getByLabelText(/^Note number of/),
  keyPicker = (id: string) => rowOf(id).getByRole('combobox', { name: /^Assign key for/ }),
  selectBox = (id: string) => rowOf(id).getByRole('checkbox', { name: /^Select/ }),
  /** One button that listens, and stops while it plays. */
  listenTo = (id: string) => rowOf(id).getByRole('button', { name: /^Listen to/ }),
  stopListening = (id: string) => rowOf(id).getByRole('button', { name: /^Stop/ }),
  removeTake = (id: string) => rowOf(id).getByRole('button', { name: /^Remove/ }),
  changeTake = (id: string) => rowOf(id).getByRole('button', { name: /^Change/ }),
  /** Waits until the recording is there. */
  arrives = (field: (id: string) => HTMLElement, id: string, options?: { timeout: number }) =>
    waitFor(() => field(id), options);
/** Opens what can be changed about a recording, and types its note. */
async function setNote(user: ReturnType<typeof userEvent.setup>, id: string, note: string) {
  if (changeTake(id).getAttribute('aria-expanded') !== 'true') await user.click(changeTake(id));
  await user.clear(noteField(id));
  await user.type(noteField(id), note);
  await user.tab();
}
/** Hears a good test note, whatever the test has prepared for the recordings after it. */
async function check(user: ReturnType<typeof userEvent.setup>) {
  const prepared = { sequence, capturedLevel, nextLevels, heardBefore, captureOnStart };
  capturedLevel = 0.3;
  nextLevels = [];
  captureOnStart = true;
  if (!heardBefore?.settled) heardBefore = undefined;
  await hearTestNote(user);
  ({ sequence, capturedLevel, nextLevels, heardBefore, captureOnStart } = prepared);
  midi.outputs[0].send.mockClear();
}
function ProjectCount() {
  const { state } = useAppContext();
  return (
    <>
      <output aria-label="Loaded drum count">
        {state.drumSamples.filter((sample) => sample.isLoaded).length}
      </output>
      <output aria-label="Loaded multisample count">{state.multisampleFiles.length}</output>
    </>
  );
}
/** The recorder as the app shows it: it is gone once it has asked to be closed. */
function Recorder(props: Omit<ComponentProps<typeof RecordingModal>, 'isOpen' | 'onClose'>) {
  const [open, setOpen] = useState(true);
  return <RecordingModal {...props} isOpen={open} onClose={() => setOpen(false)} />;
}
function Harness({
  instrument = 'drum',
  start = 'one',
  target = instrument === 'drum'
    ? { kind: 'drum' as const }
    : { kind: 'multisample' as const, rootNote: 64 },
}: {
  instrument?: 'drum' | 'multisample';
  start?: RecordingStart;
  target?: RecordingTarget;
}) {
  return (
    <AppContextProvider>
      <ProjectCount />
      <Recorder instrument={instrument} target={target} start={start} />
    </AppContextProvider>
  );
}
/** Closes as the app does, and shows what the app itself then says. */
function NotifyingHarness() {
  const [open, setOpen] = useState(true);
  return (
    <AppContextProvider>
      <Notifications />
      <RecordingModal
        isOpen={open}
        onClose={() => setOpen(false)}
        instrument="multisample"
        target={{ kind: 'multisample' }}
        start="instrument"
      />
    </AppContextProvider>
  );
}
function Notifications() {
  const { state } = useAppContext();
  return (
    <output aria-label="Notifications">
      {state.notifications.map(({ message }) => message).join(' ')}
    </output>
  );
}
function InstrumentHarness() {
  return (
    <AppContextProvider>
      <ProjectCount />
      <Recorder instrument="multisample" target={{ kind: 'multisample' }} start="instrument" />
    </AppContextProvider>
  );
}
function InjectRoot() {
  const { dispatch } = useAppContext();
  return (
    <button
      onClick={() => {
        const audioBuffer = new OriginalAudioContext().createBuffer(1, 2, 8_000),
          file = new File(['conflict'], 'conflict.wav');
        dispatch({
          type: 'LOAD_MULTISAMPLE_FILE',
          payload: {
            file,
            audioBuffer,
            rootNoteOverride: 48,
            metadata: {
              format: 'wav',
              sampleRate: 8_000,
              bitDepth: 16,
              channels: 1,
              duration: audioBuffer.duration,
              audioBuffer,
              fileSize: file.size,
              midiNote: 48,
              loopStart: 0,
              loopEnd: 0,
              hasLoopData: false,
            },
          },
        });
      }}
    >
      Inject root conflict
    </button>
  );
}
function ConflictHarness() {
  return (
    <AppContextProvider>
      <ProjectCount />
      <InjectRoot />
      <Recorder instrument="multisample" target={{ kind: 'multisample' }} start="instrument" />
    </AppContextProvider>
  );
}
function ClosingHarness() {
  const [open, setOpen] = useState(true);
  return (
    <AppContextProvider>
      <ProjectCount />
      <RecordingModal
        isOpen={open}
        onClose={() => setOpen(false)}
        instrument="drum"
        target={{ kind: 'drum' }}
        start="one"
      />
    </AppContextProvider>
  );
}
function ShellHelpHarness() {
  return (
    <AppContextProvider>
      <StudioShell />
      <ProjectCount />
      <Recorder instrument="drum" target={{ kind: 'drum' }} start="one" />
    </AppContextProvider>
  );
}
function ReopeningHarness() {
  const [open, setOpen] = useState(true);
  return (
    <AppContextProvider>
      <ProjectCount />
      <button onClick={() => setOpen(true)}>Open recorder</button>
      <RecordingModal
        isOpen={open}
        onClose={() => setOpen(false)}
        instrument="drum"
        target={{ kind: 'drum' }}
        start="one"
      />
    </AppContextProvider>
  );
}
function SeedMultisample({ rootNote }: { rootNote: number }) {
  const { dispatch } = useAppContext();
  useEffect(() => {
    const buffer = new OriginalAudioContext().createBuffer(1, 2, 8_000),
      file = new File(['seed'], `seed-${rootNote}.wav`);
    dispatch({
      type: 'LOAD_MULTISAMPLE_FILE',
      payload: {
        file,
        audioBuffer: buffer,
        rootNoteOverride: rootNote,
        metadata: {
          format: 'wav',
          sampleRate: 8_000,
          bitDepth: 16,
          channels: 1,
          duration: buffer.duration,
          audioBuffer: buffer,
          fileSize: file.size,
          midiNote: rootNote,
          loopStart: 0,
          loopEnd: 0,
          hasLoopData: false,
        },
      },
    });
  }, [dispatch, rootNote]);
  return null;
}
function SeedMultisamples({ count }: { count: number }) {
  const { dispatch } = useAppContext();
  useEffect(() => {
    for (let rootNote = 0; rootNote < count; rootNote += 1) {
      const buffer = new OriginalAudioContext().createBuffer(1, 2, 8_000),
        file = new File(['seed'], `seed-${rootNote}.wav`);
      dispatch({
        type: 'LOAD_MULTISAMPLE_FILE',
        payload: {
          file,
          audioBuffer: buffer,
          rootNoteOverride: rootNote,
          metadata: {
            format: 'wav',
            sampleRate: 8_000,
            bitDepth: 16,
            channels: 1,
            duration: buffer.duration,
            audioBuffer: buffer,
            fileSize: file.size,
            midiNote: rootNote,
            loopStart: 0,
            loopEnd: 0,
            hasLoopData: false,
          },
        },
      });
    }
  }, [count, dispatch]);
  return null;
}
function SeedFullDrums() {
  const { dispatch } = useAppContext();
  useEffect(() => {
    for (let index = 0; index < 24; index += 1) {
      const buffer = new OriginalAudioContext().createBuffer(1, 2, 8_000),
        file = new File(['seed'], `seed-${index}.wav`);
      dispatch({
        type: 'UPDATE_DRUM_SAMPLE',
        payload: {
          index,
          updates: {
            file,
            audioBuffer: buffer,
            name: file.name,
            isLoaded: true,
            inPoint: 0,
            outPoint: buffer.duration,
            fileSize: file.size,
            duration: buffer.duration,
          },
        },
      });
    }
  }, [dispatch]);
  return null;
}
function OccupiedMultisampleHarness() {
  return (
    <AppContextProvider>
      <SeedMultisample rootNote={64} />
      <ProjectCount />
      <Recorder
        instrument="multisample"
        target={{ kind: 'multisample', rootNote: 64 }}
        start="one"
      />
    </AppContextProvider>
  );
}
function CapacityHarness() {
  return (
    <AppContextProvider>
      <SeedMultisamples count={23} />
      <ProjectCount />
      <Recorder instrument="multisample" target={{ kind: 'multisample' }} start="instrument" />
    </AppContextProvider>
  );
}
function FullDrumHarness() {
  return (
    <AppContextProvider>
      <SeedFullDrums />
      <ProjectCount />
      <Recorder instrument="drum" target={{ kind: 'drum' }} start="one" />
    </AppContextProvider>
  );
}
function SeedLegacyRoots() {
  const { dispatch } = useAppContext();
  useEffect(() => {
    const multisampleFiles: Array<MultisampleFile> = Array.from({ length: 128 }, (_, rootNote) => {
      const audioBuffer = new OriginalAudioContext().createBuffer(1, 1, 8_000),
        file = new File([String(rootNote)], `legacy-${rootNote}.wav`);
      return {
        file,
        audioBuffer,
        name: file.name,
        isLoaded: true,
        rootNote,
        note: String(rootNote),
        inPoint: 0,
        outPoint: audioBuffer.duration,
        loopStart: 0,
        loopEnd: audioBuffer.duration,
        fileSize: file.size,
        duration: audioBuffer.duration,
      };
    });
    dispatch({
      type: 'RESTORE_SESSION',
      payload: {
        drumSettings: initialState.drumSettings,
        multisampleSettings: initialState.multisampleSettings,
        drumSamples: initialState.drumSamples.map((sample, originalIndex) => ({
          ...sample,
          originalIndex,
        })),
        multisampleFiles,
        selectedMultisample: null,
        isDrumKeyboardPinned: false,
        isMultisampleKeyboardPinned: false,
        importedDrumPreset: null,
        importedMultisamplePreset: null,
        midiNoteMapping: initialState.midiNoteMapping,
      },
    });
  }, [dispatch]);
  return null;
}
function LegacyRootsHarness({ instrument }: { instrument: 'drum' | 'multisample' }) {
  return (
    <AppContextProvider>
      <SeedLegacyRoots />
      <ProjectCount />
      <Recorder instrument={instrument} target={{ kind: instrument }} start="one" />
    </AppContextProvider>
  );
}

/** Opens a project without any sounds, or with these, as a backup that finishes opening does. */
function OtherProject({ multisampleFiles = [] }: { multisampleFiles?: MultisampleFile[] }) {
  const { dispatch } = useAppContext();
  return (
    <button
      onClick={() =>
        dispatch({
          type: 'RESTORE_SESSION',
          payload: { ...initialState, multisampleFiles } as unknown as Extract<
            AppAction,
            { type: 'RESTORE_SESSION' }
          >['payload'],
        })
      }
    >
      Open another project
    </button>
  );
}
describe('RecordingModal review workflow', () => {
  beforeEach(() => {
    enableError = undefined;
    capturedTone = false;
    capturedLevel = 0.3;
    nextLevels = [];
    heardBefore = undefined;
    inputRate = longTake = undefined;
    sessions.length = 0;
  });
  it.each(['Connect', 'Start recording'])(
    'keeps the failed setup explanation and permits recovery after %s',
    async (trigger) => {
      const user = userEvent.setup();
      enableError = 'Capture channel dimensions changed';
      render(<Harness />);
      await user.click(
        trigger === 'Connect' ? connectInput() : screen.getByRole('button', { name: trigger }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Capture channel dimensions changed',
      );
      expect(screen.getByRole('button', { name: 'Start recording' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Wait for sound' })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Sound comes from')).toBeEnabled();
      expect(screen.getByLabelText('Recording starts')).toBeEnabled();
      await user.selectOptions(screen.getByLabelText('Recording starts'), 'sound');
      expect(screen.getByRole('button', { name: 'Wait for sound' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Start recording' })).not.toBeInTheDocument();
      await user.selectOptions(screen.getByLabelText('Recording starts'), 'manual');
      expect(screen.getByRole('button', { name: 'Start recording' })).toBeDisabled();
      enableError = undefined;
      await user.click(connectInput());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Start recording' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
      expect(await arrives(nameField, 'take-1')).toHaveValue('Recording 1');
    },
  );

  beforeEach(() => {
    sequence = 0;
    enableGate = stopGate = undefined;
    captureOnStart = true;
    sessions.length = 0;
    midi.enabled = false;
    midi.outputs[0].send.mockReset();
    autoSamplingPreferences = null;
    vi.mocked(localStorage.getItem)
      .mockReset()
      .mockImplementation((key) => (key === autoSamplingKey ? autoSamplingPreferences : null));
    vi.mocked(localStorage.setItem)
      .mockReset()
      .mockImplementation((key, value) => {
        if (key === autoSamplingKey) autoSamplingPreferences = value;
      });
    localStorage.removeItem(autoSamplingKey);
    Object.defineProperty(globalThis, 'AudioContext', {
      value: OriginalAudioContext,
      configurable: true,
    });
    Object.defineProperty(globalThis, 'AudioWorkletNode', { value: class {}, configurable: true });
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    Object.assign(navigator.mediaDevices, {
      getUserMedia: vi.fn(),
      enumerateDevices: vi.fn().mockResolvedValue([]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });
  afterEach(() =>
    Object.defineProperty(globalThis, 'AudioContext', {
      value: OriginalAudioContext,
      configurable: true,
    }),
  );

  it('begins at the first choice, whatever is recorded', async () => {
    for (const shown of [
      <Harness key="one" />,
      <Harness key="kit" start="kit" />,
      <InstrumentHarness key="instrument" />,
    ]) {
      const { unmount } = render(shown);
      await waitFor(() => expect(screen.getByLabelText('Sound comes from')).toHaveFocus());
      unmount();
    }
  });

  it('keeps distinct take IDs through rename/remove and applies the selected tray atomically', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByRole('dialog', { name: 'Record one sound' })).toBeInTheDocument();
    await user.click(connectInput());
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const names = await screen.findAllByLabelText(/^Name of/);
    expect(names).toHaveLength(2);
    await user.clear(names[0]);
    await user.type(names[0], 'Kick');
    await user.click(removeTake('take-2'));
    expect(screen.getByRole('group', { name: 'Recording Kick, 1 of 1' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('1'));
    // Nothing is left to do, so that one press ends it.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('creates a fresh owned input session for each manual Start after Disconnect', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await arrives(nameField, 'take-1');
    await user.click(connectInput());
    await waitFor(() => expect(connectInput()).toHaveTextContent('Connect'));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await arrives(nameField, 'take-2');
    expect(sessions).toHaveLength(2);
  });

  it('preserves unaccepted takes until an explicit discard and keeps Resume focused', async () => {
    const user = userEvent.setup();
    render(<ClosingHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const name = await arrives(nameField, 'take-1');
    await user.clear(name);
    await user.type(name, 'Keep this take');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('alertdialog', { name: 'Discard recording work' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume recording' })).toHaveFocus();
    expect(nameField('take-1')).toHaveValue('Keep this take');
    await user.click(screen.getByRole('button', { name: 'Resume recording' }));
    expect(nameField('take-1')).toHaveValue('Keep this take');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Record one sound' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
    expect(screen.queryByRole('dialog', { name: 'Record one sound' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('0');
  });

  it('isolates the discard decision from editing and loops focus until Resume or discard', async () => {
    const user = userEvent.setup();
    render(<ClosingHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await arrives(nameField, 'take-1');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    const resume = screen.getByRole('button', { name: 'Resume recording' });
    expect(resume).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Stop and discard' })).toHaveFocus();
    await user.tab();
    expect(resume).toHaveFocus();
    expect(nameField('take-1')).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(nameField('take-1')).toBeEnabled();
    expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('0');
  });

  it('opens and closes shell Help without disposing a recorder or its unaccepted take', async () => {
    const user = userEvent.setup();
    render(<ShellHelpHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const name = await arrives(nameField, 'take-1');
    await user.clear(name);
    await user.type(name, 'Unaccepted synth hit');
    await user.click(screen.getByRole('button', { name: 'Recording help' }));
    expect(screen.getByRole('dialog', { name: 'Help' })).toBeInTheDocument();
    expect(nameField('take-1')).toHaveValue('Unaccepted synth hit');
    expect(sessions[0].disposed).toBe(false);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Help' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Record one sound' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recording help' })).toHaveFocus();
    expect(nameField('take-1')).toHaveValue('Unaccepted synth hit');
    expect(sessions[0].disposed).toBe(false);
  });

  it('invalidates an input setup that resolves after Close', async () => {
    let release!: () => void;
    enableGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const user = userEvent.setup();
    render(<ClosingHarness />);
    await user.click(connectInput());
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Record one sound' })).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(sessions[0].disposed).toBe(true));
  });

  it('closes an audition context whose resume finishes after Close', async () => {
    const user = userEvent.setup();
    render(<ClosingHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const resumed: { resolve?: () => void } = {},
      close = vi.fn().mockResolvedValue(undefined),
      source = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
    class PreviewContext {
      destination = {};
      resume = () =>
        new Promise<void>((resolve) => {
          resumed.resolve = resolve;
        });
      close = close;
      createBufferSource = () => source;
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      value: PreviewContext,
      configurable: true,
    });
    await user.click(listenTo('take-1'));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('alertdialog', { name: 'Discard recording work' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
    resumed.resolve?.();
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(source.start).not.toHaveBeenCalled();
  });

  it('owns pending preview replacements and starts at most the latest audition', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const attempts: Array<{
      resolve: () => void;
      close: ReturnType<typeof vi.fn>;
      source: {
        buffer: AudioBuffer | null;
        connect: ReturnType<typeof vi.fn>;
        disconnect: ReturnType<typeof vi.fn>;
        start: ReturnType<typeof vi.fn>;
        stop: ReturnType<typeof vi.fn>;
        onended: (() => void) | null;
      };
    }> = [];
    class PreviewContext {
      destination = {};
      close = vi.fn().mockResolvedValue(undefined);
      source = {
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null as (() => void) | null,
      };
      resolve!: () => void;
      resume = () =>
        new Promise<void>((resolve) => {
          this.resolve = resolve;
        });
      createBufferSource = () => this.source;
      constructor() {
        attempts.push(this);
      }
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      value: PreviewContext,
      configurable: true,
    });
    await user.click(listenTo('take-1'));
    await waitFor(() => expect(attempts).toHaveLength(1));
    await user.click(listenTo('take-2'));
    await waitFor(() => expect(attempts).toHaveLength(2));
    expect(attempts[0].close).toHaveBeenCalledOnce();
    attempts[0].resolve();
    await Promise.resolve();
    expect(attempts[0].source.start).not.toHaveBeenCalled();
    attempts[1].resolve();
    await waitFor(() => expect(attempts[1].source.start).toHaveBeenCalledOnce());
    await user.click(stopListening('take-2'));
    expect(attempts[1].source.stop).toHaveBeenCalledOnce();
    expect(attempts[1].close).toHaveBeenCalledOnce();
  });

  it.each(['same take', 'different takes'])(
    'gives only the latest %s audition a ticket while capture Stop is pending',
    async (kind) => {
      const user = userEvent.setup();
      render(<ClosingHarness />);
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
      captureOnStart = false;
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
      let releaseStop!: () => void;
      stopGate = new Promise<void>((resolve) => {
        releaseStop = resolve;
      });
      const attempts: Array<{
        resolve: () => void;
        close: ReturnType<typeof vi.fn>;
        source: {
          buffer: AudioBuffer | null;
          connect: ReturnType<typeof vi.fn>;
          disconnect: ReturnType<typeof vi.fn>;
          start: ReturnType<typeof vi.fn>;
          stop: ReturnType<typeof vi.fn>;
          onended: (() => void) | null;
        };
      }> = [];
      class PreviewContext {
        destination = {};
        close = vi.fn().mockResolvedValue(undefined);
        source = {
          buffer: null as AudioBuffer | null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
          onended: null as (() => void) | null,
        };
        resolve!: () => void;
        resume = () =>
          new Promise<void>((resolve) => {
            this.resolve = resolve;
          });
        createBufferSource = () => this.source;
        constructor() {
          attempts.push(this);
        }
      }
      Object.defineProperty(globalThis, 'AudioContext', {
        value: PreviewContext,
        configurable: true,
      });
      await user.click(listenTo('take-1'));
      if (kind === 'same take') await user.click(stopListening('take-1'));
      await user.click(listenTo(kind === 'same take' ? 'take-1' : 'take-2'));
      expect(attempts).toHaveLength(0);
      releaseStop();
      await waitFor(() => expect(attempts.length).toBeGreaterThan(0));
      for (const attempt of [...attempts].reverse()) attempt.resolve();
      await waitFor(() =>
        expect(
          attempts.reduce((count, attempt) => count + attempt.source.start.mock.calls.length, 0),
        ).toBe(1),
      );
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
      expect(attempts.every((attempt) => attempt.close.mock.calls.length >= 1)).toBe(true);
    },
  );

  it('cancels an audition waiting before context allocation with Stop', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    captureOnStart = false;
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    let releaseStop!: () => void;
    stopGate = new Promise<void>((resolve) => {
      releaseStop = resolve;
    });
    const contexts = vi.fn(),
      source = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
    class PreviewContext {
      constructor() {
        contexts();
      }
      destination = {};
      resume = vi.fn().mockResolvedValue(undefined);
      close = vi.fn().mockResolvedValue(undefined);
      createBufferSource = vi.fn(() => source);
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      value: PreviewContext,
      configurable: true,
    });
    await user.click(listenTo('take-1'));
    await user.click(stopListening('take-1'));
    await act(async () => {
      releaseStop();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(contexts).not.toHaveBeenCalled();
  });

  it('cancels a pending preview before starting capture', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    let resolve!: () => void;
    const close = vi.fn().mockResolvedValue(undefined),
      source = {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        onended: null,
      };
    class PreviewContext {
      destination = {};
      resume = () =>
        new Promise<void>((done) => {
          resolve = done;
        });
      close = close;
      createBufferSource = () => source;
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      value: PreviewContext,
      configurable: true,
    });
    await user.click(listenTo('take-1'));
    await waitFor(() => expect(stopListening('take-1')).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(close).toHaveBeenCalledOnce();
    resolve();
    await Promise.resolve();
    expect(source.start).not.toHaveBeenCalled();
    await arrives(nameField, 'take-2');
  });

  it('records after three seconds when the preview does not close', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    class PreviewContext {
      destination = {};
      resume = async () => undefined;
      close = () => new Promise<void>(() => undefined);
      createBufferSource = () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      });
    }
    Object.defineProperty(globalThis, 'AudioContext', {
      value: PreviewContext,
      configurable: true,
    });
    await user.click(listenTo('take-1'));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await arrives(nameField, 'take-2', { timeout: 4_000 });
  });

  it('does not apply after Close wins a pending capture stop', async () => {
    let release!: () => void;
    const user = userEvent.setup();
    render(<ClosingHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    stopGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await user.click(screen.getByRole('button', { name: ADD }));
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
    release();
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Record one sound' })).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('0');
  });

  it('resets a canceled Apply when the persistent recorder reopens', async () => {
    let release!: () => void;
    const user = userEvent.setup();
    render(<ReopeningHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    stopGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await user.click(screen.getByRole('button', { name: ADD }));
    expect(screen.getByRole('button', { name: 'Adding the sounds…' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
    stopGate = undefined;
    await user.click(screen.getByRole('button', { name: 'Open recorder' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const name = await arrives(nameField, 'take-2');
    expect(name).toBeEnabled();
    await user.clear(name);
    await user.type(name, 'Fresh');
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('1'));
    release();
    await Promise.resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('1');
  });

  it('shows and edits the explicit multisample target root before one guarded apply', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const note = await arrives(noteField, 'take-1');
    expect(note).toHaveValue(64);
    await setNote(user, 'take-1', '65');
    expect(note).toHaveValue(65);
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
  });

  it('keeps automatic range captures in review with exact MIDI roots until one atomic Apply', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" start="instrument" />);
    await user.click(connectRoute());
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
    await check(user);
    await user.click(startAutomatic());
    await waitFor(() => expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(2));
    expect(
      screen.getAllByLabelText(/^Note number of/).map((input) => (input as HTMLInputElement).value),
    ).toEqual(['60', '66']);
    expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('0');
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('2'),
    );
    expect(midi.outputs[0].send.mock.calls.map((call) => call[0])).toEqual([
      [0x90, 60, 100],
      [0x80, 60, 0],
      [0x90, 66, 100],
      [0x80, 66, 0],
    ]);
  });

  it.each([
    ['advisory', 0.3, true],
    ['retry-required and advisory', 1.5, false],
  ])('shows every %s diagnostic of a take with its own wording', async (_name, level, selected) => {
    capturedTone = true;
    capturedLevel = level;
    heardBefore = { settled: false, level: 0.01 };
    const user = userEvent.setup();
    render(<Harness instrument="multisample" start="instrument" />);
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    openAdvanced();
    for (const label of ['Hold duration', 'Release tail']) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), '0');
    }
    await check(user);
    await user.click(screen.getByRole('button', { name: 'Record first note only' }));
    const take = await screen.findByRole('group', { name: /^Recording C2/ });
    const notes = within(take).getAllByText(/^Good to know:/);
    expect(notes.map((note) => note.dataset.takeAdvisory)).toEqual(['previous-sound', 'tail-cut']);
    notes.forEach((note) => expect(note).not.toHaveTextContent(/again/));
    expect(within(take).getByRole('checkbox', { name: /^Select/ })).toHaveProperty(
      'checked',
      selected,
    );
    if (selected) expect(within(take).queryByRole('alert')).not.toBeInTheDocument();
    else
      expect(within(take).getByRole('alert')).toHaveTextContent(
        /clipped.*Record it again before you tick it\./,
      );
    expect(within(take).queryAllByRole('button', { name: /^Record .* again$/ })).toHaveLength(
      selected ? 0 : 1,
    );
  });

  it('hands completed silence to automatic capture and still reports the note as missing', async () => {
    captureOnStart = false;
    const user = userEvent.setup();
    render(<Harness instrument="multisample" start="instrument" />);
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    openAdvanced();
    await user.clear(screen.getByLabelText('Release tail'));
    await user.type(screen.getByLabelText('Release tail'), '0');
    await check(user);
    await user.click(screen.getByRole('button', { name: 'Record first note only' }));
    await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
    act(() =>
      sessions.at(-1)!.deps.onSilence!({
        startFrame: 0,
        endFrame: 8,
        frames: 8,
        reason: 'manual',
        sampleRate: 8_000,
      }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'MIDI note 48 did not produce a complete recording.',
    );
    expect(screen.getByRole('button', { name: /^Record missing .*48/ })).toBeEnabled();
    expect(screen.queryByLabelText(/^Note number of/)).not.toBeInTheDocument();
  });

  it('never selects a take that needs a retry by itself, but lets the user do it', async () => {
    const user = userEvent.setup();
    capturedTone = true;
    capturedLevel = 0.0005;
    render(<Harness instrument="multisample" start="instrument" />);
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    openAdvanced();
    for (const [label, value] of [
      ['Highest note', '54'],
      ['Hold duration', '0'],
      ['Release tail', '0'],
      ['Between-note settling', '0'],
    ] as const) {
      await user.clear(screen.getByLabelText(label));
      await user.type(screen.getByLabelText(label), value);
    }
    await check(user);
    await user.click(startAutomatic());
    await waitFor(() => expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(2));
    const boxes = () => screen.getAllByRole('checkbox', { name: /^Select/ });
    const add = screen.getByRole('button', { name: ADD });
    for (const box of boxes()) expect(box).not.toBeChecked();
    expect(add).toBeDisabled();
    // Editing a take, or a manual recording beside it, does not select it either.
    await user.type(screen.getAllByLabelText(/^Name of/)[0], ' edited');
    for (const box of boxes()) expect(box).not.toBeChecked();
    await user.click(boxes()[0]);
    await user.click(add);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0]).not.toBeChecked();
  });

  describe('retrying one take of a reviewed range', () => {
    const quietLevel = 0.0005,
      AGAIN = /^Record (?!missing).* again$/,
      root = noteField,
      peaks = () =>
        screen
          .getAllByRole('group', { name: /^Recording .* of \d+$/ })
          .map((group) => within(group).queryByRole('alert') === null);
    const retryButtons = () =>
      screen
        .queryAllByRole('button', { name: AGAIN })
        .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    /** Records 48 (good, take-1) and 54 (too quiet, take-2). */
    async function recordRange() {
      const user = userEvent.setup();
      capturedTone = true;
      nextLevels = [0.3, quietLevel];
      render(<Harness instrument="multisample" start="instrument" />);
      await user.click(connectRoute());
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
      openAdvanced();
      for (const [label, value] of [
        ['Highest note', '54'],
        ['Hold duration', '0'],
        ['Release tail', '0'],
        ['Between-note settling', '0'],
      ] as const) {
        await user.clear(screen.getByLabelText(label));
        await user.type(screen.getByLabelText(label), value);
      }
      await check(user);
      await user.click(startAutomatic());
      await waitFor(() => expect(retryButtons()).toHaveLength(1));
      await waitFor(() => expect(screen.getByRole('button', { name: AGAIN })).toBeEnabled());
      expect(peaks()).toEqual([true, false]);
      midi.outputs[0].send.mockClear();
      return { user };
    }
    const notesOn = () =>
      midi.outputs[0].send.mock.calls.map(([data]) => data).filter(([status]) => status === 0x90);

    it('replaces that take and no other, also after two roots were swapped', async () => {
      const { user } = await recordRange();
      await setNote(user, 'take-1', '54');
      await setNote(user, 'take-2', '48');
      expect(retryButtons()).toEqual(['Record C2, 2 of 2 again']);
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-3');
      // The good recording is still there, and both stay on the key they were given.
      expect(root('take-1')).toHaveValue(54);
      expect(root('take-3')).toHaveValue(48);
      expect(hasTake('take-2')).toBe(false);
      expect(notesOn()).toEqual([[0x90, 54, 100]]);
      await waitFor(() => expect(retryButtons()).toEqual([]));
    });

    it('sends the same note again and keeps the key that the take has now', async () => {
      const { user } = await recordRange();
      await setNote(user, 'take-2', '60');
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-3');
      expect(root('take-1')).toHaveValue(48);
      expect(root('take-3')).toHaveValue(60);
      expect(notesOn()).toEqual([[0x90, 54, 100]]);
      expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(2);
    });

    it('is no longer offered once the take was given another note and then applied', async () => {
      const { user } = await recordRange();
      await setNote(user, 'take-2', '60');
      await user.click(selectBox('take-1'));
      await user.click(selectBox('take-2'));
      await buttonEnabled(ADD);
      await user.click(screen.getByRole('button', { name: ADD }));
      await waitFor(() =>
        expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
      );
      expect(hasTake('take-2')).toBe(false);
      expect(retryButtons()).toEqual([]);
    });

    it('sends the same note for a take that was given another key and then removed', async () => {
      const { user } = await recordRange();
      await setNote(user, 'take-2', '60');
      await user.click(removeTake('take-2'));
      expect(retryButtons()).toEqual([expect.stringMatching(/54/)]);
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-3');
      expect(root('take-1')).toHaveValue(48);
      expect(root('take-3')).toHaveValue(54);
      expect(notesOn()).toEqual([[0x90, 54, 100]]);
      await waitFor(() => expect(retryButtons()).toEqual([]));
    });

    it('adds a take when the one that asked for it was removed', async () => {
      const { user } = await recordRange();
      await user.click(removeTake('take-2'));
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-3');
      expect(root('take-1')).toHaveValue(48);
      expect(root('take-3')).toHaveValue(54);
      await waitFor(() => expect(retryButtons()).toEqual([]));
    });

    it('stays for a removed take whose key another take has now, and then asks for a key', async () => {
      const { user } = await recordRange();
      await user.click(removeTake('take-2'));
      await setNote(user, 'take-1', '54');
      expect(retryButtons()).toEqual([expect.stringMatching(/54/)]);
      await user.click(screen.getByRole('button', { name: AGAIN }));
      // Two takes never get the same key by themselves.
      expect(await arrives(noteField, 'take-3')).toHaveValue(53);
      expect(root('take-1')).toHaveValue(54);
      expect(screen.getByText(/has no key yet, because another recording uses/)).toBeVisible();
      await waitFor(() => expect(retryButtons()).toEqual([]));
      expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    });

    it('is no longer offered for a removed take when another take of the note is there', async () => {
      const { user } = await recordRange();
      await user.click(removeTake('take-2'));
      for (const label of ['Highest note', 'Lowest note']) {
        await user.clear(screen.getByLabelText(label));
        await user.type(screen.getByLabelText(label), '54');
      }
      await check(user);
      await user.click(screen.getByRole('button', { name: 'Record first note only' }));
      await arrives(noteField, 'take-3');
      await setNote(user, 'take-3', '70');
      expect(retryButtons()).toEqual([]);
    });

    it('is no longer offered once the take was applied', async () => {
      const { user } = await recordRange();
      await user.click(selectBox('take-1'));
      await user.click(selectBox('take-2'));
      await buttonEnabled(ADD);
      await user.click(screen.getByRole('button', { name: ADD }));
      await waitFor(() =>
        expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
      );
      expect(root('take-1')).toHaveValue(48);
      expect(retryButtons()).toEqual([]);
    });

    it('follows the new take when the retry was replaced by another one that needs a retry', async () => {
      const { user } = await recordRange();
      await user.click(removeTake('take-2'));
      nextLevels = [quietLevel];
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-3');
      await waitFor(() => expect(screen.getByRole('button', { name: AGAIN })).toBeEnabled());
      expect(screen.queryByText(/was recorded again/)).not.toBeInTheDocument();
      expect(
        screen.getByText(/^The new recording of .*54.* has a problem too\. It is not ticked\./),
      ).toHaveAttribute('role', 'status');
      await user.click(screen.getByRole('button', { name: AGAIN }));
      await arrives(noteField, 'take-4');
      expect(await screen.findByText(/54.* was recorded again\./)).toBeInTheDocument();
      expect(screen.queryByText(/has a problem too/)).not.toBeInTheDocument();
      expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(2);
      expect(root('take-1')).toHaveValue(48);
    });

    it('is told apart from the retry of another take with the same note', async () => {
      const { user } = await recordRange();
      nextLevels = [quietLevel];
      // Its key is free again, so the same note can be recorded once more.
      await setNote(user, 'take-2', '60');
      for (const label of ['Highest note', 'Lowest note']) {
        await user.clear(screen.getByLabelText(label));
        await user.type(screen.getByLabelText(label), '54');
      }
      await check(user);
      await user.click(startAutomatic());
      await arrives(noteField, 'take-3');
      expect(retryButtons()).toEqual(['Record C3, 2 of 3 again', 'Record F#2, 3 of 3 again']);
      const third = rowOf('take-3').getByRole('button', { name: AGAIN });
      await waitFor(() => expect(third).toBeEnabled());
      await user.click(third);
      await arrives(noteField, 'take-4');
      expect(root('take-2')).toBeInTheDocument();
      expect(hasTake('take-3')).toBe(false);
      // Only the test note and this retry were allowed to leave the count alone.
      expect(sessions.slice(-4).map(({ deps }) => deps.addsTake)).toEqual([
        undefined,
        false,
        undefined,
        false,
      ]);
    });

    it('is not blocked by an earlier manual recording that failed', async () => {
      const { user } = await recordRange();
      enableError = 'The selected input is unavailable.';
      await user.click(screen.getByRole('button', { name: 'Play the notes yourself' }));
      await user.click(connectInput());
      expect(await screen.findByText('The selected input is unavailable.')).toBeInTheDocument();
      enableError = undefined;
      await user.click(screen.getByRole('button', { name: 'Let the app play the notes' }));
      nextLevels = [1.5];
      await user.click(screen.getByRole('button', { name: AGAIN }));
      expect(
        await screen.findByText(/^The new recording of .* was not used, and the first one stays\./),
      ).toBeInTheDocument();
      expect(screen.queryByText('The selected input is unavailable.')).not.toBeInTheDocument();
      const again = screen.getByRole('button', { name: AGAIN });
      await waitFor(() => expect(again).toBeEnabled());
      await user.click(again);
      expect(await arrives(noteField, 'take-4')).toHaveValue(54);
    });
  });

  describe('a note-off that the output refuses', () => {
    async function holdNote(harness = <Harness instrument="multisample" start="instrument" />) {
      const user = userEvent.setup();
      captureOnStart = false;
      render(harness);
      await user.click(connectRoute());
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
      await check(user);
      midi.outputs[0].send.mockImplementation(([status]) => {
        if (status === 0x80) throw new Error('port closed');
      });
      await user.click(screen.getByRole('button', { name: 'Record first note only' }));
      await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
      return user;
    }
    const attempts = () =>
      midi.outputs[0].send.mock.calls.filter(([[status]]) => status === 0x80).length;

    it('is reported once when it happens on Stop', async () => {
      const user = await holdNote();
      await user.click(screen.getByRole('button', { name: 'Stop recording' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /MIDI note 48 .*may still be sounding/,
      );
      expect(await screen.findByText(/^Stopped\. 0 of 1 recorded/)).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(attempts()).toBe(1);
    });

    it('is added to the message when the page is hidden', async () => {
      await holdNote();
      Object.defineProperty(document, 'hidden', { value: true, configurable: true });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      Reflect.deleteProperty(document, 'hidden');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /page was hidden.*may still be sounding/,
      );
      expect(attempts()).toBe(1);
    });

    it('is reported outside the recorder when that is being closed', async () => {
      const user = await holdNote(<NotifyingHarness />);
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await user.click(await screen.findByRole('button', { name: 'Stop and discard' }));
      await waitFor(() =>
        expect(screen.getByLabelText('Notifications')).toHaveTextContent(/may still be sounding/),
      );
      expect(attempts()).toBe(1);
    });
  });

  describe('a note-off that is refused while the discard question is open', () => {
    const stuck = /MIDI note 48 .*may still be sounding/,
      notified = () => screen.getByLabelText('Notifications').textContent ?? '',
      times = (text: string) => text.match(/may still be sounding/g)?.length ?? 0;
    /** Opens the question while the note is held, and lets the note end behind it. */
    async function refusedBehindQuestion(end: () => void | Promise<void>) {
      const user = userEvent.setup();
      captureOnStart = false;
      render(<NotifyingHarness />);
      await user.click(connectRoute());
      await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
      await check(user);
      midi.outputs[0].send.mockImplementation(([status]) => {
        if (status === 0x80) throw new Error('port closed');
      });
      await user.click(screen.getByRole('button', { name: 'Record first note only' }));
      await waitFor(() => expect(midi.outputs[0].send).toHaveBeenCalledWith([0x90, 48, 100]));
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await screen.findByRole('alertdialog');
      await end();
      await waitFor(() =>
        expect(
          midi.outputs[0].send.mock.calls.filter(([[status]]) => status === 0x80),
        ).toHaveLength(1),
      );
      // Said behind the question only, where nobody can see it.
      await screen.findByText(stuck);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(notified()).toBe('');
      return user;
    }
    const ends: Array<[string, () => void]> = [
      ['the hold is over', () => {}],
      ['the capture fails', () => act(() => sessions.at(-1)!.deps.onError?.('Input lost.'))],
    ];

    it.each(ends)('is told once after discarding, when %s', async (_name, end) => {
      const user = await refusedBehindQuestion(end);
      await user.click(screen.getByRole('button', { name: 'Stop and discard' }));
      await waitFor(() => expect(notified()).toMatch(stuck));
      expect(times(notified())).toBe(1);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each(ends)('is told once after resuming, when %s', async (_name, end) => {
      const user = await refusedBehindQuestion(end);
      await user.click(screen.getByRole('button', { name: 'Resume recording' }));
      expect(screen.getByRole('alert')).toHaveTextContent(stuck);
      expect(times(screen.getByRole('alert').textContent!)).toBe(1);
      // It has been seen, so closing afterwards does not repeat it.
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Stop recording' })).toBeNull(),
      );
      await user.click(screen.getByRole('button', { name: 'Close' }));
      await user.click(await screen.findByRole('button', { name: 'Stop and discard' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(notified()).toBe('');
    });
  });

  it('shows one message, the specific one, when automatic recording is refused the input', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" start="instrument" />);
    await user.click(connectRoute());
    await user.selectOptions(screen.getByLabelText('Notes go to (MIDI)'), 'virtual');
    await check(user);
    // It is taken back after the browser had allowed it once.
    enableError = 'Microphone permission was denied.';
    await user.click(screen.getByRole('button', { name: 'Record first note only' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Microphone permission was denied.');
    // No note was played, so none is missing, and the same button records it.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Record first note only' })).toBeEnabled(),
    );
    expect(screen.queryByRole('button', { name: /^Record missing/ })).toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(midi.outputs[0].send).not.toHaveBeenCalled();
  });

  it('closes with the one press on Add after a checked take, when nothing is left', async () => {
    const settings = {
      startNote: 48,
      endNote: 48,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    };
    localStorage.setItem(
      'op-patchstudio:auto-sampling:v1',
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: 'virtual', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    const disconnect = vi.fn();
    Object.defineProperty(globalThis, 'AudioContext', {
      value: vi.fn(function () {
        const context = new OriginalAudioContext(),
          createBufferSource = context.createBufferSource.bind(context);
        context.createBufferSource = vi.fn(() =>
          Object.assign(createBufferSource(), { disconnect }),
        );
        return context;
      }),
      configurable: true,
    });
    const user = userEvent.setup();
    render(<InstrumentHarness />);
    await user.click(connectRoute());
    await user.click(screen.getByRole('button', { name: 'Play a test note' }));
    const listen = await screen.findByRole('button', { name: 'Listen to it' });
    await waitFor(() => expect(listen).toBeEnabled());
    expect(startAutomatic()).toBeDisabled();
    await user.click(listen);
    await user.click(screen.getByRole('button', { name: 'Stop' }));
    expect(disconnect).toHaveBeenCalledOnce();
    await waitFor(() => expect(startAutomatic()).toBeEnabled());
    await user.click(startAutomatic());
    expect(await screen.findByLabelText(/^Note number of/)).toHaveValue(48);
    await buttonEnabled(ADD);
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  describe('recordings that wait in the window', () => {
    const settings = {
      startNote: 48,
      endNote: 48,
      step: 1,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    };
    const button = (name: string | RegExp) => screen.getByRole('button', { name }),
      takes = () => screen.queryAllByLabelText(/^Note number of/);
    async function setRange(user: ReturnType<typeof userEvent.setup>, from: number, to: number) {
      // Raise the highest note first, so that the range is valid at every moment.
      for (const [label, value] of [
        ['Highest note', to],
        ['Lowest note', from],
      ] as const) {
        await user.clear(screen.getByLabelText(label));
        await user.type(screen.getByLabelText(label), String(value));
      }
    }
    async function open(value: Partial<typeof settings> = {}) {
      const route = {
        audioDeviceId: '',
        outputId: 'virtual',
        settings: { ...settings, ...value },
      };
      localStorage.setItem(
        'op-patchstudio:auto-sampling:v1',
        JSON.stringify({
          profile: 'custom',
          routes: { custom: route, 'nina-digitakt': route, ableton: route },
        }),
      );
      capturedTone = true;
      const user = userEvent.setup();
      render(<InstrumentHarness />);
      await user.click(connectRoute());
      await check(user);
      return user;
    }

    it('stay after a refusal for space, and can be added', async () => {
      inputRate = 96_000;
      longTake = 16;
      heardBefore = { settled: true, noise: 0 };
      const user = await open({ endNote: 53, tailSeconds: 16 });
      await user.click(startAutomatic());
      await waitFor(() => expect(button('Play a test note')).toBeEnabled(), { timeout: 60_000 });
      expect(takes()).toHaveLength(6);
      await setRange(user, 54, 54);
      await check(user);
      midi.outputs[0].send.mockClear();
      await user.click(startAutomatic());
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /not enough space.*remove what was recorded/,
      );
      expect(midi.outputs[0].send).not.toHaveBeenCalled();
      expect(takes()).toHaveLength(6);
      await buttonEnabled(ADD);
    }, 120_000);

    it('can be added with a full tray, no MIDI output and no valid check', async () => {
      const user = await open({ endNote: 71 });
      await user.click(startAutomatic());
      await waitFor(() => expect(button('Play a test note')).toBeEnabled(), { timeout: 60_000 });
      await setRange(user, 72, 79);
      await check(user);
      await user.click(startAutomatic());
      await waitFor(() => expect(takes()).toHaveLength(32), { timeout: 60_000 });
      await waitFor(() => expect(button('Play a test note')).toBeEnabled(), { timeout: 60_000 });
      midi.outputs[0].state = 'disconnected';
      try {
        act(() =>
          midi.addListener.mock.calls
            .filter(([event]) => event === 'portschanged')
            .at(-1)![1](),
        );
        expect(startAutomatic()).toBeDisabled();
        expect(takes()).toHaveLength(32);
        await buttonEnabled(ADD);
      } finally {
        midi.outputs[0].state = 'connected';
      }
    }, 180_000);

    it('can be recorded again and checked with a full tray', async () => {
      const user = await open({ endNote: 71 });
      await user.click(startAutomatic());
      await waitFor(() => expect(button('Play a test note')).toBeEnabled(), { timeout: 60_000 });
      await setRange(user, 72, 79);
      await check(user);
      nextLevels = [0.0005];
      await user.click(startAutomatic());
      await waitFor(() => expect(takes()).toHaveLength(32), { timeout: 60_000 });
      const retry = () => screen.queryByRole('button', { name: /^Record .*, 25 of 32 again$/ });
      await waitFor(() => expect(retry()).toBeEnabled(), { timeout: 60_000 });
      await user.click(retry()!);
      await waitFor(() => expect(retry()).not.toBeInTheDocument());
      expect(takes()).toHaveLength(32);
      expect(sessions.at(-1)!.deps.addsTake).toBe(false);
      await waitFor(() => expect(button('Play a test note')).toBeEnabled(), { timeout: 60_000 });
      await user.click(button('Play a test note'));
      expect(await screen.findByText(/^Sound received/)).toBeInTheDocument();
      expect(sessions.at(-1)!.deps.addsTake).toBe(false);
    }, 180_000);

    it('leave the window open while one that was removed is to be recorded again', async () => {
      const user = await open({ endNote: 49 });
      nextLevels = [0.3, 0.0005];
      await user.click(startAutomatic());
      await waitFor(() => expect(takes()).toHaveLength(2));
      const remove = () => button(/^Remove .*, 2 of 2$/);
      await waitFor(() => expect(remove()).toBeEnabled());
      await user.click(remove());
      await buttonEnabled(ADD);
      await user.click(button(ADD));
      await waitFor(() =>
        expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
      );
      const left = screen.getByRole('group', { name: 'What is left' });
      expect(left).toHaveTextContent(/^1 sound added\..*Still to be recorded: .*MIDI 49\)\./);
      expect(within(left).getByRole('button', { name: 'Leave' })).toBeEnabled();
      expect(left).toHaveFocus();
      const retry = button(/^Record (?!missing).*49.* again$/);
      await waitFor(() => expect(retry).toBeEnabled());
      await user.click(retry);
      await waitFor(() => expect(takes()).toHaveLength(1));
      await buttonEnabled(ADD);
      await user.click(button(ADD));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('2');
    });
  });

  it('lets a recording be listened to and stopped with the same button', async () => {
    const settings = {
      startNote: 48,
      endNote: 48,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    };
    localStorage.setItem(
      'op-patchstudio:auto-sampling:v1',
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: 'virtual', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    const disconnect = vi.fn();
    Object.defineProperty(globalThis, 'AudioContext', {
      value: vi.fn(function () {
        const context = new OriginalAudioContext(),
          createBufferSource = context.createBufferSource.bind(context);
        context.createBufferSource = vi.fn(() =>
          Object.assign(createBufferSource(), { disconnect }),
        );
        return context;
      }),
      configurable: true,
    });
    const user = userEvent.setup();
    render(<InstrumentHarness />);
    await user.click(connectRoute());
    await check(user);
    await user.click(startAutomatic());
    const listen = await screen.findByRole('button', { name: /^Listen to C2/ });
    await waitFor(() => expect(listen).toBeEnabled());
    await user.click(listen);
    disconnect.mockClear();
    const stop = await screen.findByRole('button', { name: /^Stop C2/ });
    await user.click(stop);
    expect(disconnect).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: /^Listen to C2/ })).toBeEnabled();
  });

  it('keeps the recordings when the commit receipt is rejected', async () => {
    const settings = {
      startNote: 48,
      endNote: 48,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    };
    localStorage.setItem(
      'op-patchstudio:auto-sampling:v1',
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: 'virtual', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    const realPrepare = recordingApplication.prepareRecordingApplication;
    let releasePrepared!: () => void, markPrepared!: () => void;
    const prepared = new Promise<void>((resolve) => {
        markPrepared = resolve;
      }),
      gate = new Promise<void>((resolve) => {
        releasePrepared = resolve;
      });
    const prepareSpy = vi
      .spyOn(recordingApplication, 'prepareRecordingApplication')
      .mockImplementation(async (options) => {
        const result = await realPrepare(options);
        markPrepared();
        await gate;
        return result;
      });
    try {
      const user = userEvent.setup();
      render(<ConflictHarness />);
      await user.click(connectRoute());
      await check(user);
      await user.click(startAutomatic());
      expect(await screen.findByLabelText(/^Note number of/)).toHaveValue(48);
      await buttonEnabled(ADD);
      await user.click(screen.getByRole('button', { name: ADD }));
      await prepared;
      await user.click(screen.getByRole('button', { name: 'Inject root conflict' }));
      releasePrepared();
      const reason = await screen.findByText(/became occupied/i);
      // The app's notification announces it, so this copy only shows it.
      expect(reason.closest('[role="alert"]')).toBeNull();
      expect(screen.getByLabelText(/^Note number of/)).toHaveValue(48);
      expect(screen.queryByRole('group', { name: 'What is left' })).toBeNull();
    } finally {
      prepareSpy.mockRestore();
    }
  });

  it('stays after a partial add and says how many recordings are still here', async () => {
    const settings = {
      startNote: 48,
      endNote: 54,
      step: 6,
      velocity: 100,
      channel: 1,
      holdSeconds: 0,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    };
    localStorage.setItem(
      'op-patchstudio:auto-sampling:v1',
      JSON.stringify({
        profile: 'custom',
        routes: {
          custom: { audioDeviceId: '', outputId: 'virtual', settings },
          'nina-digitakt': { audioDeviceId: '', outputId: '', settings },
          ableton: { audioDeviceId: '', outputId: '', settings },
        },
      }),
    );
    const user = userEvent.setup();
    render(<CapacityHarness />);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('23'),
    );
    await user.click(connectRoute());
    await check(user);
    await user.click(startAutomatic());
    await waitFor(() => expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'What is left' })).toHaveTextContent(
        '1 sound added. 1 recording is still here.',
      ),
    );
    expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('24');
    expect(screen.getAllByLabelText(/^Note number of/)).toHaveLength(1);
  });

  it('proposes roots from the explicit anchor using current project and retained tray reservations', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(noteField('take-1')).toHaveValue(64);
    const second = noteField('take-2');
    expect(second).toHaveValue(65);
    await setNote(user, 'take-2', '70');
    await user.click(removeTake('take-1'));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await arrives(noteField, 'take-3')).toHaveValue(64);
    await user.click(selectBox('take-2'));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await arrives(noteField, 'take-4')).toHaveValue(65);
  });

  it('typing the proposed note answers the question about it', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" />);
    for (const _ of ['64', '65'])
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await arrives(noteField, 'take-2')).toHaveValue(65);
    expect(rowOf('take-2').queryByText(/^Assigned to/)).toBeNull();
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await setNote(user, 'take-2', '65');
    expect(noteField('take-2')).toHaveValue(65);
    expect(rowOf('take-2').getByText(/^Assigned to/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: ADD })).toBeEnabled();
  });

  it('binds occupied-note resolution to the first selected take and reserves other tray roots', async () => {
    const user = userEvent.setup();
    render(<OccupiedMultisampleHarness />);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(selectBox('take-1'));
    await user.click(screen.getByRole('radio', { name: /Choose free key/ }));
    expect(noteField('take-2')).toHaveValue(65);
    await user.click(screen.getByRole('radio', { name: 'Replace' }));
    expect(noteField('take-2')).toHaveValue(64);
    await user.click(screen.getByRole('radio', { name: 'Keep it' }));
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1');
  });

  it('adds the recordings of a full kit without a pad and closes', async () => {
    const user = userEvent.setup();
    render(<FullDrumHarness />);
    await waitFor(() => expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('24'));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('26'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('accepts a drum take when every MIDI root is occupied and preserves all legacy multisamples', async () => {
    const user = userEvent.setup();
    render(<LegacyRootsHarness instrument="drum" />);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('128'),
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await screen.findAllByLabelText(/^Name of/)).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(screen.getByLabelText('Loaded drum count')).toHaveTextContent('1'));
    expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('128');
  });

  it('keeps MIDI-root exhaustion visible for multisample capture', async () => {
    const user = userEvent.setup();
    render(<LegacyRootsHarness instrument="multisample" />);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('128'),
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /All keys are taken already\. The recording is kept without a key/,
    );
    // The recording itself is kept, without a key and not selected.
    expect(screen.getAllByLabelText(/^Name of/)).toHaveLength(1);
    expect(screen.getByRole('checkbox', { name: /^Select/ })).not.toBeChecked();
    expect(screen.queryByText(/^Assigned to/)).toBeNull();
  });

  it('explains the disabled Add only while the sound that is there is kept', async () => {
    const user = userEvent.setup();
    render(<OccupiedMultisampleHarness />);
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await arrives(nameField, 'take-1')).toBeInTheDocument();
    expect(screen.queryByText(/The sound that is there stays/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Replace' }));
    expect(screen.queryByText(/The sound that is there stays/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: 'Keep it' }));
    const explanation = screen.getByText(/The sound that is there stays/);
    expect(explanation).toHaveAttribute('role', 'status');
    expect(explanation).toHaveTextContent(
      /Your recordings stay here\. To add them, choose Replace or Choose free key\./,
    );
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    expect(nameField('take-1')).toBeInTheDocument();
    expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1');
    await user.click(screen.getByRole('radio', { name: /Choose free key/ }));
    expect(screen.queryByText(/The sound that is there stays/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await user.selectOptions(await arrives(keyPicker, 'take-1'), '65');
    expect(screen.getByRole('button', { name: ADD })).toBeEnabled();
  });

  it('locks the input and the settings while the sound is connected', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    openAdvanced();
    const locked = () =>
      ['Sound comes from', 'Recording starts'].map((label) =>
        screen.getByLabelText(label).matches(':disabled'),
      );
    expect(screen.getByText(/can be changed while the sound is disconnected/)).toBeVisible();
    expect(locked()).toEqual([false, false]);
    await user.click(connectInput());
    await waitFor(() => expect(connectInput()).toHaveTextContent('Disconnect'));
    expect(locked()).toEqual([true, true]);
    await user.click(connectInput());
    await waitFor(() => expect(locked()).toEqual([false, false]));
    expect(connectInput()).toHaveTextContent('Connect');
  });

  it('shows another way on open when the browser has no MIDI, and asks for no permission', async () => {
    const originalMidiApi = Object.getOwnPropertyDescriptor(navigator, 'requestMIDIAccess');
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined });
    midi.enable.mockClear();
    try {
      render(<InstrumentHarness />);
      const note = screen.getByText(/This browser cannot send MIDI, so the app cannot play your/);
      expect(note).toHaveTextContent(/Play the notes yourself/);
      expect(note).not.toHaveTextContent(/allow MIDI/i);
      expect(midi.enable).not.toHaveBeenCalled();
      expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
      expect(sessions).toHaveLength(0);
    } finally {
      if (originalMidiApi) Object.defineProperty(navigator, 'requestMIDIAccess', originalMidiApi);
      else Reflect.deleteProperty(navigator, 'requestMIDIAccess');
    }
  });

  it('shows the bounded file-import fallback when worklet capture is unavailable', async () => {
    Object.defineProperty(globalThis, 'AudioWorkletNode', { value: undefined, configurable: true });
    const rendered = render(<Harness />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Recording requires a supported browser on HTTPS; import an audio file instead.',
    );
    await waitFor(() => expect(navigator.mediaDevices.enumerateDevices).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Start recording' })).toBeInTheDocument();
    expect(navigator.mediaDevices.addEventListener).toHaveBeenCalledWith(
      'devicechange',
      expect.any(Function),
    );
    rendered.unmount();
    expect(navigator.mediaDevices.removeEventListener).toHaveBeenCalledWith(
      'devicechange',
      expect.any(Function),
    );
  });

  it('requires a chosen original note for an unlabelled manual take', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" target={{ kind: 'multisample' }} />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await screen.findByText(/couldn’t identify a clear note/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    const chooser = keyPicker('take-1');
    await user.selectOptions(chooser, '69');
    expect(screen.getByRole('button', { name: ADD })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
  });

  it('suggests a recorded tone, preserves manual changes, and adds only after confirmation', async () => {
    capturedTone = true;
    const user = userEvent.setup();
    render(<Harness instrument="multisample" target={{ kind: 'multisample' }} />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const confirm = await screen.findByRole('button', { name: /Yes, assign to A/ });
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await user.click(confirm);
    expect(screen.getByText(/Assigned to A/)).toBeInTheDocument();
    await user.click(changeTake('take-1'));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const chooser = keyPicker('take-1');
    expect(chooser).toHaveFocus();
    await user.selectOptions(chooser, '72');
    expect(screen.queryByRole('combobox', { name: /^Assign key for/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() =>
      expect(screen.getByLabelText('Loaded multisample count')).toHaveTextContent('1'),
    );
  });

  it('does not treat the next free slot as a confirmed recorded note', async () => {
    const user = userEvent.setup();
    render(<Harness instrument="multisample" />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    const second = await arrives(keyPicker, 'take-2');
    expect(second).toHaveValue('');
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await user.selectOptions(second, '65');
    expect(screen.getByRole('button', { name: ADD })).toBeEnabled();
  });
  it('keeps a confirmed free note when resolving an occupied recording target', async () => {
    const user = userEvent.setup();
    render(<OccupiedMultisampleHarness />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(await arrives(changeTake, 'take-1'));
    await user.click(screen.getByRole('button', { name: 'Change' }));
    const chooser = await arrives(keyPicker, 'take-1');
    await user.selectOptions(chooser, '69');
    await user.click(screen.getByRole('radio', { name: /Choose free key/ }));
    expect(screen.getByText(/Assigned to A/)).toBeInTheDocument();
  });

  it('lets a take be shortened before note confirmation and carries the section into apply', async () => {
    capturedTone = true;
    const user = userEvent.setup();
    const spy = vi.spyOn(recordingApplication, 'prepareRecordingApplication');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      beginPath: vi.fn(),
      clearRect: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      fillRect: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
    render(<Harness instrument="multisample" />);
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(connectInput());
    await user.click(changeTake('take-1'));
    await user.click(screen.getByRole('button', { name: 'Choose a section of recording 1 of 1' }));
    fireEvent.change(screen.getByLabelText('Playback start seconds'), { target: { value: '.2' } });
    fireEvent.change(screen.getByLabelText('Playback end seconds'), { target: { value: '.8' } });
    await user.click(screen.getByRole('button', { name: 'Use this section' }));
    expect(screen.getByRole('button', { name: ADD })).toBeDisabled();
    await user.click(await screen.findByRole('button', { name: /Yes, assign to A/ }));
    await user.click(screen.getByRole('button', { name: ADD }));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0].takes[0].section).toEqual({ inPoint: 0.2, outPoint: 0.8 });
    expect(spy.mock.calls[0][0].takes[0].audioBuffer.length).toBe(44100);
  });

  it.each(['drum', 'multisample'] as const)(
    'says that another project is open now and keeps the %s recordings',
    async (instrument) => {
      const user = userEvent.setup(),
        said = () => screen.queryByText(/Another project is open now/);
      render(
        <AppContextProvider>
          <OtherProject />
          <Recorder instrument={instrument} target={{ kind: instrument }} start="one" />
        </AppContextProvider>,
      );
      await user.click(screen.getByRole('button', { name: 'Start recording' }));
      expect(await arrives(nameField, 'take-1')).toHaveValue('Recording 1');
      expect(said()).toBeNull();
      fireEvent.click(screen.getByText('Open another project'));
      expect(said()).toHaveAttribute('role', 'status');
      expect(nameField('take-1')).toHaveValue('Recording 1');
    },
  );

  it('gives that as the reason when a full one opens while the recordings are added', async () => {
    const user = userEvent.setup(),
      audioBuffer = new OriginalAudioContext().createBuffer(1, 2, 8_000),
      full = Array.from({ length: 24 }, (_, rootNote) => ({
        ...({} as MultisampleFile),
        file: new File(['x'], `${rootNote}.wav`),
        audioBuffer,
        name: `${rootNote}.wav`,
        isLoaded: true,
        rootNote,
        inPoint: 0,
        outPoint: audioBuffer.duration,
      }));
    capturedTone = true;
    render(
      <AppContextProvider>
        <OtherProject multisampleFiles={full} />
        <Recorder instrument="multisample" target={{ kind: 'multisample' }} start="one" />
      </AppContextProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    await user.click(connectInput());
    await user.click(await screen.findByRole('button', { name: /Yes, assign to A/ }));
    fireEvent.click(screen.getByRole('button', { name: ADD }));
    fireEvent.click(screen.getByText('Open another project'));
    expect(
      await screen.findByText(/^Another project was opened, so nothing was added/),
    ).toBeVisible();
    expect(nameField('take-1')).toBeInTheDocument();
    // Nothing is being added any more, so the next one is an ordinary recording.
    await user.click(screen.getByRole('button', { name: 'Start recording' }));
    expect(await arrives(nameField, 'take-2')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^Select .* 2 of 2$/ })).toBeChecked();
    expect(screen.queryByText(/was still being recorded when you added/)).toBeNull();
  });
});
