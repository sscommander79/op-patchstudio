/**
 * What to do when a recording does not sound at the note that was sent for it: which takes are
 * concerned, whether they all differ alike, and which keys a correction gives them. Nothing here
 * changes anything by itself, and nothing depends on where the takes are kept.
 */
import type { TakeDiagnosticKind } from '../audio/recording/autoSampler';
import type { NoteComparison } from './heardNote';
import {
  nearestFreeRoot,
  validateMultisampleZones,
  type MultisampleZone,
} from './multisampleZones';

export interface SentTake {
  id: string;
  name: string;
  /**
   * Who gave the name. One of the app follows the key, one of the user never changes. It is only
   * known while the recorder is open, and absent for a recording from before there was this mark.
   */
  nameGiven?: 'app' | 'user';
  /** The key that plays the take. The user can change it. */
  rootNote: number;
  /** The note that was sent for it. Never changes, and is absent when nothing was sent. */
  sentNote?: number;
  /** What this very audio sounds like. Absent while that is not known yet. */
  comparison?: NoteComparison;
  /**
   * The recording run that the take belongs to. All takes of a run come from the same instrument in
   * the same state, so only they are judged and corrected together. Retries and notes that were
   * recorded later for an interrupted run belong to that run.
   */
  run?: number;
  /**
   * The user chose the key by hand, so a correction of the whole run leaves the take where it is.
   * `now`: with this very audio, so nothing is said about it either. `before`: a retry gave it new
   * audio since then, which may be wrong for that key.
   */
  keyChosen?: 'now' | 'before';
  /** The key has to be confirmed or chosen before the take can be added. */
  keyOpen?: boolean;
  /** The app put the take on a free key because its own was taken. Holds that key for nobody. */
  provisional?: boolean;
}
export interface DifferentNote {
  sentNote: number;
  heardNote: number;
  /** Heard minus sent. */
  semitones: number;
}
/** The note that a take surely sounds at, together with the note that was sent. */
export function heardAndSent({ sentNote, comparison }: SentTake): DifferentNote | undefined {
  if (sentNote === undefined || !comparison || comparison.kind === 'unclear') return undefined;
  const { heardNote } = comparison;
  return { sentNote, heardNote, semitones: heardNote - sentNote };
}
/** What to warn about: the take surely sounds at another note than its key, and nobody chose that. */
export function wrongKey(take: SentTake): DifferentNote | undefined {
  const heard = heardAndSent(take);
  return heard && take.keyChosen !== 'now' && heard.heardNote !== take.rootNote ? heard : undefined;
}

/** An earlier sound was still ringing when the note began, so it may be that one that is heard. */
export const mayBeAnotherSound = (diagnostics: readonly TakeDiagnosticKind[] = []) =>
  diagnostics.includes('previous-sound');
/**
 * What a take counts as sounding at, wherever it is kept: what listening to it gave, unless that may
 * be about another sound. Then the answer is known without listening, and it is that nothing is.
 */
export function believedComparison(
  diagnostics: readonly TakeDiagnosticKind[] | undefined,
  heard: NoteComparison | undefined,
): NoteComparison | undefined {
  return mayBeAnotherSound(diagnostics) ? { kind: 'unclear' } : heard;
}

export interface SharedDifference {
  run?: number;
  semitones: number;
  /** The notes that were sent in this run, from low to high. */
  notes: number[];
  /** Takes that surely sound this far from their sent note, corrected or not. */
  sure: number;
  /** Takes that one correction puts on their sent note plus the difference. */
  moving: string[];
  /** How many of those gave no answer. They are moved because they belong to the same run. */
  unanswered: number;
  /** Takes that stay, because the user gave them a key. */
  staying: number;
}
/**
 * For each run the one difference that all its takes with an answer share. One take could be a
 * coincidence, so at least two must agree, and none may say otherwise. Nothing is said about a run
 * until all its takes were judged.
 */
export function sharedDifferences(takes: readonly SentTake[]): SharedDifference[] {
  return runsOf(takes).flatMap((sent) => {
    if (sent.some((take) => !take.comparison)) return [];
    const heard = sent.flatMap((take) => heardAndSent(take) ?? []),
      semitones = heard[0]?.semitones;
    if (!semitones || heard.length < 2 || heard.some((note) => note.semitones !== semitones))
      return [];
    // Where a take is now does not matter: it can be on a provisional key, or corrected already.
    const settled = (take: SentTake) =>
        take.rootNote === take.sentNote! + semitones && !take.provisional,
      moving = sent.filter((take) => !settled(take) && !take.keyChosen),
      unanswered = moving.filter((take) => !heardAndSent(take)).length;
    // A single take with an answer has its own correction.
    if (moving.length < 2 && !unanswered) return [];
    return {
      run: sent[0].run,
      semitones,
      notes: sent.map((take) => take.sentNote!).sort((a, b) => a - b),
      sure: heard.length,
      moving: moving.map(({ id }) => id),
      unanswered,
      staying: sent.filter((take) => !settled(take) && take.keyChosen).length,
    };
  });
}
/** The automatic takes of each run, in the order in which the runs appear. */
export function runsOf<T extends SentTake>(takes: readonly T[]): T[][] {
  const runs = new Map<number | undefined, T[]>();
  for (const take of takes)
    if (take.sentNote !== undefined) runs.set(take.run, [...(runs.get(take.run) ?? []), take]);
  return [...runs.values()];
}

/** One take, or all takes of a run. `key` when something else than the heard note was proposed. */
export type Correction = { take: string; key?: number } | { run: number | undefined };
/** The keys that a correction gives now, or nothing when there is nothing left to correct. */
export function correctionKeys(
  takes: readonly SentTake[],
  of: Correction,
): Map<string, number> | undefined {
  if ('run' in of) {
    const shared = sharedDifferences(takes).find(({ run }) => run === of.run);
    if (!shared) return undefined;
    const moving = takes.filter(({ id }) => shared.moving.includes(id));
    return new Map(moving.map((take) => [take.id, take.sentNote! + shared.semitones]));
  }
  const take = takes.find(({ id }) => id === of.take),
    key =
      take &&
      (take.keyOpen ? (of.key ?? heardAndSent(take)?.heardNote) : wrongKey(take)?.heardNote);
  return key === undefined ? undefined : new Map([[of.take, key]]);
}

export type KeyConflict =
  /** There is no such key. */
  | { reason: 'outside'; take: string; rootNote: number }
  /** Something that does not move is on that key. */
  | { reason: 'occupied'; take: string; rootNote: number; by: string; where: 'review' | 'project' };

/**
 * Gives takes their keys, all of them or none. `replacing` is the take that goes into a zone that is
 * excluded from export: while it stays on its key, it holds that as little as the zone does. Takes that move together may pass over each other's
 * old keys. A provisional key makes room. Zones that are excluded from export hold no key, which is
 * also the rule when takes are added to the project.
 */
export function moveToKeys<T extends SentTake>(
  takes: readonly T[],
  keys: ReadonlyMap<string, number>,
  zones: readonly MultisampleZone[],
  noteLabel: (note: number) => string,
  replacing?: string,
): { takes: T[] } | { conflict: KeyConflict } {
  const moved = takes.map((take) => {
    const rootNote = keys.get(take.id);
    if (rootNote === undefined) return take;
    return { ...onKey(take, rootNote, noteLabel), provisional: false };
  });
  const used = [
    ...moved.map(({ id, rootNote, name, provisional }, index) => ({
      rootNote,
      name,
      included: !provisional && !(id === replacing && rootNote === takes[index].rootNote),
    })),
    ...zones.map((zone) => ({ ...zone, name: zone.name ?? 'A recording' })),
  ];
  const { conflicts } = validateMultisampleZones(used);
  for (const [index, take] of moved.entries()) {
    if (!keys.has(take.id)) continue;
    const conflict = conflicts.find(({ indices }) => indices.includes(index));
    if (!conflict) continue;
    const subject = { take: takes[index].name, rootNote: take.rootNote };
    if (conflict.reason === 'invalid-root') return { conflict: { reason: 'outside', ...subject } };
    const other = conflict.indices.find((at) => at !== index)!,
      inReview = other < moved.length;
    return {
      conflict: {
        reason: 'occupied',
        ...subject,
        by: inReview ? takes[other].name : used[other].name,
        where: inReview ? 'review' : 'project',
      },
    };
  }
  return { takes: makeRoom(moved, zones) };
}
/** Puts takes with a provisional key that something else holds by now on another free one. */
export function makeRoom<T extends SentTake>(
  takes: readonly T[],
  zones: readonly MultisampleZone[],
): T[] {
  const placed = [...takes];
  placed.forEach((take, index) => {
    if (!take.provisional) return;
    const others = [...placed.filter((_, at) => at !== index), ...zones],
      free = nearestFreeRoot(others, take.rootNote);
    if (free !== null && free !== take.rootNote) placed[index] = { ...take, rootNote: free };
  });
  return placed;
}
/** The take on another key. A name that only told the key would now tell the wrong one. */
export function onKey<T extends SentTake>(
  take: T,
  rootNote: number,
  noteLabel: (note: number) => string,
): T {
  const { name, nameGiven, sentNote } = take,
    // What the app called a recording before it named notes.
    unmarked = !nameGiven && [take.rootNote, sentNote].some((note) => name === `MIDI ${note}`);
  return nameGiven === 'app' || unmarked
    ? { ...take, rootNote, name: noteLabel(rootNote), nameGiven: 'app' }
    : { ...take, rootNote };
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** "1 octave lower", "2 semitones higher". */
export function distanceText(semitones: number): string {
  const size = Math.abs(semitones),
    octaves = Math.floor(size / 12),
    rest = size % 12;
  return `${[octaves && plural(octaves, 'octave'), rest && plural(rest, 'semitone')].filter(Boolean).join(' and ')} ${semitones < 0 ? 'lower' : 'higher'}`;
}
/** "C2", "C2 and C3", "C2, C3 and C4", and for more only the ends: "C2 to C6". */
export function notesText(notes: readonly number[], noteLabel: (note: number) => string): string {
  const names = [...new Set(notes)].map(noteLabel),
    last = names.at(-1) ?? '';
  if (names.length > 4) return `${names[0]} to ${last}`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${last}` : last;
}
export function wrongKeyText(
  { sentNote, heardNote, semitones }: DifferentNote,
  rootNote: number,
  noteLabel: (note: number) => string,
): string {
  if (!semitones)
    return `${noteLabel(sentNote)} was sent and this recording sounds like it, but it is on ${noteLabel(rootNote)}.`;
  const heard = `${noteLabel(sentNote)} was sent, but this recording sounds like ${noteLabel(heardNote)}, ${distanceText(semitones)}.`;
  return rootNote === sentNote ? heard : `${heard} It is on ${noteLabel(rootNote)}.`;
}
export function keyConflictText(
  conflict: KeyConflict,
  noteLabel: (note: number) => string,
): string {
  if (conflict.reason === 'outside')
    return `Nothing was changed. “${conflict.take}” would need a key outside the range of MIDI notes, 0 to 127.`;
  return `Nothing was changed. “${conflict.take}” would go to ${noteLabel(conflict.rootNote)}, and “${conflict.by}” ${conflict.where === 'review' ? 'here' : 'in your instrument'} already uses that key.`;
}
export const heardCause =
  'The octave or transpose setting of your instrument can be the cause. Moving a recording changes only the key that plays it, not the sound.';
export const wrongKeysText = (count: number, other = false) =>
  count === 1
    ? `1 ${other ? 'other ' : ''}recording does not sound like the key it is on.`
    : `${count} ${other ? 'other ' : ''}recordings do not sound like the keys they are on.`;
export const movedText = (count: number, semitones: number) =>
  `${count} recording${count === 1 ? ' was' : 's were'} moved ${distanceText(semitones)}.`;
