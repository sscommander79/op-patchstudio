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
import { midiRoutes, type RouteLease } from '../../midi/routeLease';

interface AudioDevice {
  deviceId: string;
  label: string;
}
export type GuidedSamplingStep = 'connect' | 'capture' | 'review' | 'finish';
/** A note of a run. */
interface RunNote {
  note: number;
  run: number;
}
/** Runs keep their number as long as the page is open, also when this panel is opened again. */
let lastRun = 0;
/** A take in review, as far as a retry needs to know it. */
interface ReviewedTake {
  id: string;
  /** The key it is on, which the user can change. */
  rootNote: number;
  /** The note that was sent for it. A retry sends that again. */
  sentNote?: number;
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
  disabled: boolean;
  retainedCount: number;
  retainedBytes: number;
  existingRoots: number[];
  /** Audio already in the project, which limits what Apply can add. */
  projectAudio?: ProjectAudioUse;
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
  /**
   * `replaces` names the one take in review that this result takes the place of. `run` is the same
   * for all takes of a range, also for its retries and for notes that are recorded later because it
   * was interrupted.
   */
  onTake: (result: AutoSampleResult & { run: number }, replaces?: string) => void;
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
  onUnfinishedCountChange?: (count: number) => void;
  /** The takes that still ask for a retry, also when they were removed from review. */
  onOpenRetriesChange?: (takeIds: string[]) => void;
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
}
interface Preferences {
  profile: Profile;
  routes: Record<Profile, RouteConfig>;
}
interface CheckEvidence {
  routeKey: string;
  audioBuffer: AudioBuffer;
  rootNote: number;
  level: string;
  /** Things worth knowing that do not fail the check. */
  notices: string[];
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
const blankRoute = (): RouteConfig => ({
  audioDeviceId: '',
  outputId: '',
  settings: { ...defaults },
});
const storageKey = 'op-patchstudio:auto-sampling:v1';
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

function loadPreferences(): Preferences {
  const fallback: Preferences = {
    profile: 'custom',
    routes: { custom: blankRoute(), 'nina-digitakt': blankRoute(), ableton: blankRoute() },
  };
  try {
    const value = JSON.parse(
      localStorage.getItem(storageKey) || 'null',
    ) as Partial<Preferences> | null;
    if (!value?.routes) return fallback;
    for (const profile of profiles) {
      const route = value.routes[profile];
      if (route)
        fallback.routes[profile] = {
          audioDeviceId: typeof route.audioDeviceId === 'string' ? route.audioDeviceId : '',
          outputId: typeof route.outputId === 'string' ? route.outputId : '',
          settings: {
            ...defaults,
            ...route.settings,
            stopWhenFaded: route.settings?.stopWhenFaded !== false,
          },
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
const isSame = (a: RunNote, b: RunNote) => a.note === b.note && a.run === b.run;
/** The same note can be missing in several runs. */
const joined = (missing: RunNote[], more: RunNote[]) => [
  ...missing,
  ...more.filter((one) => !missing.some((other) => isSame(one, other))),
];
const summary: React.CSSProperties = { minHeight: 44, lineHeight: '44px', cursor: 'pointer' };
// Reading the property never asks for permission; only Enable MIDI does.
function midiApiAvailable() {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
}
function manualAlternatives(guided: boolean) {
  return guided
    ? 'Close this guided window, then in the editor use Record takes to record notes you play yourself, or Add sounds to use audio files.'
    : 'Use the recording controls above to record notes you play yourself, or close this window and use Add sounds in the editor to use audio files.';
}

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
    disabled,
    retainedCount,
    retainedBytes,
    existingRoots,
    projectAudio,
    freeZones,
    reviewTakes,
    appliedTakeIds,
    createCapture,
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
    onUnfinishedCountChange,
    onOpenRetriesChange,
    covered = false,
    onStuckNote,
  } = props;
  const guided = guidedStep !== undefined;
  const parentAccountsForCheck = props.onCheckBytesChange !== undefined;
  const saved = useMemo(loadPreferences, []),
    initial = saved.routes[saved.profile],
    [profile, setProfile] = useState<Profile>(saved.profile),
    [outputId, setOutputId] = useState(initial.outputId),
    [settings, setSettings] = useState(initial.settings);
  const [outputs, setOutputs] = useState<Array<{ id: string; name: string }>>([]),
    [midiEnabled, setMidiEnabled] = useState(WebMidi.enabled),
    [running, setRunning] = useState(false),
    [progress, setProgress] = useState(''),
    [error, setError] = useState(''),
    [warnedTakes, setWarnedTakes] = useState<Array<RunNote & { takeId: string }>>([]),
    /** Every take that was recorded, the latest last. */
    [recorded, setRecorded] = useState<Array<{ takeId: string; note: number }>>([]),
    [failedRetry, setFailedRetry] = useState<
      { takeId: string; note: number; messages: string[] } | undefined
    >(),
    /** A retry that review keeps although it needs another one, because the first take is gone. */
    [keptRetry, setKeptRetry] = useState<{ takeId: string; note: number } | undefined>(),
    [unfinishedNotes, setUnfinishedNotes] = useState<RunNote[]>([]),
    [inputResolutionRequired, setInputResolutionRequired] = useState(false),
    [checkEvidence, setCheckEvidence] = useState<CheckEvidence | undefined>(),
    [heardConfirmed, setHeardConfirmed] = useState(false);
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
    desiredAudioRef = useRef<string | null>(initial.audioDeviceId || null),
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
      desiredAudioRef.current = null;
      setInputResolutionRequired(false);
      invalidateCheck();
    }
  }, [audioSelectionVersion, invalidateCheck]);
  useEffect(() => {
    const desired = desiredAudioRef.current;
    if (!desired) return;
    if (audioDeviceId === desired) {
      desiredAudioRef.current = null;
      return;
    }
    if (!audioDevices.length) return;
    if (audioDevices.some((device) => device.deviceId === desired)) onAudioDeviceChange(desired);
    else {
      setInputResolutionRequired(true);
      onAudioDeviceChange('');
      setError('The saved audio input is unavailable. Choose an input before capture.');
    }
  }, [audioDeviceId, audioDevices, onAudioDeviceChange]);
  useEffect(() => {
    if (desiredAudioRef.current && audioDeviceId !== desiredAudioRef.current) return;
    routesRef.current = { ...routesRef.current, [profile]: { audioDeviceId, outputId, settings } };
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ profile, routes: routesRef.current } satisfies Preferences),
      );
    } catch {
      /* capture remains available */
    }
  }, [audioDeviceId, outputId, profile, settings]);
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
  const setNumber = (key: Exclude<keyof AutoSampleSettings, 'stopWhenFaded'>, value: number) =>
    setSettings((current) => ({ ...current, [key]: value }));
  const enableMidi = async () => {
    setError('');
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
        setError(
          midiApiAvailable()
            ? `${reason instanceof Error ? reason.message : 'MIDI permission was denied.'} To retry here, allow MIDI access for this site in the browser, then press Enable MIDI again. To continue without MIDI: ${manualAlternatives(guided)}`
            : `MIDI could not be turned on because this browser cannot send MIDI. Pressing Enable MIDI again in this browser will not help. ${manualAlternatives(guided)}`,
        );
    }
  };
  // End note and spacing choose the later range; every setting affecting the checked sound invalidates evidence.
  const routeKey = [
    profile,
    audioDeviceId,
    outputId,
    settings.channel,
    settings.velocity,
    settings.startNote,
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
  const checkReady = checkEvidence?.routeKey === routeKey && (!guided || heardConfirmed);
  const routeChosen = midiEnabled && !!outputId;
  useEffect(() => {
    onConnectionReadyChange?.(routeChosen);
  }, [onConnectionReadyChange, routeChosen]);
  // A note is missing until it was recorded. Another take or zone on its key does not change that:
  // a take that sounds an octave off may have been moved there.
  const missingNotes = unfinishedNotes;
  useEffect(() => {
    onUnfinishedCountChange?.(missingNotes.length);
  }, [onUnfinishedCountChange, missingNotes.length]);
  const describeNote = (note: number) => {
    const name = noteLabel?.(note);
    return name ? `${name} (MIDI ${note})` : `MIDI note ${note}`;
  };
  // A retry belongs to one take and sends its note again, whatever key the take is on by now. While
  // that take is in review, only that take is replaced. Once it was removed, the note is recorded as
  // a new take, unless another take of it is there already. Adding that one, or a take of the same
  // note that was recorded later, settles the matter.
  const retries = warnedTakes.reduce<Retry[]>((all, { takeId, note, run }) => {
    const take = reviewTakes?.find(({ id }) => id === takeId),
      since = recorded.slice(recorded.findIndex((other) => other.takeId === takeId));
    if (appliedTakeIds?.includes(takeId)) return all;
    if (take) all.push({ takeId, note, run, replacedBytes: take.bytes, position: take.position });
    else if (!reviewTakes) all.push({ takeId, note, run, replacedBytes: 0 });
    else if (since.some((other) => other.note === note && appliedTakeIds?.includes(other.takeId)))
      return all;
    else if (
      ![...reviewTakes.map((other) => other.sentNote), ...all.map((retry) => retry.note)].includes(
        note,
      )
    )
      all.push({ takeId, note, run });
    return all;
  }, []);
  /** Told apart only when the same note is missing in several runs. The earliest is the first. */
  const missingRuns = ({ note }: RunNote) =>
      missingNotes
        .filter((other) => other.note === note)
        .map(({ run }) => run)
        .sort((a, b) => a - b),
    describeMissing = (missing: RunNote) => {
      const runs = missingRuns(missing);
      return `${describeNote(missing.note)}${runs.length > 1 ? `, run ${runs.indexOf(missing.run) + 1} of ${runs.length}` : ''}`;
    };
  const describeRetry = ({ note, position }: Retry) =>
    `${describeNote(note)}${position ? ` (take ${position} in review)` : ''}`;
  // Only as long as the tray shows it like this.
  const kept = keptRetry && reviewTakes?.find(({ id }) => id === keptRetry.takeId),
    keptText =
      keptRetry && (!reviewTakes || (kept && !kept.selected))
        ? `The new attempt for ${describeNote(keptRetry.note)} needs another retry. It waits in review and is not selected.`
        : '';
  const openRetries = retries.map(({ takeId }) => takeId).join('|');
  useEffect(() => {
    onOpenRetriesChange?.(openRetries ? openRetries.split('|') : []);
  }, [onOpenRetriesChange, openRetries]);
  const begin = async (
    onlyNote?: number,
    {
      retry,
      missing,
      checkSound = false,
    }: { retry?: Retry; missing?: RunNote; checkSound?: boolean } = {},
  ) => {
    if (samplerRef.current || stopOperationRef.current) return;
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
      run = (retry ?? missing)?.run ?? ++lastRun,
      runId = ++runIdRef.current,
      evidenceGeneration = evidenceGenerationRef.current,
      runRouteKey = routeKey;
    runTakeCountRef.current = 0;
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
        range: onlyNote === undefined && noteCount === notes.length ? settings : undefined,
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
      notes = onlyNote === undefined ? validateAutoSampleSettings(settings) : [onlyNote];
      // The real rate is only known once the input is open; `admit` below decides then.
      const refused = refusal(undefined, notes.length);
      if (refused && checkSound) throw new Error(refused);
      if (!checkSound) {
        // A retry keeps the key of its take, and a note that is missing gets a key in review when its
        // own is taken. A new range or note has to fit from the start.
        const conflict =
          retry || missing ? undefined : notes.find((note) => existingRoots.includes(note));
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
            'Check sound first: play a test note, listen to the test recording, and confirm the intended instrument before recording with the current settings.',
          );
      }
      if (inputResolutionRequired || desiredAudioRef.current)
        throw new Error('Choose an audio input after the saved device could not be found.');
      if (!midiEnabled)
        throw new Error('Enable MIDI from this panel before starting automatic capture.');
      const output = WebMidi.getOutputById(outputId);
      if (!output || output.state !== 'connected')
        throw new Error('Choose a connected MIDI output before starting.');
      lease = midiRoutes.acquire(outputId, 'autosampling');
      if (!lease) throw new Error('This MIDI output is busy with track capture.');
      pendingNotesRef.current = checkSound || retry ? [] : notes.map((note) => ({ note, run }));
      const earlierUnfinished = unfinishedNotes;
      if (onlyNote === undefined) setUnfinishedNotes([]);
      if (!checkSound) {
        setFailedRetry(undefined);
        setKeptRetry(undefined);
      }
      barrier = createCleanupBarrier();
      leaseRef.current = lease;
      cleanupBarrierRef.current = barrier;
      setRunning(true);
      onRunningChange(true);
      setPassing(`Preparing ${describeNote(notes[0])}...`);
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
                ? `Waiting for the input to become quiet before ${describeNote(note)}...`
                : `Recording ${describeNote(note)}...`,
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
          runTakeCountRef.current += 1;
          failedAgain = !!retry && !result.selected;
          if (replacing && failedAgain) {
            setFailedRetry({
              takeId: retry.takeId,
              note: result.rootNote,
              messages: result.warnings,
            });
            return;
          }
          // Only now is the note recorded, and only for this run.
          const others = (other: RunNote) => !isSame(other, { note: result.rootNote, run });
          pendingNotesRef.current = pendingNotesRef.current.filter(others);
          setUnfinishedNotes((current) => current.filter(others));
          if (failedAgain) setKeptRetry({ takeId: result.take.id, note: result.rootNote });
          onTake({ ...result, run }, replacing ? retry.takeId : undefined);
          setRecorded((current) => [...current, { takeId: result.take.id, note: result.rootNote }]);
          setWarnedTakes((current) => [
            ...current.filter(({ takeId }) => takeId !== retry?.takeId),
            ...(result.selected ? [] : [{ takeId: result.take.id, note: result.rootNote, run }]),
          ]);
        },
        onProgress: (completed, total, note) => {
          if (runId !== runIdRef.current || checkSound) return;
          if (!failedAgain)
            setProgress(`Recorded ${completed} of ${total}: ${describeNote(note)}.`);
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
      await sampler.run(settings, audioDeviceId, onlyNote);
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
        setCheckEvidence(pendingCheck);
        setHeardConfirmed(false);
        setProgress(
          `Sound check passed on ${describeNote(pendingCheck.rootNote)}: ${pendingCheck.level}. ${pendingCheck.notices.map((notice) => `${notice} `).join('')}Listen to the test recording and confirm what you heard.`,
        );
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
      if (outputId && WebMidi.getOutputById(outputId)?.state !== 'connected') {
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
  }, [invalidateCheck, midiEnabled, outputId, refreshOutputs, stop]);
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
    routesRef.current = {
      ...routesRef.current,
      [profile]: { audioDeviceId: desiredAudioRef.current ?? audioDeviceId, outputId, settings },
    };
    const route = routesRef.current[next];
    setProfile(next);
    setOutputId(route.outputId);
    setSettings(route.settings);
    desiredAudioRef.current =
      route.audioDeviceId && route.audioDeviceId !== audioDeviceId ? route.audioDeviceId : null;
    setInputResolutionRequired(false);
    if (!route.audioDeviceId) onAudioDeviceChange('');
    else if (
      route.audioDeviceId === audioDeviceId ||
      audioDevices.some((device) => device.deviceId === route.audioDeviceId)
    )
      onAudioDeviceChange(route.audioDeviceId);
    else {
      setInputResolutionRequired(true);
      onAudioDeviceChange('');
      setError('The saved audio input is unavailable. Choose an input before capture.');
    }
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
    showCapture = !guided || guidedStep === 'capture',
    showReview = guided && guidedStep === 'review';
  const hasEvidence = checkEvidence?.routeKey === routeKey,
    lastNote = notes[notes.length - 1];
  /** Going back to review only shows what is there, so it needs no valid sound check. */
  const returnToReview = () => {
    onStopAudition();
    onGuidedStepChange?.('review');
  };
  const continueWithRetries = retries.length > 0 || missingNotes.length > 0;
  const holdField = (
    <NumberField
      label="Hold duration"
      hint="seconds each note is held"
      value={settings.holdSeconds}
      min={0}
      max={17.9}
      step={0.05}
      disabled={running}
      set={(value) => setNumber('holdSeconds', value)}
    />
  );
  const timingFields = (
    <>
      <NumberField
        label="Release tail"
        hint={
          settings.stopWhenFaded
            ? 'longest time to record after release, in seconds'
            : 'seconds recorded after release'
        }
        value={settings.tailSeconds}
        min={0}
        max={17.9}
        step={0.05}
        disabled={running}
        set={(value) => setNumber('tailSeconds', value)}
      />
      <NumberField
        label="Between-note settling"
        hint="seconds between notes"
        value={settings.settleSeconds}
        min={0}
        max={5}
        step={0.05}
        disabled={running}
        set={(value) => setNumber('settleSeconds', value)}
      />
      <NumberField
        label="Audio readiness timeout"
        hint="seconds to wait for the input"
        value={settings.readinessTimeoutSeconds}
        min={0.1}
        max={10}
        step={0.1}
        disabled={running}
        set={(value) => setNumber('readinessTimeoutSeconds', value)}
      />
    </>
  );
  const emphasis = (primary: boolean) =>
    primary ? { className: 'studio-button-primary' } : { style: button };
  return (
    <fieldset
      data-studio-automatic-panel
      data-initial-focus={props.initialFocus ? 'true' : undefined}
      tabIndex={-1}
      hidden={guidedStep === 'finish'}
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
                value={outputId}
                disabled={!midiEnabled || running}
                onChange={(event) => setOutputId(event.target.value)}
                style={{ ...button, width: '100%' }}
              >
                <option value="">{midiEnabled ? 'Choose output' : 'Enable MIDI first'}</option>
                {outputs.map((output) => (
                  <option key={output.id} value={output.id}>
                    {output.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="studio-action-row">
            <button
              type="button"
              onClick={() => void enableMidi()}
              disabled={running || midiEnabled || previewActive}
              {...emphasis(!midiEnabled)}
            >
              {midiEnabled ? 'MIDI enabled' : 'Enable MIDI'}
            </button>
          </div>
          {!midiEnabled && !midiApiAvailable() && (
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
                value={settings.channel}
                min={1}
                max={16}
                step={1}
                disabled={running}
                set={(value) => setNumber('channel', value)}
              />
              <NumberField
                label="Velocity"
                value={settings.velocity}
                min={1}
                max={127}
                step={1}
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
              {setupSteps[profile].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p>
              The check measures the sound that comes back but cannot identify the instrument, and
              this app does not play the incoming sound while it records. Listen to the test
              recording and confirm it yourself.
            </p>
          </details>
          <h4>2. Check</h4>
          <p>
            <strong>Play a test note</strong> sends one note to your instrument and records what
            comes back{guided ? '' : '; it uses the start note'}.{' '}
            <strong>Listen to test recording</strong> plays that recording on this computer and does
            not play your instrument again.
          </p>
          {guided && (
            <div className="studio-guided-fields">
              <NumberField
                label="Test note"
                inputLabel="Start note"
                hint={noteLabel?.(settings.startNote)}
                value={settings.startNote}
                min={0}
                max={127}
                step={1}
                disabled={running}
                set={(value) => setNumber('startNote', value)}
              />
            </div>
          )}
          <div className="studio-action-row">
            <button
              type="button"
              onClick={() => void begin(settings.startNote, { checkSound: true })}
              disabled={running || disabled || previewActive}
              {...emphasis(guided && midiEnabled && !hasEvidence)}
            >
              Play a test note
            </button>
            {guidedStep === 'connect' && (
              <button type="button" onClick={() => void stop()} disabled={!running} style={button}>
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
          {(guided || profile !== 'custom') && (
            <p role="status">
              {checkReady
                ? 'Sound check confirmed for the current settings.'
                : guided
                  ? 'Before recording: play a test note, listen to the test recording, and confirm you heard the intended instrument. Changing the connection or these settings asks for a new check.'
                  : 'A sound check is required before recording a range with a saved routing example.'}
            </p>
          )}
          {guided && (
            <div className="studio-guided-actions">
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
      {showCapture && (
        <section aria-labelledby={guided ? 'guided-capture-heading' : undefined}>
          {guided ? <h3 id="guided-capture-heading">Record</h3> : <h4>3. Record</h4>}
          <p>
            Choose the lowest and highest note and how far apart the recorded notes are. Each note
            is played on your instrument and recorded in turn.
          </p>
          <div className="studio-guided-fields">
            <NumberField
              label="Start note"
              hint={noteLabel?.(settings.startNote)}
              value={settings.startNote}
              min={0}
              max={127}
              step={1}
              disabled={running}
              set={(value) => setNumber('startNote', value)}
            />
            <NumberField
              label="End note"
              hint={noteLabel?.(settings.endNote)}
              value={settings.endNote}
              min={0}
              max={127}
              step={1}
              disabled={running}
              set={(value) => setNumber('endNote', value)}
            />
            <NumberField
              label="Note step"
              hint="semitones between notes"
              value={settings.step}
              min={1}
              max={127}
              step={1}
              disabled={running}
              set={(value) => setNumber('step', value)}
            />
            {holdField}
          </div>
          <p data-studio-range-summary>
            {lastNote === undefined ? (
              'This note range is not valid yet. The start note must not be higher than the end note.'
            ) : (
              <>
                Records {notes.length} note{notes.length === 1 ? '' : 's'} from{' '}
                {describeNote(notes[0])} to {describeNote(lastNote)}, every {settings.step} semitone
                {settings.step === 1 ? '' : 's'}.{' '}
                {settings.stopWhenFaded
                  ? `Each take ends when the sound has faded, or after ${settings.tailSeconds} seconds of release tail. At most about ${captureSeconds.toFixed(0)} seconds, plus the wait for quiet before each note.`
                  : `About ${captureSeconds.toFixed(1)} seconds, plus a short wait for the audio input before each note.`}
              </>
            )}
            {notes.length > AUTO_SAMPLE_LIMITS.notes &&
              ` Automatic recording is limited to ${AUTO_SAMPLE_LIMITS.notes} notes; narrow the range or use a larger note step.`}
          </p>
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
          {guided && !checkReady && (
            <p role="alert">
              The sound check is no longer valid for these settings. Return to Connect and check
              again.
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
            <button
              type="button"
              onClick={() => void begin()}
              disabled={running || disabled || previewActive || (guided && !checkReady)}
              {...emphasis(midiEnabled && !running)}
            >
              Start automatic recording
            </button>
            <button
              type="button"
              onClick={() => void stop()}
              disabled={!running}
              {...emphasis(running)}
            >
              Stop automatic recording
            </button>
            <button
              type="button"
              onClick={() => void begin(settings.startNote)}
              disabled={running || disabled || previewActive || (guided && !checkReady)}
              style={button}
            >
              Record first note only
            </button>
            {!guided &&
              retries.map((retry) => (
                <button
                  key={retry.takeId}
                  type="button"
                  onClick={() => void begin(retry.note, { retry })}
                  disabled={running || disabled || previewActive}
                  style={button}
                >
                  Retry {describeRetry(retry)}
                </button>
              ))}
          </div>
          <p>
            Stop ends the note being played and keeps the takes that already finished. The note in
            progress is not kept.
          </p>
          {!guided && retries.length > 0 && (
            <p>
              A take that came back silent or clipped can be retried on its own. The first take
              stays in review until a retry comes back clean.
            </p>
          )}
        </section>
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
            <button type="button" onClick={() => void stop()} disabled={!running}>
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
          The new attempt for {describeNote(failedRetry.note)} was not used, and the first take
          stays in review. {failedRetry.messages.join(' ')}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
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
}) {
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
        style={{ ...button, width: '100%' }}
      />
      {hint && <small style={{ display: 'block' }}>{hint}</small>}
    </label>
  );
}
