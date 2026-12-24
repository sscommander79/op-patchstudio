/**
 * What to do when a recording does not sound at the note that was sent for it: which takes are
 * concerned, whether they all differ alike, and which keys a correction gives them. Nothing here
 * changes anything by itself, and nothing depends on where the takes are kept.
 */
import type { NoteComparison } from './heardNote';
import { validateMultisampleZones, type MultisampleZone } from './multisampleZones';

export interface SentTake {
  id: string;
  name: string;
  /** The key that plays the take. The user can change it. */
  rootNote: number;
  /** The note that was sent for it. Never changes, and is absent when nothing was sent. */
  sentNote?: number;
  /** What this very audio sounds like. Absent while that is not known yet. */
  comparison?: NoteComparison;
  /** The user chose the key for this audio, so nothing is proposed for it any more. */
  keyChosen?: boolean;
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
  return heard && !take.keyChosen && heard.heardNote !== take.rootNote ? heard : undefined;
}

export interface SharedDifference {
  semitones: number;
  /** Takes that surely sound this far from their sent note, corrected or not. */
  sure: number;
  /** Takes still on their sent note, which one correction moves together. */
  moving: string[];
  /** How many of those gave no answer. They are moved because they belong to the same run. */
  unanswered: number;
  /** Takes that stay, because the user gave them a key. */
  staying: number;
}
/**
 * The one difference that all takes with an answer share. One take could be a coincidence, so at
 * least two must agree, and none may say otherwise. Nothing is said until every take was judged.
 */
export function sharedDifference(takes: readonly SentTake[]): SharedDifference | undefined {
  const sent = takes.filter((take) => take.sentNote !== undefined);
  if (sent.some((take) => !take.comparison)) return undefined;
  const heard = sent.flatMap((take) => heardAndSent(take) ?? []),
    semitones = heard[0]?.semitones;
  if (!semitones || heard.length < 2 || heard.some((note) => note.semitones !== semitones))
    return undefined;
  const corrected = (take: SentTake) => take.rootNote === take.sentNote! + semitones,
    moving = sent.filter((take) => take.rootNote === take.sentNote && !take.keyChosen),
    unanswered = moving.filter((take) => !heardAndSent(take)).length;
  // A single take with an answer has its own correction.
  if (moving.length < 2 && !unanswered) return undefined;
  return {
    semitones,
    sure: heard.length,
    moving: moving.map(({ id }) => id),
    unanswered,
    staying: sent.filter((take) => !moving.includes(take) && !corrected(take)).length,
  };
}

export type KeyConflict =
  /** There is no such key. */
  | { reason: 'outside'; take: string; rootNote: number }
  /** Something that does not move is on that key. */
  | { reason: 'occupied'; take: string; rootNote: number; by: string; where: 'review' | 'project' };

/**
 * Gives takes new keys, all of them or none. Takes that move together may pass over each other's
 * old keys. Zones that are excluded from export hold no key, which is also the rule when takes are
 * added to the project.
 */
export function moveToKeys<T extends SentTake>(
  takes: readonly T[],
  keys: ReadonlyMap<string, number>,
  zones: readonly MultisampleZone[],
): { takes: T[] } | { conflict: KeyConflict } {
  const moved = takes.map((take) => {
    const rootNote = keys.get(take.id);
    return rootNote === undefined || rootNote === take.rootNote
      ? take
      : // A name that only told the key would now tell the wrong one.
        { ...take, rootNote, name: take.name === keyName(take.rootNote) ? keyName(rootNote) : take.name }; // prettier-ignore
  });
  const used = [
    ...moved.map(({ rootNote, name }) => ({ rootNote, name })),
    ...zones.map((zone) => ({ ...zone, name: zone.name ?? 'A recording' })),
  ];
  const { conflicts } = validateMultisampleZones(used);
  for (const [index, take] of moved.entries()) {
    if (take === takes[index]) continue;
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
  return { takes: moved };
}
/** The name that an automatic take starts with. */
export const keyName = (note: number) => `MIDI ${note}`;

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** "1 octave lower", "2 semitones higher". */
export function distanceText(semitones: number): string {
  const size = Math.abs(semitones),
    octaves = Math.floor(size / 12),
    rest = size % 12;
  return `${[octaves && plural(octaves, 'octave'), rest && plural(rest, 'semitone')].filter(Boolean).join(' and ')} ${semitones < 0 ? 'lower' : 'higher'}`;
}
export function wrongKeyText(
  { sentNote, heardNote, semitones }: DifferentNote,
  rootNote: number,
  noteLabel: (note: number) => string,
): string {
  if (!semitones)
    return `${noteLabel(sentNote)} was sent and this take sounds like it, but the take is on ${noteLabel(rootNote)}.`;
  const heard = `${noteLabel(sentNote)} was sent, but this take sounds like ${noteLabel(heardNote)}, ${distanceText(semitones)}.`;
  return rootNote === sentNote ? heard : `${heard} The take is on ${noteLabel(rootNote)}.`;
}
export function keyConflictText(
  conflict: KeyConflict,
  noteLabel: (note: number) => string,
): string {
  if (conflict.reason === 'outside')
    return `Nothing was changed. “${conflict.take}” would need a key outside the range of MIDI notes, 0 to 127.`;
  return `Nothing was changed. “${conflict.take}” would go to ${noteLabel(conflict.rootNote)}, and “${conflict.by}” ${conflict.where === 'review' ? 'in review' : 'in your instrument'} already uses that key.`;
}
