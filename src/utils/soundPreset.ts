/**
 * Saves the takes of one recorded sound as a library preset of its own. The open project is neither
 * read nor changed: not its history, its session, its saved marker or its imported preset.
 */
import type { AppState } from '../context/AppContext';
import { midiNoteToString } from './audio';
import { defaultDrumSettings, defaultMultisampleSettings } from './defaultSettings';
import { indexedDB, storedTogether, type PresetData } from './indexedDB';
import { createLibraryPreset, type LibraryPreset, type LibraryPresetData } from './libraryUtils';
import { freePresetName } from './presetNames';
import type { ProjectSnapshot } from './projectSerialization';
import { finalizeRecordingApplication, prepareRecordingApplication } from './recordingApplication';
import { encodeStoredAudio, forgetStoredAudio } from './storedAudio';

export interface SoundTake {
  id: string;
  /** The note that was sent for it, which becomes its root. */
  rootNote: number;
  audioBuffer: AudioBuffer;
}
export interface SoundPresetRequest {
  name: string;
  /** Names that other sounds of the run are to have. They are left to them. */
  otherNames: readonly string[];
  takes: readonly SoundTake[];
  /** How this user names notes. Opening a preset sets it, so it must be what they have now. */
  midiNoteMapping: AppState['midiNoteMapping'];
  signal?: AbortSignal;
}
/**
 * `saved` only after the storage confirmed it. `name` is what the preset is called: the wanted name,
 * with a number when that was taken, or “Preset” when it cannot be a folder on the device. `revision`
 * is for correcting it later.
 */
export type SoundSaveOutcome =
  | { status: 'saved'; presetId: string; name: string; revision: string }
  | { status: 'stopped' }
  | { status: 'failed'; message: string };

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve));

function emptyProject(midiNoteMapping: AppState['midiNoteMapping']): ProjectSnapshot {
  return {
    drumSettings: defaultDrumSettings,
    multisampleSettings: defaultMultisampleSettings,
    drumSamples: [],
    multisampleFiles: [],
    selectedMultisample: null,
    isDrumKeyboardPinned: false,
    isMultisampleKeyboardPinned: false,
    importedDrumPreset: null,
    importedMultisamplePreset: null,
    midiNoteMapping,
  };
}

/** The same steps as adding takes to an empty project and saving that. */
async function createSoundPreset({
  name,
  takes,
  midiNoteMapping,
  signal,
}: SoundPresetRequest): Promise<LibraryPreset> {
  // Copying the audio takes most of the time. In between, the page can react to Stop.
  for (const { audioBuffer } of takes) {
    await nextTask();
    signal?.throwIfAborted();
    encodeStoredAudio(audioBuffer);
  }
  const project = emptyProject(midiNoteMapping),
    prepared = await prepareRecordingApplication({
      instrument: 'multisample',
      takes: takes.map((take) => ({
        ...take,
        name: midiNoteToString(take.rootNote, midiNoteMapping),
      })),
      state: project,
      target: { kind: 'multisample' },
      signal,
    }),
    { multisampleFiles } = finalizeRecordingApplication(prepared, project);
  return createLibraryPreset({ ...project, multisampleFiles }, name, 'multisample');
}

/**
 * Leaves one copy of the audio in the preset instead of four: the encoded one, that in the file of
 * the zone, and what the database would read from each. `autoSampleCapacity` counts on it. Only
 * these presets are stored like this: saving the open project keeps the audio and the file apart.
 */
async function shareAudio(preset: LibraryPreset, { takes, signal }: SoundPresetRequest) {
  for (const { audioBuffer } of takes) forgetStoredAudio(audioBuffer);
  for (const zone of preset.data.multisampleFiles) {
    signal?.throwIfAborted();
    // The file of a take is made from its encoded audio.
    if (zone.file) [zone.audioBlob, zone.file] = await storedTogether(zone.audioBlob, zone.file);
  }
  return preset;
}

/** A preset carries its name in its settings as well. */
function renamed(preset: PresetData, name: string): PresetData {
  const data = preset.data as LibraryPresetData;
  return {
    ...preset,
    name,
    data: { ...data, multisampleSettings: { ...data.multisampleSettings, presetName: name } },
  };
}

function failureText(name: string, error: unknown): string {
  if ((error as { name?: string } | undefined)?.name === 'QuotaExceededError')
    return `The storage of this browser is full, so “${name}” was not saved. Delete presets that you no longer need from the Library, or free some space on this computer.`;
  return `“${name}” could not be saved. ${error instanceof Error ? error.message : String(error)}`;
}

export async function saveSoundPreset(request: SoundPresetRequest): Promise<SoundSaveOutcome> {
  const { name, otherNames, signal } = request;
  try {
    const preset = await shareAudio(await createSoundPreset(request), request),
      outcome = await indexedDB.addNamedPreset(
        preset,
        (row, taken) => renamed(row, freePresetName(name, [...taken, ...otherNames])),
        signal,
      );
    if (outcome.status === 'saved') {
      const { name: savedName, revisionToken } = outcome.summary;
      return { status: 'saved', presetId: preset.id, name: savedName, revision: revisionToken! };
    }
    return outcome.status === 'stopped'
      ? outcome
      : { status: 'failed', message: failureText(name, outcome.error) };
  } catch (error) {
    // Only the steps before the transaction can throw, so nothing was stored.
    return signal?.aborted
      ? { status: 'stopped' }
      : { status: 'failed', message: failureText(name, error) };
  }
}
