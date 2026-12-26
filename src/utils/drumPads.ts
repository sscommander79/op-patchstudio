/**
 * The drum pads that recorded takes go to: which note is meant for which pad, and what may become of
 * a sound that is on it already. The dialogs only show what is decided here. The recorded MIDI note
 * says nothing about the key that plays a pad: that depends on the pad alone.
 */
import type { DrumSample } from '../context/AppContext';
import {
  capital,
  DRUM_LAYOUT,
  DRUM_PADS,
  padName,
  padNameAnd,
  padNote,
  type KnownPad,
  type PadLayout,
} from './drumLayout';
import { replaceBlockedText } from './drumPlaces';
import { hasSameAudio } from './multisampleZones';
import type { ExpectedAssetIdentity } from './recordingApplication';

export { DRUM_PADS };

/** The pad of one take. It belongs to that take, whatever happens to the others. */
export interface PadDestination extends KnownPad {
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

/** The only pad among these. Its sound is not known when it is not for one of them. */
const oneOf = (pads: readonly KnownPad[]) => pads.find(({ numbered }) => numbered) ?? pads[0];
/** "pad 3, snare", "pads 1, 2 and 5", counted as the user sees them. */
export function padList(pads: readonly KnownPad[]) {
  const shown = [...new Set(pads.map(({ padIndex }) => padIndex + 1))].sort((a, b) => a - b);
  return shown.length < 2
    ? padName(oneOf(pads))
    : `pads ${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`;
}
/** The same at the start of a sentence that says something about them: "Pad 3, snare, is left out". */
export const padSubject = (pads: readonly KnownPad[]) =>
  capital(
    new Set(pads.map(({ padIndex }) => padIndex)).size === 1
      ? padNameAnd(oneOf(pads))
      : padList(pads),
  );

type PadConflictReason =
  /** Another selected take is meant for the same pad. */
  | 'several'
  /** The pad had this sound when the take was recorded, and nobody chose to replace it. */
  | 'undecided'
  /** Something else is on the pad than when it was decided. */
  | 'changed'
  /** A sound that is shown elsewhere is exported to the pad, whatever is shown on it. */
  | 'unseen';
/** Why a take cannot go on its pad as it was decided. `together` are the pads of all ticked takes. */
export function padConflict(
  { padIndex, expected, replace }: PadDestination,
  pads: Pads,
  together: readonly number[] = [],
): Exclude<PadConflictReason, 'several'> | undefined {
  if (!hasSameAudio(identity(padSound(pads, padIndex)), expected)) return 'changed';
  if (replaceBlockedText(pads, { padIndex }, together)) return 'unseen';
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
  const wanted: KnownPad[] = [...destinations, ...alsoWanted.map((padIndex) => ({ padIndex }))],
    together = wanted.map(({ padIndex }) => padIndex),
    several = wanted.filter(
      ({ padIndex }) => wanted.filter((o) => o.padIndex === padIndex).length > 1,
    ),
    failing = (reason: PadConflictReason) =>
      destinations.filter((destination) => padConflict(destination, pads, together) === reason),
    changed = failing('changed'),
    undecided = failing('undecided'),
    one = (some: KnownPad[]) => new Set(some.map(({ padIndex }) => padIndex)).size === 1;
  const reasons = [
    ...new Set(wanted.flatMap((pad) => replaceBlockedText(pads, pad, together) ?? [])),
    ...(several.length
      ? [
          `More than one recording that is ticked is meant for ${padList(several)}. Tick only one of them${one(several) ? '' : ' for each pad'}.`,
        ]
      : []),
    ...(changed.length
      ? [
          `${padSubject(changed)} ${one(changed) ? 'has' : 'have'} changed since you decided what happens there. Look at ${one(changed) ? 'its recording' : 'their recordings'} again.`,
        ]
      : []),
    ...(undecided.length
      ? [
          `${padSubject(undecided)} already ${one(undecided) ? 'has a sound' : 'have sounds'}. Choose to replace ${one(undecided) ? 'it' : 'them'}, or take the tick off ${one(undecided) ? 'its recording' : 'their recordings'}.`,
        ]
      : []),
  ];
  return reasons.length ? `No recordings were added. ${reasons.join(' ')}` : undefined;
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
    ? { ...pad, ...decidePad(pad.padIndex, pads, true) }
    : { ...pad, replace: false };
/**
 * The pads among these whose sounds really are replaced. One that cannot be used itself is skipped, so
 * its sound stays and frees no other pad either. Pads that free each other are replaced together.
 */
function replacedPads(
  pads: Pads,
  decisions: readonly PadDecision[],
  together: readonly number[],
): number[] {
  const replaced = together.filter(
      (padIndex) => decisionNow(decisions, padIndex, pads) === 'replace',
    ),
    usable = replaced.filter((padIndex) => !replaceBlockedText(pads, { padIndex }, replaced));
  return usable.length === replaced.length ? replaced : replacedPads(pads, decisions, usable);
}
/**
 * Why nothing can go to a pad, also not in the place of its sound, going by what is decided now.
 * `together` are the pads that get a recording in the same change. An answer about any other pad
 * does not free the pad that its sound is exported to.
 */
export const padBlockedText = (
  pad: KnownPad,
  pads: Pads,
  decisions: readonly PadDecision[],
  together: readonly number[],
) => replaceBlockedText(pads, pad, replacedPads(pads, decisions, together));
/** What a recording does with a pad, going by what is on it and decided about it now. */
export const padAction = (
  padIndex: number,
  pads: Pads,
  decisions: readonly PadDecision[],
  together: readonly number[],
): DrumRunRow['action'] => {
  const action = padSound(pads, padIndex)
    ? (decisionNow(decisions, padIndex, pads) ?? 'undecided')
    : 'record';
  const goesThere = action === 'record' || action === 'replace';
  return goesThere && padBlockedText({ padIndex }, pads, decisions, together) ? 'unseen' : action;
};
/** Whether a note is played for a pad, or would be once it is decided what happens to its sound. */
export const isPlayed = (action: DrumRunRow['action']) => action !== 'keep' && action !== 'unseen';
export interface DrumRunRow extends KnownPad {
  note: number;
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
  /** The pads of the takes that are added in the same change. */
  ticked?: readonly number[];
}
/** Which note goes to which pad and what happens there, or why this cannot be recorded. */
export function planDrumRun(
  { firstNote, firstPad, count, decisions = [], ticked = [] }: DrumRunRequest,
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
  const without = firstNote + DRUM_PADS - firstPad,
    lastNote = firstNote + count - 1;
  if (firstPad + count > DRUM_PADS && firstNote + count > 128)
    return refuse(
      `${count} pads from pad ${firstPad + 1} would go past pad ${DRUM_PADS}, the last one, and ${count} notes from MIDI ${firstNote} past MIDI 127, the highest note. Record at most ${Math.min(DRUM_PADS - firstPad, 128 - firstNote)}, or start at a lower pad and a lower note.`,
    );
  if (firstPad + count > DRUM_PADS)
    return refuse(
      `${count} pads from pad ${firstPad + 1} would go past pad ${DRUM_PADS}, the last one, so there is no pad for MIDI ${without}${lastNote > without ? ` to ${lastNote}` : ''}. Record at most ${DRUM_PADS - firstPad}, or start at a lower pad.`,
    );
  if (firstNote + count > 128)
    return refuse(
      `${count} notes from MIDI ${firstNote} would go past MIDI 127, the highest note. Record at most ${128 - firstNote}, or start at a lower note.`,
    );
  const run = Array.from({ length: count }, (_, index) => firstPad + index);
  return {
    rows: run.map((padIndex, index) => ({
      note: firstNote + index,
      padIndex,
      numbered: true,
      sound: padSound(pads, padIndex),
      action: padAction(padIndex, pads, decisions, [...run, ...ticked]),
    })),
  };
}
/**
 * The same for a run in which each pad gets the note of its sound. The rows are there with a problem
 * too: it is in them that it is corrected.
 */
export function planLayoutRun(
  {
    layout,
    decisions = [],
    ticked = [],
  }: { layout: PadLayout } & Pick<DrumRunRequest, 'decisions' | 'ticked'>,
  pads: Pads,
): DrumRunPlan {
  const chosen = DRUM_LAYOUT.map((_, padIndex) => ({
      padIndex,
      note: padNote(layout, padIndex),
    })).filter(({ padIndex }) => !layout.leftOut.includes(padIndex)),
    together = [...chosen.map(({ padIndex }) => padIndex), ...ticked],
    padsOf = (note: number) => chosen.filter((other) => other.note === note),
    shared = [...new Set(chosen.map(({ note }) => note))].filter((note) => padsOf(note).length > 1);
  return {
    rows: chosen.map(({ note, padIndex }) => ({
      note,
      padIndex,
      sound: padSound(pads, padIndex),
      action: padAction(padIndex, pads, decisions, together),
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
export const undecidedText = (pads: readonly KnownPad[]) =>
  `Choose what happens to ${padList(pads)}, which already ${pads.length === 1 ? 'has a sound' : 'have sounds'}: keep or replace.`;
/** The notes to play with the pad of each, or why the run cannot start. */
export function drumRunNotes({ rows, problem }: DrumRunPlan) {
  if (problem) return { problem };
  const undecided = rows.filter(({ action }) => action === 'undecided');
  if (undecided.length) return { problem: undecidedText(undecided) };
  const recorded = rows.filter(({ action }) => isPlayed(action));
  if (!recorded.length)
    return {
      problem: rows.some(({ action }) => action === 'keep')
        ? 'All of these pads already have sounds, and you chose to keep them, so there is nothing to record.'
        : 'All of these pads are used by sounds that are shown elsewhere, so there is nothing to record.',
    };
  return {
    notes: recorded.map(({ note, padIndex, numbered, sound, action }) => ({
      note,
      pad: {
        padIndex,
        ...(numbered && { numbered }),
        expected: identity(sound),
        replace: action === 'replace',
      },
    })),
  };
}

/** What became of a run, once all its notes were played. Stays true whatever happens to the takes. */
export function drumRunResult(played: number, silent: number, retries: number) {
  const recorded = played - silent,
    problems = retries ? ` ${retries} came back with a problem and can be recorded again.` : '';
  return `${recorded} of ${played} recorded${silent ? `, ${silent} stayed silent` : ''}.${problems}`;
}
