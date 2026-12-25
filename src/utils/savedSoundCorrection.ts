/**
 * Moves the takes of a recorded sound to other keys in the preset that it was saved as. For when an
 * instrument sounds at other notes than those it was sent, which is only heard after the recording.
 * What can be corrected, and when keys conflict, is decided as for takes in review.
 *
 * This is about exactly the preset that was saved, not about the open project, and only for as long
 * as nothing else has changed it. Together with `changePresetAtRevision` it can be left out without
 * anything else noticing: the run then has no `correctable` sounds.
 */
import type { AppState } from '../context/AppContext';
import { midiNoteToString } from './audio';
import {
  correctionKeys,
  keyConflictText,
  moveToKeys,
  type Correction,
  type KeyConflict,
  type SentTake,
} from './heardNoteCorrection';
import { indexedDB, renamedStoredFile, type PresetData } from './indexedDB';
import type { LibraryPresetData, StoredMultisampleFile } from './libraryUtils';
import { recordingFileName } from './recordingApplication';

/** A saved sound as it is now. A correction gives the next one, which replaces this. */
export interface SavedSound {
  presetId: string;
  /** The name of the preset. */
  name: string;
  /** What the preset has to be for these takes to be right. */
  revision: string;
  /** Which C is the middle one in the names and notes of the preset, whatever the app shows now. */
  midiNoteMapping: AppState['midiNoteMapping'];
  /** All zones of the preset. They belong to one run, so `sharedDifferences` finds what to offer. */
  takes: SentTake[];
}
/** A key as the preset has it. All that is said and saved about a saved sound uses this. */
export const savedNoteLabel =
  ({ midiNoteMapping }: Pick<SavedSound, 'midiNoteMapping'>) =>
  (note: number) =>
    midiNoteToString(note, midiNoteMapping);
export type SoundCorrectionOutcome =
  | { status: 'corrected'; sound: SavedSound }
  /** The preset is as it was. `message` tells why, in words for the user. */
  | {
      status: 'refused';
      reason: 'changed' | 'deleted' | 'conflict' | 'nothing' | 'storage';
      message: string;
    };

function conflictText(conflict: KeyConflict, noteLabel: (note: number) => string): string {
  return conflict.reason === 'outside'
    ? keyConflictText(conflict, noteLabel)
    : `Nothing was changed. “${conflict.take}” would go to ${noteLabel(conflict.rootNote)}, and “${conflict.by}” in this preset already uses that key.`;
}
function failureText(name: string, error: unknown): string {
  if ((error as { name?: string } | undefined)?.name === 'QuotaExceededError')
    return `The storage of this browser is full, so “${name}” was not corrected. Delete presets that you no longer need from the Library, or free some space on this computer.`;
  return `“${name}” could not be corrected. ${error instanceof Error ? error.message : String(error)}`;
}

/** Everything in a zone that tells its key, and what is named after it. */
function onKey(
  zone: StoredMultisampleFile,
  { rootNote, name }: SentTake,
  noteLabel: (note: number) => string,
): StoredMultisampleFile {
  const fileName = recordingFileName(name);
  return {
    ...zone,
    rootNote,
    note: noteLabel(rootNote),
    name: fileName,
    // Exported files are named after it.
    file: renamedStoredFile(zone.file, fileName),
    metadata: { ...zone.metadata, midiNote: rootNote },
  };
}
function moveZones(
  stored: PresetData,
  from: readonly SentTake[],
  to: readonly SentTake[],
  noteLabel: (note: number) => string,
): PresetData {
  const data = stored.data as LibraryPresetData,
    zones = data.multisampleFiles.map((zone) => {
      const index = from.findIndex(({ rootNote }) => rootNote === zone.rootNote);
      if (index < 0) throw new Error('Its recordings are not the ones that were saved.');
      return from[index].rootNote === to[index].rootNote ? zone : onKey(zone, to[index], noteLabel);
    });
  // From high to low, as every multisample is kept.
  zones.sort((a, b) => b.rootNote! - a.rootNote!);
  return { ...stored, data: { ...data, multisampleFiles: zones } };
}

/** One take, or all takes of the sound when they differ alike. All of it is done, or nothing. */
export async function correctSavedSound(
  sound: SavedSound,
  of: Correction,
): Promise<SoundCorrectionOutcome> {
  const { presetId, name, revision, takes } = sound,
    refused = (
      reason: Extract<SoundCorrectionOutcome, { status: 'refused' }>['reason'],
      message: string,
    ): SoundCorrectionOutcome => ({ status: 'refused', reason, message }),
    noteLabel = savedNoteLabel(sound),
    keys = correctionKeys(takes, of);
  if (!keys) return refused('nothing', 'There is nothing left to correct.');
  // The preset has no zones but these.
  const moved = moveToKeys(takes, keys, [], noteLabel);
  if ('conflict' in moved) return refused('conflict', conflictText(moved.conflict, noteLabel));
  const outcome = await indexedDB.changePresetAtRevision(presetId, revision, (stored) =>
    moveZones(stored, takes, moved.takes, noteLabel),
  );
  switch (outcome.status) {
    case 'saved':
      return {
        status: 'corrected',
        sound: { ...sound, revision: outcome.revision, takes: moved.takes },
      };
    case 'changed':
      return refused(
        'changed',
        `“${name}” was changed somewhere else in the meantime, so it was not corrected here. Open it from the Library to change its keys.`,
      );
    case 'deleted':
      return refused('deleted', `“${name}” is no longer in the Library, so it was not corrected.`);
    case 'failed':
      return refused('storage', failureText(name, outcome.error));
  }
}
