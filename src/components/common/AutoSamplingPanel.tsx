import { DraftNumberInput } from './DraftNumberInput';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WebMidi } from 'webmidi';
import {
  AUTO_SAMPLE_LIMITS,
  AutoSampler,
  notePeak,
  noteSequence,
  validateAutoSampleSettings,
  type AutoCapture,
  type AutoCaptureCallbacks,
  type AutoCaptureRequest,
  type AutoSampleResult,
  type AutoSampleSettings,
} from '../../audio/recording/autoSampler';
import { autoSampleRefusal, type ProjectAudioUse } from '../../audio/recording/autoSampleCapacity';
import { LISTENING } from '../../audio/recording/listening';
import type { EndUse } from '../../audio/recording/recordingLease';
import { midiRoutes, type RouteLease } from '../../midi/routeLease';
import type { DrumSample } from '../../context/AppContext';
import {
  capital,
  changePadNote,
  DRUM_LAYOUT,
  leavePadOut,
  namedPad,
  padNoteField,
  readPadLayout,
  STANDARD_LAYOUT,
  standardNotes,
  type PadLayout,
} from '../../utils/drumLayout';
import { usedUnseenText } from '../../utils/drumPlaces';
import {
  DRUM_PADS,
  drumRunNotes,
  drumRunResult,
  isPlayed,
  padAction,
  padSound,
  planDrumRun,
  planLayoutRun,
  undecidedText,
  type PadDecision,
  type PadDestination,
} from '../../utils/drumPads';
import { severalSounds, type SoundRunRequest } from '../../audio/recording/severalSounds';
import { isInTopDialog } from '../../hooks/useOwnedDialog';
import { useSeveralSounds } from '../../hooks/useSeveralSounds';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { numberProblem, type NumberRange } from '../../utils/numberProblem';
import { DrumKitCapture } from './DrumKitCapture';
import { SeveralSoundsCapture, SoundCountChoice } from './SeveralSoundsCapture';
import { SoundBackConfirm } from './SoundBackConfirm';
import { StrictNumberField, type FieldProblem } from './StrictNumberField';

interface AudioDevice {
  deviceId: string;
  label: string;
}
export type GuidedSamplingStep = 'connect' | 'capture' | 'review';
/** What is still to be recorded, told as the user knows it. */
export interface OpenNotes {
  /** Recordings that need another try, also when they were removed from review. */
  retries: readonly { takeId: string; text: string }[];
  missing: readonly string[];
  silent: readonly string[];
  /** Nothing at all was heard, which is hardly what the user wanted. */
  allSilent: boolean;
}
/** A note of a run. */
interface RunNote {
  note: number;
  run: number;
  /** The drum pad it is for. A multisample has none. */
  pad?: PadDestination;
  /** The notes of its kit went to the pads in order, so its sound is not known by the pad. */
  inOrder?: boolean;
}
/** Two runs of a drum kit can play one note for different pads, or different notes for one pad. */
const sameNote = (a: RunNote, b: RunNote) =>
  a.note === b.note && a.pad?.padIndex === b.pad?.padIndex;
/** The same note for the same pad in the same run, which is recorded only once. */
const sameRequest = (a: RunNote, b: RunNote) => a.run === b.run && sameNote(a, b);
/** The notes of a kit by pad, whatever interrupted them. Notes without a pad stay as they are. */
const byPad = (notes: RunNote[]) =>
  [...notes].sort((a, b) => (a.pad && b.pad ? a.pad.padIndex - b.pad.padIndex : 0));
/** Runs keep their number as long as the page is open, also when this panel is opened again. */
let lastRun = 0;
/** What `soundChanges` was when a run began. */
const changesAtRun = new Map<number, number>();
/** A take in review, as far as a retry needs to know it. */
interface ReviewedTake {
  id: string;
  /** The key it is on, which the user can change. */
  rootNote: number;
  /** The note that was sent for it. A retry sends that again. */
  sentNote?: number;
  /** The drum pad it is for. */
  padIndex?: number;
  /** Tray space it uses, which a successful retry gives back. */
  bytes: number;
  /** Whether it is added next. */
  selected?: boolean;
  /** Its place as review shows it, such as "2 of 5". Several takes can have the same note. */
  position?: string;
}
interface Retry extends RunNote {
  /** The take that asked for it. */
  takeId: string;
  /** Tray space of that take while it is in review. Without it, the retry adds a take. */
  replacedBytes?: number;
  position?: string;
}
interface Props {
  audioDeviceId: string;
  audioDevices?: AudioDevice[];
  audioSelectionVersion?: number;
  onAudioDeviceChange?: (id: string) => void;
  onExplicitAudioDeviceChange?: (id: string) => void;
  /**
   * Opens the input for a moment, so that the browser asks and tells the names of the inputs. Gives
   * the reason when that did not work. Without it the sound is connected elsewhere.
   */
  onConnectSound?: () => Promise<string | undefined>;
  /** The browser tells the names of the inputs already, so nothing has to be asked for. */
  soundKnown?: boolean;
  disabled: boolean;
  retainedCount: number;
  retainedBytes: number;
  existingRoots: number[];
  /** Audio already in the project, which limits what Apply can add. */
  projectAudio?: ProjectAudioUse;
  /** Records a drum kit: each note is for a pad of its own, and `existingRoots` do not matter. */
  drums?: {
    pads: readonly DrumSample[];
    /** The pad to begin with, counted from 0, until the user chooses another. */
    firstPad: number;
    /** What the user decided last about the sounds on the pads, here or in review. */
    decisions: readonly PadDecision[];
    onDecide: (padIndices: number[], choice: PadDecision['choice']) => void;
  };
  /** Zones Apply could still fill. Left out where that does not limit anything. */
  freeZones?: number;
  /**
   * The takes now in review, which the user can remove or give another note. Left out where that
   * is not possible: then a warned take is always still there to be replaced.
   */
  reviewTakes?: readonly ReviewedTake[];
  /** Takes that were added to the project. Nothing is left to retry for them. */
  appliedTakeIds?: readonly string[];
  createCapture: (callbacks: AutoCaptureCallbacks, request: AutoCaptureRequest) => AutoCapture;
  /** Asked before an input is opened. Throws when something else records. */
  reserveInput?: () => EndUse;
  /**
   * For recording several sounds, each as a preset of its own. Without it only one is offered.
   * `prepare` closes whatever the recorder has open.
   */
  severalSoundsWith?: Pick<SoundRunRequest, 'createCapture' | 'midiNoteMapping'> & {
    prepare: () => Promise<void>;
  };
  /**
   * `replaces` names the one take in review that this result takes the place of. `run` is the same
   * for all takes of a range, also for its retries and for notes that are recorded later because it
   * was interrupted.
   */
  onTake: (
    result: AutoSampleResult & { run: number; pad?: PadDestination; inOrder?: boolean },
    replaces?: string,
  ) => void;
  onRunningChange: (running: boolean) => void;
  guidedStep?: GuidedSamplingStep;
  onGuidedStepChange?: (step: GuidedSamplingStep) => void;
  onCaptureReview?: () => void;
  onAuditionCheck?: (buffer: AudioBuffer) => void;
  onStopAudition?: () => void;
  onCheckBytesChange?: (bytes: number) => void;
  previewActive?: boolean;
  initialFocus?: boolean;
  source?: 'hardware' | 'software';
  noteLabel?: (note: number) => string;
  onConnectionReadyChange?: (ready: boolean) => void;
  onOpenNotesChange?: (open: OpenNotes) => void;
  /** Something covers this panel, so what it says now is not seen until that is gone. */
  covered?: boolean;
  /** A note could not be released, and this panel closed before it could say so itself. */
  onStuckNote?: (message: string) => void;
}
type Profile = 'custom' | 'nina-digitakt' | 'ableton';
interface RouteConfig {
  audioDeviceId: string;
  outputId: string;
  settings: AutoSampleSettings;
  /** How many pads the user wants to record in order. Only for drums. */
  pads?: number;
  /** Which note is for which pad. Only for drums. */
  layout?: PadLayout;
}
interface Preferences {
  profile: Profile;
  routes: Record<Profile, RouteConfig>;
}
interface CheckEvidence {
  routeKey: string;
  audioBuffer: AudioBuffer;
  rootNote: number;
  /** The drum pad that was checked. */
  padIndex?: number;
  level: string;
  /** Things worth knowing that do not fail the check. */
  notices: string[];
  /** What was told when it had passed. */
  told?: string;
}
const defaults: AutoSampleSettings = {
  startNote: 48,
  endNote: 72,
  step: 6,
  velocity: 100,
  channel: 1,
  holdSeconds: 1,
  tailSeconds: LISTENING.tailSeconds,
  settleSeconds: 0.25,
  readinessTimeoutSeconds: 2,
  stopWhenFaded: true,
};
/** Drum sounds do not depend on how long the note is held. The tail leaves room for a cymbal. */
const drumDefaults: AutoSampleSettings = {
  ...defaults,
  startNote: 36,
  endNote: 36,
  step: 1,
  holdSeconds: 0.5,
  tailSeconds: 5,
};
const DEFAULT_PADS = 16;
/**
 * The size that is shown and the one to remember. Only a remembered size is cut to what fits, once.
 * What is shown after that is never changed for the user.
 */
const fittingSize = ({ settings, pads = DEFAULT_PADS }: RouteConfig, firstPad: number) => ({
  pads: Math.max(1, Math.min(pads, DRUM_PADS - firstPad, 128 - settings.startNote)),
  saved: pads,
});
const storageKey = 'op-patchstudio:auto-sampling:v1';
/** Kept apart, so that recording drums never changes the settings for multisamples. */
const drumStorageKey = 'op-patchstudio:auto-sampling-drums:v1';
const profiles = ['custom', 'nina-digitakt', 'ableton'] as const;
const button: React.CSSProperties = {
  minHeight: 44,
  padding: '0.5rem 0.75rem',
  border: '1px solid var(--color-border-medium, #bbb)',
  borderRadius: 4,
  background: 'var(--color-bg-primary, #fff)',
  color: 'inherit',
};
const noop = () => {};
const CHECK_FIRST =
  'Check sound first: play a test note, listen to the test recording, and confirm the intended instrument before recording with the current settings.';

/** The numbers of a recording, by the label of their field. */
const NUMBERS = {
  'MIDI channel': { setting: 'channel', range: { min: 1, max: 16, step: 1 } },
  Velocity: { setting: 'velocity', range: { min: 1, max: 127, step: 1 } },
  'Start note': { setting: 'startNote', range: { min: 0, max: 127, step: 1 } },
  'End note': { setting: 'endNote', range: { min: 0, max: 127, step: 1 } },
  'Note step': { setting: 'step', range: { min: 1, max: 127, step: 1 } },
  'Hold duration': { setting: 'holdSeconds', range: { min: 0, max: 17.9, step: 0.05 } },
  'Release tail': { setting: 'tailSeconds', range: { min: 0, max: 17.9, step: 0.05 } },
  'Between-note settling': { setting: 'settleSeconds', range: { min: 0, max: 5, step: 0.05 } },
  'Audio readiness timeout': {
    setting: 'readinessTimeoutSeconds',
    range: { min: 0.1, max: 10, step: 0.1 },
  },
} as const satisfies Record<string, { setting: keyof AutoSampleSettings; range: NumberRange }>;
/** These are only in the step that records. The sound check does not use them. */
const RANGE_ONLY = ['End note', 'Note step'];
/** The numbers that plan a kit: these for notes in order, and those when each pad has its own. */
const ORDER_FIELDS = ['First note', 'Number of pads', 'First pad'],
  PAD_NOTE_FIELDS = DRUM_LAYOUT.map((_, padIndex) => padNoteField(padIndex));
type FieldProblems = Readonly<Record<string, { reason: string; typed?: string }>>;
/** What is wrong with the numbers themselves, whoever set them. A kit has no last note or step. */
const problemsIn = (settings: AutoSampleSettings, forDrums: boolean): FieldProblems =>
  Object.fromEntries(
    Object.entries(NUMBERS).flatMap(([name, { setting, range }]) => {
      if (forDrums && RANGE_ONLY.includes(name)) return [];
      const label = forDrums && setting === 'startNote' ? 'First note' : name,
        reason = numberProblem(label, String(settings[setting]), range);
      return reason ? [[label, { reason }]] : [];
    }),
  );

function loadPreferences(forDrums: boolean): Preferences {
  const usual = forDrums ? drumDefaults : defaults,
    blankRoute = (): RouteConfig => ({
      audioDeviceId: '',
      outputId: '',
      settings: { ...usual },
    });
  const fallback: Preferences = {
    profile: 'custom',
    routes: { custom: blankRoute(), 'nina-digitakt': blankRoute(), ableton: blankRoute() },
  };
  try {
    const value = JSON.parse(
      localStorage.getItem(forDrums ? drumStorageKey : storageKey) || 'null',
    ) as Partial<Preferences> | null;
    if (!value?.routes) return fallback;
    for (const profile of profiles) {
      const route = value.routes[profile];
      if (route)
        fallback.routes[profile] = {
          audioDeviceId: typeof route.audioDeviceId === 'string' ? route.audioDeviceId : '',
          outputId: typeof route.outputId === 'string' ? route.outputId : '',
          settings: {
            ...usual,
            ...route.settings,
            stopWhenFaded: route.settings?.stopWhenFaded !== false,
          },
          ...(forDrums &&
            Number.isInteger(route.pads) &&
            route.pads! >= 1 &&
            route.pads! <= DRUM_PADS && { pads: route.pads }),
          ...(forDrums && { layout: readPadLayout(route.layout) }),
        };
    }
    if (typeof value.profile === 'string' && profiles.includes(value.profile as Profile))
      fallback.profile = value.profile as Profile;
  } catch {
    /* storage is optional */
  }
  return fallback;
}
function profileHelp(profile: Profile) {
  if (profile === 'nina-digitakt')
    return 'Example: connect MIDI to the synth and choose the audio input that carries the synth’s sound back.';
  if (profile === 'ableton')
    return 'Example: send MIDI from the browser into your music software and bring that instrument’s sound back through an audio input the browser can use.';
  return 'Choose the MIDI output and the audio input that belong to the same instrument.';
}
function pickSoundHelp(source?: 'hardware' | 'software') {
  if (source === 'software')
    return 'In your music software, open the instrument and choose the sound you want to record. The sound plays there; this app does not load plug-ins.';
  if (source === 'hardware') return 'On your synth, choose the sound you want to record.';
  return 'On your synth, or on the instrument in your music software, choose the sound you want to record. This app records whatever that instrument plays.';
}
function connectHelp(source?: 'hardware' | 'software') {
  if (source === 'software')
    return 'This app sends notes to your music software over MIDI. The sound must come back through an audio input the browser can use, such as an audio interface or a virtual audio device.';
  if (source === 'hardware')
    return 'This app sends notes to your synth over MIDI. Connect the synth’s audio output to an audio input on this computer; a USB connection may carry MIDI without carrying audio.';
  return 'This app sends notes to your instrument over MIDI and records the sound that comes back through the audio input.';
}
function levelLabel(peak: number) {
  return `${(20 * Math.log10(Math.max(peak, 1e-6))).toFixed(1)} dBFS peak`;
}
const setupSteps: Record<Profile, string[]> = {
  custom: [
    'Choose the MIDI output and the audio input that belong to the same instrument.',
    'Play a test note, listen to the test recording, and confirm it is the intended instrument.',
  ],
  'nina-digitakt': [
    'Connect MIDI to the synth and choose its MIDI output here.',
    'Connect the synth’s audio to the computer and choose that audio input.',
    'Play a test note and listen to the test recording before recording the range.',
  ],
  ableton: [
    'Send MIDI from the browser to the intended instrument in your music software.',
    'Bring that instrument’s sound back through a virtual audio input or audio interface.',
    'Play a test note and listen to the test recording before recording the range.',
  ],
};
/** A kit has nothing to confirm, neither a box nor a step that waits for it. */
const kitCheckStep = 'Play a test note and listen to the test recording before recording the kit.';
/** The same note can be missing in several runs. */
const joined = (missing: RunNote[], more: RunNote[]) => [
  ...missing,
  ...more.filter((note) => !missing.some((other) => sameRequest(other, note))),
];
const summary: React.CSSProperties = { minHeight: 44, lineHeight: '44px', cursor: 'pointer' };
// Reading the property never asks for permission; only Connect does.
function midiApiAvailable() {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}
function manualAlternatives(guided: boolean) {
  return guided
    ? 'Close this guided window, then in the editor use Record takes to record notes you play yourself, or Add sounds to use audio files.'
    : 'Use the recording controls above to record notes you play yourself, or close this window and use Add sounds in the editor to use audio files.';
}

/** What became of asking the browser for the sound or for MIDI. */
type Connection = { state: 'idle' | 'asking' | 'ready' } | { state: 'refused'; reason: string };
const connectionText = {
  idle: 'not connected yet',
  asking: 'waiting for your answer in the browser',
  ready: 'connected',
} as const;

interface CleanupBarrier {
  track: <T>(operation: Promise<T>) => Promise<T>;
  wait: () => Promise<void>;
}
function createCleanupBarrier(): CleanupBarrier {
  const pending = new Set<Promise<unknown>>();
  return {
    track: <T,>(operation: Promise<T>) => {
      const tracked = operation.finally(() => pending.delete(tracked));
      pending.add(tracked);
      return tracked;
    },
    wait: async () => {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}
function joinAutoCaptureCleanup(capture: AutoCapture, barrier: CleanupBarrier): AutoCapture {
  let stopping: Promise<void> | undefined, disposing: Promise<void> | undefined;
  return {
    enableInput: (deviceId, admit) => capture.enableInput(deviceId, admit),
    start: () => capture.start(),
    awaitQuiet: capture.awaitQuiet && ((request) => capture.awaitQuiet!(request)),
    finishWhenFaded: capture.finishWhenFaded && ((request) => capture.finishWhenFaded!(request)),
    markNote: capture.markNote && (() => capture.markNote!()),
    markRelease: capture.markRelease && (() => capture.markRelease!()),
    stop: () => (stopping ??= barrier.track(capture.stop())),
    dispose: () => (disposing ??= barrier.track(capture.dispose())),
  };
}

export function AutoSamplingPanel(props: Props) {
  const {
    audioDeviceId,
    audioDevices = [],
    audioSelectionVersion = 0,
    onAudioDeviceChange = noop,
    onExplicitAudioDeviceChange = onAudioDeviceChange,
    onConnectSound,
    soundKnown = false,
    disabled,
    retainedCount,
    retainedBytes,
    existingRoots,
    projectAudio,
    drums,
    freeZones,
    reviewTakes,
    appliedTakeIds,
    createCapture,
    reserveInput = () => noop,
    severalSoundsWith,
    onTake,
    onRunningChange,
    guidedStep,
    onGuidedStepChange,
    onCaptureReview,
    onAuditionCheck,
    onStopAudition = noop,
    onCheckBytesChange = noop,
    previewActive = false,
    source,
    noteLabel,
    onConnectionReadyChange,
    onOpenNotesChange,
    covered = false,
    onStuckNote,
  } = props;
  const guided = guidedStep !== undefined,
    forDrums = !!drums;
  const parentAccountsForCheck = props.onCheckBytesChange !== undefined;
  const [saved] = useState(() => loadPreferences(!!drums)),
    initial = saved.routes[saved.profile],
    [profile, setProfile] = useState<Profile>(saved.profile),
    [outputId, setOutputId] = useState(initial.outputId),
    [settings, setSettings] = useState(initial.settings);
  const [outputs, setOutputs] = useState<Array<{ id: string; name: string }>>([]),
    [midiEnabled, setMidiEnabled] = useState(WebMidi.enabled),
    [soundAsked, setSoundAsked] = useState<Connection>({ state: 'idle' }),
    [midiAsked, setMidiAsked] = useState<Connection>({ state: 'idle' }),
    [ownRunning, setRunning] = useState(false),
    [progress, setProgress] = useState(''),
    [error, setError] = useState(''),
    [warnedTakes, setWarnedTakes] = useState<Array<RunNote & { takeId: string }>>([]),
    /** Every take that was recorded, the latest last. */
    [recorded, setRecorded] = useState<Array<RunNote & { takeId: string }>>([]),
    [failedRetry, setFailedRetry] = useState<
      (RunNote & { takeId: string; messages: string[] }) | undefined
    >(),
    /** A retry that review keeps although it needs another one, because the first take is gone. */
    [keptRetry, setKeptRetry] = useState<(RunNote & { takeId: string }) | undefined>(),
    [unfinishedNotes, setUnfinishedNotes] = useState<RunNote[]>([]),
    /** Notes that were recorded to the end and did not sound. Only a drum kit goes on after them. */
    [silentNotes, setSilentNotes] = useState<RunNote[]>([]),
    [firstPad, setFirstPad] = useState(drums?.firstPad ?? 0),
    [kitSize, setKitSize] = useState(() => fittingSize(initial, firstPad)),
    [layout, setLayout] = useState(initial.layout ?? STANDARD_LAYOUT),
    /** Each pad gets the note of its own sound. */
    matched = forDrums && !layout.inOrder,
    [startRefused, setStartRefused] = useState(false),
    /** Pads of earlier notes that could not be recorded again without an answer about them. */
    [askedPads, setAskedPads] = useState<number[]>([]),
    /**
     * Numbers that were typed for a kit or for several sounds and cannot be used, by the label of
     * their field. The settings lack them.
     */
    [typedProblems, setTypedProblems] = useState<FieldProblems>({}),
    [checked, setChecked] = useState<{ note: number; padIndex: number } | undefined>(),
    /** The saved input, until it is there or another one was chosen. */
    [desiredAudio, setDesiredAudio] = useState(
      // For drums this panel is opened later, when an input may have been chosen or be in use.
      drums && (audioDeviceId || audioSelectionVersion || disabled) ? '' : initial.audioDeviceId,
    ),
    [checkEvidence, setCheckEvidence] = useState<CheckEvidence | undefined>(),
    [heardConfirmed, setHeardConfirmed] = useState(false);
  const { chosen, running: soundsRunning, soundChanges, answeredChanges } = useSeveralSounds(),
    // Music software is played in a window of its own, which can hide this one and end the run.
    offersSeveral = !!severalSoundsWith && source !== 'software',
    several = offersSeveral && chosen,
    running = ownRunning || !!soundsRunning;
  // Whatever was recorded or checked before a change belongs to a sound that may not be there now.
  // It stays open when the recorder is closed, so this begins with what was answered in an earlier
  // visit, and not with what is there.
  const [soundsBefore] = useState(answeredChanges),
    [soundBackAt, setSoundBackAt] = useState<number | undefined>(),
    [soundRefused, setSoundRefused] = useState(false),
    soundChanged = soundChanges !== soundsBefore,
    soundIsBack = soundBackAt === soundChanges,
    /** Whether a note was recorded, or was to be, before the last change of the sound. */
    isFromBefore = ({ run }: RunNote) => changesAtRun.get(run) !== soundChanges;
  const pendingNotesRef = useRef<RunNote[]>([]);
  const routesRef = useRef(saved.routes),
    samplerRef = useRef<AutoSampler | undefined>(undefined),
    leaseRef = useRef<RouteLease | undefined>(undefined),
    cleanupBarrierRef = useRef<CleanupBarrier | undefined>(undefined),
    stopOperationRef = useRef<Promise<void> | undefined>(undefined),
    mountedRef = useRef(true),
    runIdRef = useRef(0),
    evidenceGenerationRef = useRef(0),
    runTakeCountRef = useRef(0),
    checkBytesRef = useRef(0),
    panelRef = useRef<HTMLFieldSetElement>(null),
    soundBackRef = useRef<HTMLInputElement>(null),
    /** The button that began what is running, for the time after it. */
    pressedRef = useRef<Element | null>(null),
    audioSelectionVersionRef = useRef(audioSelectionVersion),
    routeKeyRef = useRef(''),
    unseenStuckNoteRef = useRef<string | undefined>(undefined),
    coveredRef = useRef(covered),
    onStuckNoteRef = useRef(onStuckNote);
  coveredRef.current = covered;
  onStuckNoteRef.current = onStuckNote;
  // Read while a run is going on, when takes have been added since it began.
  const spaceRef = useRef({ retained: { count: 0, bytes: 0 }, projectAudio });
  spaceRef.current = {
    retained: {
      count: retainedCount,
      bytes: retainedBytes - (parentAccountsForCheck ? checkBytesRef.current : 0),
    },
    projectAudio,
  };
  const invalidateCheck = useCallback(() => {
    evidenceGenerationRef.current += 1;
    checkBytesRef.current = 0;
    onCheckBytesChange(0);
    setCheckEvidence(undefined);
    setHeardConfirmed(false);
    onStopAudition();
  }, [onCheckBytesChange, onStopAudition]);
  const connectedOutputs = useCallback(
    () =>
      WebMidi.outputs
        .filter((output) => output.state === 'connected')
        .map((output) => ({ id: output.id, name: output.name || 'Unnamed MIDI output' })),
    [],
  );
  const refreshOutputs = useCallback(() => {
    if (!WebMidi.enabled) return;
    const next = connectedOutputs();
    setOutputs(next);
    if (outputId && !next.some((output) => output.id === outputId)) {
      setOutputId('');
      setError('The saved MIDI output is unavailable. Choose a connected output.');
    }
  }, [connectedOutputs, outputId]);
  useEffect(() => {
    if (midiEnabled) refreshOutputs();
  }, [midiEnabled, refreshOutputs]);
  useEffect(() => {
    if (audioSelectionVersion !== audioSelectionVersionRef.current) {
      audioSelectionVersionRef.current = audioSelectionVersion;
      setDesiredAudio('');
      invalidateCheck();
    }
  }, [audioSelectionVersion, invalidateCheck]);
  /** Before the browser was asked it tells that there are inputs, but not which. */
  const inputsTold = audioDevices.some(({ deviceId }) => deviceId),
    inputIsBack = audioDevices.some(({ deviceId }) => deviceId === desiredAudio),
    /** The saved input is not connected. It is selected as soon as it is. */
    inputMissing = !!desiredAudio && inputsTold && !inputIsBack;
  useEffect(() => {
    if (!desiredAudio) return;
    if (audioDeviceId === desiredAudio) setDesiredAudio('');
    else if (inputIsBack) onAudioDeviceChange(desiredAudio);
    else if (audioDeviceId) onAudioDeviceChange('');
  }, [audioDeviceId, desiredAudio, inputIsBack, onAudioDeviceChange]);
  useEffect(() => {
    // The saved input may be missing now. It is kept until it is back or another one is chosen, and
    // so is the saved output, which is often on the same interface. Nothing else writes a setup.
    routesRef.current = {
      ...routesRef.current,
      [profile]: {
        audioDeviceId: desiredAudio || audioDeviceId,
        outputId: outputId || (desiredAudio ? routesRef.current[profile].outputId : ''),
        settings,
        ...(forDrums && { pads: kitSize.saved, layout }),
      },
    };
    try {
      localStorage.setItem(
        forDrums ? drumStorageKey : storageKey,
        JSON.stringify({ profile, routes: routesRef.current } satisfies Preferences),
      );
    } catch {
      /* capture remains available */
    }
  }, [audioDeviceId, desiredAudio, forDrums, kitSize.saved, layout, outputId, profile, settings]);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (unseenStuckNoteRef.current) onStuckNoteRef.current?.(unseenStuckNoteRef.current);
      unseenStuckNoteRef.current = undefined;
      runIdRef.current += 1;
      evidenceGenerationRef.current += 1;
      checkBytesRef.current = 0;
      onCheckBytesChange(0);
      onStopAudition();
      const sampler = samplerRef.current,
        lease = leaseRef.current,
        barrier = cleanupBarrierRef.current;
      if (sampler)
        void (async () => {
          try {
            await sampler.cancel();
          } finally {
            await barrier?.wait();
            lease?.release();
            if (leaseRef.current === lease) leaseRef.current = undefined;
            if (cleanupBarrierRef.current === barrier) cleanupBarrierRef.current = undefined;
          }
        })();
      else {
        lease?.release();
        if (leaseRef.current === lease) leaseRef.current = undefined;
        if (cleanupBarrierRef.current === barrier) cleanupBarrierRef.current = undefined;
      }
    };
  }, [onCheckBytesChange, onStopAudition]);
  useEffect(() => {
    if (!covered) unseenStuckNoteRef.current = undefined;
  }, [covered]);
  // Nobody can see or stop the run once this panel has gone.
  useEffect(() => (forDrums ? undefined : severalSounds.stop), [forDrums]);
  // The fields of the other choice show the numbers that are used.
  useEffect(() => setTypedProblems({}), [several]);
  const setNumber = (key: Exclude<keyof AutoSampleSettings, 'stopWhenFaded'>, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }));
  const midiApi = midiApiAvailable(),
    sound: Connection =
      soundAsked.state === 'idle' && (soundKnown || !onConnectSound)
        ? { state: 'ready' }
        : soundAsked,
    midi: Connection = midiEnabled ? { state: 'ready' } : midiAsked,
    connecting = sound.state === 'asking' || midi.state === 'asking',
    connectRef = useRef<HTMLDivElement>(null),
    connectedRef = useRef(false);
  /** Asks for one after the other, and for the second also when the first was refused. */
  const connect = async (parts: readonly ('sound' | 'midi')[]) => {
    setError('');
    if (parts.includes('sound') && onConnectSound) {
      setSoundAsked({ state: 'asking' });
      const reason = await onConnectSound();
      if (!mountedRef.current) return;
      setSoundAsked(reason ? { state: 'refused', reason } : { state: 'ready' });
    }
    if (parts.includes('midi')) await enableMidi();
    connectedRef.current = mountedRef.current;
  };
  const enableMidi = async () => {
    setMidiAsked({ state: 'asking' });
    try {
      if (!WebMidi.enabled) await WebMidi.enable();
      if (!mountedRef.current) return;
      setMidiEnabled(true);
      const next = connectedOutputs();
      setOutputs(next);
      if (outputId && !next.some((output) => output.id === outputId)) {
        setOutputId('');
        setError('The saved MIDI output is unavailable. Choose a connected output.');
      }
    } catch (reason) {
      if (mountedRef.current)
        setMidiAsked({
          state: 'refused',
          reason: `${reason instanceof Error ? reason.message : 'MIDI permission was denied.'} Allow MIDI access for this site in the browser, then try again. To continue without MIDI: ${manualAlternatives(guided)}`,
        });
    }
  };
  /** One sound for a multisample keeps its fields, which correct a number when they are left. */
  const isStrict = forDrums || several,
    // The numbers of the other choice are not used. They are kept as they were typed.
    unused = matched ? ORDER_FIELDS : PAD_NOTE_FIELDS,
    fieldProblems: FieldProblems = isStrict
      ? Object.fromEntries(
          Object.entries({ ...problemsIn(settings, forDrums), ...typedProblems }).filter(
            ([label]) => !unused.includes(label),
          ),
        )
      : {};
  // Which note goes to which pad is not known while one of these numbers is wrong.
  const planProblem = (matched ? PAD_NOTE_FIELDS : ORDER_FIELDS)
      .map((label) => fieldProblems[label]?.reason)
      .find(Boolean),
    layoutPlan =
      drums && matched && planLayoutRun({ layout, decisions: drums.decisions }, drums.pads),
    kit = layoutPlan
      ? { ...layoutPlan, problem: planProblem ?? layoutPlan.problem }
      : drums &&
        (planProblem
          ? { rows: [], problem: planProblem }
          : planDrumRun(
              {
                firstNote: settings.startNote,
                firstPad,
                count: kitSize.pads,
                decisions: drums.decisions,
              },
              drums.pads,
            )),
    fieldProblem = Object.values(fieldProblems).at(0)?.reason,
    kitProblem = kit && (fieldProblem ?? drumRunNotes(kit).problem),
    /** Pads that the run records, or would once it is decided what happens to their sounds. */
    checkRows = kit?.rows.filter(({ action }) => isPlayed(action)) ?? [],
    /** What a pad is known by in the choice of one to check. Its own note can be changed there. */
    checkValue = ({ note, padIndex }: { note: number; padIndex: number }) =>
      matched ? padIndex : note,
    checkRow =
      checkRows.find((row) => checked && checkValue(row) === checkValue(checked)) ?? checkRows[0];
  useEffect(() => {
    if (forDrums ? !kitProblem : !fieldProblem) setStartRefused(false);
  }, [fieldProblem, forDrums, kitProblem]);
  // End note and spacing choose the later range; every setting affecting the checked sound invalidates evidence.
  const routeKey = [
    profile,
    audioDeviceId,
    outputId,
    settings.channel,
    settings.velocity,
    // Any pad of a kit can be checked, whichever note comes first.
    drums ? 'kit' : settings.startNote,
    settings.holdSeconds,
    settings.tailSeconds,
    settings.settleSeconds,
    settings.readinessTimeoutSeconds,
    settings.stopWhenFaded,
  ].join('|');
  routeKeyRef.current = routeKey;
  useEffect(() => {
    invalidateCheck();
    setProgress('');
  }, [invalidateCheck, routeKey]);
  useEffect(() => {
    if (!soundChanged) return;
    invalidateCheck();
    setProgress('');
    setSoundRefused(false);
  }, [invalidateCheck, soundChanged, soundChanges]);
  const isCheckedRow = ({ note, padIndex }: { note: number; padIndex: number }) =>
    note === checkEvidence?.rootNote && (!matched || padIndex === checkEvidence.padIndex);
  // With a wrong number for notes in order there are no rows, and nobody knows yet which notes are
  // left. On the layout it is always known, also when all pads are left out.
  const checkedNoteLeft =
    !!checkEvidence && !!kit && (matched || kit.rows.length > 0) && !checkRows.some(isCheckedRow);
  useEffect(() => {
    if (!checkedNoteLeft) return;
    setProgress((current) => (current === checkEvidence?.told ? '' : current));
    invalidateCheck();
  }, [checkEvidence, checkedNoteLeft, invalidateCheck]);
  const checkReady =
    checkEvidence?.routeKey === routeKey &&
    (!guided || heardConfirmed) &&
    (!drums || checkRows.some(isCheckedRow));
  useEffect(() => {
    if (checkReady) severalSounds.answerFor();
  }, [checkReady]);
  const routeChosen = midiEnabled && !!outputId;
  useEffect(() => {
    onConnectionReadyChange?.(routeChosen);
  }, [onConnectionReadyChange, routeChosen]);
  // A note is missing until it was recorded. Another take or zone on its key does not change that:
  // a take that sounds an octave off may have been moved there.
  const actionNow = ({ pad }: RunNote) =>
      pad && drums ? padAction(pad.padIndex, drums.pads, drums.decisions) : 'record',
    // Nothing is played for a pad that is kept. Its notes come back when that is decided otherwise.
    isWanted = (note: RunNote) => isPlayed(actionNow(note)),
    missingNotes = byPad(unfinishedNotes.filter(isWanted)),
    silentAgain = byPad(silentNotes.filter(isWanted)),
    openPads = askedPads.filter(
      (padIndex) => drums && padAction(padIndex, drums.pads, drums.decisions) === 'undecided',
    );
  useEffect(() => {
    if (askedPads.length && !openPads.length) setAskedPads([]);
  }, [askedPads.length, openPads.length]);
  const describeNote = (note: number) => {
    const name = noteLabel?.(note);
    return name ? `${name} (MIDI ${note})` : `MIDI note ${note}`;
  };
  const describe = ({ note, pad }: Pick<RunNote, 'note' | 'pad'>) =>
    `${pad ? `${namedPad(pad.padIndex)}, ` : ''}${describeNote(note)}`;
  // A retry belongs to one take and sends its note again, whatever key the take is on by now. While
  // that take is in review, only that take is replaced. Once it was removed, the note is recorded as
  // a new take, unless another take of it is there already. Adding that one, or a take of the same
  // note that was recorded later, settles the matter.
  const retries = warnedTakes.reduce<Retry[]>((all, warned) => {
    const { takeId } = warned;
    const take = reviewTakes?.find(({ id }) => id === takeId),
      since = recorded.slice(recorded.findIndex((other) => other.takeId === takeId));
    if (appliedTakeIds?.includes(takeId)) return all;
    if (take) all.push({ ...warned, replacedBytes: take.bytes, position: take.position });
    else if (!reviewTakes) all.push({ ...warned, replacedBytes: 0 });
    else if (
      since.some((other) => sameNote(other, warned) && appliedTakeIds?.includes(other.takeId))
    )
      return all;
    else if (
      !reviewTakes.some(
        (other) => other.sentNote === warned.note && other.padIndex === warned.pad?.padIndex,
      ) &&
      !all.some((retry) => sameNote(retry, warned))
    )
      all.push(warned);
    return all;
  }, []);
  /** Told apart only when the same note is missing in several runs. The earliest is the first. */
  const missingRuns = (missing: RunNote) =>
      missingNotes
        .filter((other) => sameNote(other, missing))
        .map(({ run }) => run)
        .sort((a, b) => a - b),
    describeMissing = (missing: RunNote) => {
      const runs = missingRuns(missing);
      return `${describe(missing)}${runs.length > 1 ? `, run ${runs.indexOf(missing.run) + 1} of ${runs.length}` : ''}`;
    };
  const describeRetry = (retry: Retry) =>
    `${describe(retry)}${retry.position ? ` (take ${retry.position} in review)` : ''}`;
  // Only as long as the tray shows it like this.
  const kept = keptRetry && reviewTakes?.find(({ id }) => id === keptRetry.takeId),
    keptText =
      keptRetry && (!reviewTakes || (kept && !kept.selected))
        ? `The new attempt for ${describe(keptRetry)} needs another retry. It waits in review and is not selected.`
        : '';
  /** The last kit gave nothing at all to hear. */
  const allSilent =
    !running &&
    silentAgain.length > 0 &&
    !missingNotes.length &&
    !recorded.some(({ run }) => run === silentNotes[0]?.run);
  // As text, so that it is only told when something in it is different.
  const openNotes = JSON.stringify({
    retries: retries.map((retry) => ({ takeId: retry.takeId, text: describe(retry) })),
    missing: missingNotes.map(describe),
    silent: silentAgain.map(describe),
    allSilent,
  } satisfies OpenNotes);
  useEffect(() => {
    onOpenNotesChange?.(JSON.parse(openNotes) as OpenNotes);
  }, [onOpenNotesChange, openNotes]);
  /** What every recording needs. Throws what is missing. */
  const connectedOutput = () => {
    if (inputMissing)
      throw new Error('Choose an audio input after the saved device could not be found.');
    if (desiredAudio)
      throw new Error('Press Connect first, so that the saved audio input can be found.');
    if (!midiEnabled) throw new Error('Press Connect first. Notes are sent over MIDI.');
    const output = WebMidi.getOutputById(outputId);
    if (!output || output.state !== 'connected')
      throw new Error('Choose a connected MIDI output before starting.');
    return output;
  };
  const beginSounds = async () => {
    if (samplerRef.current || stopOperationRef.current || soundsRunning || !severalSoundsWith)
      return;
    setError('');
    try {
      const output = connectedOutput(),
        { prepare, ...recorder } = severalSoundsWith,
        isConnected = () => WebMidi.getOutputById(outputId)?.state === 'connected';
      // Nobody reviews these sounds before they are saved.
      if (!checkReady) throw new Error(CHECK_FIRST);
      onStopAudition();
      setProgress('');
      const reasons = await severalSounds.start(
        {
          ...recorder,
          settings,
          audioDeviceId,
          outputId,
          midi: {
            isConnected,
            send: (message) => output.send(message),
            onDisconnect: (listener) => {
              const changed = () => {
                if (!isConnected()) listener();
              };
              WebMidi.addListener('portschanged', changed);
              return () => WebMidi.removeListener('portschanged', changed);
            },
          },
          inMemory: () => ({
            retained: spaceRef.current.retained,
            checkBytes: checkBytesRef.current,
          }),
        },
        prepare,
      );
      if (reasons && mountedRef.current) setError(reasons.join(' '));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  /** Takes the input and the output, which are given back together when both are done with. */
  const reserve = (): RouteLease => {
    const endUse = reserveInput(),
      output = midiRoutes.acquire(outputId, 'autosampling');
    if (!output) {
      endUse();
      throw new Error('This MIDI output is busy with track capture.');
    }
    return {
      ...output,
      release: () => {
        output.release();
        endUse();
      },
    };
  };
  const begin = async (
    onlyNote?: number,
    {
      retry,
      missing,
      again,
      checkSound = false,
    }: {
      retry?: Retry;
      missing?: RunNote;
      /** Notes of an earlier run of a drum kit, with the pads that they were for. */
      again?: RunNote[];
      checkSound?: boolean;
    } = {},
  ) => {
    if (samplerRef.current || stopOperationRef.current || soundsRunning) return;
    // What a field shows is what is used, so with a wrong number nothing at all is played.
    if (fieldProblem || kit?.problem || (kitProblem && !again && !retry && !checkSound)) {
      setError('');
      setStartRefused(true);
      return;
    }
    setStartRefused(false);
    // Something new can rely on a sound check that was made since. What goes on with a recording
    // from before the change cannot: the check may have been for the next sound.
    const earlier = retry ?? missing ?? again?.[0],
      needsSoundBack = earlier
        ? [earlier, ...(again ?? [])].some(isFromBefore)
        : !checkSound && !checkReady;
    if (soundChanged && !soundIsBack && needsSoundBack) {
      setError('');
      setSoundRefused(true);
      soundBackRef.current?.focus();
      return;
    }
    const undecided = (again ?? []).filter((note) => actionNow(note) === 'undecided');
    setAskedPads(undecided.map(({ pad }) => pad!.padIndex));
    if (undecided.length) {
      setError('');
      return;
    }
    pressedRef.current = document.activeElement;
    setError('');
    if (checkSound) {
      invalidateCheck();
      setProgress('');
    } else onStopAudition();
    let notes: number[];
    let sampler: AutoSampler | undefined,
      pendingCheck: CheckEvidence | undefined,
      lease: RouteLease | undefined,
      barrier: CleanupBarrier | undefined;
    const replacing = retry?.replacedBytes !== undefined,
      // Only what belongs to an earlier run continues it. The instrument may have changed since then.
      run = earlier?.run ?? ++lastRun,
      runId = ++runIdRef.current,
      evidenceGeneration = evidenceGenerationRef.current,
      runRouteKey = routeKey;
    if (!earlier) changesAtRun.set(run, soundChanges);
    /** What a drum kit records now, each note with its pad. */
    const kitNotes: RunNote[] | undefined = !kit
      ? undefined
      : checkSound
        ? checkRows
            .filter(({ note }) => note === onlyNote)
            .map(({ note, padIndex }) => ({
              note,
              run,
              pad: { padIndex, expected: { audioBuffer: null, file: null }, replace: false },
            }))
        : (again ??
          (retry
            ? [retry]
            : drumRunNotes(kit).notes?.map(({ note, pad }) => ({
                note,
                run,
                pad,
                inOrder: !matched,
              }))));
    // A kit has no last note or step, and one that matches the layout no first note either: it
    // plays exactly the notes above.
    const firstNote = (matched ? kitNotes?.[0]?.note : undefined) ?? settings.startNote,
      runSettings = kit
        ? { ...settings, startNote: firstNote, endNote: firstNote, step: 1 }
        : settings;
    const asPlanned = (note: number): RunNote =>
      kitNotes?.find((planned) => planned.note === note) ?? { note, run };
    const describePlanned = (note: number) => describe(asPlanned(note));
    runTakeCountRef.current = 0;
    let silentCount = 0,
      warnedCount = 0;
    let refusedAtStart = false,
      failedAgain = false,
      passing = '';
    /** Says what is going on right now. It goes when the run ends, unless a result took its place. */
    const setPassing = (message: string) => {
      passing = message;
      setProgress(message);
    };
    const refusal = (sampleRate: number | undefined, noteCount: number) =>
      autoSampleRefusal({
        purpose: checkSound ? 'check' : 'range',
        notes: noteCount,
        // What is left of a range that has begun is recorded note by note.
        range:
          onlyNote === undefined && !again && noteCount === notes.length
            ? matched
              ? 'chosen-pads'
              : kit
                ? 'pads'
                : settings
            : undefined,
        sampleRate,
        holdSeconds: settings.holdSeconds,
        tailSeconds: settings.tailSeconds,
        retained: spaceRef.current.retained,
        replacedBytes: retry?.replacedBytes,
        checkBytes: checkBytesRef.current,
        project: spaceRef.current.projectAudio,
        freeZones,
      });
    try {
      notes = kit || onlyNote === undefined ? validateAutoSampleSettings(runSettings) : [onlyNote];
      if (kitNotes) notes = kitNotes.map(({ note }) => note);
      // The real rate is only known once the input is open; `admit` below decides then.
      const refused = refusal(undefined, notes.length);
      if (refused && checkSound) throw new Error(refused);
      if (!checkSound) {
        // A retry keeps the key of its take, and a note that is missing gets a key in review when its
        // own is taken. A new range or note has to fit from the start.
        const conflict =
          retry || missing || kit ? undefined : notes.find((note) => existingRoots.includes(note));
        if (conflict !== undefined)
          throw new Error(
            `MIDI root ${conflict} is already occupied. Resolve the destination before capture.`,
          );
        if (!replacing && freeZones !== undefined && freeZones <= 0)
          throw new Error(
            'This instrument has no free zone, so new takes could not be added. Remove a zone first.',
          );
        if (refused) throw new Error(refused);
        if ((guided || (onlyNote === undefined && profile !== 'custom')) && !checkReady)
          throw new Error(
            forDrums
              ? 'Check sound first: play a test note and listen to the test recording before recording with the current settings.'
              : CHECK_FIRST,
          );
      }
      const output = connectedOutput();
      lease = reserve();
      pendingNotesRef.current = checkSound || retry ? [] : notes.map(asPlanned);
      const earlierUnfinished = unfinishedNotes,
        earlierSilent = silentNotes;
      if (onlyNote === undefined && !again) setUnfinishedNotes([]);
      if (kit && !checkSound && !retry) {
        // From here on they are either heard, silent once more, or unfinished.
        setSilentNotes((current) =>
          again ? current.filter((note) => !again.some((other) => sameRequest(other, note))) : [],
        );
      }
      if (!checkSound) {
        setFailedRetry(undefined);
        setKeptRetry(undefined);
      }
      barrier = createCleanupBarrier();
      leaseRef.current = lease;
      cleanupBarrierRef.current = barrier;
      setRunning(true);
      onRunningChange(true);
      setPassing(`Preparing ${describePlanned(notes[0])}...`);
      sampler = new AutoSampler({
        createCapture: (callbacks, request) =>
          joinAutoCaptureCleanup(
            createCapture(callbacks, {
              ...request,
              ...(checkSound || replacing ? { addsTake: false } : {}),
            }),
            barrier!,
          ),
        admit: ({ sampleRate, notes: remaining }) => {
          const reason = refusal(sampleRate, remaining);
          refusedAtStart = reason !== undefined && remaining === notes.length;
          return reason;
        },
        onWaiting: (note, waiting) => {
          if (runId === runIdRef.current)
            setPassing(
              waiting
                ? `Waiting for the input to become quiet before ${describePlanned(note)}...`
                : `Recording ${describePlanned(note)}...`,
            );
        },
        midi: {
          isConnected: () => WebMidi.getOutputById(outputId)?.state === 'connected',
          noteOn: (note, velocity, channel) => output.send([0x90 | (channel - 1), note, velocity]),
          noteOff: (note, channel) => output.send([0x80 | (channel - 1), note, 0]),
        },
        onTake: (result) => {
          if (runId !== runIdRef.current) return;
          if (checkSound) {
            const peak = notePeak(result.take),
              level = levelLabel(peak);
            if (
              result.selected &&
              Number.isFinite(peak) &&
              peak >= 0.02 &&
              peak < 0.99 &&
              routeKeyRef.current === runRouteKey &&
              evidenceGenerationRef.current === evidenceGeneration
            )
              pendingCheck = {
                routeKey: runRouteKey,
                audioBuffer: result.take.audioBuffer,
                rootNote: result.rootNote,
                padIndex: asPlanned(result.rootNote).pad?.padIndex,
                level,
                notices: result.warnings,
              };
            else if (evidenceGenerationRef.current === evidenceGeneration) {
              invalidateCheck();
              const concern = !result.selected
                ? result.warnings.join(' ')
                : peak < 0.02
                  ? 'The sound coming back is too quiet. Turn the instrument up or check the audio input, then play the test note again.'
                  : 'The sound coming back is too loud. Turn the instrument down, then play the test note again.';
              const advice = result.selected ? result.warnings : [];
              setError(`Sound check needs attention: ${level}. ${[concern, ...advice].join(' ')}`);
            }
            return;
          }
          const planned = asPlanned(result.rootNote),
            { pad, inOrder } = planned;
          runTakeCountRef.current += 1;
          failedAgain = !!retry && !result.selected;
          if (replacing && failedAgain) {
            setFailedRetry({
              ...planned,
              takeId: retry.takeId,
              messages: result.warnings,
            });
            return;
          }
          // Only now is the note recorded, and only for this run.
          const others = (note: RunNote) => !sameRequest(note, planned);
          pendingNotesRef.current = pendingNotesRef.current.filter(others);
          setUnfinishedNotes((current) => current.filter(others));
          if (!result.selected) warnedCount += 1;
          if (failedAgain) setKeptRetry({ ...planned, takeId: result.take.id });
          onTake(
            { ...result, run, ...(pad && { pad, inOrder }) },
            replacing ? retry.takeId : undefined,
          );
          setRecorded((current) => [...current, { ...planned, takeId: result.take.id }]);
          setWarnedTakes((current) => [
            ...current.filter(({ takeId }) => takeId !== retry?.takeId),
            ...(result.selected ? [] : [{ ...planned, run, takeId: result.take.id }]),
          ]);
        },
        ...(kit && {
          onSilent: (note: number, completed: number, total: number) => {
            if (runId !== runIdRef.current) return;
            const planned = asPlanned(note),
              told = describe(planned);
            if (checkSound) {
              setProgress(
                `${capital(told)} stayed silent. This is fine when your instrument has no sound on this note.${checkRows.length > 1 ? ' Try the next pad.' : ''}`,
              );
              return;
            }
            if (retry) {
              if (replacing)
                setFailedRetry({
                  ...planned,
                  takeId: retry.takeId,
                  messages: ['The new recording was silent.'],
                });
              else setProgress(`This time ${told} stayed silent, so nothing was added.`);
              return;
            }
            const others = (other: RunNote) => !sameRequest(other, planned);
            silentCount += 1;
            pendingNotesRef.current = pendingNotesRef.current.filter(others);
            setUnfinishedNotes((current) => current.filter(others));
            setSilentNotes((current) => [...current.filter(others), planned]);
            setProgress(
              completed === total
                ? drumRunResult(total, silentCount, warnedCount)
                : `Played ${completed} of ${total}: ${told} stayed silent.`,
            );
          },
        }),
        onProgress: (completed, total, note) => {
          if (runId !== runIdRef.current || checkSound) return;
          if (kit && !retry)
            setProgress(
              completed === total
                ? drumRunResult(total, silentCount, warnedCount)
                : `Played ${completed} of ${total}: ${describePlanned(note)} was recorded.`,
            );
          else if (!failedAgain)
            setProgress(`Recorded ${completed} of ${total}: ${describePlanned(note)}.`);
        },
        onError: (message) => {
          if (coveredRef.current && mountedRef.current && sampler?.noteMaySound)
            unseenStuckNoteRef.current = message;
          if (runId === runIdRef.current) {
            if (checkSound) invalidateCheck();
            else if (refusedAtStart) {
              // Nothing was played, so there is nothing new to finish.
              pendingNotesRef.current = [];
              setUnfinishedNotes(earlierUnfinished);
              setSilentNotes(earlierSilent);
            } else setUnfinishedNotes((current) => joined(current, pendingNotesRef.current));
            setError(message);
          } else if (!mountedRef.current) {
            if (sampler?.noteMaySound) onStuckNote?.(message);
          } else if (samplerRef.current === sampler)
            // Already stopping. All that is still reported is a note that may be left sounding.
            setError((current) => [current, message].filter(Boolean).join(' '));
        },
      });
      samplerRef.current = sampler;
      await sampler.run(runSettings, audioDeviceId, kitNotes ? notes : onlyNote);
      if (
        checkSound &&
        pendingCheck &&
        runId === runIdRef.current &&
        routeKeyRef.current === runRouteKey &&
        evidenceGenerationRef.current === evidenceGeneration
      ) {
        const bytes =
          pendingCheck.audioBuffer.length * pendingCheck.audioBuffer.numberOfChannels * 4;
        checkBytesRef.current = bytes;
        onCheckBytesChange(bytes);
        const told = `Sound check passed on ${describePlanned(pendingCheck.rootNote)}: ${pendingCheck.level}. ${pendingCheck.notices.map((notice) => `${notice} `).join('')}${forDrums ? 'Listen to the test recording to hear whether it is the right sound.' : 'Listen to the test recording and confirm what you heard.'}`;
        setCheckEvidence({ ...pendingCheck, told });
        setHeardConfirmed(false);
        setProgress(told);
      } else if (checkSound && evidenceGenerationRef.current === evidenceGeneration)
        invalidateCheck();
    } catch (reason) {
      if (runId === runIdRef.current) {
        if (checkSound) invalidateCheck();
        setError(reason instanceof Error ? reason.message : String(reason));
      }
    } finally {
      await barrier?.wait();
      lease?.release();
      if (leaseRef.current === lease) leaseRef.current = undefined;
      if (cleanupBarrierRef.current === barrier) cleanupBarrierRef.current = undefined;
      if (mountedRef.current && runId === runIdRef.current && samplerRef.current === sampler) {
        samplerRef.current = undefined;
        setProgress((current) => (current === passing ? '' : current));
        setRunning(false);
        onRunningChange(false);
        if (
          sampler &&
          guided &&
          !checkSound &&
          !refusedAtStart &&
          (runTakeCountRef.current > 0 || retainedCount > 0)
        )
          onCaptureReview?.();
      }
    }
  };
  const stop = useCallback(async () => {
    if (stopOperationRef.current) return stopOperationRef.current;
    const owned = samplerRef.current;
    if (!owned) return;
    const lease = leaseRef.current,
      barrier = cleanupBarrierRef.current;
    invalidateCheck();
    const stopId = ++runIdRef.current;
    const operation = (async () => {
      try {
        await owned.cancel();
      } finally {
        await barrier?.wait();
        lease?.release();
        if (leaseRef.current === lease) leaseRef.current = undefined;
        if (cleanupBarrierRef.current === barrier) cleanupBarrierRef.current = undefined;
      }
      if (mountedRef.current && runIdRef.current === stopId && samplerRef.current === owned) {
        samplerRef.current = undefined;
        setRunning(false);
        onRunningChange(false);
        const hasTakes = runTakeCountRef.current > 0 || retainedCount > 0;
        setUnfinishedNotes((current) => joined(current, pendingNotesRef.current));
        setProgress(
          hasTakes
            ? 'Automatic recording stopped. Finished takes remain in review.'
            : 'Automatic recording stopped before a take was completed.',
        );
        if (hasTakes) onCaptureReview?.();
      }
    })();
    stopOperationRef.current = operation;
    try {
      await operation;
    } finally {
      if (stopOperationRef.current === operation) stopOperationRef.current = undefined;
    }
  }, [invalidateCheck, onCaptureReview, onRunningChange, retainedCount]);
  useEffect(() => {
    const changed = () => {
      invalidateCheck();
      setProgress('');
      refreshOutputs();
      // A run of several sounds notices it itself, and tells it in its summary.
      if (outputId && !soundsRunning && WebMidi.getOutputById(outputId)?.state !== 'connected') {
        // The output is gone, so its note-off is refused as well. This message covers both.
        void stop();
        setError(
          'The selected MIDI output disconnected. Reconnect it, then retry. If the instrument is still sounding, stop the note on the instrument.',
        );
      }
    };
    if (WebMidi.enabled) WebMidi.addListener('portschanged', changed);
    return () => {
      if (WebMidi.enabled) WebMidi.removeListener('portschanged', changed);
    };
  }, [invalidateCheck, midiEnabled, outputId, refreshOutputs, soundsRunning, stop]);
  useEffect(() => {
    const visibility = () => {
      if (document.hidden && samplerRef.current) {
        setError(
          'Automatic recording stopped because the page was hidden. Finished takes remain in review.',
        );
        void stop();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, [stop]);
  const applyProfile = (next: Profile) => {
    const route = routesRef.current[next];
    setProfile(next);
    setOutputId(route.outputId);
    setSettings(route.settings);
    setKitSize(fittingSize(route, firstPad));
    setLayout(route.layout ?? STANDARD_LAYOUT);
    setTypedProblems({});
    setDesiredAudio(route.audioDeviceId);
    if (!route.audioDeviceId) onAudioDeviceChange('');
  };
  const notes = useMemo(() => {
    try {
      return noteSequence(settings);
    } catch {
      return [];
    }
  }, [settings]);
  const captureSeconds =
    notes.length * (settings.holdSeconds + settings.tailSeconds + settings.settleSeconds);
  const showConnect = !guided || guidedStep === 'connect',
    showCapture = !drums && (!guided || guidedStep === 'capture'),
    showReview = guided && guidedStep === 'review';
  const hasEvidence = checkEvidence?.routeKey === routeKey,
    lastNote = notes[notes.length - 1];
  const toldNotes = (some: RunNote[]) =>
    some.map((note) => ({ key: `${note.note}:${note.pad?.padIndex}`, text: describe(note) }));
  const tryNextPad = () => {
    const next = checkRows[(checkRows.indexOf(checkRow) + 1) % checkRows.length];
    setChecked(next);
    void begin(next.note, { checkSound: true });
  };
  // Opening the panel took its button away. Starting and ending a run turn buttons off and on, or
  // take away the one that stops a sound check between several sounds.
  useEffect(() => {
    if (forDrums && isInTopDialog(panelRef.current)) panelRef.current?.focus();
  }, [forDrums]);
  useEffect(() => {
    const panel = panelRef.current,
      focused = document.activeElement,
      pressed = pressedRef.current;
    if (!(forDrums || several) || !panel || !pressed || !isInTopDialog(panel)) return;
    if (focused && focused !== document.body && !focused.matches(':disabled')) return;
    const usable = (control: Element | null) =>
      control?.isConnected && panel.contains(control) && !control.matches(':disabled')
        ? (control as HTMLElement)
        : undefined;
    (ownRunning
      ? usable(panel.querySelector('[data-kit-stop], [data-own-stop]'))
      : (usable(pressed) ?? usable(panel.querySelector('[data-kit-start]')) ?? panel)
    )?.focus();
  }, [forDrums, ownRunning, several]);
  // To what comes next after the browser has answered.
  useEffect(() => {
    if (connecting || !connectedRef.current) return;
    connectedRef.current = false;
    const panel = panelRef.current;
    if (!panel || !isInTopDialog(panel)) return;
    [
      connectRef.current?.querySelector<HTMLElement>('[role="alert"] button'),
      panel.querySelector<HTMLElement>('[data-connected-first]'),
      panel.querySelector<HTMLElement>('[data-check-start]'),
    ]
      .find((control) => control && !control.matches(':disabled'))
      ?.focus();
  }, [connecting]);
  /** Going back to review only shows what is there, so it needs no valid sound check. */
  const returnToReview = () => {
    onStopAudition();
    onGuidedStepChange?.('review');
  };
  /** Whether something can be recorded here that needs the sound from before several sounds. */
  const asksForSound =
    soundChanged &&
    !soundsRunning &&
    (showCapture || showReview || forDrums) &&
    (missingNotes.some(isFromBefore) ||
      silentAgain.some(isFromBefore) ||
      (retries.some(isFromBefore) && (showReview || (!guided && !several))) ||
      (!guided && !several && (!checkReady || soundIsBack)));
  /** A wrong number that refuses the sound check, although its field is only in the Record step. */
  const wrongInRecord = RANGE_ONLY.find((label) => fieldProblems[label]);
  const continueWithRetries = retries.length > 0 || missingNotes.length > 0;
  const strictField = (label: string): FieldProblem => ({
    problem: fieldProblems[label]?.reason,
    typed: fieldProblems[label]?.typed,
    onProblem: (reason, typed) =>
      setTypedProblems(({ [label]: _, ...others }) =>
        reason ? { ...others, [label]: { reason, typed } } : others,
      ),
  });
  /** These notes are shown as they are used again, whatever was typed. */
  const forgetTyped = (labels: readonly string[]) =>
    setTypedProblems((current) =>
      Object.fromEntries(Object.entries(current).filter(([label]) => !labels.includes(label))),
    );
  const strict = (label: string) => (isStrict ? { strict: strictField(label) } : {});
  const holdField = (
    <NumberField
      label="Hold duration"
      {...strict('Hold duration')}
      hint="seconds each note is held"
      value={settings.holdSeconds}
      {...NUMBERS['Hold duration'].range}
      disabled={running}
      set={(value) => setNumber('holdSeconds', value)}
    />
  );
  const timingFields = (
    <>
      <NumberField
        label="Release tail"
        {...strict('Release tail')}
        hint={
          settings.stopWhenFaded
            ? 'longest time to record after release, in seconds'
            : 'seconds recorded after release'
        }
        value={settings.tailSeconds}
        {...NUMBERS['Release tail'].range}
        disabled={running}
        set={(value) => setNumber('tailSeconds', value)}
      />
      <NumberField
        label="Between-note settling"
        {...strict('Between-note settling')}
        hint="seconds between notes"
        value={settings.settleSeconds}
        {...NUMBERS['Between-note settling'].range}
        disabled={running}
        set={(value) => setNumber('settleSeconds', value)}
      />
      <NumberField
        label="Audio readiness timeout"
        {...strict('Audio readiness timeout')}
        hint="seconds to wait for the input"
        value={settings.readinessTimeoutSeconds}
        {...NUMBERS['Audio readiness timeout'].range}
        disabled={running}
        set={(value) => setNumber('readinessTimeoutSeconds', value)}
      />
    </>
  );
  const emphasis = (primary: boolean) =>
    primary ? { className: 'studio-button-primary' } : { style: button };
  /** Ends what this panel records itself. A run of several sounds has a button of its own. */
  const ownStop = (
    <button
      type="button"
      data-own-stop
      onKeyDown={ignoreHeldEnter}
      onClick={() => void stop()}
      disabled={!ownRunning}
      {...emphasis(ownRunning)}
    >
      Stop automatic recording
    </button>
  );
  return (
    <fieldset
      ref={panelRef}
      data-studio-automatic-panel
      data-initial-focus={props.initialFocus ? 'true' : undefined}
      tabIndex={-1}
      disabled={disabled && !running}
      className={guided ? 'studio-guided-panel' : undefined}
      style={{
        border: '1px solid var(--color-border-medium, #bbb)',
        borderRadius: 6,
        padding: 10,
        marginTop: 12,
      }}
    >
      <legend>{guided ? 'Guided automatic recording' : 'Record notes automatically'}</legend>
      {showConnect && (
        <section aria-labelledby={guided ? 'guided-connect-heading' : undefined}>
          {guided && <h3 id="guided-connect-heading">Connect and check</h3>}
          <p data-studio-pick-sound>
            <strong>Choose the sound first.</strong> {pickSoundHelp(source)}
          </p>
          <h4>1. Connect</h4>
          <p>{connectHelp(source)} Nothing is turned on until you use the buttons below.</p>
          <div className="studio-guided-fields">
            {guided && (
              <label>
                Audio input
                <select
                  aria-label="Guided audio input"
                  value={audioDeviceId}
                  disabled={running}
                  onChange={(event) => onExplicitAudioDeviceChange(event.target.value)}
                  style={{ ...button, width: '100%' }}
                >
                  <option value="">Default input</option>
                  {audioDevices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              MIDI output
              <select
                aria-label="MIDI output"
                data-connected-first={outputId ? undefined : ''}
                value={outputId}
                disabled={!midiEnabled || running}
                onChange={(event) => setOutputId(event.target.value)}
                style={{ ...button, width: '100%' }}
              >
                <option value="">{midiEnabled ? 'Choose output' : 'Connect first'}</option>
                {outputs.map((output) => (
                  <option key={output.id} value={output.id}>
                    {output.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div ref={connectRef} data-connection>
            {[sound, midi].some(({ state }) => state === 'idle' || state === 'asking') && (
              <button
                type="button"
                onClick={() =>
                  void connect([
                    ...(sound.state === 'ready' ? [] : (['sound'] as const)),
                    ...(midi.state === 'ready' || !midiApi ? [] : (['midi'] as const)),
                  ])
                }
                disabled={running || connecting || previewActive}
                {...emphasis(true)}
              >
                Connect
              </button>
            )}
            {(
              [
                ['sound', 'Sound', sound],
                ['midi', 'MIDI', midi],
              ] as const
            ).map(([part, name, connection]) =>
              connection.state === 'refused' ? (
                <div key={part} role="alert">
                  <p>
                    {name}: {connection.reason}
                  </p>
                  <button
                    type="button"
                    onClick={() => void connect([part])}
                    disabled={running || connecting || previewActive}
                    aria-label={`Try again: ${name}`}
                    style={button}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <p key={part}>
                  {name}:{' '}
                  {part === 'midi' && !midiApi && !midiEnabled
                    ? 'not possible in this browser'
                    : connectionText[connection.state]}
                </p>
              ),
            )}
          </div>
          {inputMissing && (
            <p role="alert">
              The saved audio input is unavailable. Choose an input before capture, or connect it
              again.
            </p>
          )}
          {!midiEnabled && !midiApi && (
            <p role="note" data-studio-midi-unsupported>
              This browser cannot send MIDI, so automatic recording cannot play your instrument
              here. To use it, open this app in a browser that supports Web MIDI, such as Chrome or
              Edge on a computer. To continue in this browser: {manualAlternatives(guided)}
            </p>
          )}
          <details>
            <summary style={summary}>Optional MIDI details</summary>
            <div className="studio-guided-fields">
              <label>
                Routing example (optional)
                <select
                  aria-label="Routing profile"
                  value={profile}
                  disabled={running}
                  onChange={(event) => applyProfile(event.target.value as Profile)}
                  style={{ ...button, width: '100%' }}
                >
                  <option value="custom">Custom hardware or software</option>
                  <option value="nina-digitakt">Hardware routing example</option>
                  <option value="ableton">Software routing example</option>
                </select>
              </label>
              <NumberField
                label="MIDI channel"
                {...strict('MIDI channel')}
                value={settings.channel}
                {...NUMBERS['MIDI channel'].range}
                disabled={running}
                set={(value) => setNumber('channel', value)}
              />
              <NumberField
                label="Velocity"
                {...strict('Velocity')}
                value={settings.velocity}
                {...NUMBERS['Velocity'].range}
                disabled={running}
                set={(value) => setNumber('velocity', value)}
              />
            </div>
            <p>
              {profileHelp(profile)} Each routing example remembers its own input, output and
              settings. Changing these details means the sound check must be repeated.
            </p>
          </details>
          {guided && (
            // A check can be refused because of these, and the Record step is only open after it.
            <details>
              <summary style={summary}>Hold and release times</summary>
              <div className="studio-guided-fields">
                {holdField}
                {timingFields}
              </div>
              <p>The test note uses the same times as the recording.</p>
            </details>
          )}
          <details>
            <summary style={summary}>Connection checklist</summary>
            <ol>
              {(forDrums
                ? [...setupSteps[profile].slice(0, -1), kitCheckStep]
                : setupSteps[profile]
              ).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p>
              The check measures the sound that comes back but cannot identify the instrument, and
              this app does not play the incoming sound while it records.{' '}
              {forDrums
                ? 'Listen to the test recording to hear what was recorded.'
                : 'Listen to the test recording and confirm it yourself.'}
            </p>
          </details>
          <h4>2. Check</h4>
          <p>
            <strong>Play a test note</strong> sends one note to your instrument and records what
            comes back{guided || drums ? '' : '; it uses the start note'}.{' '}
            <strong>Listen to test recording</strong> plays that recording on this computer and does
            not play your instrument again.
          </p>
          {guided && (
            <div className="studio-guided-fields">
              <NumberField
                label="Test note"
                inputLabel="Start note"
                {...strict('Start note')}
                hint={noteLabel?.(settings.startNote)}
                value={settings.startNote}
                {...NUMBERS['Start note'].range}
                disabled={running}
                set={(value) => setNumber('startNote', value)}
              />
            </div>
          )}
          {checkRow && (
            <label className="studio-kit-check">
              Pad for the test note
              <select
                aria-label="Pad for the test note"
                value={checkValue(checkRow)}
                disabled={running}
                onChange={(event) =>
                  setChecked(
                    checkRows.find((row) => checkValue(row) === Number(event.target.value)),
                  )
                }
                style={{ ...button, width: '100%' }}
              >
                {checkRows.map((row) => (
                  <option key={row.padIndex} value={checkValue(row)}>
                    {capital(namedPad(row.padIndex))}, {describeNote(row.note)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="studio-action-row">
            <button
              type="button"
              data-check-start
              onKeyDown={ignoreHeldEnter}
              onClick={() =>
                void begin(drums ? checkRow?.note : settings.startNote, { checkSound: true })
              }
              disabled={running || disabled || previewActive || (!!drums && !checkRow)}
              {...emphasis(guided && midiEnabled && !hasEvidence)}
            >
              Play a test note
            </button>
            {checkRows.length > 1 && (
              <button
                type="button"
                onKeyDown={ignoreHeldEnter}
                onClick={tryNextPad}
                disabled={running || disabled || previewActive}
                style={button}
              >
                Try the next pad
              </button>
            )}
            {guidedStep === 'connect' && (
              <button
                type="button"
                onClick={() => void stop()}
                disabled={!ownRunning}
                style={button}
              >
                Stop sound check
              </button>
            )}
            {checkEvidence && hasEvidence && (
              <>
                <button
                  type="button"
                  onClick={() => onAuditionCheck?.(checkEvidence.audioBuffer)}
                  disabled={running || previewActive}
                  {...emphasis(guided && !heardConfirmed)}
                >
                  Listen to test recording
                </button>
                <button
                  type="button"
                  onClick={onStopAudition}
                  disabled={!previewActive}
                  style={button}
                >
                  Stop listening
                </button>
              </>
            )}
          </div>
          {hasEvidence && guided && (
            <label className="studio-guided-confirm">
              <input
                type="checkbox"
                checked={heardConfirmed}
                disabled={running}
                onChange={(event) => setHeardConfirmed(event.target.checked)}
              />{' '}
              I heard the intended instrument in the test recording.
            </label>
          )}
          {(guided || several || profile !== 'custom') && !soundsRunning && (
            <p role="status">
              {checkReady
                ? 'Sound check confirmed for the current settings.'
                : guided
                  ? 'Before recording: play a test note, listen to the test recording, and confirm you heard the intended instrument. Changing the connection or these settings asks for a new check.'
                  : several
                    ? 'A sound check is required before several sounds are recorded.'
                    : 'A sound check is required before recording a range with a saved routing example.'}
            </p>
          )}
          {guided && (
            <div className="studio-guided-actions">
              {wrongInRecord && (
                <button
                  type="button"
                  onClick={() => onGuidedStepChange?.('capture')}
                  disabled={running || previewActive}
                  {...emphasis(true)}
                >
                  Correct {wrongInRecord} in Record
                </button>
              )}
              {continueWithRetries ? (
                <button
                  type="button"
                  onClick={returnToReview}
                  disabled={running || (!checkReady && !retainedCount)}
                  {...emphasis(checkReady)}
                >
                  Return to review retries
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onGuidedStepChange?.('capture')}
                    disabled={!checkReady || running || previewActive}
                    {...emphasis(checkReady)}
                  >
                    Continue to record
                  </button>
                  {retainedCount > 0 && (
                    <button
                      type="button"
                      onClick={returnToReview}
                      disabled={running}
                      style={button}
                    >
                      Return to review
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      )}
      {asksForSound && (
        <SoundBackConfirm
          inputRef={soundBackRef}
          confirmed={soundIsBack}
          refused={soundRefused}
          disabled={running}
          onConfirm={(confirmed) => {
            setSoundBackAt(confirmed ? soundChanges : undefined);
            severalSounds.answerFor(confirmed ? soundChanges : soundsBefore);
            setSoundRefused(false);
          }}
        />
      )}
      {showCapture && (
        <section aria-labelledby={guided ? 'guided-capture-heading' : undefined}>
          {guided ? <h3 id="guided-capture-heading">Record</h3> : <h4>3. Record</h4>}
          {offersSeveral && <SoundCountChoice disabled={running} />}
          <p>
            Choose the lowest and highest note and how far apart the recorded notes are. Each note
            is played on your instrument and recorded in turn.
          </p>
          <div className="studio-guided-fields">
            <NumberField
              label="Start note"
              {...strict('Start note')}
              hint={noteLabel?.(settings.startNote)}
              value={settings.startNote}
              {...NUMBERS['Start note'].range}
              disabled={running}
              set={(value) => setNumber('startNote', value)}
            />
            <NumberField
              label="End note"
              {...strict('End note')}
              hint={noteLabel?.(settings.endNote)}
              value={settings.endNote}
              {...NUMBERS['End note'].range}
              disabled={running}
              set={(value) => setNumber('endNote', value)}
            />
            <NumberField
              label="Note step"
              {...strict('Note step')}
              hint="semitones between notes"
              value={settings.step}
              {...NUMBERS['Note step'].range}
              disabled={running}
              set={(value) => setNumber('step', value)}
            />
            {holdField}
          </div>
          {!several && (
            <p data-studio-range-summary>
              {lastNote === undefined ? (
                'This note range is not valid yet. The start note must not be higher than the end note.'
              ) : (
                <>
                  Records {notes.length} note{notes.length === 1 ? '' : 's'} from{' '}
                  {describeNote(notes[0])} to {describeNote(lastNote)}, every {settings.step}{' '}
                  semitone
                  {settings.step === 1 ? '' : 's'}.{' '}
                  {settings.stopWhenFaded
                    ? `Each take ends when the sound has faded, or after ${settings.tailSeconds} seconds of release tail. At most about ${captureSeconds.toFixed(0)} seconds, plus the wait for quiet before each note.`
                    : `About ${captureSeconds.toFixed(1)} seconds, plus a short wait for the audio input before each note.`}
                </>
              )}
              {notes.length > AUTO_SAMPLE_LIMITS.notes &&
                ` Automatic recording is limited to ${AUTO_SAMPLE_LIMITS.notes} notes; narrow the range or use a larger note step.`}
            </p>
          )}
          <details>
            <summary style={summary}>Optional timing details</summary>
            <label className="studio-guided-confirm" style={{ minHeight: 44 }}>
              <input
                type="checkbox"
                checked={settings.stopWhenFaded === true}
                disabled={running}
                onChange={(event) => {
                  const stopWhenFaded = event.target.checked;
                  setSettings((current) => ({ ...current, stopWhenFaded }));
                }}
              />
              Stop when the sound fades
            </label>
            <p>
              {settings.stopWhenFaded
                ? 'Each note waits until the input is quiet, and its take ends once the sound has faded. Release tail is the longest it waits for that.'
                : 'Every take lasts exactly the hold duration and the release tail, whether or not the sound has ended.'}
            </p>
            <div className="studio-guided-fields">{timingFields}</div>
            <p>
              Each note starts only after audio is actually arriving from the input. Timing follows
              the browser and audio interface; it is not sample-accurate. Changing hold or anything
              here means the sound check must be repeated; changing the end note or note step does
              not.
            </p>
          </details>
          {guided && !checkReady && !soundsRunning && (
            <p role="alert">
              {soundChanged
                ? 'A new sound check is needed, because several sounds were recorded or the settings have changed.'
                : 'The sound check is no longer valid for these settings.'}{' '}
              Return to Connect and check again.
            </p>
          )}
          <div className="studio-action-row">
            {guided && (
              <button
                type="button"
                onClick={() => onGuidedStepChange?.('connect')}
                disabled={running}
              >
                Back to Connect and check
              </button>
            )}
            {guided && retainedCount > 0 && (
              <button type="button" onClick={returnToReview} disabled={running} style={button}>
                Return to review
              </button>
            )}
            {!several && (
              <>
                <button
                  type="button"
                  onClick={() => void begin()}
                  disabled={running || disabled || previewActive || (guided && !checkReady)}
                  {...emphasis(midiEnabled && !running)}
                >
                  Start automatic recording
                </button>
                {ownStop}
                <button
                  type="button"
                  onClick={() => void begin(settings.startNote)}
                  disabled={running || disabled || previewActive || (guided && !checkReady)}
                  style={button}
                >
                  Record first note only
                </button>
              </>
            )}
            {several && ownRunning && ownStop}
            {!guided &&
              !several &&
              retries.map((retry) => (
                <button
                  key={retry.takeId}
                  type="button"
                  onKeyDown={ignoreHeldEnter}
                  onClick={() => void begin(retry.note, { retry })}
                  disabled={running || disabled || previewActive}
                  style={button}
                >
                  Retry {describeRetry(retry)}
                </button>
              ))}
          </div>
          {!several && (
            <p>
              Stop ends the note being played and keeps the takes that already finished. The note in
              progress is not kept.
            </p>
          )}
          {!guided && !several && retries.length > 0 && (
            <p>
              A take that came back silent or clipped can be retried on its own. The first take
              stays in review until a retry comes back clean.
            </p>
          )}
          {several && (
            <SeveralSoundsCapture
              settings={settings}
              notes={notes}
              describeNote={describeNote}
              space={{
                retained: spaceRef.current.retained,
                checkBytes: checkBytesRef.current,
              }}
              settingsProblem={fieldProblem}
              blocked={running || disabled || previewActive || (guided && !checkReady)}
              refused={startRefused}
              onRefused={setStartRefused}
              onStart={() => void beginSounds()}
            />
          )}
        </section>
      )}
      {drums && kit && (
        <DrumKitCapture
          layout={layout}
          onInOrder={(inOrder) => setLayout((current) => ({ ...current, inOrder }))}
          onPadNote={(padIndex, note) =>
            setLayout((current) => changePadNote(current, padIndex, note))
          }
          onLeaveOut={(padIndex, out) => {
            setLayout((current) => leavePadOut(current, padIndex, out));
            forgetTyped([padNoteField(padIndex)]);
          }}
          onStandardNotes={() => {
            setLayout(standardNotes);
            forgetTyped(PAD_NOTE_FIELDS);
          }}
          soundOn={(padIndex) => padSound(drums.pads, padIndex)?.name}
          noteName={noteLabel}
          firstNote={settings.startNote}
          firstPad={firstPad}
          count={kitSize.pads}
          onFirstNote={(note) => setNumber('startNote', note)}
          onFirstPad={setFirstPad}
          onCount={(pads) => setKitSize({ pads, saved: pads })}
          field={strictField}
          rows={kit.rows}
          unseen={kit.rows.flatMap(({ padIndex }) => usedUnseenText(drums.pads, padIndex) ?? [])}
          problem={kitProblem}
          refused={startRefused}
          onDecide={(choice) =>
            drums.onDecide(
              kit.rows.map(({ padIndex }) => padIndex),
              choice,
            )
          }
          describeNote={describeNote}
          timing={
            settings.stopWhenFaded
              ? `Each take ends when the sound has faded, or after ${settings.tailSeconds} seconds of release tail.`
              : `Each take lasts ${Number((settings.holdSeconds + settings.tailSeconds).toFixed(2))} seconds.`
          }
          holdField={holdField}
          timingFields={timingFields}
          stopWhenFaded={settings.stopWhenFaded === true}
          onStopWhenFaded={(stopWhenFaded) =>
            setSettings((current) => ({ ...current, stopWhenFaded }))
          }
          running={running}
          blocked={disabled || previewActive}
          onStart={() => void begin()}
          onStop={() => void stop()}
          retries={retries.filter(isWanted).map((retry) => ({
            key: retry.takeId,
            text: describeRetry(retry),
            onRetry: () => void begin(retry.note, { retry }),
          }))}
          silent={toldNotes(silentAgain)}
          allSilent={allSilent}
          onSilentAgain={() => void begin(undefined, { again: silentAgain })}
          missing={toldNotes(missingNotes)}
          onMissing={() => void begin(undefined, { again: missingNotes })}
        />
      )}
      {showReview && (
        <section aria-labelledby="guided-retry-heading">
          <h3 id="guided-retry-heading">Review and retry</h3>
          {retries.length ? (
            <>
              <p>
                Takes that came back silent or clipped stay in review until a retry comes back
                clean. Retries use the current settings and need a current confirmed sound check.
              </p>
              <div className="studio-action-row">
                {retries.map((retry) => (
                  <button
                    key={retry.takeId}
                    type="button"
                    onKeyDown={ignoreHeldEnter}
                    onClick={() => void begin(retry.note, { retry })}
                    disabled={running || disabled || previewActive || !checkReady}
                    style={button}
                  >
                    Retry {describeRetry(retry)} with current settings
                  </button>
                ))}
              </div>
              {!checkReady && (
                <button
                  type="button"
                  onClick={() => onGuidedStepChange?.('connect')}
                  disabled={running}
                  style={button}
                >
                  Renew sound check before retry
                </button>
              )}
            </>
          ) : (
            <p>No warned MIDI notes are waiting for retry.</p>
          )}
          <div className="studio-guided-actions">
            <button
              type="button"
              onClick={() => onGuidedStepChange?.('capture')}
              disabled={running}
            >
              Record more notes
            </button>
            <button type="button" onClick={() => void stop()} disabled={!ownRunning}>
              Stop automatic recording
            </button>
          </div>
        </section>
      )}
      {(showCapture || showReview) && missingNotes.length > 0 && (
        <section aria-label="Unfinished notes">
          <h4>Finish the missing notes</h4>
          <p>
            Completed takes are still in review. Fix the connection or recording issue, then record
            each missing note with the current settings.
            {missingNotes.some((missing) => missingRuns(missing).length > 1) &&
              ' A note that is missing in several recording runs is listed for each. Run 1 is the earliest.'}
          </p>
          {guided && !checkReady && (
            <button
              type="button"
              onClick={() => onGuidedStepChange?.('connect')}
              disabled={running}
            >
              Check connection before continuing
            </button>
          )}
          <div className="studio-action-row">
            {missingNotes.map((missing) => (
              <button
                key={`${missing.run}:${missing.note}`}
                type="button"
                onKeyDown={ignoreHeldEnter}
                onClick={() => void begin(missing.note, { missing })}
                disabled={running || disabled || previewActive || (guided && !checkReady)}
                style={button}
              >
                Record missing {describeMissing(missing)}
              </button>
            ))}
          </div>
        </section>
      )}
      {(progress || keptText) && <p role="status">{progress || keptText}</p>}
      {failedRetry && (!reviewTakes || reviewTakes.some(({ id }) => id === failedRetry.takeId)) && (
        <p role="alert">
          The new attempt for {describe(failedRetry)} was not used, and the first take stays in
          review. {failedRetry.messages.join(' ')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {/* The list of sounds and the kit say it themselves, where they are shown. */}
      {startRefused && fieldProblem && !forDrums && !showCapture && (
        <p role="alert">{fieldProblem}</p>
      )}
      {openPads.length > 0 && (
        <p role="alert">
          {undecidedText(openPads)}
          {openPads.some((open) => !kit?.rows.some(({ padIndex }) => padIndex === open)) &&
            (matched
              ? ' Tick the box of each of these pads, so that the question is about it.'
              : ' Set First pad and Number of pads so that the question is about it.')}
        </p>
      )}
    </fieldset>
  );
}

function NumberField({
  label,
  inputLabel = label,
  hint,
  value,
  min,
  max,
  step,
  disabled,
  set,
  strict,
}: {
  label: string;
  inputLabel?: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  set: (value: number) => void;
  /** Refuses a number that cannot be used, instead of correcting it. */
  strict?: FieldProblem;
}) {
  const style = { ...button, width: '100%' };
  if (strict)
    return (
      <StrictNumberField
        {...{ label, inputLabel, hint, value, min, max, step, disabled, set, style }}
        {...strict}
      />
    );
  return (
    <label>
      {label}
      <DraftNumberInput
        aria-label={inputLabel}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={set}
        style={style}
      />
      {hint && <small style={{ display: 'block' }}>{hint}</small>}
    </label>
  );
}
