import { audioContextManager } from '../../utils/audioContext';
import { SampleSectionPicker } from './SampleSectionPicker';
import { normalizeSection, type SampleSection } from '../../utils/sampleSection';
import { NoteSuggestion } from './NoteSuggestion';
import { HeardNote, SharedNotes } from './HeardNotes';
import { PadTake } from './PadTake';
import { DraftNumberInput } from './DraftNumberInput';
import { UndoLossWarning } from './UndoLossWarning';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import captureWorkletUrl from '../../audio/recording/captureProcessor.ts?worker&url';
import {
  CaptureSession,
  RECORDING_LIMITS,
  type CaptureStatus,
  type SessionTake,
} from '../../audio/recording/captureSession';
import { InputLevel } from '../../audio/recording/inputLevel';
import { closeContext } from '../../audio/recording/closeContext';
import {
  OTHER_PROJECT_OPENED,
  prepareRecordingApplication,
  placesForTakes,
  proposeUnusedRootNotes,
  type RecordingTarget,
} from '../../utils/recordingApplication';
import { useAppContext, type DrumSample, type MultisampleFile } from '../../context/AppContext';
import { isInTopDialog, useOwnedDialog } from '../../hooks/useOwnedDialog';
import { RecorderReservation, type EndUse } from '../../audio/recording/recordingLease';
import { severalSounds } from '../../audio/recording/severalSounds';
import { useSeveralSounds } from '../../hooks/useSeveralSounds';
import { SoundRunSummary } from './SoundRunSummary';
import {
  AutoSamplingPanel,
  SoundSource,
  type OpenNotes,
  type AudioDevice,
  type RecordAgain,
} from './AutoSamplingPanel';
import { AdvancedSection } from './AdvancedSection';
import type {
  AutoCaptureCallbacks,
  AutoCaptureRequest,
  AutoSampleResult,
  TakeDiagnostic,
} from '../../audio/recording/autoSampler';
import { planProjectAudioCapacity } from '../../utils/audioSlicing';
import { chosenZoneText, fullInstrument, locateChosenZone } from '../../utils/multisampleZones';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { midiNoteToString } from '../../utils/audio';
import { capital, DRUM_LAYOUT, namedPad, padName } from '../../utils/drumLayout';
import { replaceBlockedText } from '../../utils/drumPlaces';
import {
  DRUM_PADS,
  asDecided,
  decidePad,
  decidePads,
  decisionsNow,
  onPadsNow,
  padConflictText,
  padSound,
  type PadDecision,
  type PadDestination,
} from '../../utils/drumPads';
import { compareWithSentNote, type NoteComparison } from '../../utils/heardNote';
import {
  believedComparison,
  correctionKeys,
  heardCause,
  heardAndSent,
  keyConflictText,
  makeRoom,
  movedText,
  moveToKeys,
  notesText,
  onKey,
  runsOf,
  sharedDifferences,
  wrongKey,
  wrongKeyText,
  wrongKeysText,
  type Correction,
  type SentTake,
} from '../../utils/heardNoteCorrection';

/** What the window opens for. The app plays the notes of a kit or an instrument; one sound is played by hand. */
export type RecordingStart = 'kit' | 'instrument' | 'one';
interface Props {
  isOpen: boolean;
  onClose: () => void;
  instrument: 'drum' | 'multisample';
  target: RecordingTarget;
  start: RecordingStart;
  /** What gets the focus once the recordings were added and the window has closed. */
  returnRef?: RefObject<HTMLElement | null>;
}
interface ReviewTake extends SessionTake {
  section?: SampleSection;
  name: string;
  nameGiven: SentTake['nameGiven'];
  selected: boolean;
  rootNote: number;
  noteConfirmed?: boolean;
  diagnostics?: TakeDiagnostic[];
  /** The note that was sent for an automatic take. Never changes, unlike its key `rootNote`. */
  sentNote?: number;
  /** What was heard, and in exactly which audio. */
  heard?: { audioBuffer: AudioBuffer; section?: SampleSection; result: NoteComparison };
  /** The recording run of an automatic take, which its retries belong to as well. */
  run?: number;
  /** The user chose the key by hand: `now` for this audio, `before` for what a retry replaced. */
  keyChosen?: SentTake['keyChosen'];
  /** The app put the take on this free key, because its own was taken. */
  provisional?: boolean;
  /** The drum pad that an automatic take is meant for, as it is decided now. */
  pad?: PadDestination;
  /** The note that was played for that pad. It says nothing about a key, unlike `sentNote`. */
  playedNote?: number;
}
type Resolution = '' | 'replace' | 'choose-empty' | 'choose-free' | 'cancel';
const box: React.CSSProperties = {
  border: '1px solid var(--color-border-medium, #bbb)',
  borderRadius: 6,
  padding: 10,
};
const button: React.CSSProperties = {
  minHeight: 44,
  padding: '0.5rem 0.75rem',
  border: '1px solid var(--color-border-medium, #bbb)',
  borderRadius: 4,
  background: 'var(--color-bg-primary, #fff)',
  color: 'inherit',
};
/** Turned off for a moment. Unlike a disabled button it keeps the focus. */
const pausedButton = (paused: boolean) =>
  paused ? { 'aria-disabled': true, 'data-paused': true } : {};
const emphasis = (primary: boolean) =>
  primary ? { className: 'studio-button-primary' } : { style: button };
const stateText: Record<CaptureStatus['state'], string> = {
  idle: 'off',
  closed: 'off',
  'requesting-permission': 'waiting for permission',
  monitoring: 'on and ready',
  armed: 'waiting for sound',
  recording: 'recording',
  'waiting-for-quiet': 'recorded, waiting for quiet',
  'capacity-full': 'recording space is full',
  stopped: 'stopped',
  error: 'problem, see the message below',
};
/** A take in review is counted with the stored copy that adding it will need. */
function takeBytes(take: SessionTake) {
  return 2 * take.frames * take.channels * 4 + 24;
}
const UNCLEAR: NoteComparison = { kind: 'unclear' };
/** The answer for the audio and section that the take has now, if there is one yet. */
function heardIn(take: ReviewTake): NoteComparison | undefined {
  const { diagnostics, heard } = take;
  return believedComparison(
    diagnostics?.map(({ kind }) => kind),
    heard?.audioBuffer === take.audioBuffer && heard.section === take.section
      ? heard.result
      : undefined,
  );
}
const asSent = (take: ReviewTake): SentTake => ({
  id: take.id,
  name: take.name,
  nameGiven: take.nameGiven,
  rootNote: take.rootNote,
  sentNote: take.sentNote,
  comparison: heardIn(take),
  run: take.run,
  keyChosen: take.keyChosen,
  keyOpen: !take.noteConfirmed,
  provisional: take.provisional,
});
/** A key that the user gave by hand. */
const byHand = { noteConfirmed: true, keyChosen: 'now', provisional: false } as const;
const namedByApp = (name: string) => ({ name, nameGiven: 'app' }) as const;
/** A provisional key is held by nobody, and neither is that of a zone that is not exported. */
const isKeyTaken = (
  note: number,
  takes: readonly ReviewTake[],
  zones: readonly { rootNote: number; included?: boolean }[],
) =>
  takes.some((take) => !take.provisional && take.rootNote === note) ||
  zones.some((zone) => zone.included !== false && zone.rootNote === note);
/**
 * Why the selected takes cannot all go on their pads now. `openedFor` is the pad that the first take
 * without one of its own goes to.
 */
function padProblem(
  takes: readonly ReviewTake[],
  pads: readonly DrumSample[],
  openedFor: number | undefined,
) {
  const selected = takes.filter((take) => take.selected),
    byHand = openedFor !== undefined && selected.some((take) => !take.pad);
  return padConflictText(
    selected.flatMap(({ pad }) => (pad ? onPadsNow(pad, pads) : [])),
    pads,
    byHand ? [openedFor] : [],
  );
}
const isUnheard = (take: ReviewTake) => take.sentNote !== undefined && !heardIn(take);
const NO_OPEN_NOTES: OpenNotes = { retries: [], missing: [], silent: [], unheard: [] };
const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** Pads without a sound are normal, but they are named, so that nobody looks for them later. */
const silentText = ({ silent }: OpenNotes) =>
  silent.length ? `${capital(silent.join(', '))} stayed silent.` : '';
/** Why the window stays after recordings were added. */
function leftText(takes: number, { retries, missing, unheard }: OpenNotes) {
  const again = [...missing, ...retries.map(({ text }) => text), ...unheard];
  return (
    [
      takes && `${counted(takes, 'recording')} ${takes === 1 ? 'is' : 'are'} still here.`,
      again.length && `Still to be recorded: ${[...new Set(again)].join('; ')}.`,
    ]
      .filter(Boolean)
      .join(' ') || 'Nothing is left to do here.'
  );
}
/** How long the browser gets to tell which inputs there are, for which it needs no one. */
const LIST_WAIT_MS = 4_000;
const inputsOfBrowser = async (): Promise<AudioDevice[] | undefined> =>
  (await navigator.mediaDevices?.enumerateDevices?.())
    ?.filter((item) => item.kind === 'audioinput')
    .map((item, index) => ({
      deviceId: item.deviceId,
      label: item.label || 'Input ' + (index + 1),
      groupId: item.groupId,
      named: !!item.label,
    }));
/** The longest recording by hand, in seconds. */
const LONGEST = 20,
  usualTrigger = { thresholdDb: -30, hysteresisDb: 6, preRoll: 0.25, silenceStop: 0.5 };

export function RecordingModal({
  isOpen,
  onClose,
  instrument,
  target,
  start: startWith,
  returnRef,
}: Props) {
  const { state, dispatch } = useAppContext();
  const [devices, setDevices] = useState<AudioDevice[]>([]),
    [deviceId, setDeviceId] = useState(''),
    /** How often an input was chosen by hand since the recorder was opened. */
    [audioSelectionVersion, setAudioSelectionVersion] = useState(0),
    /** Inputs were connected or unplugged, and the browser has not told yet which there are. */
    [inputsChanging, setInputsChanging] = useState(false),
    /** How often it did not tell in time. “Default input” may be another one since then. */
    [inputsUntold, setInputsUntold] = useState(0);
  const [mode, setMode] = useState<'manual' | 'sound'>('manual'),
    [thresholdDb, setThresholdDb] = useState(usualTrigger.thresholdDb),
    [hysteresisDb, setHysteresisDb] = useState(usualTrigger.hysteresisDb);
  const [preRoll, setPreRoll] = useState(usualTrigger.preRoll),
    [silenceStop, setSilenceStop] = useState(usualTrigger.silenceStop),
    [durationLimit, setDurationLimit] = useState(LONGEST);
  const [level] = useState(() => new InputLevel()),
    /** Its level and its length are older than those of `level`, which draws them by itself. */
    [status, setInputStatus] = useState<CaptureStatus>({ state: 'idle' }),
    setStatus = useCallback(
      (value: CaptureStatus) => {
        if (level.show(value)) setInputStatus(value);
      },
      [level],
    ),
    [error, setError] = useState(''),
    [feedback, setFeedback] = useState(''),
    /** What the app's notifications announce as well. It is shown here, but not announced twice. */
    [announcedElsewhere, setAnnouncedElsewhere] = useState('');
  const [takes, setTakes] = useState<ReviewTake[]>([]),
    takesRef = useRef<ReviewTake[]>([]),
    [appliedTakeIds, setAppliedTakeIds] = useState<string[]>([]);
  const [resolution, setResolution] = useState<Resolution>(''),
    [applying, setApplying] = useState(false),
    /** The recording that can be heard, or is being prepared for it. */
    [playing, setPlaying] = useState<string | undefined>(),
    previewActive = playing !== undefined,
    /** The request of a recording that is about to start, from the press on, so that Stop can end it. */
    [startingRequest, setStartingRequest] = useState<number | undefined>(),
    [rangeActive, setAutomaticActive] = useState(false),
    [confirmDiscard, setConfirmDiscard] = useState(false);
  const { running: soundsRunning, summary: soundsSummary } = useSeveralSounds(),
    // A run can still be ending when the recorder is opened again.
    automaticActive = rangeActive || !!soundsRunning,
    /** Where to go once the recorder is closed. */
    openLibraryRef = useRef(false);
  /** A correction that was asked for and refused. */
  const [refusedKeys, setRefusedKeys] = useState<Correction | undefined>(),
    [heardAnnouncement, setHeardAnnouncement] = useState('');
  /** The added takes wait for an answer, because Undo could not keep what they replace. */
  const [question, setQuestion] = useState(false),
    /** The zone that the recorder was opened for has been replaced, so nothing is left to replace. */
    [targetUsed, setTargetUsed] = useState(false),
    /** Replace was chosen, and no longer holds because the takes or keys are different now. */
    [replaceDropped, setReplaceDropped] = useState(false),
    /** Takes that ended only because others were added. Nobody had reviewed them. */
    [lateTakeIds, setLateTakeIds] = useState<string[]>([]),
    busy = applying || question;
  /** Who plays the notes, once it is another than the window was opened for. */
  const [wayChosen, setWay] = useState<'auto' | 'one' | undefined>(),
    way = wayChosen ?? (startWith === 'one' ? 'one' : 'auto'),
    /** What the automatic way still knows of its notes is kept while they are played by hand. */
    [autoSeen, setAutoSeen] = useState(false),
    /** The recording whose name, section and key can be changed. */
    [changing, setChanging] = useState<string | undefined>(),
    /** Recordings were added, but not everything is done, so the window has stayed. */
    [added, setAdded] = useState(false),
    /** What the automatic recording still has to do. */
    [openNotes, setOpenNotesState] = useState<OpenNotes>(NO_OPEN_NOTES),
    /** The input is only open to be asked for, which is no recording. */
    [connecting, setConnecting] = useState(false);
  const /** The latest answer for each pad. It outlives the take or run that it was given for. */
    [padDecisions, setPadDecisions] = useState<readonly PadDecision[]>([]),
    /** Takes could not be added because of their pads. Shown for as long as that is so. */
    [padsRefused, setPadsRefused] = useState(false),
    padRefusalRef = useRef<HTMLParagraphElement>(null);
  const checkBytesRef = useRef(0),
    [, setCheckBytesState] = useState(0),
    setCheckBytes = useCallback((bytes: number) => {
      checkBytesRef.current = bytes;
      setCheckBytesState(bytes);
    }, []),
    openNotesRef = useRef(NO_OPEN_NOTES),
    setOpenNotes = useCallback((open: OpenNotes) => {
      openNotesRef.current = open;
      setOpenNotesState(open);
    }, []);
  const [reservation] = useState(() => new RecorderReservation()),
    reserveInput = useCallback(() => reservation.use(), [reservation]),
    /** For the input of the session. */
    endUseRef = useRef<EndUse | undefined>(undefined);
  const sessionRef = useRef<CaptureSession | undefined>(undefined),
    /** Counts the sessions, because only the last one speaks. It does not hold on to any audio. */
    lastSessionRef = useRef(0),
    previewRef = useRef<
      | { context: AudioContext; source: AudioBufferSourceNode; id: string; over: () => void }
      | undefined
    >(undefined),
    operationRef = useRef<string | undefined>(undefined),
    openQuestionRef = useRef<string | undefined>(undefined),
    /** The last recordings that were asked about. Their receipt says the same until the answer is taken. */
    askedRef = useRef<string | undefined>(undefined),
    replacingZoneRef = useRef(false),
    /** The take that Replace was chosen for, if there was one already. */
    replacingTakeRef = useRef<string | undefined>(undefined),
    /** The key that Replace was chosen for. */
    replacingRootRef = useRef<number | undefined>(undefined),
    generationRef = useRef(0),
    /** Counts how often the browser was asked for the inputs, because only the last answer counts. */
    listRequestRef = useRef(0),
    /** Since the first change of the inputs that is not answered. `over`: it is waited for no more. */
    changeRef = useRef<{ timer: number; over: boolean } | undefined>(undefined),
    applyGenerationRef = useRef(0),
    applyAbortRef = useRef<AbortController | undefined>(undefined),
    previewGenerationRef = useRef(0),
    pendingPreviewContextsRef = useRef(new Set<AudioContext>()),
    stateRef = useRef(state),
    padDecisionsRef = useRef(padDecisions);
  const dialogRef = useRef<HTMLElement>(null),
    discardRef = useRef<HTMLDivElement>(null),
    resumeRef = useRef<HTMLButtonElement>(null),
    closeRef = useRef<HTMLButtonElement>(null),
    addRef = useRef<HTMLButtonElement>(null),
    trayRef = useRef<HTMLHeadingElement>(null),
    /** Counts what the input was asked for, because only the last of it goes on. */
    inputRequestRef = useRef(0),
    /** Where the focus goes once a correction has taken its button away. */
    correctedRef = useRef<Correction | undefined>(undefined),
    announcedHeardRef = useRef({ audio: new WeakSet<AudioBuffer>(), takes: 0 }),
    leftRef = useRef<HTMLDivElement>(null),
    wasBusy = useRef(false),
    wasAsked = useRef(false);
  stateRef.current = state;
  padDecisionsRef.current = padDecisions;
  const updateTakes = useCallback((update: (current: ReviewTake[]) => ReviewTake[]) => {
    const next = update(takesRef.current);
    takesRef.current = next;
    setTakes(next);
  }, []);
  const noteLabel = useCallback(
    (note: number) => midiNoteToString(note, state.midiNoteMapping),
    [state.midiNoteMapping],
  );
  const noteLabelRef = useRef(noteLabel);
  noteLabelRef.current = noteLabel;
  const zoneCount = state.multisampleFiles.length;
  /** The one zone to replace, when that is not simply whatever is exported on the target's key. */
  const chosenZone = target.kind === 'multisample' && !targetUsed ? target.zone : undefined,
    located = chosenZone && locateChosenZone(state.multisampleFiles, chosenZone),
    currentZone = located && 'index' in located ? state.multisampleFiles[located.index] : undefined,
    targetRoot =
      target.kind === 'multisample' ? (currentZone?.rootNote ?? target.rootNote) : undefined;
  // Read when a take arrives, which may be long after the input was opened.
  const targetRootRef = useRef(targetRoot),
    targetUsedRef = useRef(false),
    resolutionRef = useRef(resolution);
  resolutionRef.current = resolution;
  targetRootRef.current = targetRoot;
  targetUsedRef.current = targetUsed;
  const openedForPad =
    target.kind === 'drum' && resolution !== 'choose-empty' ? target.padIndex : undefined;
  /** The pads that all ticked takes go to, whose sounds are replaced together. */
  const takenTogether = takes.flatMap(({ selected, pad }) =>
    selected ? ((pad ? pad.padIndex : openedForPad) ?? []) : [],
  );
  /** The pad is the place in the export of a sound that is shown elsewhere. */
  const targetUnseen =
    target.kind === 'drum' && target.padIndex !== undefined
      ? replaceBlockedText(state.drumSamples, { padIndex: target.padIndex }, takenTogether)
      : undefined;
  const occupied = useMemo(
    () =>
      target.kind === 'drum' && target.padIndex !== undefined
        ? state.drumSamples[target.padIndex]?.isLoaded || !!targetUnseen
        : target.kind === 'multisample' && target.zone
          ? !!chosenZone
          : target.kind === 'multisample' && target.rootNote !== undefined
            ? state.multisampleFiles.some(
                (file) => file.included !== false && file.rootNote === target.rootNote,
              )
            : false,
    [chosenZone, state.drumSamples, state.multisampleFiles, target, targetUnseen],
  );
  const openedForPadRef = useRef(openedForPad),
    padsNow =
      instrument === 'drum' ? padProblem(takes, state.drumSamples, openedForPad) : undefined;
  openedForPadRef.current = openedForPad;
  useEffect(() => {
    setPadDecisions((current) => decisionsNow(current, state.drumSamples));
  }, [state.drumSamples]);
  /**
   * One answer about the sounds on these pads now, for the kit and for the takes in review that have
   * a pad. Takes without one are not told to replace anything here: that is asked once more.
   */
  const decideAboutPads = (indices: number[], choice: PadDecision['choice'] | undefined) => {
    const pads = state.drumSamples;
    setPadDecisions((current) => decidePads(current, indices, pads, choice));
    updateTakes((current) =>
      current.map((take) =>
        take.pad && indices.includes(take.pad.padIndex) && padSound(pads, take.pad.padIndex)
          ? {
              ...take,
              pad: { ...take.pad, ...decidePad(take.pad.padIndex, pads, choice === 'replace') },
            }
          : take,
      ),
    );
    // The takes without a pad of their own ask again, when the sound they were to replace is kept.
    if (
      choice !== 'replace' &&
      target.kind === 'drum' &&
      target.padIndex !== undefined &&
      indices.includes(target.padIndex)
    )
      setResolution((current) => (current === 'replace' ? '' : current));
  };
  /**
   * The answer for the takes without a pad of their own. Replace here counts for the kit as well, but
   * not the other way round. It is taken back there when these takes go elsewhere after all.
   */
  const resolveTarget = (next: Resolution) => {
    if (target.kind === 'drum' && target.padIndex !== undefined) {
      if (next === 'replace') decideAboutPads([target.padIndex], 'replace');
      else if (resolution === 'replace') decideAboutPads([target.padIndex], undefined);
    }
    setReplaceDropped(false);
    setResolution(next);
  };
  useEffect(() => {
    if (!padsNow) setPadsRefused(false);
    else if (padsRefused) padRefusalRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [padsNow, padsRefused]);
  /** A reason that lies in the pads goes when it no longer holds. Any other stays to be read. */
  const showRefusal = useCallback((reason: string) => {
    if (
      reason === padProblem(takesRef.current, stateRef.current.drumSamples, openedForPadRef.current)
    )
      setPadsRefused(true);
    else setError(reason);
  }, []);
  /** The target only matters for takes that have no pad of their own. */
  const asksTarget =
    !!occupied && (way === 'one' || takes.some((take) => take.selected && !take.pad));
  const supported =
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioContext !== 'undefined' &&
    typeof AudioWorkletNode !== 'undefined' &&
    window.isSecureContext !== false;
  const releasePreview = useCallback(async (clearActive: boolean) => {
    const owned = previewRef.current;
    previewRef.current = undefined;
    const pending = [...pendingPreviewContextsRef.current];
    pendingPreviewContextsRef.current.clear();
    if (clearActive) setPlaying(undefined);
    if (owned) {
      owned.over();
      owned.source.onended = null;
      try {
        owned.source.stop();
      } catch {
        /* ended */
      }
      owned.source.disconnect();
    }
    const closing = pending.map((context) => closeContext(context));
    if (owned) closing.push(closeContext(owned.context));
    await Promise.all(closing);
  }, []);
  const stopPreview = useCallback(async () => {
    previewGenerationRef.current += 1;
    await releasePreview(true);
  }, [releasePreview]);
  const dispose = useCallback(async () => {
    const owned = sessionRef.current,
      endUse = endUseRef.current;
    sessionRef.current = undefined;
    endUseRef.current = undefined;
    try {
      await owned?.dispose();
    } finally {
      endUse?.();
    }
  }, []);
  const close = useCallback(() => {
    generationRef.current += 1;
    applyGenerationRef.current += 1;
    applyAbortRef.current?.abort();
    applyAbortRef.current = undefined;
    operationRef.current = undefined;
    checkBytesRef.current = 0;
    setApplying(false);
    setAutomaticActive(false);
    setConfirmDiscard(false);
    void stopPreview();
    void dispose();
    onClose();
    if (!openLibraryRef.current) return;
    openLibraryRef.current = false;
    requestAnimationFrame(() =>
      window.dispatchEvent(new CustomEvent('opstudio-open-workspace', { detail: 'library' })),
    );
  }, [dispose, onClose, stopPreview]);
  const askToClose = useCallback(() => {
    if (
      takesRef.current.length ||
      automaticActive ||
      ['requesting-permission', 'armed', 'recording', 'waiting-for-quiet'].includes(status.state)
    ) {
      setConfirmDiscard(true);
      return;
    }
    close();
  }, [automaticActive, close, status.state]);
  const requestClose = useCallback(() => {
      openLibraryRef.current = false;
      askToClose();
    }, [askToClose]),
    /** Takes in review are asked about first, as always. */
    openLibrary = () => {
      openLibraryRef.current = true;
      askToClose();
    },
    /** Whatever was to come after closing does not come later either. */
    resume = useCallback(() => {
      openLibraryRef.current = false;
      setConfirmDiscard(false);
    }, []);
  /** The project that the recorder was opened in. A backup can finish opening while it is open. */
  const openedIn = useRef<number | undefined>(undefined),
    { projectGeneration = 0 } = state;
  if (!isOpen) openedIn.current = undefined;
  else openedIn.current ??= projectGeneration;
  const isOtherProject = openedIn.current !== projectGeneration;
  useOwnedDialog({ active: isOpen, dialogRef, onClose: requestClose });
  useOwnedDialog({
    active: isOpen && confirmDiscard,
    dialogRef: discardRef,
    onClose: resume,
  });
  const endChange = useCallback(() => {
    window.clearTimeout(changeRef.current?.timer);
    changeRef.current = undefined;
    setInputsChanging(false);
  }, []);
  /**
   * Asks the browser which inputs there are, and tells whether it has answered in time. An answer
   * that comes later still counts, unless it was asked again since.
   */
  const readInputs = useCallback(
    async (ask: () => Promise<AudioDevice[] | undefined>) => {
      const generation = generationRef.current,
        request = ++listRequestRef.current,
        isLast = () => generation === generationRef.current && request === listRequestRef.current;
      /** An empty list says nothing about a change, and neither does none. What was known stays. */
      const settle = (found?: AudioDevice[]) => {
        if (!isLast()) return;
        if (found && (found.length || !changeRef.current)) setDevices(found);
        if (changeRef.current && !changeRef.current.over && !found?.length)
          setInputsUntold((times) => times + 1);
        endChange();
      };
      let timer: number | undefined;
      const answered = await Promise.race([
        ask().then(
          (found) => {
            settle(found);
            return true;
          },
          () => {
            settle();
            return false;
          },
        ),
        new Promise<boolean>((resolve) => {
          timer = window.setTimeout(() => resolve(false), LIST_WAIT_MS);
        }),
      ]);
      window.clearTimeout(timer);
      return answered;
    },
    [endChange],
  );
  useEffect(() => {
    if (!isOpen) {
      applyGenerationRef.current += 1;
      applyAbortRef.current?.abort();
      applyAbortRef.current = undefined;
      operationRef.current = undefined;
      checkBytesRef.current = 0;
      setApplying(false);
      setAutomaticActive(false);
      setWay(undefined);
      setAutoSeen(false);
      setAudioSelectionVersion(0);
      void dispose();
      void stopPreview();
      return;
    }
    generationRef.current += 1;
    applyGenerationRef.current += 1;
    applyAbortRef.current?.abort();
    applyAbortRef.current = undefined;
    operationRef.current = undefined;
    checkBytesRef.current = 0;
    takesRef.current = [];
    setTakes([]);
    setStatus({ state: 'idle' });
    setError('');
    setFeedback('');
    setResolution('');
    setApplying(false);
    setAutomaticActive(false);
    setConfirmDiscard(false);
    setQuestion(false);
    setTargetUsed(false);
    setReplaceDropped(false);
    setLateTakeIds([]);
    setRefusedKeys(undefined);
    setPadsRefused(false);
    setPadDecisions([]);
    setHeardAnnouncement('');
    announcedHeardRef.current = { audio: new WeakSet(), takes: 0 };
    setChanging(undefined);
    setAdded(false);
    setOpenNotes(NO_OPEN_NOTES);
    setConnecting(false);
    const untold = () => setInputsUntold((times) => times + 1),
      changed = () => {
        if (changeRef.current?.over) untold();
        else if (!changeRef.current) {
          const change = { timer: 0, over: false };
          change.timer = window.setTimeout(() => {
            change.over = true;
            setInputsChanging(false);
            untold();
          }, LIST_WAIT_MS);
          changeRef.current = change;
          setInputsChanging(true);
        }
        void readInputs(inputsOfBrowser);
      };
    const answer = readInputs(inputsOfBrowser),
      request = listRequestRef.current;
    void answer.then((answered) => {
      // Those of an earlier visit may not be there any more.
      if (!answered && request === listRequestRef.current) setDevices([]);
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', changed);
    return () => {
      generationRef.current += 1;
      applyGenerationRef.current += 1;
      applyAbortRef.current?.abort();
      applyAbortRef.current = undefined;
      operationRef.current = undefined;
      navigator.mediaDevices?.removeEventListener?.('devicechange', changed);
      endChange();
      // However the recorder goes, nobody is left to answer its question.
      if (openQuestionRef.current)
        dispatch({
          type: 'WITHDRAW_UNDO_QUESTION',
          payload: { operationId: openQuestionRef.current },
        });
      openQuestionRef.current = undefined;
      void dispose();
      void stopPreview();
    };
  }, [dispatch, dispose, endChange, isOpen, readInputs, setOpenNotes, setStatus, stopPreview]);
  useEffect(() => {
    const receipt = state.recordingCommitResult;
    if (!operationRef.current || receipt?.operationId !== operationRef.current) return;
    if (receipt.status === 'undo-loss' && receipt.operationId === askedRef.current) return;
    operationRef.current = undefined;
    setApplying(false);
    if (receipt.status === 'undo-loss') {
      openQuestionRef.current = askedRef.current = receipt.operationId;
      setQuestion(true);
      return;
    }
    setQuestion(false);
    if (receipt.status === 'rejected') {
      const reason = receipt.error || 'The project changed. No recordings were added.';
      showRefusal(reason);
      setAnnouncedElsewhere(receipt.untold ? '' : reason);
      return;
    }
    if (replacingZoneRef.current) {
      setTargetUsed(true);
      setResolution('');
    }
    setReplaceDropped(false);
    const appliedIds = new Set(receipt.appliedIds || []);
    updateTakes((current) => current.filter((take) => !appliedIds.has(take.id)));
    setAppliedTakeIds((current) => [...current, ...appliedIds]);
    const { retries, missing, unheard } = openNotesRef.current;
    if (
      !takesRef.current.length &&
      // Help can be open above it. Its reader comes back to where it was opened.
      isInTopDialog(closeRef.current) &&
      !missing.length &&
      !unheard.length &&
      retries.every(({ takeId }) => appliedIds.has(takeId))
    ) {
      close();
      requestAnimationFrame(() => returnRef?.current?.focus());
      return;
    }
    const overflow = receipt.overflowCount || 0;
    setFeedback(
      `${counted(appliedIds.size, 'sound')} added${instrument === 'drum' && overflow ? `; ${overflow} kept without a pad` : ''}.`,
    );
    setAdded(true);
  }, [close, instrument, returnRef, showRefusal, state.recordingCommitResult, updateTakes]);
  useLayoutEffect(() => {
    if (question) wasAsked.current = true;
    if (busy) {
      wasBusy.current = true;
      return;
    }
    if (!wasBusy.current) return;
    // The question has gone, or the button that was pressed is disabled or has gone.
    // Help can be open above the recorder. It gives the focus back itself when it closes.
    const focused = document.activeElement;
    if (
      isInTopDialog(closeRef.current) &&
      (wasAsked.current ||
        !focused ||
        focused === document.body ||
        focused.matches(':disabled') ||
        !dialogRef.current?.contains(focused))
    )
      [leftRef, addRef, closeRef]
        .find(({ current }) => current && !current.matches(':disabled'))
        ?.current?.focus();
    wasBusy.current = wasAsked.current = false;
  }, [busy, question]);
  // Replace was agreed to for one take at one key. For anything else it has to be chosen again.
  useLayoutEffect(() => {
    if (!resolution || target.kind !== 'multisample') return;
    if (!occupied) {
      // Nothing is there any more to replace or to leave alone, and the choices have gone with it.
      setResolution('');
      setReplaceDropped(resolution === 'replace');
      return;
    }
    if (resolution !== 'replace') return;
    const first = takes.find((take) => take.selected),
      sameKey = targetRoot === replacingRootRef.current;
    if (first) replacingTakeRef.current ??= first.id;
    if (
      sameKey &&
      (!first || (first.id === replacingTakeRef.current && first.rootNote === targetRoot))
    )
      return;
    setResolution('');
    setReplaceDropped(true);
  }, [occupied, resolution, takes, target, targetRoot]);
  const projectAudio = useMemo(() => {
    try {
      const plan = planProjectAudioCapacity([...state.drumSamples, ...state.multisampleFiles], []);
      return {
        decodedBytes: plan.decodedBytes,
        archiveBytes: plan.projectedArchiveBytes,
        samples: plan.sampleCount,
      };
    } catch {
      // The project is over a limit already, so Apply would refuse any addition.
      return { decodedBytes: Infinity, archiveBytes: Infinity, samples: 0 };
    }
  }, [state.drumSamples, state.multisampleFiles]);
  const usage = useCallback(
    () => ({
      count: takesRef.current.length,
      bytes:
        checkBytesRef.current + takesRef.current.reduce((sum, take) => sum + takeBytes(take), 0),
    }),
    [],
  );
  const makeSession = (generation: number, onProblem: (reason: string) => void) => {
    const id = ++lastSessionRef.current;
    let failed = false;
    const session: CaptureSession = new CaptureSession({
      mediaDevices: navigator.mediaDevices,
      workletUrl: captureWorkletUrl,
      createContext: (rate) =>
        audioContextManager.createContext(rate ? { sampleRate: rate } : undefined),
      createWorkletNode: (context, options) =>
        new AudioWorkletNode(context, 'op-patchstudio-capture', options),
      capture: {
        mode,
        thresholdDb,
        hysteresisDb,
        preRollSeconds: preRoll,
        silenceSeconds: silenceStop,
        rearmSeconds: 0.25,
        maxSeconds: durationLimit,
      },
      getRetainedUsage: usage,
      onStatus: (value) => {
        // What went wrong stays on the screen while the input is cleaned up.
        if (generation !== generationRef.current || failed) return;
        // An input that was replaced can still be closing, also when the newer one has failed.
        if (id !== lastSessionRef.current) return;
        setStatus(value);
        if (value.state !== 'error') return;
        failed = true;
        // Nothing more can be recorded with it, so others may record as soon as it is closed.
        if (sessionRef.current === session) void dispose();
      },
      onError: (value) => {
        if (generation === generationRef.current) onProblem(value);
      },
      onTake: async (take) => {
        if (generation !== generationRef.current)
          throw new DOMException('Recording closed', 'AbortError');
        const existing = takesRef.current;
        if (existing.length >= 32) throw new Error('There is no room for more recordings.');
        let rootNote = 60,
          hasKey = true,
          name = `Recording ${existing.length + 1}`;
        if (!existing.length && openedForPadRef.current !== undefined)
          name = capital(DRUM_LAYOUT[openedForPadRef.current]?.name ?? name);
        if (instrument === 'multisample') {
          const explicitRoot =
              existing.length === 0 &&
              !targetUsedRef.current &&
              resolutionRef.current !== 'choose-free'
                ? targetRootRef.current
                : undefined,
            start = targetRootRef.current ?? 60;
          const proposed =
            explicitRoot ??
            proposeUnusedRootNotes(
              stateRef.current.multisampleFiles,
              1,
              start,
              existing.map((item) => item.rootNote),
            )[0];
          // A finished recording is never thrown away. Without a key it only waits in review.
          hasKey = proposed !== undefined;
          rootNote = proposed ?? start;
          if (explicitRoot !== undefined) name = noteLabelRef.current(rootNote);
          if (!hasKey && generation === generationRef.current)
            setError(
              'All keys are taken already. The recording is kept without a key, and is not ticked.',
            );
        }
        if (generation === generationRef.current) {
          // Apply is waiting for the recording to end. It adds what was reviewed before that.
          const late = !!applyAbortRef.current;
          if (late) setLateTakeIds((current) => [...current, take.id]);
          updateTakes((current) => [
            ...current,
            {
              ...take,
              ...namedByApp(name),
              selected: !late && hasKey,
              rootNote,
              noteConfirmed:
                instrument === 'drum' ||
                (hasKey && !targetUsedRef.current && targetRootRef.current === rootNote),
            },
          ]);
        }
      },
    });
    return session;
  };
  const makeAutomaticCapture = useCallback(
    (
      callbacks: AutoCaptureCallbacks,
      { maxSeconds, addsTake, held }: AutoCaptureRequest & { held?: ReturnType<typeof usage> },
    ) => {
      const generation = generationRef.current,
        id = ++lastSessionRef.current;
      return new CaptureSession({
        mediaDevices: navigator.mediaDevices,
        workletUrl: captureWorkletUrl,
        createContext: (rate) =>
          audioContextManager.createContext(rate ? { sampleRate: rate } : undefined),
        createWorkletNode: (context, options) =>
          new AudioWorkletNode(context, 'op-patchstudio-capture', options),
        capture: { mode: 'manual', preRollSeconds: 0, maxSeconds },
        getRetainedUsage: () => {
          const { count, bytes } = usage();
          return { count: count + (held?.count ?? 0), bytes: bytes + (held?.bytes ?? 0) };
        },
        addsTake,
        onStatus: (value) => {
          callbacks.onStatus(value);
          if (generation === generationRef.current && id === lastSessionRef.current)
            setStatus(value);
        },
        // The automatic sampling panel shows it, next to the notes it concerns.
        onError: callbacks.onError,
        onTake: callbacks.onTake,
        onSilence: callbacks.onSilence,
      });
    },
    [setStatus, usage],
  );
  const retainAutomaticTake = useCallback(
    (result: AutoSampleResult & { run: number; pad?: PadDestination }, replaces?: string) => {
      if (generationRef.current < 1) return;
      if (result.pad) {
        const others = takesRef.current.filter((take) => take.id !== replaces),
          replaced = takesRef.current.find((take) => take.id === replaces),
          // As it is decided by now, whatever was decided about the first take of a retry.
          pad = asDecided(
            replaced?.pad ?? result.pad,
            padDecisionsRef.current,
            stateRef.current.drumSamples,
          ),
          { padIndex } = pad;
        const review: ReviewTake = {
          ...result.take,
          ...namedByApp(
            pad.numbered ? noteLabel(result.rootNote) : capital(DRUM_LAYOUT[padIndex].name),
          ),
          ...(replaced && { name: replaced.name, nameGiven: replaced.nameGiven }),
          rootNote: 60,
          noteConfirmed: true,
          playedNote: result.rootNote,
          pad,
          run: result.run,
          diagnostics: result.diagnostics,
          // Which one of several takes goes on a pad is for the user to choose.
          selected:
            result.selected &&
            !others.some(
              (take) =>
                take.selected &&
                (take.pad ? take.pad.padIndex : openedForPadRef.current) === padIndex,
            ),
        };
        updateTakes((current) =>
          replaced
            ? current.map((take) => (take.id === replaces ? review : take))
            : [...current, review],
        );
        return;
      }
      const sentNote = result.rootNote,
        others = takesRef.current,
        zones = stateRef.current.multisampleFiles,
        replaced = others.find((take) => take.id === replaces),
        // A note can be recorded late, when another take or zone has been given its key.
        provisional = isKeyTaken(sentNote, others, zones);
      const review: ReviewTake = {
        ...result.take,
        sentNote,
        run: result.run,
        selected: result.selected,
        diagnostics: result.diagnostics,
        // The new recording takes the place of the old one on the key that it has by now.
        ...(replaced
          ? {
              name: replaced.name,
              nameGiven: replaced.nameGiven,
              rootNote: replaced.rootNote,
              noteConfirmed:
                replaced.noteConfirmed || (replaced.rootNote === sentNote && !replaced.provisional),
              keyChosen: replaced.keyChosen && 'before',
              provisional: replaced.provisional,
            }
          : {
              ...namedByApp(noteLabel(sentNote)),
              rootNote: sentNote,
              noteConfirmed: !provisional,
              provisional,
            }),
      };
      updateTakes((current) =>
        makeRoom(
          replaced
            ? current.map((take) => (take.id === replaces ? review : take))
            : [...current, review],
          zones,
        ),
      );
      if (replaces && !replaced)
        setFeedback('The recording to replace has changed, so the new one was added beside it.');
    },
    [noteLabel, updateTakes],
  );
  const changeAutomatic = useCallback(
    (running: boolean) => {
      setAutomaticActive(running);
      if (!running) return;
      setAdded(false);
      inputRequestRef.current += 1;
      // Manual recording can only have left a failed input behind. It is not part of this run.
      setError('');
      void dispose();
    },
    [dispose],
  );
  /** For a run of several sounds, like `changeAutomatic` for a range. */
  const prepareSounds = useCallback(async () => {
    inputRequestRef.current += 1;
    setError('');
    await dispose();
  }, [dispose]);
  const tellStuckNote = useCallback(
    (message: string) =>
      dispatch({
        type: 'ADD_NOTIFICATION',
        payload: {
          id: crypto.randomUUID(),
          type: 'error',
          title: 'A note may still be sounding',
          message,
        },
      }),
    [dispatch],
  );
  // The recorder was closed before its summary could say this.
  useEffect(() => {
    if (isOpen || instrument !== 'multisample' || !soundsSummary) return;
    const stuckNote = severalSounds.takeStuckNote();
    if (stuckNote) tellStuckNote(stuckNote);
  }, [instrument, isOpen, soundsSummary, tellStuckNote]);
  /** The same from an input that is open. It names none when it was closed meanwhile. */
  const listInputs = (session: CaptureSession) =>
    readInputs(async () => {
      const found = await session.enumerateInputs();
      return found.length ? found : inputsOfBrowser();
    });
  /** Opens the input. Gives the session when it is open and nothing else was asked for since. */
  const openInput = async (request: number, onProblem: (reason: string) => void) => {
    if (busy) return;
    if (!supported) {
      onProblem('Recording requires a supported browser on HTTPS; import an audio file instead.');
      return;
    }
    const generation = generationRef.current,
      applyGeneration = applyGenerationRef.current,
      isReplaced = () =>
        generation !== generationRef.current ||
        applyGeneration !== applyGenerationRef.current ||
        request !== inputRequestRef.current;
    setError('');
    await stopPreview();
    if (isReplaced()) return;
    await dispose();
    if (isReplaced()) return;
    let endUse: EndUse;
    try {
      endUse = reserveInput();
    } catch (reason) {
      onProblem((reason as Error).message);
      return;
    }
    const session = makeSession(generation, onProblem);
    sessionRef.current = session;
    endUseRef.current = endUse;
    const enabled = await session.enableInput(deviceId);
    if (generation !== generationRef.current) {
      await session.dispose();
      endUse();
      if (sessionRef.current === session) sessionRef.current = undefined;
      return;
    }
    return enabled && !isReplaced() ? session : undefined;
  };
  /** The same, with the names of the inputs, which are not needed to record. */
  const enable = async (request = ++inputRequestRef.current) => {
    const generation = generationRef.current,
      applyGeneration = applyGenerationRef.current,
      session = await openInput(request, setError);
    if (session) await listInputs(session);
    return generation === generationRef.current &&
      applyGeneration === applyGenerationRef.current &&
      request === inputRequestRef.current
      ? session
      : undefined;
  };
  /**
   * For automatic recording, which opens the input itself for each note. Here the browser asks once
   * and tells the names of the inputs. The input is closed again at once.
   */
  const connectSound = async () => {
    const generation = generationRef.current,
      request = ++inputRequestRef.current;
    let problem = 'The input was not opened.';
    setConnecting(true);
    try {
      const session = await openInput(request, (reason) => (problem = reason));
      if (!session) return problem;
      return (await listInputs(session))
        ? undefined
        : 'The browser did not tell which inputs there are. Try again, or reload the page.';
    } finally {
      // Whatever was asked for since has closed it already.
      if (request === inputRequestRef.current) await dispose();
      if (generation === generationRef.current) setConnecting(false);
    }
  };
  const begin = async (kind: 'start' | 'arm', request: number) => {
    const generation = generationRef.current,
      // Takes that are added meanwhile end every recording, also one that is about to begin.
      applyGeneration = applyGenerationRef.current,
      isReplaced = () =>
        generation !== generationRef.current ||
        applyGeneration !== applyGenerationRef.current ||
        request !== inputRequestRef.current;
    await stopPreview();
    if (isReplaced()) return;
    const session = sessionRef.current ?? (await enable(request));
    if (
      isReplaced() ||
      !session ||
      session !== sessionRef.current ||
      session.status.state === 'error'
    )
      return;
    try {
      if (kind === 'arm') session.arm();
      else session.start();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Recording could not start.');
    }
  };
  const start = async (kind: 'start' | 'arm') => {
    if (busy) return;
    // Known from the start, so that Stop ends it also while a take that played still closes.
    const request = ++inputRequestRef.current;
    setAdded(false);
    setStartingRequest(request);
    try {
      await begin(kind, request);
    } finally {
      setStartingRequest((current) => (current === request ? undefined : current));
    }
  };
  const stop = async () => {
    inputRequestRef.current += 1;
    setStartingRequest(undefined);
    const owned = sessionRef.current,
      endUse = endUseRef.current;
    if (!owned) return;
    await owned.stop();
    // Otherwise it is being disposed of, which ends the use as well.
    if (sessionRef.current !== owned) return;
    sessionRef.current = undefined;
    endUse?.();
  };
  /** Leads to what was recorded, so that it can be added with one more press. */
  const stopByHand = async () => {
    const before = takesRef.current.length;
    await stop();
    if (takesRef.current.length > before)
      requestAnimationFrame(() => {
        if (isInTopDialog(addRef.current) && !addRef.current?.disabled) addRef.current?.focus();
      });
  };
  /** The target and what was recorded are kept. An input that is on is turned off first. */
  const changeWay = () => {
    void stopPreview();
    if (way === 'auto') {
      setAutoSeen(true);
      setWay('one');
      return;
    }
    void disconnect();
    setError('');
    setWay('auto');
  };
  /** Unlike Stop, nothing that was recorded is waited for, because nothing was. */
  const disconnect = () => {
    inputRequestRef.current += 1;
    setStatus({ state: 'idle' });
    return dispose();
  };
  /** Tells whether it could be heard, once it has ended or was stopped. */
  const auditionBuffer = async (
    audioBuffer: AudioBuffer,
    id: string,
    section?: SampleSection,
  ): Promise<boolean> => {
    const generation = generationRef.current,
      previewGeneration = ++previewGenerationRef.current;
    setPlaying(id);
    await releasePreview(false);
    if (generation !== generationRef.current || previewGeneration !== previewGenerationRef.current)
      return false;
    if (
      sessionRef.current &&
      ['armed', 'recording', 'waiting-for-quiet'].includes(sessionRef.current.status.state)
    )
      await stop();
    if (generation !== generationRef.current || previewGeneration !== previewGenerationRef.current)
      return false;
    let context: AudioContext | undefined;
    try {
      context = audioContextManager.createContext();
      pendingPreviewContextsRef.current.add(context);
      await context.resume();
      pendingPreviewContextsRef.current.delete(context);
      if (
        generation !== generationRef.current ||
        previewGeneration !== previewGenerationRef.current
      ) {
        await closeContext(context);
        return false;
      }
      const source = context.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(context.destination);
      let over = () => {};
      const isOver = new Promise<void>((resolve) => (over = resolve)),
        owned = { context, source, id, over };
      source.onended = () => {
        if (previewRef.current !== owned) return;
        previewRef.current = undefined;
        source.onended = null;
        source.disconnect();
        setPlaying(undefined);
        owned.over();
        void owned.context.close().catch(() => undefined);
      };
      if (section) {
        const bounds = normalizeSection(audioBuffer, section);
        source.start(0, bounds.inPoint, bounds.outPoint - bounds.inPoint);
      } else source.start();
      previewRef.current = owned;
      await isOver;
      return true;
    } catch (reason) {
      if (context) {
        pendingPreviewContextsRef.current.delete(context);
        await closeContext(context);
      }
      if (
        generation === generationRef.current &&
        previewGeneration === previewGenerationRef.current
      )
        setError(reason instanceof Error ? reason.message : 'Preview could not start.');
      if (previewGeneration === previewGenerationRef.current) setPlaying(undefined);
      return false;
    }
  };
  const audition = (take: ReviewTake) => auditionBuffer(take.audioBuffer, take.id, take.section);
  /** Listens to the takes one after another, and never while anything is being recorded. */
  const isCapturing = ['armed', 'recording', 'waiting-for-quiet'].includes(status.state),
    active = isCapturing || status.state === 'requesting-permission',
    /** The input is on, or about to be, and stays on until it is turned off. */
    inputOn = active || ['monitoring', 'capacity-full'].includes(status.state),
    unheard =
      isOpen && !automaticActive && !active && !busy
        ? // Add waits for these.
          (takes.find((take) => take.selected && isUnheard(take)) ?? takes.find(isUnheard))
        : undefined,
    unheardId = unheard?.id,
    unheardAudio = unheard?.audioBuffer,
    unheardSection = unheard?.section,
    unheardNote = unheard?.sentNote;
  useEffect(() => {
    if (!unheardAudio || unheardNote === undefined) return;
    const controller = new AbortController(),
      { signal } = controller;
    void compareWithSentNote(unheardAudio, unheardNote, { section: unheardSection, signal })
      .catch(() => UNCLEAR)
      .then((result) => {
        if (signal.aborted) return;
        updateTakes((current) =>
          current.map((take) =>
            take.id === unheardId &&
            take.audioBuffer === unheardAudio &&
            take.section === unheardSection
              ? { ...take, heard: { audioBuffer: unheardAudio, section: unheardSection, result } }
              : take,
          ),
        );
      });
    return () => controller.abort();
  }, [unheardAudio, unheardId, unheardNote, unheardSection, updateTakes]);
  const sentTakes = useMemo(() => takes.map(asSent), [takes]),
    wrongTakes = takes.filter((take, index) => take.noteConfirmed && wrongKey(sentTakes[index])),
    sharedRuns = sharedDifferences(sentTakes),
    /** Wrong takes that no common correction is offered for. */
    otherWrong = wrongTakes.filter(
      (take) => !sharedRuns.some(({ run }) => run === take.run),
    ).length,
    severalRuns = runsOf(sentTakes).length > 1;
  /** The take that Replace puts into a chosen zone that is not exported, as Add does it. */
  const intoExcluded = (among: readonly ReviewTake[]) =>
    resolution === 'replace' && (currentZone ?? chosenZone)?.included === false
      ? among.find((take) => take.selected)?.id
      : undefined;
  /** For a take without a key: only how the sound differs, because the key it had is open. */
  const differenceText = (take: SentTake) => {
    const heard = heardAndSent(take);
    return heard?.semitones ? wrongKeyText(heard, heard.sentNote, noteLabel) : undefined;
  };
  /**
   * The key to propose for a take that has none. The one correction for its whole run goes before
   * it, so a take without an answer gets no estimate before the others were heard, only the picker.
   */
  const ownProposal = (take: ReviewTake) =>
    isUnheard(take)
      ? 'waiting'
      : sharedRuns.some(({ moving }) => moving.includes(take.id))
        ? 'nothing'
        : (heardAndSent(asSent(take))?.heardNote ??
          (takes.some((other) => other.run === take.run && isUnheard(other))
            ? 'nothing'
            : undefined));
  // Looked at again on every change, so the reason does not stay when it, or its proposal, has gone.
  const refusal = (() => {
    const refused = refusedKeys && 'take' in refusedKeys ? refusedKeys.take : undefined,
      own = takes.find(({ id }) => id === refused);
    if (own && !own.noteConfirmed && typeof ownProposal(own) === 'string') return undefined;
    const keys = refusedKeys && correctionKeys(sentTakes, refusedKeys),
      result =
        keys && moveToKeys(sentTakes, keys, state.multisampleFiles, noteLabel, intoExcluded(takes));
    return result && 'conflict' in result ? keyConflictText(result.conflict, noteLabel) : undefined;
  })();
  useEffect(() => {
    if (refusedKeys && !refusal) setRefusedKeys(undefined);
  }, [refusal, refusedKeys]);
  const correctKeys = (of: Correction) => {
    if (busy || automaticActive || active) return;
    // From what is there now: a second press, or a change just before this one, finds it corrected.
    const current = takesRef.current,
      among = current.map(asSent),
      keys = correctionKeys(among, of);
    if (!keys) return;
    const zones = stateRef.current.multisampleFiles,
      result = moveToKeys(current, keys, zones, noteLabel, intoExcluded(current));
    if ('conflict' in result) {
      setRefusedKeys(of);
      return;
    }
    const all = 'run' in of && sharedDifferences(among).find(({ run }) => run === of.run);
    setRefusedKeys(undefined);
    updateTakes(() =>
      result.takes.map((take) =>
        keys.has(take.id)
          ? {
              ...take,
              noteConfirmed: true,
              // Accepting what is not surely heard is a choice of the user.
              keyChosen: heardAndSent(asSent(take)) || 'run' in of ? undefined : 'now',
            }
          : take,
      ),
    );
    if (all) setFeedback(movedText(keys.size, all.semitones));
    correctedRef.current = of;
  };
  useLayoutEffect(() => {
    const corrected = correctedRef.current;
    correctedRef.current = undefined;
    if (!corrected || !isInTopDialog(closeRef.current)) return;
    const row =
      'take' in corrected &&
      [...(dialogRef.current?.querySelectorAll<HTMLElement>('[data-take-row]') ?? [])].find(
        ({ dataset }) => dataset.takeRow === corrected.take,
      );
    // What tells the new key now, or else the button that changes it.
    const next =
      row &&
      (row.querySelector<HTMLElement>('[data-corrected-take]') ??
        row.querySelector<HTMLElement>('[data-change]'));
    (next || trayRef.current)?.focus();
  }, [takes]);
  // Told once for all takes together: the selected ones when the last of them was listened to,
  // because they can be added then, and the others at the end.
  const listeningToSelected = takes.some((take) => take.selected && isUnheard(take)),
    stillListening = takes.some(isUnheard);
  useEffect(() => {
    const due = stillListening ? wrongTakes.filter(({ selected }) => selected) : wrongTakes;
    if (listeningToSelected || !due.length) {
      setHeardAnnouncement('');
      return;
    }
    // Behind the question nobody hears it. It is told when the recorder is back.
    if (confirmDiscard) return;
    const known = announcedHeardRef.current,
      fresh = due.filter(({ audioBuffer }) => !known.audio.has(audioBuffer));
    if (!fresh.length) {
      // Corrected or removed since then: what was told is no longer true.
      if (due.length !== known.takes) setHeardAnnouncement('');
      return;
    }
    fresh.forEach(({ audioBuffer }) => known.audio.add(audioBuffer));
    known.takes = due.length;
    setHeardAnnouncement(`${wrongKeysText(due.length)} Look at what was recorded.`);
  }, [confirmDiscard, listeningToSelected, stillListening, wrongTakes]);
  const confirmTakeNote = (id: string, rootNote: number) => {
    if (!Number.isInteger(rootNote) || rootNote < 0 || rootNote > 127) return;
    // The question about the key goes with its answer, unless everything of this recording is open.
    if (id !== changing) correctedRef.current = { take: id };
    updateTakes((current) =>
      makeRoom(
        current.map((take) =>
          take.id === id ? { ...onKey(take, rootNote, noteLabel), ...byHand } : take,
        ),
        stateRef.current.multisampleFiles,
      ),
    );
    if (
      occupied &&
      resolution === 'replace' &&
      target.kind === 'multisample' &&
      rootNote !== targetRoot &&
      // Only the first selected take goes into a chosen zone; another key for others is no change.
      (!chosenZone || takesRef.current.find((take) => take.selected)?.id === id)
    ) {
      setResolution('');
      setReplaceDropped(true);
    }
  };
  const confirmWithoutUndo = () => {
    if (!openQuestionRef.current) return;
    const operationId = openQuestionRef.current;
    // Nothing would answer a yes to a question that is gone.
    if (!state.undoQuestions?.some((open) => open.operationId === operationId))
      return backToReview();
    openQuestionRef.current = undefined;
    operationRef.current = operationId;
    setApplying(true);
    dispatch({ type: 'APPLY_WITHOUT_UNDO', payload: { operationId } });
  };
  const backToReview = () => {
    if (!openQuestionRef.current) return;
    const operationId = openQuestionRef.current;
    openQuestionRef.current = undefined;
    dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId } });
    setQuestion(false);
  };
  /**
   * The one division of the selected takes, for the text, the Add button and what it does: which
   * are added, and which stay in review, with any key, because there is no place for them.
   */
  const divideTakes = (replacing: boolean) => {
    const selected = takes.filter((take) => take.selected),
      places =
        instrument === 'multisample'
          ? placesForTakes(state.multisampleFiles.length, replacing ? 1 : 0)
          : Infinity;
    return { selected, adding: selected.slice(0, places), staying: selected.slice(places) };
  };
  /** Replacing is still possible, or chosen. Until it is ruled out the text tells what it does. */
  const mayReplace = !!occupied && resolution !== 'choose-free',
    isFull = !mayReplace && instrument === 'multisample' && !placesForTakes(zoneCount, 0);
  /** Automatic takes that are selected. They are added only after all of them were listened to. */
  const selectedSent = takes.filter((take) => take.selected && take.sentNote !== undefined),
    unheardSelected = selectedSent.filter(isUnheard).length;
  const apply = async () => {
    if (automaticActive || busy || unheardSelected) return;
    // Only what the dialog shows now is added. A take that is still being recorded ends below.
    const { selected, adding } = divideTakes(resolution === 'replace');
    if (!selected.length) return;
    if (isFull) {
      setError(fullInstrument(zoneCount).refusal);
      return;
    }
    if (instrument === 'multisample' && adding.some((take) => !take.noteConfirmed)) {
      setError('Confirm or choose the key of each recording that is ticked.');
      return;
    }
    if (asksTarget && !resolution) {
      setError('Choose first what happens to the sound that is there already.');
      return;
    }
    if (asksTarget && resolution === 'cancel') return;
    if (padsNow) {
      setError('');
      setFeedback('');
      setAnnouncedElsewhere('');
      setPadsRefused(true);
      return;
    }
    // What the dialog says at this moment is what gets agreed to. A later change is refused.
    const zone = resolution === 'replace' ? (currentZone ?? chosenZone) : undefined;
    const { projectGeneration = 0 } = state;
    const generation = generationRef.current,
      applyGeneration = ++applyGenerationRef.current;
    applyAbortRef.current?.abort();
    const controller = new AbortController();
    applyAbortRef.current = controller;
    setApplying(true);
    // Before the recording ends, which can itself have something to report.
    setError('');
    setFeedback('');
    setLateTakeIds([]);
    await stopPreview();
    if (generation !== generationRef.current || applyGeneration !== applyGenerationRef.current)
      return;
    await stop();
    if (generation !== generationRef.current || applyGeneration !== applyGenerationRef.current)
      return;
    // Whatever has no place in another project says nothing about these recordings.
    if ((stateRef.current.projectGeneration ?? 0) !== projectGeneration) {
      applyAbortRef.current = undefined;
      setApplying(false);
      showRefusal(OTHER_PROJECT_OPENED);
      return;
    }
    const effective: RecordingTarget =
      target.kind === 'drum'
        ? resolution === 'choose-empty' || selected.every((take) => take.pad)
          ? { kind: 'drum', decision: 'choose-empty' }
          : { ...target, decision: resolution === 'replace' ? 'replace' : target.decision }
        : {
            ...target,
            zone,
            rootNote: zone?.rootNote ?? target.rootNote,
            decision:
              resolution === 'replace'
                ? 'replace'
                : resolution === 'choose-free'
                  ? 'choose-free'
                  : target.decision,
          };
    replacingZoneRef.current = !!zone;
    try {
      const prepared = await prepareRecordingApplication({
        instrument,
        takes: selected.map((take, index) => ({
          id: take.id,
          name: take.name,
          namedByApp: take.nameGiven === 'app',
          audioBuffer: take.audioBuffer,
          section: take.section,
          ...(take.pad && { pad: onPadsNow(take.pad, stateRef.current.drumSamples) }),
          rootNote:
            effective.kind === 'multisample' &&
            effective.decision === 'replace' &&
            index === 0 &&
            effective.rootNote !== undefined
              ? effective.rootNote
              : take.rootNote,
        })),
        state: stateRef.current,
        target: effective,
        atMost: adding.length,
        signal: controller.signal,
      });
      if (generation !== generationRef.current || applyGeneration !== applyGenerationRef.current)
        return;
      applyAbortRef.current = undefined;
      const operationId = crypto.randomUUID();
      operationRef.current = operationId;
      dispatch({
        type: 'COMMIT_PREPARED_RECORDINGS',
        payload: {
          operationId,
          prepared: { ...prepared, projectGeneration },
          remark: silentText(openNotesRef.current),
        },
      });
    } catch (reason) {
      if (generation === generationRef.current && applyGeneration === applyGenerationRef.current) {
        applyAbortRef.current = undefined;
        setApplying(false);
        showRefusal(
          reason instanceof Error ? reason.message : 'The recordings could not be prepared.',
        );
      }
    }
  };
  if (!isOpen) return null;
  const chooseInput = (id: string) => {
    setDeviceId(id);
    setAudioSelectionVersion((version) => version + 1);
  };
  const openedFor = (target.kind === 'drum' && target.padIndex) || 0;
  // From the takes as they are now, so it goes as soon as they have a key or are removed.
  const withoutKey = takes
    .filter((take) => take.sentNote !== undefined && take.provisional)
    .map(({ sentNote }) => {
      const reason = isKeyTaken(sentNote!, takes, state.multisampleFiles)
        ? ', because another recording uses that key'
        : '';
      return `The new recording of ${noteLabel(sentNote!)} has no key yet${reason}. Choose one below.`;
    })
    .join(' ');
  const configured = !!sessionRef.current && status.state !== 'error',
    used = usage();
  /** Names the recording and the one that Replace swaps, from what is here now. */
  const zoneReplacementText = (zone: MultisampleFile) => {
    const { selected } = divideTakes(true),
      first = selected.length ? `“${selected[0].name}”` : 'the first recording that is ticked',
      text = chosenZoneText(state.multisampleFiles, zone, noteLabel, (name) =>
        mayReplace ? `Replace puts ${first} in place of ${name}.` : `${name} is not replaced.`,
      );
    return currentZone && mayReplace ? `${text} ${newZonesText()}`.trim() : text;
  };
  /** Which of the selected takes become new zones, besides the one that Replace puts in place. */
  const newZonesText = () => {
    const { selected, adding, staying } = divideTakes(mayReplace),
      replaced = mayReplace ? 1 : 0,
      which = mayReplace ? 'other' : 'ticked',
      all = selected.length - replaced,
      added = adding.length - replaced,
      kept = staying.length;
    if (all < 1) return '';
    if (isFull) return fullInstrument(zoneCount).notice;
    if (all === 1)
      return added
        ? `The ${which} recording gets a key of its own.`
        : `The ${which} recording stays here, because the instrument is full.`;
    if (!kept) return `The ${all} ${which} recordings get keys of their own.`;
    if (!added) return `The ${all} ${which} recordings stay here, because the instrument is full.`;
    return `Of the ${all} ${which} recordings, ${counted(added, 'recording')} ${added === 1 ? 'is' : 'are'} added and ${kept} ${kept === 1 ? 'stays' : 'stay'} here, because the instrument is full then.`;
  };
  // With a chosen zone it is always told, otherwise only when not all takes can be added.
  const showsNewZones =
    chosenZone && occupied ? !mayReplace : isFull || divideTakes(mayReplace).staying.length > 0;
  const reviewPosition = (index: number) => `${index + 1} of ${takes.length}`,
    locked = busy || automaticActive;
  /** Stop stands in the place of Start, from the press on. */
  const canStop = isCapturing || startingRequest !== undefined,
    adding = divideTakes(resolution === 'replace').adding,
    closed = {
      disabled: confirmDiscard,
      inert: confirmDiscard,
      'aria-hidden': confirmDiscard || undefined,
    };
  const byHandSettings = (
    <AdvancedSection
      changed={
        [
          mode === 'sound',
          durationLimit !== LONGEST,
          ...(mode === 'sound'
            ? [
                thresholdDb !== usualTrigger.thresholdDb,
                hysteresisDb !== usualTrigger.hysteresisDb,
                preRoll !== usualTrigger.preRoll,
                silenceStop !== usualTrigger.silenceStop,
              ]
            : []),
        ].filter(Boolean).length
      }
    >
      <fieldset className="studio-recorder" disabled={configured || automaticActive}>
        <div className="studio-guided-fields">
          <label>
            Recording starts
            <select
              aria-label="Recording starts"
              value={mode}
              onChange={(e) => setMode(e.target.value as 'manual' | 'sound')}
              style={{ ...button, width: '100%' }}
            >
              <option value="manual">When I press Start</option>
              <option value="sound">When sound is heard</option>
            </select>
          </label>
          <Numeric
            label="Longest recording"
            value={durationLimit}
            min={1}
            max={LONGEST}
            step={1}
            set={setDurationLimit}
          />
          {mode === 'sound' && (
            <>
              <Numeric
                label="Trigger threshold"
                value={thresholdDb}
                min={-72}
                max={-6}
                step={1}
                set={setThresholdDb}
              />
              <Numeric
                label="Trigger hysteresis"
                value={hysteresisDb}
                min={3}
                max={24}
                step={1}
                set={setHysteresisDb}
              />
              <Numeric
                label="Pre-roll"
                value={preRoll}
                min={0}
                max={2}
                step={0.05}
                set={setPreRoll}
              />
              <Numeric
                label="Silence stop"
                value={silenceStop}
                min={0.1}
                max={5}
                step={0.1}
                set={setSilenceStop}
              />
            </>
          )}
        </div>
      </fieldset>
      <p>
        Lengths are in seconds; threshold and hysteresis are in dB. All of these can be changed
        while the sound is disconnected.
      </p>
      <p>
        Recorder state: {status.state}.{' '}
        {status.sampleRate
          ? `${status.sampleRate} Hz, ${status.channels || 'unknown'} channels. ${
              status.settingsReported
                ? 'Input rate reported by the browser.'
                : 'Input rate was not reported; capture context rate shown.'
            }`
          : ''}
      </p>
    </AdvancedSection>
  );
  const byHandSteps = (
    <fieldset className="studio-recorder" data-one-sound>
      <h3>1. Connect</h3>
      <div className="studio-guided-fields">
        <SoundSource
          devices={devices}
          value={deviceId}
          disabled={configured || automaticActive}
          onChange={chooseInput}
        />
      </div>
      <div className="studio-connection">
        <button
          type="button"
          onClick={() => void (busy ? undefined : inputOn ? disconnect() : enable())}
          disabled={!supported || isCapturing || automaticActive || connecting}
          {...pausedButton(busy)}
          {...emphasis(!inputOn)}
        >
          {inputOn ? 'Disconnect' : status.state === 'error' ? 'Try again' : 'Connect'}
        </button>
        {/* Several sounds open and close the input for every note, and tell it themselves. */}
        <p aria-live={soundsRunning ? 'off' : 'polite'}>Sound: {stateText[status.state]}</p>
      </div>
      <h3>2. Check</h3>
      <div data-studio-recording-status data-capture-state={status.state}>
        <LevelMeter level={level} />
      </div>
      <h3>3. Record</h3>
      <p>
        {mode === 'manual'
          ? 'Press Start recording, make your sound, then press Stop recording.'
          : 'Press Wait for sound, then make your sound. Recording starts when it is loud enough and ends after a short silence.'}
      </p>
      <div className="studio-connection">
        <button
          type="button"
          onKeyDown={ignoreHeldEnter}
          onClick={() => void (canStop ? stopByHand() : start(mode === 'manual' ? 'start' : 'arm'))}
          disabled={automaticActive || (!canStop && (active || status.state === 'error'))}
          {...pausedButton(busy && !canStop)}
          {...emphasis(inputOn || canStop)}
        >
          {canStop ? 'Stop recording' : mode === 'manual' ? 'Start recording' : 'Wait for sound'}
        </button>
        <span>
          <TakeSeconds level={level} /> s of up to {durationLimit} s
        </span>
      </div>
    </fieldset>
  );
  const recorded = (againFor: (takeId: string) => RecordAgain | undefined) => (
    <>
      {error && <p role={error === announcedElsewhere ? undefined : 'alert'}>{error}</p>}
      {added ? (
        // It gets the focus, which reads it out.
        <div ref={leftRef} tabIndex={-1} role="group" aria-label="What is left">
          <p>
            {feedback} {silentText(openNotes)}
          </p>
          <p data-left>{leftText(takes.length, openNotes)}</p>
          <button type="button" onClick={requestClose} style={button}>
            Leave
          </button>
        </div>
      ) : (
        feedback && <p role="status">{feedback}</p>
      )}
      <p aria-live="polite" data-takes-without-key>
        {withoutKey}
      </p>
      <p className="studio-heard-announcement" aria-live="polite">
        {heardAnnouncement}
      </p>
      {takes
        .filter((take) => lateTakeIds.includes(take.id))
        .map((take) => (
          <p key={take.id} role="status">
            “{take.name}” was still being recorded when you added the others. It was not added and
            stays here.
          </p>
        ))}
      <section
        hidden={!takes.length && !asksTarget && !showsNewZones && !replaceDropped && !question}
        aria-labelledby="recorded-heading"
      >
        <h3 id="recorded-heading" ref={trayRef} tabIndex={-1} data-recordings-heading>
          What was recorded
        </h3>
        {takes.length > 0 && (
          <p>
            {takes.length} of {RECORDING_LIMITS.takes} recordings ·{' '}
            {Math.min(100, Math.round((used.bytes / RECORDING_LIMITS.ownedBytes) * 100))}% of the
            space used
          </p>
        )}
        {(otherWrong > 0 || sharedRuns.length > 0) && (
          <div className="studio-heard-notes" role="group" aria-label="Notes that differ">
            {sharedRuns.map((shared) => (
              <SharedNotes
                key={shared.run ?? 'run'}
                shared={shared}
                of={severalRuns ? notesText(shared.notes, noteLabel) : undefined}
                disabled={locked || active}
                refusal={
                  refusedKeys && 'run' in refusedKeys && refusedKeys.run === shared.run
                    ? refusal
                    : undefined
                }
                onMove={() => correctKeys({ run: shared.run })}
              />
            ))}
            <p>
              {otherWrong > 0 && (
                <strong>{wrongKeysText(otherWrong, sharedRuns.length > 0)} </strong>
              )}
              {heardCause}
            </p>
          </div>
        )}
        {takes.map((take, index) => {
          const which = `${take.name}, ${reviewPosition(index)}`,
            open = changing === take.id,
            again = againFor(take.id);
          return (
            <div
              key={take.id}
              role="group"
              className="studio-recording-row"
              data-take-row={take.id}
              aria-label={`Recording ${which}`}
            >
              <label>
                <input
                  aria-label={`Select ${which}`}
                  type="checkbox"
                  disabled={locked}
                  checked={take.selected}
                  onChange={(e) =>
                    updateTakes((current) =>
                      current.map((item) =>
                        item.id === take.id ? { ...item, selected: e.target.checked } : item,
                      ),
                    )
                  }
                />
                <strong>{take.name}</strong>
                <small>
                  {take.pad
                    ? capital(padName(take.pad))
                    : instrument === 'multisample' && take.noteConfirmed
                      ? `on ${noteLabel(take.rootNote)}`
                      : ''}
                </small>
              </label>
              <button
                type="button"
                aria-label={`${playing === take.id ? 'Stop' : 'Listen to'} ${which}`}
                disabled={locked}
                onClick={() => void (playing === take.id ? stopPreview() : audition(take))}
                style={button}
              >
                {playing === take.id ? 'Stop' : 'Listen'}
              </button>
              <button
                type="button"
                aria-label={`Remove ${which}`}
                disabled={locked}
                onClick={() => {
                  void stopPreview();
                  updateTakes((current) => current.filter((item) => item.id !== take.id));
                }}
                style={button}
              >
                Remove
              </button>
              <button
                type="button"
                data-change
                aria-label={`Change ${which}`}
                aria-expanded={open}
                onClick={() => setChanging(open ? undefined : take.id)}
                style={button}
              >
                Change
              </button>
              {take.diagnostics?.map(({ kind, severity, message }) =>
                severity === 'retry' ? (
                  <p key={kind} role="alert">
                    {message} Record it again before you tick it.
                  </p>
                ) : (
                  <p key={kind} role="note" data-take-advisory={kind}>
                    Good to know: {message}
                  </p>
                ),
              )}
              {again && (
                <button
                  type="button"
                  aria-label={`Record ${which} again`}
                  onKeyDown={ignoreHeldEnter}
                  onClick={again.onAgain}
                  disabled={again.disabled}
                  aria-describedby={again.whyNot && `take-pad-${take.id}`}
                  style={button}
                >
                  Record again
                </button>
              )}
              {again?.whyNot && !take.pad && <p id={`take-pad-${take.id}`}>{again.whyNot}</p>}
              {take.pad && (
                <PadTake
                  id={`take-pad-${take.id}`}
                  whyNot={again?.whyNot}
                  destination={take.pad}
                  pads={state.drumSamples}
                  together={takenTogether}
                  open={open}
                  playedNote={`${noteLabel(take.playedNote!)} (MIDI ${take.playedNote})`}
                  shared={takes.some(
                    (other) =>
                      other.id !== take.id &&
                      (other.pad
                        ? other.pad.padIndex === take.pad!.padIndex
                        : other.selected && openedForPad === take.pad!.padIndex),
                  )}
                  disabled={locked}
                  onDecide={(replace) =>
                    decideAboutPads([take.pad!.padIndex], replace ? 'replace' : undefined)
                  }
                />
              )}
              <div className="studio-recording-change" hidden={!open}>
                <label>
                  Name{' '}
                  <input
                    aria-label={`Name of ${reviewPosition(index)}`}
                    disabled={locked}
                    value={take.name}
                    onChange={(e) =>
                      updateTakes((current) =>
                        current.map((item) =>
                          item.id === take.id
                            ? { ...item, name: e.target.value, nameGiven: 'user' }
                            : item,
                        ),
                      )
                    }
                    style={button}
                  />
                </label>
                {instrument === 'multisample' && (
                  <>
                    <SampleSectionPicker
                      audioBuffer={take.audioBuffer}
                      section={take.section}
                      label={`recording ${reviewPosition(index)}`}
                      disabled={locked || active}
                      beforeOpen={() => void stopPreview()}
                      onChange={(section) => {
                        void stopPreview();
                        // The reason was about the sound before.
                        setRefusedKeys(undefined);
                        updateTakes((current) =>
                          current.map((item) =>
                            item.id === take.id ? { ...item, section, noteConfirmed: false } : item,
                          ),
                        );
                      }}
                    />
                    <Numeric
                      label={`Note number of ${reviewPosition(index)}`}
                      text="MIDI note"
                      value={take.rootNote}
                      min={0}
                      max={127}
                      step={1}
                      disabled={locked}
                      set={(value) => confirmTakeNote(take.id, value)}
                    />
                  </>
                )}
              </div>
              {instrument === 'multisample' && (
                <>
                  <div hidden={!open && take.noteConfirmed} style={{ flexBasis: '100%' }}>
                    <NoteSuggestion
                      key={`${take.id}:${take.section?.inPoint}:${take.section?.outPoint}`}
                      pickerId={`take-note-${take.id}`}
                      pickerLabel={`Assign key for ${reviewPosition(index)}`}
                      section={take.section}
                      audioBuffer={take.audioBuffer}
                      noteLabel={noteLabel}
                      confirmedNote={take.noteConfirmed ? take.rootNote : undefined}
                      disabled={locked || active}
                      onConfirm={(note) => confirmTakeNote(take.id, note)}
                      heard={take.sentNote === undefined ? undefined : ownProposal(take)}
                      heardText={differenceText(sentTakes[index])}
                      onAccept={
                        // A key that the app proposes for a sent note is checked at once. One that
                        // the user picks is checked when the recordings are added.
                        take.sentNote === undefined
                          ? undefined
                          : (note) => correctKeys({ take: take.id, key: note })
                      }
                      onChangeRequested={() =>
                        updateTakes((current) =>
                          current.map((item) =>
                            item.id === take.id ? { ...item, noteConfirmed: false } : item,
                          ),
                        )
                      }
                    />
                  </div>
                  <HeardNote
                    take={sentTakes[index]}
                    confirmed={!!take.noteConfirmed}
                    noteLabel={noteLabel}
                    disabled={locked || active}
                    refusal={
                      refusedKeys && 'take' in refusedKeys && refusedKeys.take === take.id
                        ? refusal
                        : undefined
                    }
                    onUse={() => correctKeys({ take: take.id })}
                  />
                </>
              )}
            </div>
          );
        })}
        {padsRefused && padsNow && (
          <p
            ref={padRefusalRef}
            role={padsNow === announcedElsewhere ? undefined : 'alert'}
            className="studio-pad-refusal"
          >
            {padsNow}
          </p>
        )}
        {asksTarget && (
          <fieldset disabled={locked}>
            <legend>
              {target.kind === 'drum'
                ? targetUnseen
                  ? 'This pad cannot be used'
                  : 'This pad already has a sound'
                : chosenZone
                  ? 'This recording is there already'
                  : 'This key already has a recording'}
            </legend>
            <p role={chosenZone && !currentZone ? 'status' : undefined}>
              {chosenZone
                ? zoneReplacementText(chosenZone)
                : target.kind === 'multisample'
                  ? `Replace takes the place of ${counted(state.multisampleFiles.filter((zone) => zone.included !== false && zone.rootNote === target.rootNote).length, 'recording')} on this key. If the project changes first, nothing is replaced.`
                  : (targetUnseen ??
                    'Replace applies only to the sound that is there now. If the project changes first, nothing is replaced.')}
            </p>
            <label hidden={!!targetUnseen}>
              <input
                type="radio"
                name="resolution"
                checked={resolution === 'replace'}
                onChange={() => {
                  replacingTakeRef.current = takesRef.current.find((take) => take.selected)?.id;
                  replacingRootRef.current = targetRoot;
                  resolveTarget('replace');
                  if (target.kind === 'multisample' && targetRoot !== undefined)
                    updateTakes((current) => {
                      const first = current.find((item) => item.selected);
                      return first
                        ? current.map((take) =>
                            take.id === first.id
                              ? { ...onKey(take, targetRoot, noteLabel), ...byHand }
                              : take,
                          )
                        : current;
                    });
                }}
              />{' '}
              Replace
            </label>{' '}
            <label>
              <input
                type="radio"
                name="resolution"
                checked={resolution === 'choose-empty' || resolution === 'choose-free'}
                onChange={() => {
                  resolveTarget(target.kind === 'drum' ? 'choose-empty' : 'choose-free');
                  if (target.kind === 'multisample') {
                    updateTakes((current) => {
                      const first = current.find((item) => item.selected);
                      if (!first) return current;
                      const reserved = current
                          .filter((item) => item.id !== first.id)
                          .map((item) => item.rootNote),
                        note =
                          first.noteConfirmed &&
                          !reserved.includes(first.rootNote) &&
                          !stateRef.current.multisampleFiles.some(
                            (file) => file.rootNote === first.rootNote,
                          )
                            ? first.rootNote
                            : proposeUnusedRootNotes(
                                stateRef.current.multisampleFiles,
                                1,
                                targetRoot ?? 60,
                                reserved,
                              )[0];
                      if (note === undefined) {
                        setError(
                          'All keys are taken already. Remove a recording or choose Replace.',
                        );
                        return current;
                      }
                      return current.map((take) =>
                        // The free key is only a proposal, so it is no choice of the user.
                        take.id === first.id && !(note === take.rootNote && take.noteConfirmed)
                          ? {
                              ...take,
                              rootNote: note,
                              noteConfirmed: false,
                              keyChosen: undefined,
                              provisional: true,
                            }
                          : take,
                      );
                    });
                  }
                }}
              />{' '}
              Choose {target.kind === 'drum' ? 'empty pad' : 'free key'}
            </label>{' '}
            <label>
              <input
                type="radio"
                name="resolution"
                checked={resolution === 'cancel'}
                onChange={() => resolveTarget('cancel')}
              />{' '}
              Keep it
            </label>
            {mayReplace && instrument === 'multisample' && !placesForTakes(zoneCount, 0) && (
              <p>{fullInstrument(zoneCount).replacing}</p>
            )}
            {replaceDropped && (
              <p role="status">
                The recordings or keys have changed since you chose Replace. Choose again.
              </p>
            )}
            {resolution === 'cancel' && (
              <p role="status" data-studio-resolution-cancel>
                The sound that is there stays, so nothing can be added now. Your recordings stay
                here. To add them, choose Replace or Choose{' '}
                {target.kind === 'drum' ? 'empty pad' : 'free key'}.
              </p>
            )}
          </fieldset>
        )}
        {showsNewZones && newZonesText() && <p role="status">{newZonesText()}</p>}
        {!occupied && replaceDropped && (
          <p role="status">
            The recording that you chose to replace is no longer on that key, so nothing is
            replaced.
          </p>
        )}
        {question && (
          <UndoLossWarning
            backLabel="Back to the recordings"
            onBack={backToReview}
            onConfirm={confirmWithoutUndo}
          />
        )}
      </section>
    </>
  );
  const forTarget =
    target.kind === 'drum'
      ? target.padIndex !== undefined && target.padIndex < DRUM_PADS && namedPad(target.padIndex)
      : targetRoot !== undefined && `the ${noteLabel(targetRoot)} key`;
  return (
    <div
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(0,0,0,.55)',
        display: 'grid',
        placeItems: 'center',
        padding: 16,
      }}
    >
      <section
        ref={dialogRef}
        data-recording-modal="true"
        role="dialog"
        aria-modal="true"
        aria-labelledby="recorder-title"
        tabIndex={-1}
        style={{
          background: 'var(--color-bg-primary, #fff)',
          color: 'var(--color-text-primary, #222)',
          width: 'min(760px, 100%)',
          maxHeight: '94vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: 20,
          boxSizing: 'border-box',
          borderRadius: 8,
        }}
      >
        <fieldset className="studio-recorder" {...closed}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: 8,
              marginBottom: 8,
            }}
          >
            {/* With large text the buttons go below it. */}
            <h2 id="recorder-title" style={{ flex: '1 1 9rem' }}>
              {way === 'one'
                ? 'Record one sound'
                : instrument === 'drum'
                  ? 'Record a whole kit'
                  : 'Record an instrument'}
            </h2>
            <div style={{ display: 'flex', alignItems: 'start', gap: 8 }}>
              <button
                type="button"
                onClick={(event) => {
                  event.currentTarget.focus();
                  window.dispatchEvent(
                    new CustomEvent('opstudio-open-help', { detail: 'capture' }),
                  );
                }}
                style={button}
              >
                Recording help
              </button>
              <button
                ref={closeRef}
                aria-label="Close"
                onKeyDown={ignoreHeldEnter}
                onClick={requestClose}
                style={button}
              >
                ×
              </button>
            </div>
          </div>
        </fieldset>
        {confirmDiscard && (
          <div
            ref={discardRef}
            role="alertdialog"
            aria-modal="true"
            aria-label="Discard recording work"
            style={{
              ...box,
              flexShrink: 0,
              overflowY: 'auto',
              marginBottom: 12,
              borderColor: 'var(--studio-warning)',
            }}
          >
            <strong>Discard recording work?</strong>
            <p>
              {soundsRunning
                ? 'Recording will stop. The sounds that are already saved stay in the Library, and a sound that is still being recorded is lost. A sound that is being saved may still be finished. The summary shows it when you open the recorder again.'
                : 'Recording will stop, and recordings that were not added will be lost. Those that were added stay in the project.'}
              {soundsRunning &&
                takes.length > 0 &&
                ' Recordings that were not added will be lost as well.'}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                ref={resumeRef}
                type="button"
                onKeyDown={ignoreHeldEnter}
                onClick={resume}
                style={button}
              >
                Resume recording
              </button>
              <button type="button" onClick={close} style={button}>
                Stop and discard
              </button>
            </div>
          </div>
        )}
        <div
          role="region"
          aria-label="Recording controls"
          style={{ overflowY: 'auto', minHeight: 0 }}
        >
          <fieldset className="studio-recorder" {...closed}>
            {instrument === 'multisample' && (
              <SoundRunSummary
                noteLabel={noteLabel}
                covered={confirmDiscard}
                hasList={way === 'auto'}
                disabled={automaticActive || active || busy}
                onOpenLibrary={openLibrary}
              />
            )}
            <p>
              {way === 'one'
                ? `You play the sound${forTarget ? ` for ${forTarget}` : ''}, and the app records it.`
                : instrument === 'drum'
                  ? 'The app plays each drum on your instrument and records it.'
                  : 'The app plays notes on your instrument and records each one.'}{' '}
              <button
                type="button"
                className="studio-text-link"
                onClick={changeWay}
                disabled={locked || active || connecting || canStop}
              >
                {way === 'one' ? 'Let the app play the notes' : 'Play the notes yourself'}
              </button>
            </p>
            {isOtherProject && (
              <p role="status">
                Another project is open now. Your recordings are still here, and those that you add
                go into the project that is open now.
              </p>
            )}
            {!supported && (
              <p role="alert">
                Recording requires a supported browser on HTTPS; import an audio file instead.
              </p>
            )}
            {way === 'one' && byHandSteps}
            {way === 'auto' || autoSeen ? (
              <AutoSamplingPanel
                hidden={way === 'one'}
                drums={
                  instrument === 'drum'
                    ? {
                        pads: state.drumSamples,
                        firstPad: openedFor < DRUM_PADS ? openedFor : 0,
                        decisions: padDecisions,
                        ticked: takenTogether,
                        onDecide: decideAboutPads,
                      }
                    : undefined
                }
                noteLabel={noteLabel}
                audioDeviceId={deviceId}
                audioDevices={devices}
                audioSelectionVersion={audioSelectionVersion}
                inputsChanging={inputsChanging}
                inputsUntold={inputsUntold}
                onAudioDeviceChange={setDeviceId}
                onExplicitAudioDeviceChange={chooseInput}
                disabled={!supported || ((active || configured) && !connecting) || busy}
                onConnectSound={connectSound}
                soundKnown={devices.some(({ named }) => named)}
                retainedCount={used.count}
                retainedBytes={used.bytes}
                existingRoots={
                  instrument === 'drum'
                    ? []
                    : [
                        ...state.multisampleFiles.map((file) => file.rootNote),
                        ...takes.filter((take) => !take.provisional).map((take) => take.rootNote),
                      ]
                }
                projectAudio={projectAudio}
                freeZones={
                  instrument === 'drum'
                    ? undefined
                    : 24 - zoneCount + (mayReplace && (!chosenZone || currentZone) ? 1 : 0)
                }
                reviewTakes={takes.map((take) => ({
                  id: take.id,
                  rootNote: take.rootNote,
                  sentNote: take.pad ? take.playedNote : take.sentNote,
                  padIndex: take.pad?.padIndex,
                  bytes: takeBytes(take),
                  selected: take.selected,
                }))}
                appliedTakeIds={appliedTakeIds}
                createCapture={makeAutomaticCapture}
                reserveInput={reserveInput}
                severalSoundsWith={
                  instrument === 'drum'
                    ? undefined
                    : {
                        createCapture: makeAutomaticCapture,
                        midiNoteMapping: state.midiNoteMapping,
                        prepare: prepareSounds,
                      }
                }
                onTake={retainAutomaticTake}
                covered={confirmDiscard}
                onStuckNote={tellStuckNote}
                onRunningChange={changeAutomatic}
                onAuditionCheck={(buffer) => auditionBuffer(buffer, 'check')}
                onStopAudition={stopPreview}
                onCheckBytesChange={setCheckBytes}
                onOpenNotesChange={setOpenNotes}
                previewActive={previewActive}
              >
                {recorded}
              </AutoSamplingPanel>
            ) : (
              recorded(() => undefined)
            )}
            {way === 'one' && byHandSettings}
          </fieldset>
        </div>
        {takes.length > 0 && (
          <fieldset
            {...closed}
            className="studio-recorder"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: 8,
              marginTop: 14,
              flexShrink: 0,
            }}
          >
            {unheardSelected > 0 && !automaticActive && (
              <p id="add-waits" style={{ flexBasis: '100%', margin: 0, textAlign: 'right' }}>
                {active
                  ? 'These can be added once the recording has ended and the app has listened to them.'
                  : `Listening to ${selectedSent.length - unheardSelected + 1} of ${selectedSent.length}…`}
              </p>
            )}
            <button
              ref={addRef}
              data-add-recordings
              onKeyDown={ignoreHeldEnter}
              onClick={() => void apply()}
              aria-describedby={unheardSelected > 0 && !automaticActive ? 'add-waits' : undefined}
              disabled={
                locked ||
                unheardSelected > 0 ||
                !takes.some((take) => take.selected) ||
                isFull ||
                (instrument === 'multisample' && adding.some((take) => !take.noteConfirmed)) ||
                (asksTarget && resolution === 'cancel')
              }
              {...emphasis(!locked && !canStop)}
            >
              {applying
                ? 'Adding the sounds…'
                : adding.length
                  ? `Add ${counted(adding.length, 'sound')}`
                  : 'Add sounds'}
            </button>
          </fieldset>
        )}
      </section>
    </div>
  );
}

/** An external store would be drawn sooner than the rest, and what is drawn with it as well. */
function useInputLevel(level: InputLevel) {
  const [status, setStatus] = useState(level.read);
  useEffect(() => {
    setStatus(level.read());
    return level.subscribe(setStatus);
  }, [level]);
  return status;
}

function LevelMeter({ level }: { level: InputLevel }) {
  const { peaks } = useInputLevel(level),
    peak = Math.max(0, ...(peaks || [0]));
  return (
    <>
      <meter
        aria-label="Input level"
        min={0}
        max={1}
        high={0.99}
        value={Math.min(1, peak)}
        style={{ width: '100%' }}
      />
      Level {Math.round(peak * 100)}%{peak >= 0.99 ? ', too loud: turn the source down' : ''}
    </>
  );
}

function TakeSeconds({ level }: { level: InputLevel }) {
  const { elapsedFrames, sampleRate } = useInputLevel(level);
  return ((elapsedFrames || 0) / (sampleRate || 1)).toFixed(2);
}

function Numeric({
  label,
  text = label,
  value,
  min,
  max,
  step,
  set,
  disabled = false,
}: {
  label: string;
  text?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  set: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      {text}
      <DraftNumberInput
        aria-label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={set}
        style={{ ...button, width: '100%', boxSizing: 'border-box' }}
      />
    </label>
  );
}
export type { RecordingTarget };
