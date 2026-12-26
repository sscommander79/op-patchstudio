import { useResampleConsent } from '../../hooks/useResampleConsent';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import {
  chosenZoneText,
  areExpectedOccupants,
  fullInstrument,
  locateChosenZone,
  nearestFreeRoot,
  occupiedRootIndices,
  validateMultisampleZones,
} from '../../utils/multisampleZones';
import { SampleSectionPicker } from './SampleSectionPicker';
import { NoteSuggestion } from './NoteSuggestion';
import { UndoLossWarning } from './UndoLossWarning';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAppContext, type MultisampleFile } from '../../context/AppContext';
import {
  captureExternalTransfer,
  captureFileList,
  resolveCapturedTransfer,
  type CapturedExternalTransfer,
  type IntakeIssue,
} from '../../utils/externalFileIntake';
import {
  prepareAudioImportFiles,
  placeDrumFiles,
  type ImportDestination,
  type PreparedAudioImport,
  type PreparedImportAsset,
} from '../../utils/audioImport';
import type { ExpectedAssetIdentity } from '../../utils/recordingApplication';
import { AudioImportContext, type AudioImportIntent } from './AudioImportContext';
import { LookAtFilesContext } from './LookAtFilesContext';
import { midiNoteToString } from '../../utils/audio';
import { useOwnedDialog } from '../../hooks/useOwnedDialog';
import { ignoreHeldEnter } from '../../utils/ignoreHeldEnter';
import { cookieUtils, COOKIE_KEYS } from '../../utils/cookies';
import { capital, DRUM_PADS, namedPad } from '../../utils/drumLayout';
import type { SampleSection } from '../../utils/sampleSection';
import { replaceBlockedText } from '../../utils/drumPlaces';
import { editorHeading } from '../../utils/editorHeading';

type ReviewRow = {
  asset: PreparedImportAsset;
  reason: string;
  destination: string;
  rootNote: number;
  include: boolean;
  /** The next free pad, because neither the person nor the file name chose one. */
  byOrder?: boolean;
  noteConfirmed?: boolean;
  /** Its note is still being looked for. Only such a file gets a key by itself. */
  listening?: boolean;
  /** The person chose this key, also by dropping the file on it, so nothing that is heard changes it. */
  byHand?: boolean;
  /** The person took the tick off, so nothing that is heard puts it back. */
  leftOut?: boolean;
  suggestedNote?: number;
  targetNote?: number;
  expected?: ExpectedAssetIdentity;
  expectedOccupants?: ExpectedAssetIdentity[];
  replacementTarget?: ExpectedAssetIdentity;
  /** The excluded zone this file was chosen for. `destination` says whether it still is. */
  zone?: MultisampleFile;
};
type Review = {
  operationId: string;
  instrument: 'drum' | 'multisample';
  expectedProjectGeneration: number;
  rows: ReviewRow[];
  issues: IntakeIssue[];
};

const OTHER_FILE =
  'Another file in this import is assigned to this key. Choose Change to assign a different key, or leave this file out.';
/** It waits for the key that a person chose for it, and no other file gets that key meanwhile. */
const reserves = ({ byHand, leftOut, reason }: ReviewRow) =>
  byHand && !leftOut && reason === OTHER_FILE;
/**
 * Gives a file its key, or says why somebody has to choose. The other files of the import count too.
 * What a person chose for a file outlives everything that is found out later: `byHand` for its key or
 * what it replaces, `leftOut` for the tick. Only another choice of the person changes them.
 */
function withKey(
  rows: ReviewRow[],
  id: string,
  rootNote: number,
  zones: readonly MultisampleFile[],
  byHand: boolean,
): ReviewRow[] {
  const inProject = occupiedRootIndices(zones, rootNote).length > 0,
    occupied =
      inProject ||
      occupiedRootIndices(
        rows.filter(
          (other) =>
            other.asset.id !== id &&
            ((other.include && other.destination !== 'unassigned') || (!byHand && reserves(other))),
        ),
        rootNote,
      ).length > 0;
  return rows.map((row) =>
    row.asset.id !== id
      ? row
      : {
          ...row,
          rootNote,
          destination: occupied ? 'unassigned' : 'root',
          include: !occupied && !row.leftOut,
          noteConfirmed: true,
          listening: false,
          byHand,
          expected: undefined,
          reason: inProject
            ? 'This key already has a sound assigned. Replace it below, or choose another key.'
            : occupied
              ? OTHER_FILE
              : '',
        },
  );
}
/**
 * A file that waited for the key of another one gets it when that one is left out, moved or added.
 * Not while a file is still heard, because that can be the one that had the key.
 */
const settled = (rows: ReviewRow[], zones: readonly MultisampleFile[]) =>
  rows.some(({ listening }) => listening)
    ? rows
    : rows
        .filter(({ reason }) => reason === OTHER_FILE)
        .sort((one, other) => Number(other.byHand ?? false) - Number(one.byHand ?? false))
        .reduce(
          (current, { asset, rootNote, byHand = false }) =>
            withKey(current, asset.id, rootNote, zones, byHand),
          rows,
        );
/** The key stays when a section is chosen, if the person chose it. If not, the section is heard. */
const withSection = (row: ReviewRow, section: SampleSection): ReviewRow => ({
  ...row,
  asset: { ...row.asset, section },
  ...(row.destination === 'replace-zone' || row.byHand ? {} : { ...WITHOUT_KEY, listening: true }),
});
/** A file that has no key any more. */
const WITHOUT_KEY = {
  destination: 'unassigned',
  include: false,
  noteConfirmed: false,
  byHand: false,
  expected: undefined,
  reason: '',
} as const;

const WAITING_NOT_ADDED = 'Files still waiting to be imported were not added.';

function intentFromElement(
  target: EventTarget | null,
  zones: readonly MultisampleFile[],
): AudioImportIntent | null {
  const element =
    target instanceof Element ? target.closest<HTMLElement>('[data-audio-import]') : null;
  if (!element) return null;
  const instrument = element.dataset.audioImport;
  if (instrument !== 'drum' && instrument !== 'multisample') return null;
  const pads = element.dataset.drumPads?.split(',').map(Number).filter(Number.isInteger);
  const start = Number(element.dataset.drumPadStart),
    single = Number(element.dataset.drumPad),
    root = Number(element.dataset.multisampleRoot),
    zone = zones[Number(element.dataset.multisampleZone)];
  return {
    instrument,
    drumPads: pads?.length
      ? pads
      : Number.isInteger(start)
        ? Array.from({ length: 24 - start }, (_, index) => start + index)
        : Number.isInteger(single)
          ? [single]
          : undefined,
    multisampleRoot: Number.isInteger(root) ? root : undefined,
    multisampleZone: zone?.included === false ? zone : undefined,
  };
}

export function AudioImportProvider({ children }: { children: ReactNode }) {
  const { state, dispatch } = useAppContext();
  const { requestConsent, cancelConsent, consentDialog, awaitingConsent } = useResampleConsent();
  const stateRef = useRef(state);
  stateRef.current = state;
  const dialogRef = useRef<HTMLDivElement>(null),
    returnFocusRef = useRef<HTMLElement | null>(null),
    focusAfter = useRef<HTMLElement | null>(null);
  const generation = useRef(0),
    abort = useRef<AbortController | null>(null),
    ownedProjectGeneration = useRef<number | null>(null),
    /** The import whose receipt is still to come. */
    pendingCommit = useRef<string | null>(null),
    /** The import that waits for an answer, because Undo could not keep it. */
    openQuestion = useRef<string | null>(null),
    /** The last import that was asked about. Its receipt says the same until the answer is taken. */
    asked = useRef<string | null>(null),
    applySerial = useRef(0);
  const [phase, setPhase] = useState<'idle' | 'resolving' | 'preparing' | 'review' | 'applying'>(
    'idle',
  );
  const [instrument, setInstrument] = useState<Review['instrument']>('drum');
  const [reviewNotice, setReviewNotice] = useState('');
  const [progress, setProgress] = useState({
    discovered: 0,
    prepared: 0,
    rejected: 0,
    capacityExcess: 0,
  });
  const [review, setReview] = useState<Review | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState(false);
  const applyButton = useRef<HTMLButtonElement>(null);
  /** What was added, and what is left. */
  const leftLine = useRef<HTMLParagraphElement>(null);
  const wasAsked = useRef(false);
  /** Files that need no decision are added without the check: on one chosen pad, or on several. */
  const [quiet, setQuiet] = useState<'pad' | 'kit' | null>(null);
  const directPad = quiet === 'pad';
  const [lookAtFiles, setLookAtFiles] = useState(
    () => cookieUtils.getCookie(COOKIE_KEYS.LOOK_AT_FILES) === 'true',
  );
  const lookRef = useRef(lookAtFiles);
  const rememberLook = useCallback((look: boolean) => {
    lookRef.current = look;
    setLookAtFiles(look);
    cookieUtils.setCookie(COOKIE_KEYS.LOOK_AT_FILES, String(look), 365);
  }, []);
  /** Ends what is still unanswered. Who pressed Cancel knows it; everybody else has to be told why. */
  const stopImport = useCallback(
    (message?: string) => {
      const notice = message
        ? {
            id: `import-stopped-${crypto.randomUUID()}`,
            type: 'info' as const,
            title: 'import stopped',
            message,
          }
        : undefined;
      // Once an import is handed over, only the project knows whether it is still unanswered,
      // refused or already added, so the notice goes with the withdrawal.
      const operationId = pendingCommit.current ?? openQuestion.current;
      if (operationId)
        dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId, notice } });
      else if (notice && abort.current) dispatch({ type: 'ADD_NOTIFICATION', payload: notice });
      openQuestion.current = null;
    },
    [dispatch],
  );
  const cancel = useCallback(() => {
    cancelConsent();
    generation.current++;
    abort.current?.abort();
    abort.current = null;
    ownedProjectGeneration.current = null;
    pendingCommit.current = null;
    openQuestion.current = null;
    setPhase('idle');
    setReview(null);
    setQuestion(false);
    setError(null);
    setReviewNotice('');
    setQuiet(null);
    setProgress({ discovered: 0, prepared: 0, rejected: 0, capacityExcess: 0 });
  }, [cancelConsent]);
  /** For Cancel and Escape. */
  const cancelByUser = useCallback(() => {
    stopImport();
    cancel();
  }, [cancel, stopImport]);
  const commit = useCallback(
    (operationId: string, prepared: PreparedAudioImport) => {
      const id = `${operationId}-apply-${++applySerial.current}`;
      pendingCommit.current = id;
      setError(null);
      setPhase('applying');
      dispatch({ type: 'COMMIT_PREPARED_IMPORTS', payload: { operationId: id, prepared } });
    },
    [dispatch],
  );
  const start = useCallback(
    (captured: CapturedExternalTransfer, intent: AudioImportIntent) => {
      if (captured.kind === 'internal') return;
      stopImport(`A newer import was started. ${WAITING_NOT_ADDED}`);
      cancelConsent();
      generation.current++;
      const owned = generation.current;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      returnFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      const directCandidate =
        intent.instrument === 'drum' &&
        intent.drumPads?.length === 1 &&
        !intent.drumReplacement &&
        !intent.drumPadReplacement &&
        !lookRef.current;
      const expectedProjectGeneration = stateRef.current.projectGeneration ?? 0;
      ownedProjectGeneration.current = expectedProjectGeneration;
      pendingCommit.current = null;
      setReview(null);
      setQuestion(false);
      setError(null);
      setReviewNotice('');
      setInstrument(intent.instrument);
      setQuiet(
        directCandidate
          ? 'pad'
          : intent.instrument === 'drum' &&
              !intent.drumReplacement &&
              !intent.drumPadReplacement &&
              !lookRef.current
            ? 'kit'
            : null,
      );
      setPhase('resolving');
      void (async () => {
        try {
          const resolved = await resolveCapturedTransfer(captured, controller.signal);
          if (
            owned !== generation.current ||
            (stateRef.current.projectGeneration ?? 0) !== expectedProjectGeneration
          )
            return;
          setPhase('preparing');
          const currentAssets = [
            ...stateRef.current.drumSamples,
            ...stateRef.current.multisampleFiles,
          ];
          const replacement = intent.drumReplacement,
            padReplacement = intent.drumPadReplacement;
          const chosenZone = resolved.files.length === 1 ? intent.multisampleZone : undefined;
          const zoneTarget =
            chosenZone && locateChosenZone(stateRef.current.multisampleFiles, chosenZone);
          const replacementIdentity = chosenZone ?? replacement ?? padReplacement?.expected;
          const padTarget = padReplacement
            ? stateRef.current.drumSamples[padReplacement.padIndex]
            : undefined;
          const replacementIsCurrent = zoneTarget
            ? 'index' in zoneTarget
            : padReplacement
              ? padTarget?.file === padReplacement.expected.file &&
                padTarget?.audioBuffer === padReplacement.expected.audioBuffer
              : replacement &&
                currentAssets.some(
                  (item) =>
                    item.file === replacement.file && item.audioBuffer === replacement.audioBuffer,
                );
          const existingDecodedBytes =
            currentAssets.reduce(
              (sum, item) =>
                sum +
                (item.audioBuffer
                  ? 24 + 4 * item.audioBuffer.numberOfChannels * item.audioBuffer.length
                  : 0),
              0,
            ) -
            (replacementIsCurrent && replacementIdentity?.audioBuffer
              ? 24 +
                4 *
                  replacementIdentity.audioBuffer.numberOfChannels *
                  replacementIdentity.audioBuffer.length
              : 0);
          let prepared = await prepareAudioImportFiles(
            resolved.files,
            intent.instrument,
            expectedProjectGeneration,
            stateRef.current.midiNoteMapping,
            controller.signal,
            (value) => {
              if (owned === generation.current)
                setProgress({
                  discovered: value.discovered,
                  prepared: value.prepared,
                  rejected: value.rejected,
                  capacityExcess: value.capacityExcess,
                });
            },
            undefined,
            { existingDecodedBytes },
          );
          if (
            owned !== generation.current ||
            (stateRef.current.projectGeneration ?? 0) !== expectedProjectGeneration
          )
            return;
          const neededConsent = Boolean(prepared.resampleOffers?.length);
          if (neededConsent) {
            setQuiet(null);
            const accepted = await requestConsent(
              prepared.rejected.map((item) => `${item.path}: ${item.reason}`).join(' '),
            );
            if (owned !== generation.current || controller.signal.aborted) return;
            if (!accepted) {
              cancelByUser();
              return;
            }
            const offers = prepared.resampleOffers;
            const fallback = await prepareAudioImportFiles(
              offers,
              intent.instrument,
              expectedProjectGeneration,
              stateRef.current.midiNoteMapping,
              controller.signal,
              undefined,
              undefined,
              {
                allowResampled: true,
                existingDecodedBytes:
                  existingDecodedBytes +
                  prepared.assets.reduce(
                    (sum, item) =>
                      sum + 24 + 4 * item.audioBuffer.numberOfChannels * item.audioBuffer.length,
                    0,
                  ),
              },
            );
            if (
              owned !== generation.current ||
              controller.signal.aborted ||
              (stateRef.current.projectGeneration ?? 0) !== expectedProjectGeneration
            )
              return;
            const offeredIds = new Set(offers.map((item) => item.id));
            // A sound with another rate keeps its turn, because the free pads go by the order.
            const order = new Map(resolved.files.map(({ id }, index) => [id, index]));
            prepared = {
              ...prepared,
              assets: [...prepared.assets, ...fallback.assets].sort(
                (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
              ),
              rejected: [
                ...prepared.rejected.filter((item) => !offeredIds.has(item.id)),
                ...fallback.rejected,
              ],
              excess: [...prepared.excess, ...fallback.excess],
            };
          }
          const occupiedDrums = stateRef.current.drumSamples;
          const chosenPads = new Map<string, number | null>(),
            pads = intent.drumPads;
          if (pads)
            resolved.files.forEach((record, index) => {
              const place = record.sourceOrdinal ?? index;
              if (place < pads.length) chosenPads.set(record.id, pads[place]);
              else if (pads.length > 1) chosenPads.set(record.id, null);
            });
          const places = new Map(
            intent.instrument === 'drum'
              ? placeDrumFiles(
                  prepared.assets
                    .slice(replacement || padReplacement ? 1 : 0)
                    .map(({ id, file }) => ({ id, name: file.name })),
                  occupiedDrums,
                  chosenPads,
                ).map((place) => [place.id, place])
              : [],
          );
          let rows = prepared.assets.map((asset, index): ReviewRow => {
            if (intent.instrument === 'drum') {
              if (index === 0 && replacement)
                return {
                  asset,
                  reason: 'This replaces the sound without a pad that you chose.',
                  destination: 'replace-selected',
                  rootNote: 60,
                  include: true,
                  expected: replacement,
                  replacementTarget: replacement,
                };
              if (index === 0 && padReplacement) {
                const { padIndex, expected } = padReplacement,
                  current = occupiedDrums[padIndex];
                const same =
                  Number.isInteger(padIndex) &&
                  padIndex >= 0 &&
                  padIndex < 24 &&
                  current?.isLoaded &&
                  current.file === expected.file &&
                  current.audioBuffer === expected.audioBuffer;
                const blocked = same && replaceBlockedText(occupiedDrums, { padIndex });
                return {
                  asset,
                  reason:
                    blocked ||
                    (same
                      ? `This replaces the sound on ${namedPad(padIndex)}.`
                      : 'The sound on this pad has changed since you chose to replace it. Choose a pad again.'),
                  destination: same && !blocked ? `replace:${padIndex}` : 'unassigned',
                  rootNote: 60,
                  include: true,
                  expected: same && !blocked ? expected : undefined,
                };
              }
              const place = places.get(asset.id);
              return {
                asset,
                reason: place?.question ?? '',
                destination:
                  typeof place?.padIndex === 'number' ? `pad:${place.padIndex}` : 'unassigned',
                byOrder: place?.byOrder,
                rootNote: 60,
                include: true,
              };
            }
            if (chosenZone) {
              const { midiNote } = asset.metadata;
              return {
                asset,
                reason: '',
                destination: 'replace-zone',
                rootNote: chosenZone.rootNote,
                // For a new zone instead, which needs a key.
                suggestedNote: midiNote >= 0 && midiNote <= 127 ? midiNote : undefined,
                include: true,
                zone: chosenZone,
              };
            }
            const suggested =
              index === 0 && intent.multisampleRoot !== undefined
                ? intent.multisampleRoot
                : asset.metadata.midiNote;
            const known = Number.isInteger(suggested) && suggested >= 0 && suggested <= 127;
            return {
              asset,
              reason:
                !known &&
                (intent.multisampleRoot !== undefined ||
                  (suggested !== undefined && suggested !== -1))
                  ? 'Invalid root note. Edit the root to a whole MIDI value from 0 to 127.'
                  : '',
              destination: 'unassigned',
              rootNote: known ? suggested : 60,
              suggestedNote: known ? suggested : undefined,
              targetNote: index === 0 ? intent.multisampleRoot : undefined,
              include: false,
              noteConfirmed: false,
              listening: index > 0 || intent.multisampleRoot === undefined,
            };
          });
          const target = intent.multisampleRoot;
          if (rows.length && !chosenZone && target !== undefined && target >= 0 && target <= 127)
            rows = withKey(rows, rows[0].asset.id, target, stateRef.current.multisampleFiles, true);
          const issues = [
            ...resolved.failed,
            ...resolved.unsupported,
            ...prepared.rejected.map((item) => ({ name: item.path, reason: item.reason })),
            ...prepared.excess.map((item) => ({ name: item.path, reason: item.reason })),
          ];
          const nextReview = {
            operationId: captured.operationId,
            instrument: intent.instrument,
            expectedProjectGeneration,
            rows,
            issues,
          };
          setReview(nextReview);
          if (
            intent.instrument === 'drum' &&
            rows.length > 0 &&
            !neededConsent &&
            !issues.length &&
            !lookRef.current &&
            // A replacement always has a reason, and so has everything else that is to be decided.
            rows.every(({ reason }) => !reason)
          ) {
            commit(captured.operationId, {
              instrument: 'drum',
              expectedProjectGeneration,
              assets: rows.map(({ asset }) => asset),
              selections: rows.map(({ asset, destination, byOrder }) => ({
                id: asset.id,
                byOrder,
                destination: {
                  kind: 'drum-pad',
                  padIndex: Number(destination.split(':')[1]),
                  decision: 'choose-empty',
                },
              })),
            });
          } else {
            setQuiet(null);
            setPhase('review');
          }
        } catch (reason) {
          if (owned !== generation.current || controller.signal.aborted) return;
          abort.current = null;
          setQuiet(null);
          setError(reason instanceof Error ? reason.message : 'Import preparation failed');
          setPhase('review');
        }
      })();
    },
    [cancelByUser, cancelConsent, commit, requestConsent, stopImport],
  );
  const beginFiles = useCallback(
    (files: ArrayLike<File>, intent: AudioImportIntent) => start(captureFileList(files), intent),
    [start],
  );
  const beginDrop = useCallback(
    (transfer: DataTransfer, intent: AudioImportIntent) =>
      start(captureExternalTransfer(transfer), intent),
    [start],
  );
  useEffect(() => {
    const onDrop = (event: DragEvent) => {
      const intent = intentFromElement(event.target, stateRef.current.multisampleFiles);
      if (!intent || !event.dataTransfer) return;
      const captured = captureExternalTransfer(event.dataTransfer);
      if (captured.kind === 'internal') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      start(captured, intent);
    };
    document.addEventListener('drop', onDrop, true);
    return () => document.removeEventListener('drop', onDrop, true);
  }, [start]);
  useEffect(() => {
    if (
      ownedProjectGeneration.current !== null &&
      (state.projectGeneration ?? 0) !== ownedProjectGeneration.current
    ) {
      stopImport(`The project was replaced or reset. ${WAITING_NOT_ADDED}`);
      cancel();
    }
  }, [cancel, state.projectGeneration, stopImport]);
  useEffect(
    () => () => {
      generation.current++;
      abort.current?.abort();
    },
    [],
  );
  useEffect(() => {
    const receipt = state.importCommitResult;
    if (!review || !receipt || receipt.operationId !== pendingCommit.current) return;
    if (receipt.status === 'undo-loss' && receipt.operationId === asked.current) return;
    pendingCommit.current = null;
    if (receipt.status === 'undo-loss') {
      openQuestion.current = asked.current = receipt.operationId;
      setQuiet(null);
      setPhase('review');
      setQuestion(true);
      return;
    }
    setQuestion(false);
    if (receipt.status === 'rejected') {
      setQuiet(null);
      setPhase('review');
      setError(receipt.error ?? 'Import was rejected');
      return;
    }
    const applied = new Set(receipt.appliedIds ?? []);
    setReview((current) => {
      if (!current) return current;
      const remaining = current.rows.filter((row) => !applied.has(row.asset.id));
      if (remaining.length) {
        setQuiet(null);
        setPhase('review');
        setReviewNotice(`${applied.size} added; ${remaining.length} not added.`);
        return { ...current, rows: settled(remaining, state.multisampleFiles) };
      }
      queueMicrotask(() => {
        focusAfter.current = editorHeading();
        cancel();
      });
      return current;
    });
  }, [cancel, review, state.importCommitResult, state.multisampleFiles]);
  useLayoutEffect(() => {
    if (question) wasAsked.current = true;
    if (question || phase === 'applying') return;
    if (wasAsked.current && phase === 'review') applyButton.current?.focus();
    wasAsked.current = false;
  }, [question, phase]);
  // The line says how many were added and how many are left, so it is another one each time.
  useLayoutEffect(() => leftLine.current?.focus(), [reviewNotice]);
  const confirmWithoutUndo = () => {
    if (!openQuestion.current) return;
    // Nothing would answer a yes to a question that is gone.
    if (!state.undoQuestions?.some(({ operationId }) => operationId === openQuestion.current))
      return backToReview();
    pendingCommit.current = openQuestion.current;
    openQuestion.current = null;
    setPhase('applying');
    dispatch({ type: 'APPLY_WITHOUT_UNDO', payload: { operationId: pendingCommit.current } });
  };
  const backToReview = () => {
    if (!openQuestion.current) return;
    const operationId = openQuestion.current;
    openQuestion.current = null;
    dispatch({ type: 'WITHDRAW_UNDO_QUESTION', payload: { operationId } });
    setQuestion(false);
  };
  /** The chosen zone as it is now, wherever it is now. */
  const currentZone = (zone: MultisampleFile) => {
    const found = locateChosenZone(state.multisampleFiles, zone);
    return 'index' in found ? state.multisampleFiles[found.index] : undefined;
  };
  /** What a file replaces at a key, after it was first chosen for one zone. */
  const replacedAtKey = (row: ReviewRow) => {
    const key = midiNoteToString(row.rootNote, state.midiNoteMapping),
      there = occupiedRootIndices(state.multisampleFiles, row.rootNote).map(
        (index) => state.multisampleFiles[index],
      ),
      names = there.map(({ name }) => `“${name}”`).join(' and ');
    return areExpectedOccupants(there, row.expectedOccupants)
      ? { option: `Replace ${names} at ${key}`, text: `This replaces ${names} at ${key}.` }
      : {
          option: 'Choose a key again',
          text: `What is at ${key} has changed since you chose to replace it. Choose Change to assign a key again.`,
        };
  };
  const zoneCount = state.multisampleFiles.length;
  const isFull = review?.instrument === 'multisample' && zoneCount >= 24;
  const adding =
    review?.rows.filter(
      (row) => row.include && (review.instrument === 'drum' || row.destination !== 'unassigned'),
    ).length ?? 0;
  const listening = review?.rows.filter((row) => row.listening).length ?? 0;
  /** Why no sound can be added yet. */
  const nothingToAdd = (rows: ReviewRow[]) => {
    if (rows.some((row) => row.include && row.destination !== 'unassigned')) return '';
    const leftOut = rows.filter((row) => row.destination !== 'unassigned').length;
    if (!leftOut) return 'Assign a key to a sound before adding it.';
    return leftOut === rows.length
      ? 'Select a sound again to add it.'
      : 'Select a sound again, or assign a key to one that has none.';
  };
  const apply = () => {
    if (!review || pendingCommit.current || openQuestion.current) return;
    const selections = review.rows
      .filter((row) => row.include)
      .map((row) => {
        let destination: ImportDestination;
        if (review.instrument === 'drum') {
          if (row.destination === 'unassigned') destination = { kind: 'drum-unassigned' };
          else if (row.destination === 'replace-selected' && row.replacementTarget)
            destination = {
              kind: 'drum-asset',
              decision: 'replace',
              expected: row.replacementTarget,
            };
          else {
            const [decisionText, indexText] = row.destination.split(':');
            const padIndex = Number(indexText);
            destination =
              decisionText === 'replace'
                ? { kind: 'drum-pad', padIndex, decision: 'replace', expected: row.expected }
                : { kind: 'drum-pad', padIndex, decision: 'choose-empty' };
          }
        } else {
          // Multisample unassigned is an explicit pending assignment, independent of Include.
          if (row.destination === 'unassigned') return null;
          destination =
            row.destination === 'replace-zone' && row.zone
              ? // What the review says at this moment is what gets agreed to.
                { kind: 'multisample-zone', zone: currentZone(row.zone) ?? row.zone }
              : row.destination === 'replace'
                ? {
                    kind: 'multisample-root',
                    rootNote: row.rootNote,
                    decision: 'replace',
                    expected: row.expected,
                    expectedOccupants: row.expectedOccupants,
                  }
                : { kind: 'multisample-root', rootNote: row.rootNote, decision: 'choose-free' };
        }
        return { id: row.asset.id, destination, byOrder: row.byOrder };
      })
      .filter((item): item is NonNullable<typeof item> => Boolean(item));
    if (review.instrument === 'multisample') {
      const roots = selections.flatMap((item) =>
        item.destination.kind === 'multisample-zone'
          ? []
          : [item.destination.kind === 'multisample-root' ? item.destination.rootNote : -1],
      );
      const conflict = validateMultisampleZones(roots.map((rootNote) => ({ rootNote })))
        .conflicts[0];
      if (conflict) {
        setError(
          conflict.reason === 'invalid-root'
            ? 'Invalid root note. Edit the root to a whole MIDI value from 0 to 127.'
            : 'Two selected recordings use the same key. Choose different keys, or leave one out.',
        );
        return;
      }
    }
    if (!selections.length) {
      setError('Select at least one file to apply');
      return;
    }
    commit(review.operationId, {
      instrument: review.instrument,
      expectedProjectGeneration: review.expectedProjectGeneration,
      assets: review.rows.map((row) => row.asset),
      selections,
    });
  };
  /** Several files can be heard before the next render, so each looks at the rows as they are then. */
  const changeRows = (change: (rows: ReviewRow[]) => ReviewRow[]) => {
    const zones = stateRef.current.multisampleFiles;
    setReview((current) => current && { ...current, rows: settled(change(current.rows), zones) });
  };
  const changeRow = (id: string, change: (row: ReviewRow) => ReviewRow) =>
    changeRows((rows) => rows.map((row) => (row.asset.id === id ? change(row) : row)));
  const update = (id: string, patch: Partial<ReviewRow>) =>
    changeRow(id, (row) => ({ ...row, ...patch }));
  /** A place that is chosen in the check of files for a kit. It answers what was in doubt. */
  const choosePlace = (row: ReviewRow, destination: string) => {
    const [kind, padIndex] = destination.split(':'),
      { drumSamples } = stateRef.current,
      current = drumSamples[Number(padIndex)],
      blocked =
        (kind === 'pad' || kind === 'replace') &&
        replaceBlockedText(drumSamples, { padIndex: Number(padIndex) });
    if (blocked) return update(row.asset.id, { reason: blocked });
    update(row.asset.id, {
      destination,
      byOrder: false,
      reason: '',
      expected:
        destination === 'replace-selected'
          ? row.replacementTarget
          : kind === 'replace'
            ? { file: current?.file ?? null, audioBuffer: current?.audioBuffer ?? null }
            : undefined,
    });
  };
  const giveKey = (id: string, rootNote: number) => {
    update(id, { leftOut: false });
    changeRows((rows) => withKey(rows, id, rootNote, stateRef.current.multisampleFiles, true));
  };
  const heardNote = (id: string, note: number | null) =>
    changeRows((rows) => {
      if (!rows.find((row) => row.asset.id === id)?.listening) return rows;
      return note === null
        ? rows.map((row) => (row.asset.id === id ? { ...row, listening: false } : row))
        : withKey(rows, id, note, stateRef.current.multisampleFiles, false);
    });

  const value = useMemo(() => ({ beginFiles, beginDrop }), [beginDrop, beginFiles]);
  const look = useMemo<[boolean, (look: boolean) => void]>(
    () => [lookAtFiles, rememberLook],
    [lookAtFiles, rememberLook],
  );
  useOwnedDialog({
    active: phase !== 'idle' && !directPad && !awaitingConsent,
    dialogRef,
    onClose: () => {
      if (!pendingCommit.current) cancelByUser();
    },
    returnFocus: returnFocusRef.current,
    focusAfter,
  });
  return (
    <AudioImportContext.Provider value={value}>
      <LookAtFilesContext.Provider value={look}>{children}</LookAtFilesContext.Provider>
      {consentDialog}
      {phase !== 'idle' && directPad && (
        <div
          role="status"
          className="studio-reading-note"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 10000,
            padding: '10px 14px',
            background: 'var(--studio-panel)',
            border: '1px solid var(--studio-border)',
            color: 'var(--studio-text)',
          }}
        >
          Adding sample to selected pad…
        </div>
      )}
      {phase !== 'idle' && !directPad && !awaitingConsent && (
        <div
          className="studio-import-backdrop"
          style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,.5)' }}
        >
          <div
            data-workspace-modal="import"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-label="Import audio"
            tabIndex={-1}
            style={{
              position: 'fixed',
              inset: '8%',
              zIndex: 10000,
              overflow: 'auto',
              background: 'var(--color-bg-primary)',
              border: '1px solid var(--color-border-medium)',
              borderRadius: 8,
              padding: 24,
              boxShadow: '0 8px 30px rgba(0,0,0,.3)',
            }}
          >
            <h2 style={{ marginTop: 0 }}>
              {instrument === 'drum' ? 'Add sounds to your kit' : 'Add audio to your instrument'}
            </h2>
            {phase !== 'review' && (
              <p role="status">
                {phase === 'applying'
                  ? 'Adding sounds…'
                  : phase === 'resolving'
                    ? 'Reading dropped files and folders…'
                    : `Preparing ${progress.prepared + progress.rejected + progress.capacityExcess} of ${progress.discovered} files…`}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            {reviewNotice && (
              <p role="status" ref={leftLine} tabIndex={-1}>
                {reviewNotice}{' '}
                {isFull
                  ? 'Replace recordings to add them, or close this review without adding the remaining files.'
                  : `Choose their ${review?.instrument === 'drum' ? 'pads' : 'keys'} to add them, or close this review without adding the remaining files.`}
              </p>
            )}
            {review && !quiet && (
              <>
                <p>
                  {review.rows.length} audio file{review.rows.length === 1 ? '' : 's'} ready. Check
                  where each sound belongs. Your original files stay unchanged.
                </p>
                {review.instrument === 'multisample' && (
                  <p>
                    A recording plays at its original pitch on its own key, and higher or lower on
                    the others. C3 and C4 can both mean note 60; here it is{' '}
                    {midiNoteToString(60, state.midiNoteMapping)}.
                  </p>
                )}
                {review.issues.length > 0 && (
                  <div role="status">
                    <strong>
                      {review.issues.length} item{review.issues.length === 1 ? '' : 's'} could not
                      be prepared
                    </strong>
                    <ul>
                      {review.issues.map((issue, index) => (
                        <li key={`${issue.name}-${index}`}>
                          {issue.name}: {issue.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {/* Far from the button that asks, so its second press meets no answer. */}
                {question && (
                  <UndoLossWarning
                    backLabel="Back to import"
                    onBack={backToReview}
                    onConfirm={confirmWithoutUndo}
                  />
                )}
                <fieldset
                  disabled={phase === 'applying' || question}
                  style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
                >
                  <ul style={{ padding: 0, listStyle: 'none' }}>
                    {review.rows.map((row) => (
                      <li key={row.asset.id} className="studio-import-row">
                        <label>
                          <input
                            aria-label={`Include ${row.asset.file.name}`}
                            type="checkbox"
                            checked={row.include}
                            disabled={
                              review.instrument === 'multisample' && row.noteConfirmed === false
                            }
                            onChange={(event) =>
                              update(row.asset.id, {
                                include: event.target.checked,
                                leftOut: !event.target.checked,
                              })
                            }
                          />{' '}
                          {row.asset.file.name}
                        </label>
                        {(row.reason || row.byOrder) && (
                          <p className="studio-import-reason">
                            {row.reason || 'By order only: its name does not mean one pad.'}
                          </p>
                        )}
                        {row.zone && (
                          <>
                            {row.destination === 'replace' && row.include && (
                              <p role="status" className="studio-import-reason">
                                {replacedAtKey(row).text}
                              </p>
                            )}
                            {row.destination === 'replace-zone' && row.include && (
                              <p role="status" className="studio-import-reason">
                                {chosenZoneText(
                                  state.multisampleFiles,
                                  row.zone,
                                  (note) => midiNoteToString(note, state.midiNoteMapping),
                                  (zone) => `This replaces ${zone}.`,
                                )}
                              </p>
                            )}
                            <label>
                              Use this sound to{' '}
                              <select
                                aria-label={`Destination for ${row.asset.file.name}`}
                                className="studio-import-zone-choice"
                                value={row.destination === 'replace-zone' ? 'replace-zone' : 'new'}
                                onChange={(event) =>
                                  update(
                                    row.asset.id,
                                    event.target.value === 'replace-zone'
                                      ? {
                                          destination: 'replace-zone',
                                          include: true,
                                          leftOut: false,
                                          noteConfirmed: undefined,
                                          listening: false,
                                          reason: '',
                                        }
                                      : { ...WITHOUT_KEY, listening: true },
                                  )
                                }
                              >
                                <option value="replace-zone">
                                  Replace “{(currentZone(row.zone) ?? row.zone).name}”
                                </option>
                                <option value="new">
                                  {row.destination === 'replace'
                                    ? replacedAtKey(row).option
                                    : 'Add it as a new recording'}
                                </option>
                              </select>
                            </label>
                          </>
                        )}
                        {row.asset.metadata.resampled && (
                          <p role="status">
                            {resampledImportNotice({
                              originalSampleRate: row.asset.metadata.sourceSampleRate,
                              audioBuffer: row.asset.audioBuffer,
                              resampled: true,
                            })}
                          </p>
                        )}
                        {review.instrument === 'multisample' &&
                          row.destination !== 'replace-zone' && (
                            <NoteSuggestion
                              key={`${row.asset.id}:${row.asset.section?.inPoint}:${row.asset.section?.outPoint}`}
                              suggestedNote={row.asset.section ? undefined : row.suggestedNote}
                              targetNote={row.targetNote}
                              pickerId={`import-note-${row.asset.id}`}
                              pickerLabel={`Assign key for ${row.asset.file.name}`}
                              section={row.asset.section}
                              audioBuffer={row.asset.audioBuffer}
                              noteLabel={(note) => midiNoteToString(note, state.midiNoteMapping)}
                              confirmedNote={row.noteConfirmed ? row.rootNote : undefined}
                              disabled={phase === 'applying'}
                              onConfirm={(note) => giveKey(row.asset.id, note)}
                              onHeard={(note) => heardNote(row.asset.id, note)}
                              onChangeRequested={() =>
                                update(row.asset.id, { ...WITHOUT_KEY, listening: false })
                              }
                            />
                          )}

                        {review.instrument === 'drum' ? (
                          <select
                            aria-label={`Destination for ${row.asset.file.name}`}
                            value={row.destination}
                            onChange={(event) => choosePlace(row, event.target.value)}
                          >
                            <option value="unassigned">Keep without a pad</option>
                            {row.replacementTarget && (
                              <option value="replace-selected">
                                Replace the sound without a pad that you chose
                              </option>
                            )}
                            {state.drumSamples.slice(0, DRUM_PADS).map((sample, index) => (
                              <option
                                key={index}
                                value={sample?.isLoaded ? `replace:${index}` : `pad:${index}`}
                              >
                                {sample?.isLoaded
                                  ? `Replace ${namedPad(index)} (${sample.name})`
                                  : capital(namedPad(index))}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <>
                            {row.noteConfirmed &&
                              (occupiedRootIndices(state.multisampleFiles, row.rootNote).length >
                                0 ||
                                occupiedRootIndices(
                                  review.rows.filter(
                                    (other) =>
                                      other.asset.id !== row.asset.id &&
                                      other.include &&
                                      other.destination !== 'unassigned',
                                  ),
                                  row.rootNote,
                                ).length > 0) && (
                                <select
                                  aria-label={`Assignment for ${row.asset.file.name}`}
                                  value={row.destination}
                                  onChange={(event) => {
                                    const destination = event.target.value;
                                    if (destination === 'nearest') {
                                      const others = [
                                        ...stateRef.current.multisampleFiles,
                                        ...review.rows.filter(
                                          (other) =>
                                            other.asset.id !== row.asset.id &&
                                            other.include &&
                                            other.destination !== 'unassigned',
                                        ),
                                      ];
                                      const free = nearestFreeRoot(others, row.rootNote);
                                      if (free === null) {
                                        setError(
                                          'No free MIDI key is available. Replace a recording or cancel.',
                                        );
                                        return;
                                      }
                                      update(row.asset.id, {
                                        rootNote: free,
                                        destination: 'root',
                                        include: true,
                                        leftOut: false,
                                        noteConfirmed: true,
                                        byHand: true,
                                        expected: undefined,
                                        reason: '',
                                      });
                                    } else if (destination === 'replace') {
                                      const occupants = occupiedRootIndices(
                                        stateRef.current.multisampleFiles,
                                        row.rootNote,
                                      ).map((index) => stateRef.current.multisampleFiles[index]);
                                      const current = occupants[0];
                                      update(row.asset.id, {
                                        destination,
                                        include: true,
                                        leftOut: false,
                                        byHand: true,
                                        expectedOccupants: occupants.map(
                                          ({ file, audioBuffer }) => ({ file, audioBuffer }),
                                        ),
                                        expected: {
                                          file: current?.file ?? null,
                                          audioBuffer: current?.audioBuffer ?? null,
                                        },
                                      });
                                    } else if (destination === 'root')
                                      // If another file still has the key, this one waits for it.
                                      changeRows((rows) =>
                                        withKey(
                                          rows,
                                          row.asset.id,
                                          row.rootNote,
                                          stateRef.current.multisampleFiles,
                                          true,
                                        ),
                                      );
                                    else
                                      update(row.asset.id, {
                                        destination,
                                        byHand: true,
                                        expected: undefined,
                                        // It does not wait for the key any more.
                                        reason: row.reason === OTHER_FILE ? '' : row.reason,
                                      });
                                  }}
                                >
                                  <option value="unassigned">Don't add yet</option>
                                  <option
                                    value="nearest"
                                    disabled={state.multisampleFiles.length >= 24}
                                  >
                                    Nearest free key
                                  </option>
                                  {!state.multisampleFiles.some(
                                    (file) =>
                                      file.included !== false && file.rootNote === row.rootNote,
                                  ) && <option value="root">Assign to this key</option>}
                                  {state.multisampleFiles.some(
                                    (file) =>
                                      file.included !== false && file.rootNote === row.rootNote,
                                  ) && (
                                    <option value="replace">
                                      {occupiedRootIndices(state.multisampleFiles, row.rootNote)
                                        .length === 1
                                        ? 'Replace recording at this note'
                                        : `Replace ${occupiedRootIndices(state.multisampleFiles, row.rootNote).length} recordings at this note`}
                                    </option>
                                  )}
                                </select>
                              )}
                          </>
                        )}
                        <details className="studio-technical-details">
                          <summary>
                            {review.instrument === 'drum'
                              ? 'Audio file details'
                              : `Section and file details${row.asset.section ? ' (a section is chosen)' : ''}`}
                          </summary>
                          {review.instrument === 'multisample' && (
                            <SampleSectionPicker
                              audioBuffer={row.asset.audioBuffer}
                              section={row.asset.section}
                              label={row.asset.file.name}
                              disabled={phase === 'applying'}
                              onChange={(section) =>
                                changeRow(row.asset.id, (now) => withSection(now, section))
                              }
                            />
                          )}
                          <div>
                            {row.asset.metadata.format.toUpperCase()} source · source bit depth{' '}
                            {row.asset.metadata.bitDepth === undefined
                              ? 'unknown'
                              : `${row.asset.metadata.bitDepth}-bit`}{' '}
                            · source rate{' '}
                            {row.asset.metadata.sourceSampleRate === undefined
                              ? 'unknown'
                              : `${row.asset.metadata.sourceSampleRate} Hz`}{' '}
                            · source channels{' '}
                            {row.asset.metadata.sourceChannels === undefined
                              ? 'unknown'
                              : row.asset.metadata.sourceChannels}{' '}
                            · decoded {row.asset.audioBuffer.sampleRate} Hz /{' '}
                            {row.asset.audioBuffer.numberOfChannels} ch
                          </div>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {isFull &&
                    (review.rows.some(
                      (row) =>
                        row.destination === 'unassigned' ||
                        (row.destination === 'root' && row.include),
                    ) ? (
                      <p role="status">{fullInstrument(zoneCount).notice}</p>
                    ) : (
                      <p>{fullInstrument(zoneCount).replacing}</p>
                    ))}
                  {review.instrument === 'multisample' &&
                    (listening ? (
                      <p role="status">
                        Listening for the note of {listening} file{listening === 1 ? '' : 's'}…
                      </p>
                    ) : (
                      nothingToAdd(review.rows) && <p role="status">{nothingToAdd(review.rows)}</p>
                    ))}
                  <button
                    ref={applyButton}
                    type="button"
                    className="studio-button-primary"
                    disabled={phase !== 'review' || !adding || listening > 0}
                    onKeyDown={ignoreHeldEnter}
                    onClick={apply}
                  >
                    {phase === 'applying'
                      ? 'Adding sounds…'
                      : adding
                        ? `Add ${adding} sound${adding === 1 ? '' : 's'}`
                        : 'Add sounds'}
                  </button>
                </fieldset>
              </>
            )}
            <button
              type="button"
              className="studio-button-secondary"
              disabled={phase === 'applying'}
              onKeyDown={ignoreHeldEnter}
              onClick={cancelByUser}
            >
              {reviewNotice && !question ? 'Done' : 'Cancel import'}
            </button>
          </div>
        </div>
      )}
    </AudioImportContext.Provider>
  );
}
