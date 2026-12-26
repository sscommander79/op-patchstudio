import { DraftNumberInput } from './DraftNumberInput';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { WebMidi } from 'webmidi';
import {
  AUTO_SAMPLE_LIMITS,
  AutoSampler,
  notePeak,
  noteSequence,
  timesProblem,
  validateAutoSampleSettings,
  type AutoCapture,
  type AutoCaptureCallbacks,
  type AutoCaptureRequest,
  type AutoSampleResult,
  type AutoSampleSettings,
} from '../../audio/recording/autoSampler';
import { autoSampleRefusal, type ProjectAudioUse } from '../../audio/recording/autoSampleCapacity';
import { LISTENING } from '../../audio/recording/listening';
import { isOwnId } from '../../audio/recording/openedInput';
import { presentRoute, type WantedRoute } from '../../audio/recording/recordingRoute';
import type { EndUse } from '../../audio/recording/recordingLease';
import { midiRoutes, type RouteLease } from '../../midi/routeLease';
import type { DrumSample } from '../../context/AppContext';
import {
  capital,
  changePadNote,
  DRUM_LAYOUT,
  leavePadOut,
  namedPad,
  padName,
  padNoteField,
  readPadLayout,
  STANDARD_LAYOUT,
  standardNotes,
  type PadLayout,
} from '../../utils/drumLayout';
import {
  DRUM_PADS,
  drumRunNotes,
  drumRunResult,
  isPlayed,
  padAction,
  padBlockedText,
  padSubject,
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
import { durationText } from '../../utils/durationText';
import { noControlHasFocus } from '../../utils/noControlHasFocus';
import { numberProblem, type NumberRange } from '../../utils/numberProblem';
import { openAdvanced } from '../../utils/openAdvanced';
import { AdvancedSection } from './AdvancedSection';
import { KitSettings, LeftNotes, TakenPads } from './DrumKitCapture';
import { SeveralSoundsRun, SoundCountChoice, SoundList } from './SeveralSoundsCapture';
import { SoundBackConfirm } from './SoundBackConfirm';
import { StrictNumberField, type FieldHint, type FieldProblem } from './StrictNumberField';

export interface AudioDevice {
  deviceId: string;
  label: string;
  /** Inputs with the same one belong to one device. */
  groupId?: string;
  /** The browser tells its name, as it does once it may record. */
  named?: boolean;
}
/** Records the note of a recording once more, to take its place. */
export type RecordAgain = {
  onAgain: () => void;
  disabled: boolean;
  /** Why its pad cannot get a recording now. */
  whyNot?: string;
};
/** What is still to be recorded, told as the user knows it. */
export interface OpenNotes {
  /** Recordings that need another try, also when they were removed from review. */
  retries: readonly { takeId: string; text: string }[];
  missing: readonly string[];
  /** Pads that stayed silent in a kit that was heard otherwise, which is normal. */
  silent: readonly string[];
  /** The notes of a kit of which nothing at all was heard, which is hardly what the user wanted. */
  unheard: readonly string[];
}
/** A note of a run. */
interface RunNote {
  note: number;
  run: number;
  /** The drum pad it is for. A multisample has none. */
  pad?: PadDestination;
}
/** What a run began with. */
interface RunStart {
  /** What `soundChanges` was. */
  changes: number;
  /** Which sound it recorded: the number after which that was first there. */
  sound: number;
  channel: number;
  /** The output by its id and its name, and the ids of all that were connected then. */
  output: string;
  name?: string;
  connected: readonly string[];
}
const routeName = ({ name, channel }: RunStart) => `${name}, MIDI channel ${channel}`;
/** Two runs of a drum kit can play one note for different pads, or different notes for one pad. */
const sameNote = (a: RunNote, b: RunNote) =>
  a.note === b.note && a.pad?.padIndex === b.pad?.padIndex;
/** The same note for the same pad in the same run, which is recorded only once. */
const sameRequest = (a: RunNote, b: RunNote) => a.run === b.run && sameNote(a, b);
/** Two notes of which only one is wanted: for one pad of a kit, or for one key of an instrument. */
const samePlace = (a: RunNote, b: RunNote) =>
  a.pad || b.pad ? a.pad?.padIndex === b.pad?.padIndex : a.note === b.note;
/** The notes of a kit by pad, whatever interrupted them. Notes without a pad stay as they are. */
const byPad = (notes: RunNote[]) =>
  [...notes].sort((a, b) => (a.pad && b.pad ? a.pad.padIndex - b.pad.padIndex : 0));
/** Runs keep their number as long as the page is open, also when this panel is opened again. */
let lastRun = 0;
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
}
interface Retry extends RunNote {
  /** The take that asked for it. */
  takeId: string;
  /** Tray space of that take while it is in review. Without it, the retry adds a take. */
  replacedBytes?: number;
}
interface Props {
  /** The notes are played by hand, so only what was recorded is shown. */
  hidden?: boolean;
  /** What was recorded, which stands between the steps and the settings. */
  children?: (again: (takeId: string) => RecordAgain | undefined) => ReactNode;
  audioDeviceId: string;
  audioDevices?: AudioDevice[];
  /** How often an input was chosen by hand, which counts more than a saved one. */
  audioSelectionVersion?: number;
  /** Inputs were connected or unplugged, and it is not known yet which there are. */
  inputsChanging?: boolean;
  /** How often the browser did not tell that. */
  inputsUntold?: number;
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
    /** The pads that all ticked recordings go to, also those that were made by hand. */
    ticked: readonly number[];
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
    result: AutoSampleResult & { run: number; pad?: PadDestination },
    replaces?: string,
  ) => void;
  onRunningChange: (running: boolean) => void;
  /** Plays the test recording. Tells whether it could be heard, once that is over. */
  onAuditionCheck?: (buffer: AudioBuffer) => Promise<boolean>;
  onStopAudition?: () => void;
  onCheckBytesChange?: (bytes: number) => void;
  previewActive?: boolean;
  noteLabel?: (note: number) => string;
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
  /** No two checks have the same. It is what is remembered of one that was heard, not its audio. */
  generation: number;
  routeKey: string;
  audioBuffer: AudioBuffer;
  rootNote: number;
  /** The drum pad that was checked. */
  padIndex?: number;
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
const DEFAULT_PADS = DRUM_PADS;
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
const HEAR_FIRST = 'Listen to the test note first.';

/** The numbers of a recording, by the label of their field. */
const NUMBERS = {
  'MIDI channel': { setting: 'channel', range: { min: 1, max: 16, step: 1 } },
  Velocity: { setting: 'velocity', range: { min: 1, max: 127, step: 1 } },
  'Lowest note': { setting: 'startNote', range: { min: 0, max: 127, step: 1 } },
  'Highest note': { setting: 'endNote', range: { min: 0, max: 127, step: 1 } },
  'Note step': { setting: 'step', range: { min: 1, max: 127, step: 1 } },
  'Hold duration': { setting: 'holdSeconds', range: { min: 0, max: 17.9, step: 0.05 } },
  'Release tail': { setting: 'tailSeconds', range: { min: 0, max: 17.9, step: 0.05 } },
  'Between-note settling': { setting: 'settleSeconds', range: { min: 0, max: 5, step: 0.05 } },
  'Audio readiness timeout': {
    setting: 'readinessTimeoutSeconds',
    range: { min: 0.1, max: 10, step: 0.1 },
  },
} as const satisfies Record<string, { setting: keyof AutoSampleSettings; range: NumberRange }>;
/** A kit has none of these. */
const RANGE_ONLY = ['Highest note', 'Note step'];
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
/** What the three saved setups are called. Each keeps its own input, output and settings. */
const setupNames: Record<Profile, string> = {
  custom: 'Setup 1',
  'nina-digitakt': 'Setup 2 (synth)',
  ableton: 'Setup 3 (music software)',
};
/** The same note can be missing in several runs. */
const joined = (missing: RunNote[], more: RunNote[]) => [
  ...missing,
  ...more.filter((note) => !missing.some((other) => sameRequest(other, note))),
];
const connectedOutputs = () =>
  WebMidi.enabled
    ? WebMidi.outputs
        .filter((output) => output.state === 'connected')
        .map((output) => ({ id: output.id, name: output.name || 'Unnamed MIDI output' }))
    : [];
// Reading the property never asks for permission; only Connect does.
function midiApiAvailable() {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}
const MANUAL =
  'choose “Play the notes yourself”, or close this window and add audio files instead.';

const messageOf = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));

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
    inputsChanging = false,
    inputsUntold = 0,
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
    onAuditionCheck,
    onStopAudition = noop,
    onCheckBytesChange = noop,
    previewActive = false,
    noteLabel,
    onOpenNotesChange,
    covered = false,
    onStuckNote,
    hidden = false,
    children,
  } = props;
  const forDrums = !!drums;
  const parentAccountsForCheck = props.onCheckBytesChange !== undefined;
  const [saved] = useState(() => loadPreferences(!!drums)),
    initial = saved.routes[saved.profile],
    [profile, setProfile] = useState<Profile>(saved.profile),
    /** What the user wants. What of it is connected follows from it. */
    [wanted, setWanted] = useState<WantedRoute>({
      // This panel can be opened later in a visit, when an input may have been chosen already. One
      // from an earlier visit says nothing about this setup.
      input: audioSelectionVersion ? audioDeviceId : initial.audioDeviceId,
      output: initial.outputId,
    }),
    [chosenByHand, setChosenByHand] = useState(audioSelectionVersion),
    [settings, setSettings] = useState(initial.settings);
  const [outputs, setOutputs] = useState(connectedOutputs),
    [midiEnabled, setMidiEnabled] = useState(WebMidi.enabled),
    [soundAsked, setSoundAsked] = useState<Connection>({ state: 'idle' }),
    [midiAsked, setMidiAsked] = useState<Connection>({ state: 'idle' }),
    [ownRunning, setRunning] = useState(false),
    /** What was begun last: a test note, or a recording. It says where the news about it belongs. */
    [latest, setLatest] = useState<'check' | 'run'>('check'),
    /** The test note of a kit gave nothing to hear. */
    [checkSilent, setCheckSilent] = useState(false),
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
    [askedPads, setAskedPads] = useState<PadDestination[]>([]),
    /**
     * Numbers that were typed for a kit or for several sounds and cannot be used, by the label of
     * their field. The settings lack them.
     */
    [typedProblems, setTypedProblems] = useState<FieldProblems>({}),
    [checked, setChecked] = useState<{ note: number; padIndex: number } | undefined>(),
    [checkEvidence, setCheckEvidence] = useState<CheckEvidence | undefined>(),
    /** The check that was listened to, and the one that can be heard now, by their generation. */
    [heard, setHeard] = useState<number | undefined>(),
    [listeningTo, setListeningTo] = useState<number | undefined>();
  const { chosen, running: soundsRunning, soundChanges, answeredChanges } = useSeveralSounds(),
    offersSeveral = !!severalSoundsWith,
    several = offersSeveral && chosen,
    running = ownRunning || !!soundsRunning;
  // Whatever was recorded or checked before a change belongs to a sound that may not be there now.
  // It stays open when the recorder is closed, so this begins with what was answered in an earlier
  // visit, and not with what is there.
  const [soundsBefore] = useState(answeredChanges),
    [begun] = useState(() => new Map<number, RunStart>()),
    /** The instrument that is chosen now, also while it is not connected. */
    on = `${settings.channel} ${wanted.output}`,
    /**
     * After which change a sound was said to be back on which instrument, and which one, if only one
     * could be meant.
     */
    [soundBack, setSoundBack] = useState<{ at: number; on: string; sound?: number } | undefined>(),
    [soundRefused, setSoundRefused] = useState(false),
    soundChanged = soundChanges !== soundsBefore,
    soundIsBack = soundBack?.at === soundChanges && soundBack.on === on,
    /**
     * The output of a run, if it is connected. Once its id is gone, one that came with the same name
     * is that output. One that was there beside it is not.
     */
    outputNow = ({ output, name, connected }: RunStart) => {
      const same = outputs.some(({ id }) => id === output)
        ? [output]
        : outputs
            .filter((other) => other.name === name && !connected.includes(other.id))
            .map(({ id }) => id);
      return same.includes(wanted.output) ? wanted.output : same.at(0);
    },
    instrumentOf = ({ run }: RunNote) => {
      const from = begun.get(run)!;
      return `${from.channel} ${outputNow(from) ?? from.output}`;
    },
    /** Whether the instrument of a note is the chosen one. On any other the note is another sound. */
    isHere = (note: RunNote) => instrumentOf(note) === on,
    /** Whether a note was recorded, or was to be, before the last change of the sound. */
    isFromBefore = ({ run }: RunNote) => begun.get(run)?.changes !== soundChanges,
    isSameSound = (a: RunNote, b: RunNote) =>
      begun.get(a.run)?.sound === begun.get(b.run)?.sound && instrumentOf(a) === instrumentOf(b),
    /** What to do first for notes of another instrument. */
    wayBack = (isConnected: boolean) =>
      isConnected
        ? 'Choose that output and channel'
        : 'Connect that output again, then choose it and its channel';
  if (chosenByHand !== audioSelectionVersion) {
    setChosenByHand(audioSelectionVersion);
    setWanted((current) => ({ ...current, input: audioDeviceId }));
  }
  const route = presentRoute(wanted, {
      inputs: audioDevices,
      outputs: midiEnabled ? outputs : undefined,
    }),
    outputId = route.output,
    inputMissing = route.inputState === 'missing',
    /** The browser was not asked yet, or names no inputs. */
    inputUnknown = route.inputState === 'unknown',
    outputMissing = route.outputState === 'missing';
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
    runTotalRef = useRef(0),
    latestRef = useRef(latest),
    checkBytesRef = useRef(0),
    panelRef = useRef<HTMLFieldSetElement>(null),
    soundBackRef = useRef<HTMLInputElement>(null),
    /** The button that began what is running, for the time after it. */
    pressedRef = useRef<Element | null>(null),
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
    onStopAudition();
  }, [onCheckBytesChange, onStopAudition]);
  useEffect(() => {
    // An input that is open is not changed behind its back.
    if (!disabled && audioDeviceId !== route.input) onAudioDeviceChange(route.input);
  }, [audioDeviceId, disabled, onAudioDeviceChange, route.input]);
  useEffect(() => {
    // What is wanted is kept, whether it is connected or not. Nothing else writes a setup.
    routesRef.current = {
      ...routesRef.current,
      [profile]: {
        audioDeviceId: wanted.input,
        outputId: wanted.output,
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
  }, [forDrums, kitSize.saved, layout, profile, settings, wanted]);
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
  const /** Nothing can be done about that here, so it is not asked for. */
    noMidi = !midiEnabled && !midiApiAvailable(),
    /** It can be asked for again until the saved input was found, or is known to be missing. */
    soundUnfound = inputUnknown && soundAsked.state === 'ready',
    sound: Connection = soundUnfound
      ? { state: 'idle' }
      : soundAsked.state === 'idle' && (soundKnown || !onConnectSound)
        ? { state: 'ready' }
        : soundAsked,
    midi: Connection = midiEnabled ? { state: 'ready' } : midiAsked,
    connecting = sound.state === 'asking' || midi.state === 'asking',
    connectRef = useRef<HTMLDivElement>(null),
    connectedRef = useRef(false);
  /** Asks for one after the other, and for the second also when the first was refused. */
  const connect = async (parts: readonly ('sound' | 'midi')[]) => {
    setError('');
    // Before it is asked, because the last answer can be on the screen before this goes on.
    connectedRef.current = true;
    if (parts.includes('sound') && onConnectSound) {
      setSoundAsked({ state: 'asking' });
      const reason = await onConnectSound().catch(messageOf);
      if (!mountedRef.current) return;
      setSoundAsked(reason ? { state: 'refused', reason } : { state: 'ready' });
    }
    if (parts.includes('midi')) await enableMidi();
  };
  const enableMidi = async () => {
    setMidiAsked({ state: 'asking' });
    try {
      if (!WebMidi.enabled) await WebMidi.enable();
      if (!mountedRef.current) return;
      setMidiEnabled(true);
      setOutputs(connectedOutputs());
    } catch (reason) {
      if (mountedRef.current)
        setMidiAsked({
          state: 'refused',
          reason: `${reason instanceof Error ? reason.message : 'MIDI permission was denied.'} Allow MIDI access for this site in the browser, then try again. To go on without MIDI, ${MANUAL}`,
        });
    }
  };
  const notes = useMemo(() => {
    try {
      return noteSequence(settings);
    } catch {
      return [];
    }
  }, [settings]);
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
    ticked = drums?.ticked ?? [],
    layoutPlan =
      drums && matched && planLayoutRun({ layout, decisions: drums.decisions, ticked }, drums.pads),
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
                ticked,
              },
              drums.pads,
            )),
    // Numbers that are wrong by themselves say nothing about the times together.
    tooLong = Object.keys(fieldProblems).length ? undefined : timesProblem(settings),
    fieldProblem = Object.values(fieldProblems).at(0)?.reason ?? tooLong?.message,
    /** Only what records the whole range has to wait for it. */
    rangeProblem =
      !forDrums && notes.length > AUTO_SAMPLE_LIMITS.notes
        ? `One recording can have at most ${AUTO_SAMPLE_LIMITS.notes} notes, and this range has more. Choose a larger note step, or a lowest and highest note that are closer together.`
        : undefined,
    kitProblem = kit && (fieldProblem ?? drumRunNotes(kit).problem),
    /** Pads that the run records, or would once it is decided what happens to their sounds. */
    checkRows = kit?.rows.filter(({ action }) => isPlayed(action)) ?? [],
    /** What a pad is known by in the choice of one to check. Its own note can be changed there. */
    checkValue = ({ note, padIndex }: { note: number; padIndex: number }) =>
      matched ? padIndex : note,
    checkRow =
      checkRows.find((row) => checked && checkValue(row) === checkValue(checked)) ?? checkRows[0];
  /** Why Start cannot record with these settings. */
  const problem = forDrums ? kitProblem : (fieldProblem ?? rangeProblem);
  useEffect(() => {
    if (!problem) setStartRefused(false);
  }, [problem]);
  // The highest note and the step only choose the range. All else belongs to the sound that was checked.
  const routeKey = [
    profile,
    audioSelectionVersion,
    route.identity,
    // The device behind any other id may have changed when the browser did not tell.
    isOwnId(route.input) ? '' : inputsUntold,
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
    // Only the devices can be other ones during a recording, which tells of itself.
    if (!samplerRef.current) setProgress('');
  }, [invalidateCheck, routeKey]);
  useEffect(() => {
    if (!soundChanged) return;
    invalidateCheck();
    setProgress('');
    setSoundRefused(false);
  }, [invalidateCheck, soundChanged, soundChanges]);
  const isCheckedRow = ({ note, padIndex }: { note: number; padIndex: number }) =>
    note === checkEvidence?.rootNote && (!matched || padIndex === checkEvidence.padIndex);
  const told = checkEvidence?.told,
    /** What a run told stays. */
    forgetTold = useCallback(
      () => setProgress((current) => (current === told ? '' : current)),
      [told],
    );
  // With a wrong number for notes in order there are no rows, and nobody knows yet which notes are
  // left. On the layout it is always known, also when all pads are left out.
  // The pad that was checked is the chosen one, so it says nothing once that is another.
  const checkedNoteLeft =
    !!checkEvidence &&
    !!kit &&
    (matched || kit.rows.length > 0) &&
    !(checkRow && isCheckedRow(checkRow));
  useEffect(() => {
    if (!checkedNoteLeft) return;
    forgetTold();
    invalidateCheck();
  }, [checkedNoteLeft, forgetTold, invalidateCheck]);
  const checkReady =
    checkEvidence?.routeKey === routeKey && heard === checkEvidence.generation && !checkedNoteLeft;
  useEffect(() => {
    if (checkReady) severalSounds.answerFor();
  }, [checkReady]);
  // A note is missing until it was recorded. Another take or zone on its key does not change that:
  // a take that sounds an octave off may have been moved there.
  type OnPad = Pick<RunNote, 'pad'>;
  const /** What gets a recording in the same change: what one button records, and what is ticked. */
    replacedWith = (together: readonly OnPad[]) => [
      ...together.flatMap(({ pad }) => (pad ? [pad.padIndex] : [])),
      ...ticked,
    ],
    actionNow = ({ pad }: OnPad, together: readonly OnPad[] = []) =>
      pad && drums
        ? padAction(pad.padIndex, drums.pads, drums.decisions, replacedWith(together))
        : 'record',
    blockedText = ({ pad }: OnPad, together: readonly OnPad[]) =>
      pad && drums
        ? padBlockedText(pad, drums.pads, drums.decisions, replacedWith(together))
        : undefined,
    whyNot = (note: OnPad, together: readonly OnPad[]) =>
      actionNow(note, together) === 'unseen' ? blockedText(note, together) : undefined,
    /** One note alone is played before its pad is decided, so it is refused before that as well. */
    whyNoRetry = (retry: RunNote) => {
      if (actionNow(retry) === 'keep') return undefined;
      if (isHere(retry)) return blockedText(retry, [retry]);
      const from = begun.get(retry.run)!;
      return `This recording comes from ${routeName(from)}. ${wayBack(!!outputNow(from))} to record it again.`;
    },
    // Nothing is played for a pad that is kept. Its notes come back when that is decided otherwise.
    wantedOf = (notes: RunNote[]) =>
      byPad(notes.filter((note) => isPlayed(actionNow(note, notes)))),
    missingNotes = wantedOf(unfinishedNotes.filter(isHere)),
    silentAgain = wantedOf(silentNotes.filter(isHere)),
    openPads = askedPads.filter((pad) => actionNow({ pad }) === 'undecided');
  useEffect(() => {
    if (askedPads.length && !openPads.length) setAskedPads([]);
  }, [askedPads.length, openPads.length]);
  const describeNote = (note: number) => {
    const name = noteLabel?.(note);
    return name ? `${name} (MIDI ${note})` : `MIDI note ${note}`;
  };
  const describe = ({ note, pad }: Pick<RunNote, 'note' | 'pad'>) =>
    `${pad ? `${padName(pad)}, ` : ''}${describeNote(note)}`;
  // A retry belongs to one take and sends its note again, whatever key the take is on by now. While
  // that take is in review, only that take is replaced. Once it was removed, the note is recorded as
  // a new take, unless another take of it is there already. Adding that one, or a take of the same
  // note that was recorded later, settles the matter. The same note of another sound does not.
  const retries = warnedTakes.reduce<Retry[]>((all, warned) => {
    const { takeId } = warned;
    const take = reviewTakes?.find(({ id }) => id === takeId),
      since = recorded.slice(recorded.findIndex((other) => other.takeId === takeId)),
      isOtherSound = ({ id }: ReviewedTake) =>
        recorded.some((other) => other.takeId === id && !isSameSound(other, warned));
    if (appliedTakeIds?.includes(takeId)) return all;
    if (take) all.push({ ...warned, replacedBytes: take.bytes });
    else if (!reviewTakes) all.push({ ...warned, replacedBytes: 0 });
    else if (
      since.some(
        (other) =>
          sameNote(other, warned) &&
          isSameSound(other, warned) &&
          appliedTakeIds?.includes(other.takeId),
      )
    )
      return all;
    else if (
      !reviewTakes.some(
        (other) =>
          other.sentNote === warned.note &&
          other.padIndex === warned.pad?.padIndex &&
          !isOtherSound(other),
      ) &&
      !all.some((retry) => sameNote(retry, warned) && isSameSound(retry, warned))
    )
      all.push(warned);
    return all;
  }, []);
  /** Told apart only when the same note is open in several runs. The earliest is the first. */
  const runsOf = (note: RunNote, open: readonly RunNote[]) =>
      open
        .filter((other) => sameNote(other, note))
        .map(({ run }) => run)
        .sort((a, b) => a - b),
    describeOne = (note: RunNote, open: readonly RunNote[]) => {
      const runs = runsOf(note, open);
      return `${describe(note)}${runs.length > 1 ? `, run ${runs.indexOf(note.run) + 1} of ${runs.length}` : ''}`;
    };
  // Only as long as the tray shows it like this.
  const kept = keptRetry && reviewTakes?.find(({ id }) => id === keptRetry.takeId),
    keptText =
      keptRetry && (!reviewTakes || (kept && !kept.selected))
        ? `The new recording of ${describe(keptRetry)} has a problem too. It is not ticked.`
        : '';
  /** Of a kit of which there was nothing at all to hear. It says nothing about any other kit. */
  const isUnheard = ({ run }: RunNote) =>
      !running && ![...recorded, ...unfinishedNotes].some((other) => other.run === run),
    unheardRun = Math.max(0, ...silentAgain.filter(isUnheard).map(({ run }) => run)),
    allSilent = wantedOf(silentNotes);
  // As text, so that it is only told when something in it is different.
  const openNotes = JSON.stringify({
    retries: retries.map((retry) => ({ takeId: retry.takeId, text: describeOne(retry, retries) })),
    // Also one that has to wait for another pad.
    missing: byPad(unfinishedNotes.filter((note) => actionNow(note) !== 'keep')).map(describe),
    silent: allSilent.filter((note) => !isUnheard(note)).map(describe),
    unheard: allSilent.filter(isUnheard).map(describe),
  } satisfies OpenNotes);
  useEffect(() => {
    onOpenNotesChange?.(JSON.parse(openNotes) as OpenNotes);
  }, [onOpenNotesChange, openNotes]);
  /** What every recording needs. Throws what is missing. */
  const connectedOutput = () => {
    if (inputMissing)
      throw new Error('Choose where the sound comes from. The saved input is not connected.');
    if (inputUnknown) throw new Error('Press Connect first, so that the saved input can be found.');
    if (!midiEnabled) throw new Error('Press Connect first. Notes are sent over MIDI.');
    const output = WebMidi.getOutputById(outputId);
    if (!output || output.state !== 'connected')
      throw new Error('Choose where the notes go to first.');
    return output;
  };
  const beginSounds = async () => {
    if (
      samplerRef.current ||
      stopOperationRef.current ||
      soundsRunning ||
      inputsChanging ||
      !severalSoundsWith
    )
      return;
    setError('');
    try {
      const output = connectedOutput(),
        { prepare, ...recorder } = severalSoundsWith,
        isConnected = () => WebMidi.getOutputById(outputId)?.state === 'connected';
      // Nobody reviews these sounds before they are saved.
      if (!checkReady) throw new Error(HEAR_FIRST);
      onStopAudition();
      setLatest('run');
      setProgress('');
      const reasons = await severalSounds.start(
        {
          ...recorder,
          settings,
          audioDeviceId: route.input,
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
      setError(messageOf(reason));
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
    if (samplerRef.current || stopOperationRef.current || soundsRunning || inputsChanging) return;
    const isWhole = onlyNote === undefined && !again && !retry;
    // What a field shows is what is used, so with a wrong number nothing at all is played.
    if (fieldProblem || kit?.problem || (problem && isWhole && !checkSound)) {
      setError('');
      setStartRefused(true);
      return;
    }
    setStartRefused(false);
    // Something new relies on the test note that was heard since. What goes on with a recording from
    // before the change cannot: the test note may have been for the next sound.
    const earlier = retry ?? missing ?? again?.[0];
    if (soundChanged && !soundIsBack && earlier && [earlier, ...(again ?? [])].some(isFromBefore)) {
      setError('');
      setSoundRefused(true);
      soundBackRef.current?.focus();
      return;
    }
    const undecided = (again ?? []).filter((note) => actionNow(note) === 'undecided');
    setAskedPads(undecided.map(({ pad }) => pad!));
    if (undecided.length) {
      setError('');
      return;
    }
    pressedRef.current = document.activeElement;
    latestRef.current = checkSound ? 'check' : 'run';
    setLatest(latestRef.current);
    setCheckSilent(false);
    setError('');
    if (checkSound) {
      invalidateCheck();
      setProgress('');
      // It stays the chosen one, also when another pad comes before it.
      setChecked(checkRows.find(({ note }) => note === onlyNote));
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
    // The note of another sound is not that note. When several earlier sounds waited as one was said
    // to be back, nobody knows which, also when all but one are done since.
    if (!earlier)
      begun.set(run, {
        changes: soundChanges,
        // Below zero nobody knows which sound it is, so it is none of the others.
        sound: soundIsBack ? (soundBack.sound ?? -soundChanges) : soundChanges,
        channel: settings.channel,
        output: wanted.output,
        name: outputs.find(({ id }) => id === outputId)?.name,
        connected: outputs.map(({ id }) => id),
      });
    /** What a drum kit records now, each note with its pad. */
    const kitNotes: RunNote[] | undefined = !kit
      ? undefined
      : checkSound
        ? checkRows
            .filter(({ note }) => note === onlyNote)
            .map(({ note, padIndex, numbered }) => ({
              note,
              run,
              pad: {
                padIndex,
                numbered,
                expected: { audioBuffer: null, file: null },
                replace: false,
              },
            }))
        : (again ??
          (retry
            ? [retry]
            : drumRunNotes(kit).notes?.map(({ note, pad }) => ({
                note,
                run,
                pad,
              }))));
    // A kit has no last note or step, and one that matches the layout no first note either: it
    // plays exactly the notes above.
    const firstNote = (matched ? kitNotes?.[0]?.note : undefined) ?? settings.startNote,
      runSettings = kit
        ? { ...settings, startNote: firstNote, endNote: firstNote, step: 1 }
        : settings;
    /** All that is played, in turn. A note can be in it for several pads. */
    let planned: RunNote[] = [],
      playedCount = 0;
    const current = () => planned[playedCount];
    runTakeCountRef.current = 0;
    let silentCount = 0,
      warnedCount = 0;
    let failedAgain = false,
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
      planned = kitNotes ?? notes.map((note) => ({ note, run }));
      runTotalRef.current = notes.length;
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
            `${capital(describeNote(conflict))} has a recording already. Remove that one first, or choose other notes.`,
          );
        if (!replacing && freeZones !== undefined && freeZones <= 0)
          throw new Error(
            'This instrument is full, so new recordings could not be added. Remove a recording first.',
          );
        if (refused) throw new Error(refused);
        if (!checkReady) throw new Error(HEAR_FIRST);
      }
      const output = connectedOutput();
      lease = reserve();
      pendingNotesRef.current = [];
      let hasPlayed = false;
      /**
       * From the first note on, what is played is either heard, silent once more, or unfinished. What
       * is still open for other pads or notes stays so, and everything when no note was played.
       */
      const played = () => {
        if (hasPlayed || checkSound || retry) return;
        hasPlayed = true;
        pendingNotesRef.current = planned;
        if (onlyNote !== undefined) return;
        const isOther = (note: RunNote, wasUnheard = false) =>
          !planned.some((other) =>
            again
              ? sameRequest(other, note)
              : samePlace(other, note) && (isSameSound(other, note) || wasUnheard),
          );
        if (!again) setUnfinishedNotes((open) => open.filter((note) => isOther(note)));
        // Where nothing at all was heard, the advice was to look for the instrument elsewhere.
        setSilentNotes((open) => open.filter((note) => isOther(note, isUnheard(note))));
      };
      if (!checkSound) {
        setFailedRetry(undefined);
        setKeptRetry(undefined);
      }
      barrier = createCleanupBarrier();
      leaseRef.current = lease;
      cleanupBarrierRef.current = barrier;
      setRunning(true);
      onRunningChange(true);
      setPassing(`Preparing ${describe(current())}...`);
      sampler = new AutoSampler({
        createCapture: (callbacks, request) =>
          joinAutoCaptureCleanup(
            createCapture(callbacks, {
              ...request,
              ...(checkSound || replacing ? { addsTake: false } : {}),
            }),
            barrier!,
          ),
        admit: ({ sampleRate, notes: remaining }) => refusal(sampleRate, remaining),
        onWaiting: (_note, waiting) => {
          if (runId === runIdRef.current)
            setPassing(
              waiting
                ? `Waiting for the input to become quiet before ${describe(current())}...`
                : `Recording ${describe(current())}...`,
            );
        },
        midi: {
          isConnected: () => WebMidi.getOutputById(outputId)?.state === 'connected',
          noteOn: (note, velocity, channel) => {
            output.send([0x90 | (channel - 1), note, velocity]);
            played();
          },
          noteOff: (note, channel) => output.send([0x80 | (channel - 1), note, 0]),
        },
        onTake: (result) => {
          if (runId !== runIdRef.current) return;
          if (checkSound) {
            const peak = notePeak(result.take);
            if (
              result.selected &&
              Number.isFinite(peak) &&
              peak >= 0.02 &&
              peak < 0.99 &&
              routeKeyRef.current === runRouteKey &&
              evidenceGenerationRef.current === evidenceGeneration
            )
              pendingCheck = {
                generation: evidenceGeneration,
                routeKey: runRouteKey,
                audioBuffer: result.take.audioBuffer,
                rootNote: result.rootNote,
                padIndex: current().pad?.padIndex,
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
              setError([concern, ...advice].join(' '));
            }
            return;
          }
          const recording = current(),
            { pad } = recording;
          runTakeCountRef.current += 1;
          failedAgain = !!retry && !result.selected;
          if (replacing && failedAgain) {
            setFailedRetry({
              ...recording,
              takeId: retry.takeId,
              messages: result.warnings,
            });
            return;
          }
          // Only now is the note recorded, and only for this run.
          const others = (note: RunNote) => !sameRequest(note, recording);
          pendingNotesRef.current = pendingNotesRef.current.filter(others);
          setUnfinishedNotes((current) => current.filter(others));
          if (!result.selected) warnedCount += 1;
          if (failedAgain) setKeptRetry({ ...recording, takeId: result.take.id });
          onTake(
            { ...result, run: recording.run, ...(pad && { pad }) },
            replacing ? retry.takeId : undefined,
          );
          setRecorded((current) => [...current, { ...recording, takeId: result.take.id }]);
          setWarnedTakes((current) => [
            ...current.filter(({ takeId }) => takeId !== retry?.takeId),
            ...(result.selected ? [] : [{ ...recording, takeId: result.take.id }]),
          ]);
        },
        ...(kit && {
          onSilent: (_note: number, completed: number, total: number) => {
            if (runId !== runIdRef.current) return;
            const silent = current(),
              told = describe(silent);
            playedCount = completed;
            if (checkSound) {
              setProgress(
                `${capital(told)} stayed silent. This is fine when your instrument has no sound on this note.${checkRows.length > 1 ? ' Try the next pad.' : ''}`,
              );
              setCheckSilent(true);
              return;
            }
            if (retry) {
              if (replacing)
                setFailedRetry({
                  ...silent,
                  takeId: retry.takeId,
                  messages: ['The new recording was silent.'],
                });
              else setProgress(`This time ${told} stayed silent, so nothing was added.`);
              return;
            }
            const others = (other: RunNote) => !sameRequest(other, silent);
            silentCount += 1;
            pendingNotesRef.current = pendingNotesRef.current.filter(others);
            setUnfinishedNotes((current) => current.filter(others));
            setSilentNotes((current) => [...current.filter(others), silent]);
            setProgress(
              completed === total
                ? drumRunResult(total, silentCount, warnedCount)
                : `Played ${completed} of ${total}: ${told} stayed silent.`,
            );
          },
        }),
        onProgress: (completed, total) => {
          if (runId !== runIdRef.current || checkSound) return;
          const told = describe(current());
          playedCount = completed;
          if (retry) {
            if (!failedAgain) setProgress(`${capital(told)} was recorded again.`);
          } else
            setProgress(
              completed === total
                ? drumRunResult(total, silentCount, warnedCount)
                : `Played ${completed} of ${total}: ${told} was recorded.`,
            );
        },
        onError: (message) => {
          if (coveredRef.current && mountedRef.current && sampler?.noteMaySound)
            unseenStuckNoteRef.current = message;
          if (runId === runIdRef.current) {
            if (checkSound) invalidateCheck();
            else setUnfinishedNotes((current) => joined(current, pendingNotesRef.current));
            setError(message);
          } else if (!mountedRef.current) {
            if (sampler?.noteMaySound) onStuckNote?.(message);
          } else if (samplerRef.current === sampler)
            // Already stopping. All that is still reported is a note that may be left sounding.
            setError((current) => [current, message].filter(Boolean).join(' '));
        },
      });
      samplerRef.current = sampler;
      await sampler.run(runSettings, route.input, kitNotes ? notes : onlyNote);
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
        const [checked] = planned,
          told =
            `Sound received${checked.pad ? ` from ${padName(checked.pad)}` : ''}, ${describeNote(checked.note)}. ${pendingCheck.notices.join(' ')}`.trim();
        setCheckEvidence({ ...pendingCheck, told });
        // The input was open for it, so there is nothing to ask for any more.
        setSoundAsked({ state: 'ready' });
        setProgress(told);
      } else if (checkSound && evidenceGenerationRef.current === evidenceGeneration)
        invalidateCheck();
    } catch (reason) {
      if (runId === runIdRef.current) {
        if (checkSound) invalidateCheck();
        setError(messageOf(reason));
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
      }
    }
  };
  const stop = useCallback(async () => {
    if (stopOperationRef.current) return stopOperationRef.current;
    const owned = samplerRef.current;
    if (!owned) return;
    const lease = leaseRef.current,
      barrier = cleanupBarrierRef.current;
    const isCheck = latestRef.current === 'check';
    if (isCheck) invalidateCheck();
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
        setUnfinishedNotes((current) => joined(current, pendingNotesRef.current));
        setProgress(
          isCheck
            ? 'The test was stopped.'
            : `Stopped. ${runTakeCountRef.current} of ${runTotalRef.current} recorded.`,
        );
      }
    })();
    stopOperationRef.current = operation;
    try {
      await operation;
    } finally {
      if (stopOperationRef.current === operation) stopOperationRef.current = undefined;
    }
  }, [invalidateCheck, onRunningChange]);
  useEffect(() => {
    const changed = () => {
      invalidateCheck();
      setProgress('');
      setOutputs(connectedOutputs());
      // A run of several sounds notices it itself, and tells it in its summary.
      if (outputId && !soundsRunning && WebMidi.getOutputById(outputId)?.state !== 'connected') {
        // The output is gone, so its note-off is refused as well. This message covers both.
        void stop();
        setError(
          'The MIDI output was disconnected. Connect it again. If the instrument is still sounding, stop the note on the instrument.',
        );
      }
    };
    if (WebMidi.enabled) WebMidi.addListener('portschanged', changed);
    return () => {
      if (WebMidi.enabled) WebMidi.removeListener('portschanged', changed);
    };
  }, [invalidateCheck, midiEnabled, outputId, soundsRunning, stop]);
  useEffect(() => {
    const visibility = () => {
      if (document.hidden && samplerRef.current) {
        setError('The recording stopped because the page was hidden. What was recorded is kept.');
        void stop();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    return () => document.removeEventListener('visibilitychange', visibility);
  }, [stop]);
  const applyProfile = (next: Profile) => {
    const setup = routesRef.current[next];
    setProfile(next);
    setWanted({ input: setup.audioDeviceId, output: setup.outputId });
    setSettings(setup.settings);
    setKitSize(fittingSize(setup, firstPad));
    setLayout(setup.layout ?? STANDARD_LAYOUT);
    setTypedProblems({});
  };
  const emphasis = (primary: boolean) =>
      primary ? { className: 'studio-button-primary' } : { style: button },
    soundSpace = { retained: spaceRef.current.retained, checkBytes: checkBytesRef.current };
  const hasEvidence = checkEvidence?.routeKey === routeKey,
    lastNote = notes[notes.length - 1],
    checking = ownRunning && latest === 'check',
    recording = ownRunning && latest === 'run',
    unavailable = running || disabled || previewActive || inputsChanging;
  const tryNextPad = () => {
    const next = checkRows[(checkRows.indexOf(checkRow) + 1) % checkRows.length];
    void begin(next.note, { checkSound: true });
  };
  const listening = !!checkEvidence && listeningTo === checkEvidence.generation;
  /** Its end can come after another check has begun, which it says nothing about. */
  const listen = async ({ audioBuffer, generation }: CheckEvidence) => {
    setListeningTo(generation);
    let wasHeard: boolean | undefined;
    try {
      wasHeard = await onAuditionCheck?.(audioBuffer);
    } catch (reason) {
      if (mountedRef.current) setError(messageOf(reason));
    }
    if (!mountedRef.current) return;
    setListeningTo((current) => (current === generation ? undefined : current));
    if (wasHeard && generation === evidenceGenerationRef.current) setHeard(generation);
  };
  /** The test note is wanted for this pad. What was heard of another one does not answer for it. */
  const checkPad = (row: (typeof checkRows)[number] | undefined) => {
    setChecked(row);
    if (!checkEvidence || (row && isCheckedRow(row))) return;
    forgetTold();
    invalidateCheck();
  };
  // Starting and ending a run take away the button that was pressed.
  useEffect(() => {
    const panel = panelRef.current,
      pressed = pressedRef.current;
    if (!panel || !pressed || !isInTopDialog(panel) || !noControlHasFocus()) return;
    const window = panel.closest('[role="dialog"]') ?? panel,
      isUsable = (control: Element | null): control is HTMLElement =>
        !!control?.isConnected && !control.matches(':disabled'),
      find = (...selectors: string[]) =>
        selectors.map((selector) => window.querySelector(selector)).find(isUsable);
    if (ownRunning) find('[data-own-stop]')?.focus();
    else {
      pressedRef.current = null;
      (
        (latestRef.current === 'check'
          ? find('[data-check-listen]', '[data-check-next]')
          : runTakeCountRef.current
            ? find('[data-add-recordings]', '[data-recordings-heading]')
            : isUsable(pressed) && !pressed.matches('[data-start]')
              ? pressed
              : undefined) ??
        find('[data-check-start]') ??
        panel
      ).focus();
    }
  }, [ownRunning]);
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
  const numberField = (label: keyof typeof NUMBERS, hint?: FieldHint) => {
    const { setting, range } = NUMBERS[label];
    return (
      <NumberField
        label={label}
        {...(isStrict && { strict: strictField(label) })}
        hint={hint}
        value={settings[setting]}
        {...range}
        disabled={running}
        set={(value) => setNumber(setting, value)}
      />
    );
  };
  /** Ends what this panel records itself. A run of several sounds has a button of its own. */
  const ownStop = (text: string) => (
    <button
      // Another button than the one that began it, so that a held Enter does not press it.
      key="stop"
      type="button"
      data-own-stop
      className="studio-button-primary"
      onKeyDown={ignoreHeldEnter}
      onClick={() => void stop()}
    >
      {text}
    </button>
  );
  /** Why Start is still closed, or nothing. */
  const startsAfter = inputsChanging
      ? 'The inputs of this computer have changed. Wait until the browser has told which ones there are.'
      : checkReady
        ? ''
        : noMidi
          ? 'This browser cannot send MIDI, so the app cannot play the notes here.'
          : connecting || midi.state !== 'ready' || sound.state !== 'ready'
            ? 'Connect first.'
            : inputMissing
              ? 'Choose where the sound comes from first.'
              : !outputId
                ? 'Choose where the notes go to first.'
                : hasEvidence
                  ? HEAR_FIRST
                  : soundChanged
                    ? 'Play the test note again and listen to it. The instrument may be on another sound now.'
                    : 'Play the test note first, then listen to it.',
    startText = `${checkReady ? 'This is the right sound. ' : ''}Start recording`,
    startBlocked = unavailable || !checkReady;
  /** A setting that stops Start, and where it is. Pads that wait for an answer are in view already. */
  const isUndecided = !!kit?.rows.some(({ action }) => action === 'undecided'),
    wrongField =
      Object.keys(fieldProblems).at(0) ??
      Object.entries(NUMBERS).find(([, { setting }]) => setting === tooLong?.setting)?.[0] ??
      (rangeProblem && 'Note step') ??
      (!kit?.problem || matched
        ? ''
        : settings.startNote + kitSize.pads > 128
          ? 'First note'
          : 'First pad'),
    /** What a recording takes at most, for this many notes. */
    duration = (count: number) =>
      `${settings.stopWhenFaded ? 'At most about' : 'About'} ${durationText(count * (settings.holdSeconds + settings.tailSeconds + settings.settleSeconds))}, and a short wait before each note.`;
  const kitPlan = () => {
    const rows = kit?.rows ?? [],
      played = checkRows.length,
      nameOf = (note: number) => noteLabel?.(note) ?? `MIDI ${note}`,
      [first] = rows,
      last = rows.at(-1),
      kept = rows.filter(({ action }) => action === 'keep');
    return [
      first &&
        last &&
        (matched
          ? `${played} ${played === 1 ? 'pad' : 'pads'}, OP-XY layout: each pad gets the note of its own sound, such as ${nameOf(first.note)} for ${namedPad(first.padIndex)}.`
          : first === last
            ? `Note ${nameOf(first.note)} goes to pad ${first.padIndex + 1}.`
            : `Notes ${nameOf(first.note)} to ${nameOf(last.note)} go to pads ${first.padIndex + 1} to ${last.padIndex + 1}, in order.`),
      kept.length &&
        `${padSubject(kept)} ${kept.length === 1 ? 'keeps its sound and is' : 'keep their sounds and are'} not recorded.`,
      matched &&
        layout.leftOut.length &&
        `${padSubject(layout.leftOut.map((padIndex) => ({ padIndex })))} ${layout.leftOut.length === 1 ? 'is' : 'are'} left out.`,
      duration(played),
    ]
      .filter(Boolean)
      .join(' ');
  };
  const rangePlan = () =>
    lastNote === undefined
      ? 'The lowest note must not be higher than the highest note.'
      : `${notes.length} note${notes.length === 1 ? '' : 's'}, ${describeNote(notes[0])}${notes.length > 1 ? ` to ${describeNote(lastNote)}` : ''}. ${duration(notes.length)}`;
  /** How many settings behind Advanced are not standard. */
  const usual = forDrums ? drumDefaults : defaults,
    changed =
      Object.values(NUMBERS).filter(
        ({ setting }) =>
          !['startNote', 'endNote'].includes(setting) && settings[setting] !== usual[setting],
      ).length +
      (matched ? Object.keys(layout.notes).length + layout.leftOut.length : 0) +
      [
        !settings.stopWhenFaded,
        profile !== 'custom',
        several,
        // The first pad is the usual one to check.
        !!checkRow && checkRow !== checkRows[0],
        ...(forDrums
          ? matched
            ? [true]
            : [
                settings.startNote !== usual.startNote,
                // What the window cut to fit behind its pad was not changed by anyone.
                kitSize.saved !== DEFAULT_PADS,
                firstPad !== 0,
              ]
          : []),
      ].filter(Boolean).length;
  const inReview = ({ takeId }: { takeId: string }) => reviewTakes?.some(({ id }) => id === takeId),
    /** Recordings that are not here any more have no row that could offer it. */
    retriesGone = retries.filter((retry) => !inReview(retry)),
    retriesHere = retriesGone.filter((retry) => actionNow(retry) !== 'keep' && !whyNoRetry(retry)),
    /** How many notes are still open for each other instrument. */
    elsewhere = [
      ...[...unfinishedNotes, ...silentNotes, ...retriesGone]
        .filter((note) => !isHere(note) && actionNow(note) !== 'keep')
        .reduce((all, note) => {
          const key = instrumentOf(note),
            { from, count } = all.get(key) ?? { from: begun.get(note.run)!, count: 0 };
          return all.set(key, { from, count: count + 1 });
        }, new Map<string, { from: RunStart; count: number }>())
        .values(),
    ],
    /** Why notes that are still open cannot be recorded now. */
    waitingFor = new Set([
      ...[unfinishedNotes, silentNotes].flatMap((notes) =>
        notes.filter(isHere).map((note, _, here) => whyNot(note, here)),
      ),
      ...retriesGone.filter(isHere).map(whyNoRetry),
    ]),
    asksForSound =
      soundChanged &&
      !soundsRunning &&
      [...missingNotes, ...silentAgain, ...retries.filter(isHere)].some(isFromBefore),
    /** Notes that are recorded again need a test note that was heard as well. */
    againBlocked = unavailable || !checkReady,
    againText = (count: number, kind: string) =>
      `Record ${count === 1 ? `the ${kind} note` : `the ${count} ${kind} notes`}`,
    listed = (some: RunNote[]) => some.map(describe).join('; ');
  const news = (of: typeof latest) =>
    latest === of && (
      <>
        {(progress || (of === 'run' && keptText)) && (
          <p role="status">
            {progress || keptText}
            {of === 'check' && checkReady && ' You have heard it.'}
          </p>
        )}
        {error && <p role="alert">{error}</p>}
      </>
    );
  return (
    <>
      <fieldset
        ref={panelRef}
        data-studio-automatic-panel
        tabIndex={-1}
        aria-label="Let the app play the notes"
        disabled={disabled && !running}
        hidden={hidden}
        className="studio-recorder"
      >
        <section aria-labelledby="recorder-connect">
          <h3 id="recorder-connect">1. Connect</h3>
          <div className="studio-guided-fields">
            <SoundSource
              devices={audioDevices}
              value={route.input}
              absent={inputMissing ? 'missing' : inputUnknown ? 'unknown' : undefined}
              disabled={running}
              onChange={onExplicitAudioDeviceChange}
            />
            <label>
              Notes go to (MIDI)
              <select
                aria-label="Notes go to (MIDI)"
                data-connected-first={outputId ? undefined : ''}
                value={outputMissing ? 'missing' : outputId}
                disabled={!midiEnabled || running}
                onChange={(event) => {
                  const output = event.target.value;
                  setWanted((current) => ({ ...current, output }));
                }}
                style={{ ...button, width: '100%' }}
              >
                {outputMissing && (
                  <option value="missing" disabled>
                    Saved output, not connected
                  </option>
                )}
                <option value="">{midiEnabled ? 'Choose output' : 'Connect first'}</option>
                {outputs.map((output) => (
                  <option key={output.id} value={output.id}>
                    {output.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div ref={connectRef} data-connection className="studio-connection">
            {[sound, ...(noMidi ? [] : [midi])].some(
              ({ state }) => state === 'idle' || state === 'asking',
            ) && (
              <button
                type="button"
                onClick={() =>
                  void connect([
                    ...(sound.state === 'ready' ? [] : (['sound'] as const)),
                    ...(midi.state === 'ready' || noMidi ? [] : (['midi'] as const)),
                  ])
                }
                disabled={running || connecting || previewActive}
                className="studio-button-primary"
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
                  {part === 'midi' && noMidi
                    ? 'not possible in this browser'
                    : connectionText[connection.state]}
                </p>
              ),
            )}
          </div>
          {soundUnfound && (
            <p role="alert">
              The browser names no inputs, so the saved input was not found. Connect the input and
              press Connect again, or choose where the sound comes from.
            </p>
          )}
          {inputMissing && (
            <p role="alert">
              The saved input is not connected. Connect it again, or choose where the sound comes
              from.
            </p>
          )}
          {outputMissing && (
            <p role="alert">
              The saved MIDI output is not connected. Connect it again, or choose where the notes go
              to.
            </p>
          )}
          {noMidi && (
            <p role="note" data-studio-midi-unsupported>
              This browser cannot send MIDI, so the app cannot play your instrument here. Open it in
              a browser that supports Web MIDI, such as Chrome or Edge on a computer. To go on in
              this browser, {MANUAL}
            </p>
          )}
        </section>
        <section aria-labelledby="recorder-check">
          <h3 id="recorder-check">2. Check</h3>
          <p>
            Choose the sound on your instrument, or open it in your music software. Then play a test
            note.
          </p>
          <div className="studio-action-row">
            {checking ? (
              ownStop('Stop')
            ) : (
              <button
                key="check"
                type="button"
                data-check-start
                onKeyDown={ignoreHeldEnter}
                onClick={() =>
                  void begin(drums ? checkRow?.note : settings.startNote, { checkSound: true })
                }
                disabled={unavailable || (!!drums && !checkRow)}
                {...emphasis(midiEnabled && !!outputId && !hasEvidence && !running)}
              >
                Play a test note
              </button>
            )}
            {checkSilent && checkRows.length > 1 && (
              <button
                type="button"
                data-check-next
                onKeyDown={ignoreHeldEnter}
                onClick={tryNextPad}
                disabled={unavailable}
                {...emphasis(!running)}
              >
                Try the next pad
              </button>
            )}
            {hasEvidence && (
              <button
                type="button"
                data-check-listen
                onKeyDown={ignoreHeldEnter}
                onClick={() => (listening ? onStopAudition() : void listen(checkEvidence))}
                disabled={running || (previewActive && !listening)}
                {...emphasis(!checkReady)}
              >
                {listening ? 'Stop' : 'Listen to it'}
              </button>
            )}
          </div>
          {news('check')}
        </section>
        <section aria-labelledby="recorder-record">
          <h3 id="recorder-record">3. Record</h3>
          {!drums && (
            <div className="studio-guided-fields">
              {numberField('Lowest note', noteLabel)}
              {numberField('Highest note', noteLabel)}
            </div>
          )}
          {drums && kit && (
            <TakenPads
              taken={kit.rows.filter(({ sound }) => sound)}
              disabled={running}
              onDecide={(choice) =>
                drums.onDecide(
                  kit.rows.map(({ padIndex }) => padIndex),
                  choice,
                )
              }
            />
          )}
          {/* One place for the reason, which is announced once Start was pressed. */}
          {problem && !running && (
            <p role={startRefused ? 'alert' : undefined} data-start-problem>
              {problem}{' '}
              {(fieldProblem || !isUndecided) && (
                <button
                  type="button"
                  style={button}
                  onClick={() =>
                    openAdvanced(panelRef.current, wrongField && `[aria-label="${wrongField}"]`)
                  }
                >
                  Open it
                </button>
              )}
            </p>
          )}
          {!running && (
            <p role="status" data-starts-after>
              {startsAfter || (problem || several ? '' : 'You can start now.')}
            </p>
          )}
          {several ? (
            <SeveralSoundsRun
              settings={settings}
              space={soundSpace}
              notes={notes}
              describeNote={describeNote}
              settingsProblem={problem}
              blocked={startBlocked}
              refused={startRefused}
              onRefused={setStartRefused}
              onStart={() => void beginSounds()}
              startText={startText}
            />
          ) : (
            !recording && (
              <>
                {!problem && <p data-studio-range-summary>{drums ? kitPlan() : rangePlan()}</p>}
                {kit?.rows.map((row) => {
                  const text =
                    drums &&
                    row.action === 'unseen' &&
                    padBlockedText(row, drums.pads, drums.decisions, [
                      ...kit.rows.map(({ padIndex }) => padIndex),
                      ...ticked,
                    ]);
                  return (
                    text && (
                      <p key={row.padIndex} data-kit-unseen>
                        {text}
                      </p>
                    )
                  );
                })}
                <button
                  type="button"
                  data-start
                  onKeyDown={ignoreHeldEnter}
                  onClick={() => void begin()}
                  disabled={startBlocked}
                  // With recordings that wait, adding them comes first.
                  {...emphasis(!startBlocked && !reviewTakes?.length)}
                >
                  {startText}
                </button>
              </>
            )
          )}
          {news('run')}
          {recording && ownStop('Stop recording')}
        </section>
      </fieldset>
      {!hidden && (
        <>
          {asksForSound && (
            <SoundBackConfirm
              inputRef={soundBackRef}
              confirmed={soundIsBack}
              refused={soundRefused}
              disabled={running}
              onConfirm={(confirmed) => {
                const [sound, ...others] = new Set(
                  [...unfinishedNotes, ...silentNotes, ...retries]
                    .filter((note) => isHere(note) && isFromBefore(note))
                    .map(({ run }) => begun.get(run)?.sound),
                );
                setSoundBack(
                  confirmed
                    ? { at: soundChanges, on, sound: others.length ? undefined : sound }
                    : undefined,
                );
                severalSounds.answerFor(confirmed ? soundChanges : soundsBefore);
                setSoundRefused(false);
              }}
            />
          )}
          {silentAgain.length > 0 && (
            <LeftNotes
              kind="silent"
              text={`Nothing was heard for ${listed(silentAgain)}. ${silentAgain.length === 1 ? 'Its pad stays as it is' : 'Their pads stay as they are'}. This is fine when your instrument has no sound on ${silentAgain.length === 1 ? 'this note' : 'these notes'}.`}
              again={[
                {
                  key: 'all',
                  label: `${againText(silentAgain.length, 'silent')} again`,
                  onAgain: () => void begin(undefined, { again: silentAgain }),
                },
              ]}
              disabled={againBlocked}
            >
              {unheardRun > 0 && !recorded.some(({ run }) => run > unheardRun) && (
                <p>
                  No note was heard at all. Check the MIDI channel,{' '}
                  {matched ? 'the notes of the pads' : 'the first note'} and where the sound comes
                  from, and play a test note.
                </p>
              )}
            </LeftNotes>
          )}
          {missingNotes.length > 0 && (
            <LeftNotes
              kind="missing"
              text={`The recording ended before ${listed(missingNotes)}. If something went wrong, fix that first.${
                missingNotes.some((missing) => runsOf(missing, missingNotes).length > 1)
                  ? ' A note that is missing in several runs is there for each. Run 1 is the earliest.'
                  : ''
              }`}
              again={
                forDrums
                  ? [
                      {
                        key: 'all',
                        label: againText(missingNotes.length, 'missing'),
                        onAgain: () => void begin(undefined, { again: missingNotes }),
                      },
                    ]
                  : missingNotes.map((missing) => ({
                      key: `${missing.run}:${missing.note}`,
                      label: `Record missing ${describeOne(missing, missingNotes)}`,
                      onAgain: () => void begin(missing.note, { missing }),
                    }))
              }
              disabled={againBlocked}
            />
          )}
          {[...waitingFor].map(
            (text) =>
              text && (
                <p key={text} data-again-unseen>
                  {text}
                </p>
              ),
          )}
          {elsewhere.length > 0 && (
            <p data-open-elsewhere>
              Still open:{' '}
              {elsewhere
                .map(
                  ({ from, count }) =>
                    `${count} ${count === 1 ? 'note' : 'notes'} on ${routeName(from)}${outputNow(from) ? '' : ' (not connected)'}`,
                )
                .join('; ')}
              . {wayBack(elsewhere.every(({ from }) => outputNow(from)))} to record them.
            </p>
          )}
          {retriesHere.length > 0 && (
            <div className="studio-action-row">
              {retriesHere.map((retry) => (
                <button
                  key={retry.takeId}
                  type="button"
                  onKeyDown={ignoreHeldEnter}
                  onClick={() => void begin(retry.note, { retry })}
                  disabled={againBlocked}
                  style={button}
                >
                  Record {describeOne(retry, retries)} again
                </button>
              ))}
            </div>
          )}
          {failedRetry && (!reviewTakes || inReview(failedRetry)) && (
            <p role="alert">
              The new recording of {describe(failedRetry)} was not used, and the first one stays.{' '}
              {failedRetry.messages.join(' ')}
            </p>
          )}
          {openPads.length > 0 && (
            <p role="alert">
              {undecidedText(openPads)}
              {openPads.some(
                (open) => !kit?.rows.some(({ padIndex }) => padIndex === open.padIndex),
              ) &&
                (matched
                  ? ' Tick the box of each of these pads under Advanced, so that the question is about it.'
                  : ' Set First pad and Number of pads under Advanced so that the question is about it.')}
            </p>
          )}
        </>
      )}
      {children?.((takeId) => {
        const retry = hidden ? undefined : retries.find((one) => one.takeId === takeId);
        if (!retry || actionNow(retry) === 'keep') return undefined;
        const blocked = whyNoRetry(retry);
        return {
          onAgain: () => void begin(retry.note, { retry }),
          disabled: againBlocked || !!blocked,
          whyNot: blocked,
        };
      })}
      {!hidden && (
        <AdvancedSection changed={changed}>
          <fieldset className="studio-recorder" disabled={disabled && !running}>
            <label className="studio-kit-check">
              Saved setup
              <select
                aria-label="Saved setup"
                value={profile}
                disabled={running}
                onChange={(event) => applyProfile(event.target.value as Profile)}
                style={{ ...button, width: '100%' }}
              >
                {profiles.map((name) => (
                  <option key={name} value={name}>
                    {setupNames[name]}
                  </option>
                ))}
              </select>
              <small>Each setup keeps its own input, output and settings.</small>
            </label>
            {offersSeveral && <SoundCountChoice disabled={running} />}
            {several && <SoundList settings={settings} space={soundSpace} refused={startRefused} />}
            {drums && kit && (
              <KitSettings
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
                describeNote={describeNote}
                running={running}
              />
            )}
            {checkRow && (
              <label className="studio-kit-check">
                Pad for the test note
                <select
                  aria-label="Pad for the test note"
                  value={checkValue(checkRow)}
                  disabled={running}
                  onChange={(event) =>
                    checkPad(
                      checkRows.find((row) => checkValue(row) === Number(event.target.value)),
                    )
                  }
                  style={{ ...button, width: '100%' }}
                >
                  {checkRows.map((row) => (
                    <option key={row.padIndex} value={checkValue(row)}>
                      {capital(padName(row))}, {describeNote(row.note)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="studio-guided-confirm">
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
            <div className="studio-guided-fields">
              {!drums && numberField('Note step', 'semitones between notes')}
              {numberField('Hold duration', 'seconds each note is held')}
              {numberField(
                'Release tail',
                settings.stopWhenFaded
                  ? 'longest time to record after release, in seconds'
                  : 'seconds recorded after release',
              )}
              {numberField('Between-note settling', 'seconds between notes')}
              {numberField('Audio readiness timeout', 'seconds to wait for the input')}
              {numberField('MIDI channel')}
              {numberField('Velocity')}
            </div>
            <p>
              {settings.stopWhenFaded
                ? 'Each note waits until the input is quiet, and its recording ends once the sound has faded.'
                : 'Each recording lasts exactly the hold duration and the release tail.'}{' '}
              The test note uses the same settings, so it has to be played again after a change.
            </p>
            {!drums && !several && (
              <button
                type="button"
                onClick={() => void begin(settings.startNote)}
                disabled={startBlocked}
                style={button}
              >
                Record first note only
              </button>
            )}
            <h4>Help with the connection</h4>
            <ul>
              <li>
                The app sends notes over MIDI and records the sound that comes back. It cannot tell
                which instrument that is, so listen to the test note.
              </li>
              <li>
                A synth: connect its audio output to an input of this computer. A USB connection may
                carry MIDI without sound.
              </li>
              <li>
                Music software: the sound must come back through an input that the browser can use,
                such as a virtual audio device.
              </li>
            </ul>
          </fieldset>
        </AdvancedSection>
      )}
    </>
  );
}

/** What is shown for a saved input that cannot be used, so that any other can be chosen. */
const ABSENT = {
  missing: 'Saved input, not connected',
  unknown: 'Saved input, not found yet',
} as const;
/** Where the sound comes from. */
export function SoundSource({
  devices,
  value,
  absent,
  disabled,
  onChange,
}: {
  devices: readonly AudioDevice[];
  value: string;
  absent?: keyof typeof ABSENT;
  disabled: boolean;
  onChange: (id: string) => void;
}) {
  return (
    <label>
      Sound comes from
      <select
        aria-label="Sound comes from"
        data-initial-focus="true"
        data-connected-first={absent && ''}
        value={absent ?? value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        style={{ ...button, width: '100%' }}
      >
        {absent && (
          <option value={absent} disabled>
            {ABSENT[absent]}
          </option>
        )}
        <option value="">Default input</option>
        {devices.map((device) => (
          <option key={device.deviceId} value={device.deviceId}>
            {device.label}
          </option>
        ))}
      </select>
    </label>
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
  hint?: FieldHint;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled: boolean;
  set: (value: number) => void;
  /** Refuses a number that cannot be used, instead of correcting it. */
  strict?: FieldProblem;
}) {
  const style = { ...button, width: '100%' },
    told = typeof hint === 'function' ? hint(value) : hint;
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
      {told && <small style={{ display: 'block' }}>{told}</small>}
    </label>
  );
}
