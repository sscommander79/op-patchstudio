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
import { closeContext } from '../../audio/recording/closeContext';
import {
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
import { AutoSamplingPanel, type GuidedSamplingStep, type OpenNotes } from './AutoSamplingPanel';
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
import { capital, DRUM_LAYOUT } from '../../utils/drumLayout';
import { usedUnseenText } from '../../utils/drumPlaces';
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

export interface GuidedRecordingIntent {
  source: 'hardware' | 'software';
  requestId: number;
}
interface Props {
  isOpen: boolean;
  onClose: () => void;
  instrument: 'drum' | 'multisample';
  target: RecordingTarget;
  maxDuration?: number;
  guidedIntent?: GuidedRecordingIntent;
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
const summary: React.CSSProperties = { minHeight: 44, lineHeight: '44px', cursor: 'pointer' };
const statusGrid: React.CSSProperties = {
  ...box,
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))',
  gap: 10,
  marginTop: 10,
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
  'waiting-for-quiet': 'take finished, waiting for quiet',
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
const NO_OPEN_NOTES: OpenNotes = { retries: [], missing: [], silent: [], allSilent: false };
const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** Pads without a sound are normal, but they are named, so that nobody looks for them later. */
const silentText = ({ silent, allSilent }: OpenNotes) =>
  silent.length && !allSilent ? `${capital(silent.join(', '))} stayed silent.` : '';
/** Why the window stays after recordings were added. */
function leftText(takes: number, { retries, missing, silent, allSilent }: OpenNotes) {
  const again = [...missing, ...retries.map(({ text }) => text), ...(allSilent ? silent : [])];
  return (
    [
      takes && `${counted(takes, 'recording')} ${takes === 1 ? 'is' : 'are'} still here.`,
      again.length && `Still to be recorded: ${[...new Set(again)].join('; ')}.`,
    ]
      .filter(Boolean)
      .join(' ') || 'Nothing is left to do here.'
  );
}
const guidedPhases = [
  ['connect', 'Connect'],
  ['check', 'Check'],
  ['record', 'Record'],
  ['review', 'Review'],
] as const;

export function RecordingModal({
  isOpen,
  onClose,
  instrument,
  target,
  maxDuration = 20,
  guidedIntent,
  returnRef,
}: Props) {
  const { state, dispatch } = useAppContext();
  const [devices, setDevices] = useState<
      Array<{ deviceId: string; label: string; named?: boolean }>
    >([]),
    [deviceId, setDeviceId] = useState(''),
    [audioSelectionVersion, setAudioSelectionVersion] = useState(0);
  const [mode, setMode] = useState<'manual' | 'sound'>('manual'),
    [thresholdDb, setThresholdDb] = useState(-30),
    [hysteresisDb, setHysteresisDb] = useState(6);
  const [preRoll, setPreRoll] = useState(0.25),
    [silenceStop, setSilenceStop] = useState(0.5),
    [durationLimit, setDurationLimit] = useState(Math.min(20, maxDuration));
  const [status, setStatus] = useState<CaptureStatus>({ state: 'idle' }),
    [error, setError] = useState(''),
    [feedback, setFeedback] = useState(''),
    /** What the app's notifications announce as well. It is shown here, but not announced twice. */
    [announcedElsewhere, setAnnouncedElsewhere] = useState('');
  const [takes, setTakes] = useState<ReviewTake[]>([]),
    takesRef = useRef<ReviewTake[]>([]),
    [appliedTakeIds, setAppliedTakeIds] = useState<string[]>([]);
  const [resolution, setResolution] = useState<Resolution>(''),
    [applying, setApplying] = useState(false),
    [previewActive, setPreviewActive] = useState(false),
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
  const [guidedStep, setGuidedStep] = useState<GuidedSamplingStep>('connect'),
    /** Recordings were added, but not everything is done, so the window has stayed. */
    [added, setAdded] = useState(false),
    /** What the automatic recording still has to do. */
    [openNotes, setOpenNotesState] = useState<OpenNotes>(NO_OPEN_NOTES),
    [guidedAudioVersion, setGuidedAudioVersion] = useState(0),
    /** The input is only open to be asked for, which is no recording. */
    [connecting, setConnecting] = useState(false),
    [connectionReady, setConnectionReady] = useState(false);
  /** Drums are recorded automatically only once that is chosen. It selects the remembered input. */
  const [kitOpen, setKitOpen] = useState(false),
    /** The latest answer for each pad. It outlives the take or run that it was given for. */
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
      { context: AudioContext; source: AudioBufferSourceNode; id: string } | undefined
    >(undefined),
    operationRef = useRef<string | undefined>(undefined),
    openQuestionRef = useRef<string | undefined>(undefined),
    replacingZoneRef = useRef(false),
    /** The take that Replace was chosen for, if there was one already. */
    replacingTakeRef = useRef<string | undefined>(undefined),
    /** The key that Replace was chosen for. */
    replacingRootRef = useRef<number | undefined>(undefined),
    generationRef = useRef(0),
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
  /** The pad looks empty, but it is the place in the export of a sound that is shown elsewhere. */
  const targetUnseen =
    target.kind === 'drum' && target.padIndex !== undefined
      ? usedUnseenText(state.drumSamples, target.padIndex)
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
  const openedForPad =
      target.kind === 'drum' && resolution !== 'choose-empty' ? target.padIndex : undefined,
    openedForPadRef = useRef(openedForPad),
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
          ? { ...take, pad: decidePad(take.pad.padIndex, pads, choice === 'replace') }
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
  const asksTarget = !!occupied && (!kitOpen || takes.some((take) => take.selected && !take.pad));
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
    if (clearActive) setPreviewActive(false);
    if (owned) {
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
  useOwnedDialog({ active: isOpen, dialogRef, onClose: requestClose });
  useOwnedDialog({
    active: isOpen && confirmDiscard,
    dialogRef: discardRef,
    onClose: resume,
  });
  useEffect(() => {
    if (!isOpen) {
      applyGenerationRef.current += 1;
      applyAbortRef.current?.abort();
      applyAbortRef.current = undefined;
      operationRef.current = undefined;
      checkBytesRef.current = 0;
      setApplying(false);
      setAutomaticActive(false);
      setKitOpen(false);
      void dispose();
      void stopPreview();
      return;
    }
    const generation = ++generationRef.current;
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
    setGuidedStep('connect');
    setAdded(false);
    setOpenNotes(NO_OPEN_NOTES);
    setGuidedAudioVersion(0);
    setConnecting(false);
    const refresh = () => {
      void navigator.mediaDevices
        ?.enumerateDevices?.()
        .then((items) => {
          if (generation === generationRef.current)
            setDevices(
              items
                .filter((item) => item.kind === 'audioinput')
                .map((item, index) => ({
                  deviceId: item.deviceId,
                  label: item.label || 'Input ' + (index + 1),
                  named: !!item.label,
                })),
            );
        })
        .catch(() => {
          if (generation === generationRef.current) setDevices([]);
        });
    };
    refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      generationRef.current += 1;
      applyGenerationRef.current += 1;
      applyAbortRef.current?.abort();
      applyAbortRef.current = undefined;
      operationRef.current = undefined;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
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
  }, [dispatch, dispose, isOpen, setOpenNotes, stopPreview]);
  useEffect(() => {
    const receipt = state.recordingCommitResult;
    if (!operationRef.current || receipt?.operationId !== operationRef.current) return;
    operationRef.current = undefined;
    setApplying(false);
    if (receipt.status === 'undo-loss') {
      openQuestionRef.current = receipt.operationId;
      setQuestion(true);
      return;
    }
    setQuestion(false);
    if (receipt.status === 'rejected') {
      const reason = receipt.error || 'The project changed. No takes were added.';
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
    const { retries, missing, allSilent } = openNotesRef.current;
    if (
      !takesRef.current.length &&
      // Help can be open above it. Its reader comes back to where it was opened.
      isInTopDialog(closeRef.current) &&
      !missing.length &&
      !allSilent &&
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
    setGuidedStep('review');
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
  }, [busy, question, guidedStep]);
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
        if (existing.length >= 32) throw new Error('The review tray is full.');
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
              'All MIDI root notes are already reserved. The take is kept in review without a key, and is not selected.',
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
    [usage],
  );
  const retainAutomaticTake = useCallback(
    (
      result: AutoSampleResult & { run: number; pad?: PadDestination; inOrder?: boolean },
      replaces?: string,
    ) => {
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
            result.inOrder ? noteLabel(result.rootNote) : capital(DRUM_LAYOUT[padIndex].name),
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
        setFeedback(
          'The take to replace has changed, so the new recording was added as a separate take.',
        );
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
  /** Opens the input. Gives the session when it is open and nothing else was asked for since. */
  const enable = async (
    request = ++inputRequestRef.current,
    onProblem: (reason: string) => void = setError,
  ) => {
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
    if (enabled) {
      const found = await session.enumerateInputs();
      if (generation === generationRef.current && found.length) setDevices(found);
    }
    return enabled && !isReplaced() ? session : undefined;
  };
  /**
   * For automatic recording, which opens the input itself for each note. Here the browser asks once
   * and tells the names of the inputs. The input is closed again at once.
   */
  const connectSound = async () => {
    const generation = generationRef.current;
    let problem = '';
    setConnecting(true);
    const opened = await enable(undefined, (reason: string) => (problem = reason));
    if (opened) await dispose();
    if (generation === generationRef.current) setConnecting(false);
    return opened ? undefined : problem || 'The input was not opened.';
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
  /** Unlike Stop, nothing that was recorded is waited for, because nothing was. */
  const disconnect = () => {
    inputRequestRef.current += 1;
    setStatus({ state: 'idle' });
    return dispose();
  };
  const auditionBuffer = async (audioBuffer: AudioBuffer, id: string, section?: SampleSection) => {
    const generation = generationRef.current,
      previewGeneration = ++previewGenerationRef.current;
    setPreviewActive(true);
    await releasePreview(false);
    if (generation !== generationRef.current || previewGeneration !== previewGenerationRef.current)
      return;
    if (
      sessionRef.current &&
      ['armed', 'recording', 'waiting-for-quiet'].includes(sessionRef.current.status.state)
    )
      await stop();
    if (generation !== generationRef.current || previewGeneration !== previewGenerationRef.current)
      return;
    const context = audioContextManager.createContext();
    pendingPreviewContextsRef.current.add(context);
    try {
      await context.resume();
      pendingPreviewContextsRef.current.delete(context);
      if (
        generation !== generationRef.current ||
        previewGeneration !== previewGenerationRef.current
      ) {
        await closeContext(context);
        return;
      }
      const source = context.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(context.destination);
      const owned = { context, source, id };
      previewRef.current = owned;
      source.onended = () => {
        if (previewRef.current !== owned) return;
        previewRef.current = undefined;
        source.onended = null;
        source.disconnect();
        setPreviewActive(false);
        void context.close().catch(() => undefined);
      };
      if (section) {
        const bounds = normalizeSection(audioBuffer, section);
        source.start(0, bounds.inPoint, bounds.outPoint - bounds.inPoint);
      } else source.start();
    } catch (reason) {
      pendingPreviewContextsRef.current.delete(context);
      await closeContext(context);
      if (
        generation === generationRef.current &&
        previewGeneration === previewGenerationRef.current
      )
        setError(reason instanceof Error ? reason.message : 'Preview could not start.');
      setPreviewActive(!!previewRef.current || pendingPreviewContextsRef.current.size > 0);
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
        row.querySelector<HTMLElement>('.studio-note-suggestion button:enabled'));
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
    setHeardAnnouncement(`${wrongKeysText(due.length)} See the review tray.`);
  }, [confirmDiscard, listeningToSelected, stillListening, wrongTakes]);
  const confirmTakeNote = (id: string, rootNote: number) => {
    if (!Number.isInteger(rootNote) || rootNote < 0 || rootNote > 127) return;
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
      setError('Confirm or choose the original note for each selected take.');
      return;
    }
    if (asksTarget && !resolution) {
      setError('Choose how to resolve the occupied recording target.');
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
        payload: { operationId, prepared, remark: silentText(openNotesRef.current) },
      });
    } catch (reason) {
      if (generation === generationRef.current && applyGeneration === applyGenerationRef.current) {
        applyAbortRef.current = undefined;
        setApplying(false);
        showRefusal(reason instanceof Error ? reason.message : 'Takes could not be prepared.');
      }
    }
  };
  if (!isOpen) return null;
  const openedFor = (target.kind === 'drum' && target.padIndex) || 0;
  // From the takes as they are now, so it goes as soon as they have a key or are removed.
  const withoutKey = takes
    .filter((take) => take.sentNote !== undefined && take.provisional)
    .map(({ sentNote }) => {
      const reason = isKeyTaken(sentNote!, takes, state.multisampleFiles)
        ? ', because another recording uses that key'
        : '';
      return `The new take for ${noteLabel(sentNote!)} has no key yet${reason}. Choose one in the review tray.`;
    })
    .join(' ');
  const configured = !!sessionRef.current && status.state !== 'error',
    used = usage(),
    guided = instrument === 'multisample' && !!guidedIntent;
  const peak = Math.max(0, ...(status.peaks || [0])),
    takeSeconds = (status.elapsedFrames || 0) / (status.sampleRate || 1),
    inputName = devices.find((device) => device.deviceId === deviceId)?.label || 'Default input';
  /** Names the take and the zone that Replace swaps, from what is here now. */
  const zoneReplacementText = (zone: MultisampleFile) => {
    const { selected } = divideTakes(true),
      first = selected.length ? `“${selected[0].name}”` : 'the first selected take',
      text = chosenZoneText(state.multisampleFiles, zone, noteLabel, (name) =>
        mayReplace ? `Replace puts ${first} in place of ${name}.` : `${name} is not replaced.`,
      );
    return currentZone && mayReplace ? `${text} ${newZonesText()}`.trim() : text;
  };
  /** Which of the selected takes become new zones, besides the one that Replace puts in place. */
  const newZonesText = () => {
    const { selected, adding, staying } = divideTakes(mayReplace),
      replaced = mayReplace ? 1 : 0,
      which = mayReplace ? 'other selected' : 'selected',
      all = selected.length - replaced,
      added = adding.length - replaced,
      kept = staying.length;
    if (all < 1) return '';
    if (isFull) return fullInstrument(zoneCount).notice;
    if (all === 1)
      return added
        ? `The ${which} take becomes a new zone.`
        : `The ${which} take stays in review, because there is no free zone.`;
    if (!kept) return `The ${all} ${which} takes become new zones.`;
    if (!added) return `The ${all} ${which} takes stay in review, because there is no free zone.`;
    return `Of the ${all} ${which} takes, ${added} become${added === 1 ? 's a new zone' : ' new zones'} and ${kept} stay${kept === 1 ? 's' : ''} in review, because there are no more free zones.`;
  };
  // With a chosen zone it is always told, otherwise only when not all takes can be added.
  const showsNewZones =
    chosenZone && occupied ? !mayReplace : isFull || divideTakes(mayReplace).staying.length > 0;
  const reviewPosition = (index: number) => `${index + 1} of ${takes.length}`;
  const guidedPhase =
    guidedStep === 'connect'
      ? connectionReady
        ? 1
        : 0
      : guidedStep === 'capture'
        ? 2
        : guidedStep === 'review'
          ? 3
          : 4;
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
        aria-labelledby="record-takes-title"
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
        <fieldset
          disabled={confirmDiscard}
          inert={confirmDiscard}
          aria-hidden={confirmDiscard || undefined}
          style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            {' '}
            <h2 id="record-takes-title">Record takes</h2>
            <div style={{ display: 'flex', gap: 8 }}>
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
                Close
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
                : 'Recording will stop and any takes still in review will be lost. Added takes stay in the project.'}
              {soundsRunning && takes.length > 0 && ' Takes still in review will be lost as well.'}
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
          <fieldset
            disabled={confirmDiscard}
            inert={confirmDiscard}
            aria-hidden={confirmDiscard || undefined}
            style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
          >
            {guided && (
              <>
                <p>
                  {guidedIntent.source === 'software'
                    ? 'Record a sound from your music software'
                    : 'Record a sound from your synth'}
                </p>
                <nav className="studio-guided-steps" aria-label="Automatic multisampling steps">
                  {guidedPhases.map(([phase, label], index) => (
                    <span
                      key={phase}
                      aria-current={guidedPhase === index ? 'step' : undefined}
                      data-complete={index < guidedPhase}
                    >
                      {index + 1}. {label}
                    </span>
                  ))}
                </nav>
              </>
            )}
            {!guided && (
              <p>
                Record sound from a microphone or audio interface. Takes wait in the review tray,
                and the project changes only when you add them.
              </p>
            )}
            {!supported && (
              <p role="alert">
                Recording requires a supported browser on HTTPS; import an audio file instead.
              </p>
            )}
            <div
              hidden={guided}
              style={{
                ...box,
                display: guided ? 'none' : 'grid',
                gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))',
                gap: 10,
              }}
            >
              <label>
                Input device
                <select
                  aria-label="Input device"
                  value={deviceId}
                  disabled={configured || automaticActive}
                  onChange={(e) => {
                    setDeviceId(e.target.value);
                    setAudioSelectionVersion((value) => value + 1);
                  }}
                  style={{ ...button, width: '100%' }}
                >
                  <option value="">Default input</option>
                  {devices.map((device) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Recording starts
                <select
                  data-initial-focus={!guided ? 'true' : undefined}
                  aria-label="Recording starts"
                  value={mode}
                  disabled={configured || automaticActive}
                  onChange={(e) => setMode(e.target.value as 'manual' | 'sound')}
                  style={{ ...button, width: '100%' }}
                >
                  <option value="manual">When I press Start</option>
                  <option value="sound">When sound is heard</option>
                </select>
              </label>
            </div>
            {!guided && (
              <div data-one-sound>
                <div
                  data-studio-recording-status
                  data-capture-state={status.state}
                  style={statusGrid}
                >
                  <div>
                    <strong>Input</strong>
                    {/* Several sounds open and close the input for every note, and tell it themselves. */}
                    <div aria-live={soundsRunning ? 'off' : 'polite'}>
                      {inputName}: {stateText[status.state]}
                    </div>
                  </div>
                  <div>
                    <strong>Level</strong>
                    <div>
                      <meter
                        aria-label="Input level"
                        min={0}
                        max={1}
                        high={0.99}
                        value={Math.min(1, peak)}
                        style={{ width: '100%' }}
                      />
                      {Math.round(peak * 100)}%
                      {peak >= 0.99 ? ', too loud: turn the source down' : ''}
                    </div>
                  </div>
                  <div>
                    <strong>Take</strong>
                    <div>
                      {takeSeconds.toFixed(2)} s of up to {durationLimit} s · {takes.length} in
                      review
                    </div>
                  </div>
                </div>
                <p>
                  {mode === 'manual'
                    ? 'Press Start recording, make your sound, then press Stop recording.'
                    : 'Press Wait for sound, then make your sound. Recording starts when the input is loud enough and ends after a short silence.'}{' '}
                  Connect only turns the input on, so that you can check the level first.
                </p>
                {configured && (
                  <p data-studio-input-lock>
                    Input device and Recording starts are locked while the input is on. Stop
                    recording also turns the input off, so you can change them. Takes already in
                    review are kept.
                  </p>
                )}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {mode === 'manual' ? (
                    <button
                      onClick={() => void start('start')}
                      disabled={automaticActive || active || status.state === 'error'}
                      {...pausedButton(busy)}
                      {...emphasis(!active)}
                    >
                      Start recording
                    </button>
                  ) : (
                    <button
                      onClick={() => void start('arm')}
                      disabled={automaticActive || active || status.state === 'error'}
                      {...pausedButton(busy)}
                      {...emphasis(!active)}
                    >
                      Wait for sound
                    </button>
                  )}
                  <button
                    onClick={() => void stop()}
                    disabled={
                      (startingRequest === undefined &&
                        (!sessionRef.current || status.state === 'error')) ||
                      automaticActive
                    }
                    {...emphasis(active)}
                  >
                    Stop recording
                  </button>
                  <button
                    onClick={() => void (busy ? undefined : inputOn ? disconnect() : enable())}
                    disabled={!supported || isCapturing || automaticActive || connecting}
                    {...pausedButton(busy)}
                    style={button}
                  >
                    {inputOn ? 'Disconnect' : status.state === 'error' ? 'Try again' : 'Connect'}
                  </button>
                  <button
                    onClick={() => void stopPreview()}
                    disabled={!previewActive || automaticActive}
                    style={button}
                  >
                    Stop preview
                  </button>
                </div>
                <details style={{ marginTop: 10 }}>
                  <summary style={summary}>Technical details</summary>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))',
                      gap: 10,
                    }}
                  >
                    <Numeric
                      label="Maximum take length"
                      value={durationLimit}
                      min={1}
                      max={20}
                      step={1}
                      disabled={configured || automaticActive}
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
                          disabled={configured || automaticActive}
                          set={setThresholdDb}
                        />
                        <Numeric
                          label="Trigger hysteresis"
                          value={hysteresisDb}
                          min={3}
                          max={24}
                          step={1}
                          disabled={configured || automaticActive}
                          set={setHysteresisDb}
                        />
                        <Numeric
                          label="Pre-roll"
                          value={preRoll}
                          min={0}
                          max={2}
                          step={0.05}
                          disabled={configured || automaticActive}
                          set={setPreRoll}
                        />
                        <Numeric
                          label="Silence stop"
                          value={silenceStop}
                          min={0.1}
                          max={5}
                          step={0.1}
                          disabled={configured || automaticActive}
                          set={setSilenceStop}
                        />
                      </>
                    )}
                  </div>
                  <p>
                    Lengths are in seconds; threshold and hysteresis are in dB. These can be changed
                    while the input is off; Stop recording also turns the input off.
                  </p>
                  <p>
                    Recorder state: {status.state}.{' '}
                    {status.sampleRate
                      ? status.sampleRate +
                        ' Hz, ' +
                        (status.channels || 'unknown') +
                        ' channels. ' +
                        (status.settingsReported
                          ? 'Input rate reported by the browser. '
                          : 'Input rate was not reported; capture context rate shown. ')
                      : ''}
                    Browser-delivered mono/stereo PCM. Input processing is requested off; actual
                    settings appear after permission.
                  </p>
                </details>
              </div>
            )}
            {instrument === 'multisample' && (
              <AutoSamplingPanel
                onOpenNotesChange={setOpenNotes}
                source={guided ? guidedIntent?.source : undefined}
                noteLabel={noteLabel}
                onConnectionReadyChange={setConnectionReady}
                initialFocus={guided}
                audioDeviceId={deviceId}
                audioDevices={devices}
                audioSelectionVersion={audioSelectionVersion + guidedAudioVersion}
                onAudioDeviceChange={setDeviceId}
                onExplicitAudioDeviceChange={(id) => {
                  setDeviceId(id);
                  setGuidedAudioVersion((value) => value + 1);
                }}
                disabled={!supported || ((active || configured) && !connecting) || busy}
                onConnectSound={connectSound}
                soundKnown={devices.some(({ named }) => named)}
                retainedCount={used.count}
                retainedBytes={used.bytes}
                existingRoots={[
                  ...state.multisampleFiles.map((file) => file.rootNote),
                  ...takes.filter((take) => !take.provisional).map((take) => take.rootNote),
                ]}
                projectAudio={projectAudio}
                freeZones={24 - zoneCount + (mayReplace && (!chosenZone || currentZone) ? 1 : 0)}
                reviewTakes={takes.map((take, index) => ({
                  id: take.id,
                  rootNote: take.rootNote,
                  sentNote: take.sentNote,
                  bytes: takeBytes(take),
                  selected: take.selected,
                  position: reviewPosition(index),
                }))}
                appliedTakeIds={appliedTakeIds}
                createCapture={makeAutomaticCapture}
                reserveInput={reserveInput}
                severalSoundsWith={{
                  createCapture: makeAutomaticCapture,
                  midiNoteMapping: state.midiNoteMapping,
                  prepare: prepareSounds,
                }}
                onTake={retainAutomaticTake}
                covered={confirmDiscard}
                onStuckNote={tellStuckNote}
                onRunningChange={changeAutomatic}
                guidedStep={guided ? guidedStep : undefined}
                onGuidedStepChange={setGuidedStep}
                onCaptureReview={() => setGuidedStep('review')}
                onAuditionCheck={(buffer) => void auditionBuffer(buffer, 'guided-check')}
                onStopAudition={stopPreview}
                onCheckBytesChange={setCheckBytes}
                previewActive={previewActive}
              />
            )}
            {instrument === 'multisample' && (
              <SoundRunSummary
                noteLabel={noteLabel}
                covered={confirmDiscard}
                hasList={
                  !guided || (guidedIntent?.source !== 'software' && guidedStep === 'capture')
                }
                disabled={automaticActive || active || busy}
                onOpenLibrary={openLibrary}
              />
            )}
            {instrument === 'drum' &&
              (kitOpen ? (
                <AutoSamplingPanel
                  drums={{
                    pads: state.drumSamples,
                    firstPad: openedFor < DRUM_PADS ? openedFor : 0,
                    decisions: padDecisions,
                    onDecide: decideAboutPads,
                  }}
                  noteLabel={noteLabel}
                  audioDeviceId={deviceId}
                  audioDevices={devices}
                  audioSelectionVersion={audioSelectionVersion}
                  onAudioDeviceChange={setDeviceId}
                  disabled={!supported || ((active || configured) && !connecting) || busy}
                  onConnectSound={connectSound}
                  soundKnown={devices.some(({ named }) => named)}
                  retainedCount={used.count}
                  retainedBytes={used.bytes}
                  existingRoots={[]}
                  projectAudio={projectAudio}
                  reviewTakes={takes.map((take, index) => ({
                    id: take.id,
                    rootNote: take.rootNote,
                    sentNote: take.playedNote,
                    padIndex: take.pad?.padIndex,
                    selected: take.selected,
                    bytes: takeBytes(take),
                    position: reviewPosition(index),
                  }))}
                  appliedTakeIds={appliedTakeIds}
                  createCapture={makeAutomaticCapture}
                  reserveInput={reserveInput}
                  onTake={retainAutomaticTake}
                  covered={confirmDiscard}
                  onStuckNote={tellStuckNote}
                  onRunningChange={changeAutomatic}
                  onAuditionCheck={(buffer) => void auditionBuffer(buffer, 'kit-check')}
                  onStopAudition={stopPreview}
                  onCheckBytesChange={setCheckBytes}
                  onOpenNotesChange={setOpenNotes}
                  previewActive={previewActive}
                />
              ) : (
                <div className="studio-kit-open">
                  <button type="button" onClick={() => setKitOpen(true)} style={button}>
                    Record notes automatically
                  </button>
                  <p>
                    Plays the notes of a drum kit over MIDI and records each one for its own pad.
                  </p>
                </div>
              ))}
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
                  “{take.name}” was still being recorded when you chose Add selected takes. It was
                  not added and stays in review.
                </p>
              ))}
            <section
              hidden={guided && guidedStep !== 'review'}
              className={guided ? 'studio-guided-review' : undefined}
            >
              <div className="studio-tray-heading">
                <h3 ref={trayRef} tabIndex={-1}>
                  Review tray
                </h3>
                {guided && (
                  <button
                    type="button"
                    onClick={() => void stopPreview()}
                    disabled={!previewActive || automaticActive}
                    style={button}
                  >
                    Stop preview
                  </button>
                )}
              </div>
              <p>
                {takes.length} of {RECORDING_LIMITS.takes} takes ·{' '}
                {Math.min(100, Math.round((used.bytes / RECORDING_LIMITS.ownedBytes) * 100))}% of
                recording space used
              </p>
              {(otherWrong > 0 || sharedRuns.length > 0) && (
                <div className="studio-heard-notes" role="group" aria-label="Notes that differ">
                  {sharedRuns.map((shared) => (
                    <SharedNotes
                      key={shared.run ?? 'run'}
                      shared={shared}
                      of={severalRuns ? notesText(shared.notes, noteLabel) : undefined}
                      disabled={busy || automaticActive || active}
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
              {!takes.length ? (
                <p>No takes yet. The project changes only after Add selected takes.</p>
              ) : (
                takes.map((take, index) => (
                  <div
                    key={take.id}
                    role="group"
                    data-take-row={take.id}
                    aria-label={'Take ' + take.name + ' ' + take.id}
                    style={{
                      ...box,
                      marginBottom: 8,
                      display: 'flex',
                      gap: 8,
                      alignItems: 'end',
                      flexWrap: 'wrap',
                    }}
                  >
                    <span>{reviewPosition(index)}</span>
                    <label>
                      <input
                        aria-label={'Select take ' + take.id}
                        type="checkbox"
                        disabled={busy || automaticActive}
                        checked={take.selected}
                        onChange={(e) =>
                          updateTakes((current) =>
                            current.map((item) =>
                              item.id === take.id ? { ...item, selected: e.target.checked } : item,
                            ),
                          )
                        }
                      />{' '}
                      Select
                    </label>
                    <label>
                      Name
                      <input
                        aria-label={'Name for take ' + take.id}
                        disabled={busy || automaticActive}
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
                    {take.pad && (
                      <PadTake
                        destination={take.pad}
                        pads={state.drumSamples}
                        playedNote={`${noteLabel(take.playedNote!)} (MIDI ${take.playedNote})`}
                        shared={takes.some(
                          (other) =>
                            other.id !== take.id &&
                            (other.pad
                              ? other.pad.padIndex === take.pad!.padIndex
                              : other.selected && openedForPad === take.pad!.padIndex),
                        )}
                        disabled={busy || automaticActive}
                        onDecide={(replace) =>
                          decideAboutPads([take.pad!.padIndex], replace ? 'replace' : undefined)
                        }
                      />
                    )}
                    {instrument === 'multisample' && (
                      <>
                        <SampleSectionPicker
                          audioBuffer={take.audioBuffer}
                          section={take.section}
                          label={'take ' + take.id}
                          disabled={busy || automaticActive || active}
                          beforeOpen={() => void stopPreview()}
                          onChange={(section) => {
                            void stopPreview();
                            // The reason was about the sound before.
                            setRefusedKeys(undefined);
                            updateTakes((current) =>
                              current.map((item) =>
                                item.id === take.id
                                  ? { ...item, section, noteConfirmed: false }
                                  : item,
                              ),
                            );
                          }}
                        />
                        <NoteSuggestion
                          key={`${take.id}:${take.section?.inPoint}:${take.section?.outPoint}`}
                          pickerId={`take-note-${take.id}`}
                          pickerLabel={'Assign key for take ' + take.id}
                          section={take.section}
                          audioBuffer={take.audioBuffer}
                          noteLabel={noteLabel}
                          confirmedNote={take.noteConfirmed ? take.rootNote : undefined}
                          disabled={busy || automaticActive || active}
                          onConfirm={(note) => confirmTakeNote(take.id, note)}
                          heard={take.sentNote === undefined ? undefined : ownProposal(take)}
                          heardText={differenceText(sentTakes[index])}
                          onAccept={
                            // A key that the app proposes for a sent note is checked at once. One
                            // that the user picks is checked when the takes are added.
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
                        <HeardNote
                          take={sentTakes[index]}
                          confirmed={!!take.noteConfirmed}
                          noteLabel={noteLabel}
                          disabled={busy || automaticActive || active}
                          refusal={
                            refusedKeys && 'take' in refusedKeys && refusedKeys.take === take.id
                              ? refusal
                              : undefined
                          }
                          onUse={() => correctKeys({ take: take.id })}
                        />
                        <details>
                          <summary>Note number</summary>
                          <Numeric
                            label={'Root note for take ' + take.id}
                            text="MIDI note"
                            value={take.rootNote}
                            min={0}
                            max={127}
                            step={1}
                            disabled={busy || automaticActive}
                            set={(value) => confirmTakeNote(take.id, value)}
                          />
                        </details>
                      </>
                    )}
                    <button
                      aria-label={'Listen to take ' + take.id}
                      disabled={busy || automaticActive}
                      onClick={() => void audition(take)}
                      style={button}
                    >
                      Listen
                    </button>
                    <button
                      aria-label={'Remove take ' + take.id}
                      disabled={busy || automaticActive}
                      onClick={() => {
                        void stopPreview();
                        updateTakes((current) => current.filter((item) => item.id !== take.id));
                      }}
                      style={button}
                    >
                      Remove
                    </button>
                    {take.diagnostics?.map(({ kind, severity, message }) =>
                      severity === 'retry' ? (
                        <span key={kind} role="alert">
                          {message} Retry this note before selecting it.
                        </span>
                      ) : (
                        <span key={kind} role="note" data-take-advisory={kind}>
                          Good to know: {message}
                        </span>
                      ),
                    )}
                  </div>
                ))
              )}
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
                <fieldset disabled={automaticActive || busy}>
                  <legend>
                    {target.kind === 'drum'
                      ? targetUnseen
                        ? 'This pad cannot be used'
                        : 'This pad already has a sound'
                      : chosenZone
                        ? 'This zone already has a sound'
                        : 'This note already has a sound'}
                  </legend>
                  <p role={chosenZone && !currentZone ? 'status' : undefined}>
                    {chosenZone
                      ? zoneReplacementText(chosenZone)
                      : target.kind === 'multisample'
                        ? `Replace ${state.multisampleFiles.filter((zone) => zone.included !== false && zone.rootNote === target.rootNote).length} recordings at this note. Every occupying recording must still match this review.`
                        : targetUnseen
                          ? targetUnseen
                          : 'Replace applies only to the sound that is there now. If the project changes first, nothing is replaced.'}
                  </p>
                  <label hidden={!!targetUnseen}>
                    <input
                      type="radio"
                      name="resolution"
                      checked={resolution === 'replace'}
                      onChange={() => {
                        replacingTakeRef.current = takesRef.current.find(
                          (take) => take.selected,
                        )?.id;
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
                                'All MIDI root notes are already reserved. Remove a reviewed take or choose Replace.',
                              );
                              return current;
                            }
                            return current.map((take) =>
                              // The free key is only a proposal, so it is no choice of the user.
                              take.id === first.id &&
                              !(note === take.rootNote && take.noteConfirmed)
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
                    Choose {target.kind === 'drum' ? 'empty pad' : 'free note'}
                  </label>{' '}
                  <label>
                    <input
                      type="radio"
                      name="resolution"
                      checked={resolution === 'cancel'}
                      onChange={() => resolveTarget('cancel')}
                    />{' '}
                    Cancel
                  </label>
                  {mayReplace && instrument === 'multisample' && !placesForTakes(zoneCount, 0) && (
                    <p>{fullInstrument(zoneCount).replacing}</p>
                  )}
                  {replaceDropped && (
                    <p role="status">
                      The takes or keys have changed since you chose Replace. Choose again.
                    </p>
                  )}
                  {resolution === 'cancel' && (
                    <p role="status" data-studio-resolution-cancel>
                      Cancel is chosen, so Add selected takes is turned off and nothing here
                      changes. Your takes stay in review. To add them, choose Replace or Choose{' '}
                      {target.kind === 'drum' ? 'empty pad' : 'free note'}.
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
                  backLabel="Back to takes"
                  onBack={backToReview}
                  onConfirm={confirmWithoutUndo}
                />
              )}
            </section>
          </fieldset>
        </div>
        {(!guided || guidedStep === 'review') && (
          <fieldset
            disabled={confirmDiscard}
            inert={confirmDiscard}
            aria-hidden={confirmDiscard || undefined}
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'flex-end',
              gap: 8,
              marginTop: 14,
              border: 0,
              padding: 0,
              flexShrink: 0,
            }}
          >
            {unheardSelected > 0 && !automaticActive && (
              <p id="add-waits" style={{ flexBasis: '100%', margin: 0, textAlign: 'right' }}>
                {active
                  ? 'The takes can be added once the recording has ended and they were listened to.'
                  : `Listening to take ${selectedSent.length - unheardSelected + 1} of ${selectedSent.length}…`}
              </p>
            )}
            <button onClick={requestClose} style={button}>
              {guided ? 'Continue editing' : 'Cancel'}
            </button>
            <button
              ref={addRef}
              onKeyDown={ignoreHeldEnter}
              onClick={() => void apply()}
              aria-describedby={unheardSelected > 0 && !automaticActive ? 'add-waits' : undefined}
              disabled={
                automaticActive ||
                busy ||
                unheardSelected > 0 ||
                !takes.some((take) => take.selected) ||
                isFull ||
                (instrument === 'multisample' &&
                  divideTakes(resolution === 'replace').adding.some(
                    (take) => !take.noteConfirmed,
                  )) ||
                (asksTarget && resolution === 'cancel')
              }
              style={button}
            >
              {applying ? 'Preparing takes…' : 'Add selected takes'}
            </button>
          </fieldset>
        )}
      </section>
    </div>
  );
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
