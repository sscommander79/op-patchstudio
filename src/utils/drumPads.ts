/**
 * The drum pads that recorded takes go to: which note is meant for which pad, and what may become of
 * a sound that is on it already. The dialogs only show what is decided here. The recorded MIDI note
 * says nothing about the key that plays a pad: that depends on the pad alone.
 */
import type { DrumSample } from '../context/AppContext';
import { capital, DRUM_LAYOUT, DRUM_PADS, namedPad, padNote, type PadLayout } from './drumLayout';
import { isUsedUnseen, usedUnseenText } from './drumPlaces';
import { hasSameAudio } from './multisampleZones';
import type { ExpectedAssetIdentity } from './recordingApplication';

export { DRUM_PADS };

/** The pad of one take. It belongs to that take, whatever happens to the others. */
export interface PadDestination {
  padIndex: number;
  /** What was on the pad when this was decided. Both are null for an empty pad. */
  expected: ExpectedAssetIdentity;
  /** Someone chose that the take takes the place of exactly that sound. */
  replace: boolean;
}

const NOTHING: ExpectedAssetIdentity = { audioBuffer: null, file: null };
type Pads = readonly (DrumSample | undefined)[];
/** The sound on a pad, if there is one. */
export const padSound = (pads: Pads, padIndex: number) =>
  pads[padIndex]?.isLoaded ? pads[padIndex] : undefined;
const identity = (sound: DrumSample | undefined): ExpectedAssetIdentity =>
  sound ? { audioBuffer: sound.audioBuffer, file: sound.file } : NOTHING;

/** "pad 3, snare", "pads 1, 2 and 5", counted as the user sees them. */
export function padList(indices: readonly number[]) {
  const pads = [...new Set(indices)].sort((a, b) => a - b),
    shown = pads.map((index) => index + 1);
  return pads.length < 2
    ? namedPad(pads[0])
    : `pads ${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
/** The same at the start of a sentence that says something about them: "Pad 3, snare, is left out". */
export const padSubject = (indices: readonly number[]) =>
  `${capital(padList(indices))}${new Set(indices).size === 1 ? ',' : ''}`;

type PadConflictReason =
  /** Another selected take is meant for the same pad. */
  | 'several'
  /** The pad had this sound when the take was recorded, and nobody chose to replace it. */
  | 'undecided'
  /** Something else is on the pad than when it was decided. */
  | 'changed'
  /** The pad looks empty, but a sound that is shown elsewhere is exported to it. */
  | 'unseen';
/** Why a take cannot go on its pad as it was decided, looking at that pad alone. */
export function padConflict(
  { padIndex, expected, replace }: PadDestination,
  pads: Pads,
): Exclude<PadConflictReason, 'several'> | undefined {
  if (!hasSameAudio(identity(padSound(pads, padIndex)), expected)) return 'changed';
  if (isUsedUnseen(pads, padIndex)) return 'unseen';
  return padSound(pads, padIndex) && !replace ? 'undecided' : undefined;
}
/** A pad that was emptied since has nothing left to protect, so its take can simply go there. */
export const onPadsNow = (destination: PadDestination, pads: Pads): PadDestination =>
  padSound(pads, destination.padIndex)
    ? destination
    : { ...destination, expected: NOTHING, replace: false };
/** The destination after the user decided about the sound that is on the pad now. */
export const decidePad = (padIndex: number, pads: Pads, replace: boolean): PadDestination => ({
  padIndex,
  expected: identity(padSound(pads, padIndex)),
  replace: replace && !!padSound(pads, padIndex),
});

/**
 * Everything that keeps these takes from going on their pads together, or nothing. `alsoWanted` are
 * pads that a take without a pad of its own goes to.
 */
export function padConflictText(
  destinations: readonly PadDestination[],
  pads: Pads,
  alsoWanted: readonly number[] = [],
): string | undefined {
  const wanted = [...destinations.map(({ padIndex }) => padIndex), ...alsoWanted],
    several = wanted.filter((padIndex, index) => wanted.indexOf(padIndex) !== index),
    failing = (reason: PadConflictReason) =>
      destinations
        .filter((destination) => padConflict(destination, pads) === reason)
        .map(({ padIndex }) => padIndex),
    changed = failing('changed'),
    undecided = failing('undecided'),
    one = (indices: number[]) => new Set(indices).size === 1;
  const reasons = [
    ...new Set(wanted.flatMap((padIndex) => usedUnseenText(pads, padIndex) ?? [])),
    ...(several.length
      ? [
          `More than one selected take is meant for ${padList(several)}. Select only one of them${one(several) ? '' : ' for each pad'}.`,
        ]
      : []),
    ...(changed.length
      ? [
          `${padSubject(changed)} ${one(changed) ? 'has' : 'have'} changed since you decided what happens there. Look at ${one(changed) ? 'its take' : 'their takes'} again.`,
        ]
      : []),
    ...(undecided.length
      ? [
          `${padSubject(undecided)} already ${one(undecided) ? 'has a sound' : 'have sounds'}. Choose to replace ${one(undecided) ? 'it' : 'them'}, or do not select ${one(undecided) ? 'its take' : 'their takes'}.`,
        ]
      : []),
  ];
  return reasons.length ? `No takes were added. ${reasons.join(' ')}` : undefined;
}

/** The user's latest answer about one sound on one pad. It says nothing about any other sound. */
export interface PadDecision extends ExpectedAssetIdentity {
  padIndex: number;
  choice: 'keep' | 'replace';
}
/** What was decided about the sound that is on the pad now, if anything was. */
const decisionNow = (decisions: readonly PadDecision[], padIndex: number, pads: Pads) => {
  const sound = padSound(pads, padIndex);
  return (
    sound &&
    decisions.find((decision) => decision.padIndex === padIndex && hasSameAudio(decision, sound))
      ?.choice
  );
};
/** The same answer for the sounds that are on all these pads now. */
export function decidePads(
  decisions: readonly PadDecision[],
  indices: readonly number[],
  pads: Pads,
  choice: PadDecision['choice'] | undefined,
): PadDecision[] {
  return [
    ...decisions.filter(({ padIndex }) => !indices.includes(padIndex)),
    ...indices.flatMap((padIndex) => {
      const sound = padSound(pads, padIndex);
      return sound && choice ? [{ padIndex, choice, ...identity(sound) }] : [];
    }),
  ];
}
/**
 * Without the answers about sounds that are gone. A sound that Undo brings back is asked about
 * again: replacing it is what was undone.
 */
export function decisionsNow(decisions: readonly PadDecision[], pads: Pads) {
  const valid = decisions.filter(({ padIndex }) => decisionNow(decisions, padIndex, pads));
  return valid.length === decisions.length ? decisions : valid;
}
/**
 * The pad of a note as it is decided now, whatever was decided when the note was planned. Without
 * an answer about the sound that is there, the take asks for one.
 */
export const asDecided = (
  pad: PadDestination,
  decisions: readonly PadDecision[],
  pads: Pads,
): PadDestination =>
  decisionNow(decisions, pad.padIndex, pads) === 'replace'
    ? decidePad(pad.padIndex, pads, true)
    : { ...pad, replace: false };
/** What a recording does with a pad, going by what is on it and decided about it now. */
export const padAction = (
  padIndex: number,
  pads: Pads,
  decisions: readonly PadDecision[],
): DrumRunRow['action'] =>
  padSound(pads, padIndex)
    ? (decisionNow(decisions, padIndex, pads) ?? 'undecided')
    : isUsedUnseen(pads, padIndex)
      ? 'unseen'
      : 'record';
/** Whether a note is played for a pad, or would be once it is decided what happens to its sound. */
export const isPlayed = (action: DrumRunRow['action']) => action !== 'keep' && action !== 'unseen';
export interface DrumRunRow {
  note: number;
  padIndex: number;
  /** The sound that is on the pad now. */
  sound?: DrumSample;
  /** `unseen`: a sound that is shown elsewhere is exported to the pad, so nothing can go there. */
  action: 'record' | 'replace' | 'keep' | 'undecided' | 'unseen';
  /** Another pad has this note too, so nobody could tell which of them it is for. */
  shared?: boolean;
}
export interface DrumRunPlan {
  rows: DrumRunRow[];
  /** Why this cannot be recorded. */
  problem?: string;
}
export interface DrumRunRequest {
  firstNote: number;
  /** Counted from 0, as everywhere in the project. */
  firstPad: number;
  count: number;
  decisions?: readonly PadDecision[];
}
/** Which note goes to which pad and what happens there, or why this cannot be recorded. */
export function planDrumRun(
  { firstNote, firstPad, count, decisions = [] }: DrumRunRequest,
  pads: Pads,
): DrumRunPlan {
  const whole = (value: number, least: number, most: number) =>
    Number.isInteger(value) && value >= least && value <= most;
  const refuse = (problem: string) => ({ rows: [], problem });
  if (!whole(firstNote, 0, 127))
    return refuse('The first note must be a whole number from 0 to 127.');
  if (!whole(firstPad, 0, DRUM_PADS - 1))
    return refuse(`The first pad must be a whole number from 1 to ${DRUM_PADS}.`);
  if (!whole(count, 1, DRUM_PADS))
    return refuse(`The number of pads must be a whole number from 1 to ${DRUM_PADS}.`);
  if (firstPad + count > DRUM_PADS)
    return refuse(
      `${count} pads from ${namedPad(firstPad)}, would go past ${namedPad(DRUM_PADS - 1)}, the last one. Record at most ${DRUM_PADS - firstPad}, or start at a lower pad.`,
    );
  if (firstNote + count > 128)
    return refuse(
      `${count} notes from MIDI ${firstNote} would go past MIDI 127, the highest note. Record at most ${128 - firstNote}, or start at a lower note.`,
    );
  return {
    rows: Array.from({ length: count }, (_, index) => {
      const padIndex = firstPad + index,
        sound = padSound(pads, padIndex);
      return {
        note: firstNote + index,
        padIndex,
        sound,
        action: padAction(padIndex, pads, decisions),
      };
    }),
  };
}
/**
 * The same for a run in which each pad gets the note of its sound. The rows are there with a problem
 * too: it is in them that it is corrected.
 */
export function planLayoutRun(
  { layout, decisions = [] }: { layout: PadLayout; decisions?: readonly PadDecision[] },
  pads: Pads,
): DrumRunPlan {
  const chosen = DRUM_LAYOUT.map((_, padIndex) => ({
      padIndex,
      note: padNote(layout, padIndex),
    })).filter(({ padIndex }) => !layout.leftOut.includes(padIndex)),
    padsOf = (note: number) =>
      chosen.filter((other) => other.note === note).map(({ padIndex }) => padIndex),
    shared = [...new Set(chosen.map(({ note }) => note))].filter((note) => padsOf(note).length > 1);
  return {
    rows: chosen.map(({ note, padIndex }) => ({
      note,
      padIndex,
      sound: padSound(pads, padIndex),
      action: padAction(padIndex, pads, decisions),
      ...(shared.includes(note) && { shared: true }),
    })),
    problem: !chosen.length
      ? 'All pads are left out, so there is nothing to record. Choose at least one pad.'
      : shared.length
        ? `${shared.map((note) => `MIDI note ${note} is chosen for ${padList(padsOf(note))}.`).join(' ')} Give each pad a note of its own, or leave pads out.`
        : undefined,
  };
}
/** The question that has to be answered before anything is recorded for these pads. */
export const undecidedText = (indices: readonly number[]) =>
  `Choose what happens to ${padList(indices)}, which already ${indices.length === 1 ? 'has a sound' : 'have sounds'}: keep or replace.`;
/** The notes to play with the pad of each, or why the run cannot start. */
export function drumRunNotes({ rows, problem }: DrumRunPlan) {
  if (problem) return { problem };
  const undecided = rows.filter(({ action }) => action === 'undecided');
  if (undecided.length)
    return { problem: undecidedText(undecided.map(({ padIndex }) => padIndex)) };
  const recorded = rows.filter(({ action }) => isPlayed(action));
  if (!recorded.length)
    return {
      problem: rows.some(({ action }) => action === 'keep')
        ? 'All of these pads already have sounds, and you chose to keep them, so there is nothing to record.'
        : 'All of these pads are used by sounds that are shown elsewhere, so there is nothing to record.',
    };
  return {
    notes: recorded.map(({ note, padIndex, sound, action }) => ({
      note,
      pad: { padIndex, expected: identity(sound), replace: action === 'replace' },
    })),
  };
}

/** What became of a run, once all its notes were played. Stays true whatever happens to the takes. */
export function drumRunResult(played: number, silent: number, retries: number) {
  const recorded = played - silent,
    notes = (count: number) => `${count} ${count === 1 ? 'note' : 'notes'}`;
  return `Finished. ${notes(recorded)} of ${played} recorded${silent ? `, ${silent} stayed silent` : ''}.${retries ? ` ${notes(retries)} came back with a problem and can be retried.` : ''}`;
}
