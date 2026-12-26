import { nativeRateFailure } from './nativeAudioDecoder';
import {
  occupiedRootIndices,
  assertMultisampleOccupants,
  chosenZoneIndex,
  fullInstrument,
} from './multisampleZones';
import { normalizeSection, type SampleSection } from './sampleSection';
import type { AppState, DrumSample, MultisampleFile } from '../context/AppContext';
import { readAudioMetadata, type AudioMetadata } from './audioFormats';
import type { IntakeFileRecord } from './externalFileIntake';
import { midiNoteToString } from './audio';
import { planProjectAudioCapacity } from './audioSlicing';
import type { ExpectedAssetIdentity } from './recordingApplication';
import { applyZeroCrossingToMarkers } from './audio';
import { associateImportedCrossfades, keepCrossfades } from './importedCrossfade';
import { validateProjectArchiveMetadata } from './projectArchive';
import { withFileLoops } from './fileLoops';
import { preflightAudioImport } from './audioImportPreflight';
import { audioContextManager } from './audioContext';
import { capital, DRUM_LAYOUT, namedPad } from './drumLayout';
import { freePads, replaceBlockedText } from './drumPlaces';

export interface PreparedImportAsset {
  section?: SampleSection;
  id: string;
  sourceIdentity: string;
  path: string;
  file: File;
  audioBuffer: AudioBuffer;
  metadata: AudioMetadata;
}
export type ImportDestination =
  | {
      kind: 'drum-pad';
      padIndex: number;
      decision: 'choose-empty' | 'replace';
      expected?: ExpectedAssetIdentity;
    }
  | { kind: 'drum-asset'; decision: 'replace'; expected: ExpectedAssetIdentity }
  | { kind: 'drum-unassigned' }
  /** Gives exactly this zone the new sound, in its place. Its key and export setting stay. */
  | { kind: 'multisample-zone'; zone: MultisampleFile }
  | {
      kind: 'multisample-root';
      expectedOccupants?: ExpectedAssetIdentity[];
      rootNote: number;
      decision: 'choose-free' | 'replace';
      expected?: ExpectedAssetIdentity;
    };
export interface PreparedAudioImport {
  instrument: 'drum' | 'multisample';
  expectedProjectGeneration: number;
  assets: PreparedImportAsset[];
  selections: Array<{
    id: string;
    destination: ImportDestination;
    /** Neither the person nor the file name chose this pad. */
    byOrder?: boolean;
  }>;
}
export interface ImportCommit {
  drumSamples: DrumSample[];
  multisampleFiles: MultisampleFile[];
  appliedIds: string[];
  retainedIds: string[];
  /** Why a new zone was not added to an instrument that is full. */
  noRoom?: string;
  assignedCount: number;
  overflowCount: number;
}
export interface ImportPreparationProgress {
  discovered: number;
  preparing: number;
  prepared: number;
  rejected: number;
  capacityExcess: number;
}
export interface ImportPreparationOptions {
  allowResampled?: boolean;
  maxDecodedBytes?: number;
  existingDecodedBytes?: number;
  preflight?: typeof preflightAudioImport;
}
export async function prepareAudioImportFiles(
  records: readonly IntakeFileRecord[],
  instrument: 'drum' | 'multisample',
  expectedProjectGeneration: number,
  mapping: AppState['midiNoteMapping'],
  signal?: AbortSignal,
  onProgress?: (progress: ImportPreparationProgress) => void,
  decode = readAudioMetadata,
  options: ImportPreparationOptions = {},
) {
  const resampleOffers: IntakeFileRecord[] = [];
  const assets: PreparedImportAsset[] = [],
    rejected: Array<{ id: string; path: string; reason: string }> = [],
    excess: Array<{ id: string; path: string; reason: string }> = [];
  const maximum = options.maxDecodedBytes ?? 128 * 1024 * 1024;
  let decodedBytes = options.existingDecodedBytes ?? 0,
    finished = 0,
    budgetExhausted = decodedBytes >= maximum;
  const publish = (preparing = 0) =>
    onProgress?.({
      discovered: records.length,
      preparing,
      prepared: assets.length,
      rejected: rejected.length,
      capacityExcess: excess.length,
    });
  const check = () => {
    if (signal?.aborted) throw new DOMException('Import canceled', 'AbortError');
  };
  check();
  publish();
  for (const record of records) {
    check();
    if (budgetExhausted) {
      excess.push({
        id: record.id,
        path: record.path,
        reason: '128 MiB decoded-audio project limit reached',
      });
      finished++;
      publish();
      continue;
    }
    publish(1);
    try {
      const inspect =
        options.preflight ?? (decode === readAudioMetadata ? preflightAudioImport : undefined);
      if (inspect) {
        const context = await audioContextManager.getAudioContext();
        check();
        await inspect(
          record.file,
          maximum - decodedBytes,
          options.allowResampled ? context.sampleRate : undefined,
          signal,
        );
        check();
      }
      const metadata = await decode(record.file, mapping, options.allowResampled, signal);
      check();
      if (!metadata.audioBuffer || metadata.audioBuffer.length < 1)
        throw new Error('decoder returned no audio frames');
      const cost = 24 + 4 * metadata.audioBuffer.numberOfChannels * metadata.audioBuffer.length;
      if (decodedBytes + cost > maximum) {
        budgetExhausted = true;
        excess.push({
          id: record.id,
          path: record.path,
          reason: '128 MiB decoded-audio project limit reached',
        });
      } else {
        decodedBytes += cost;
        assets.push({
          ...record,
          sourceIdentity: crypto.randomUUID(),
          audioBuffer: metadata.audioBuffer,
          metadata,
        });
      }
    } catch (error) {
      check();
      if (nativeRateFailure(error)) resampleOffers.push(record);
      const reason = error instanceof Error ? error.message : 'Audio decode failed';
      if (/decoded-audio project limit/.test(reason)) {
        budgetExhausted = true;
        excess.push({ id: record.id, path: record.path, reason });
      } else rejected.push({ id: record.id, path: record.path, reason });
    } finally {
      finished++;
      publish();
    }
  }
  check();
  if (finished !== records.length)
    throw new Error('Audio preparation stopped before every file was classified');
  return { instrument, expectedProjectGeneration, assets, rejected, excess, resampleOffers };
}
const withoutExtension = (name: string) => name.replace(/\.[^.]+$/, '');
/** Words that say the same, so that a file name and the name of a pad can be compared. */
const SAME_WORDS: Readonly<Record<string, readonly string[]>> = {
  hi: ['high'],
  hihat: ['hat'],
  hh: ['hat'],
  bd: ['kick'],
  kd: ['kick'],
  sd: ['snare'],
  clp: ['clap'],
  ch: ['closed'],
  oh: ['open'],
  chh: ['closed', 'hat'],
  ohh: ['open', 'hat'],
};
const nameWords = (name: string) =>
  name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((word) => SAME_WORDS[word] ?? [word]);
/** What a pad is called: its own name, and the shorter names that belong to no other pad. */
const PAD_NAMES = [
  ...DRUM_LAYOUT.map(({ name }, padIndex) => ({ padIndex, words: nameWords(name) })),
  { padIndex: 5, words: ['clap'] },
  { padIndex: 8, words: ['closed', 'hat'] },
  { padIndex: 10, words: ['open', 'hat'] },
  { padIndex: 13, words: ['ride'] },
  { padIndex: 15, words: ['crash'] },
];
const isIn = (name: readonly string[], words: readonly string[]) =>
  name.every((word) => words.includes(word));
/** What is left of a file name without the name of a pad, however often that whole name is in it. */
const wordsBeside = (name: readonly string[], words: readonly string[]): readonly string[] =>
  !isIn(name, words)
    ? words
    : wordsBeside(
        name,
        name.reduce((left, word) => {
          const taken = left.indexOf(word);
          return left.filter((_, index) => index !== taken);
        }, words),
      );
/**
 * The one pad that a file name means without doubt. The longest match wins: "Kick alt" is not "kick".
 * But "Kick + Kick alt" has the short name as well, in words of its own, so it is in doubt.
 */
export function padMeantByName(fileName: string): number | undefined {
  const words = nameWords(withoutExtension(fileName)),
    found = PAD_NAMES.filter((pad) => isIn(pad.words, words)),
    longest = found.filter(
      (pad) =>
        !found.some(
          (other) =>
            other.words.length > pad.words.length &&
            isIn(pad.words, other.words) &&
            !isIn(pad.words, wordsBeside(other.words, words)),
        ),
    ),
    pads = new Set(longest.map(({ padIndex }) => padIndex));
  return pads.size === 1 ? longest[0].padIndex : undefined;
}

export interface DrumPlace {
  id: string;
  /** Null keeps the sound without a pad. */
  padIndex: number | null;
  /** Neither the person nor the file name chose this pad. */
  byOrder: boolean;
  /** Something that the person has to look at before the file is added. */
  question?: string;
}
/**
 * A pad for every file, in the order in which the files were chosen: first the pads that the person
 * chose, then those that a name means, then the free ones that are left. `chosen` has the pad of a
 * file, or null when there was none left for it where the files were dropped.
 */
export function placeDrumFiles(
  files: readonly { id: string; name: string }[],
  drums: readonly DrumSample[],
  chosen: ReadonlyMap<string, number | null> = new Map(),
): DrumPlace[] {
  const free = new Set(freePads(drums)),
    places = new Map<string, DrumPlace>(),
    taken = (padIndex: number) =>
      replaceBlockedText(drums, { padIndex }) ??
      (padIndex < DRUM_LAYOUT.length && drums[padIndex]?.isLoaded
        ? `${capital(namedPad(padIndex))}, already has the sound “${drums[padIndex].name}”.`
        : undefined);
  for (const { id } of files) {
    const padIndex = chosen.get(id);
    if (padIndex === undefined) continue;
    if (padIndex !== null && free.delete(padIndex))
      places.set(id, { id, padIndex, byOrder: false });
    else
      places.set(id, {
        id,
        padIndex: null,
        byOrder: false,
        question:
          (padIndex !== null && taken(padIndex)) ||
          'There are more files than places where you added them. Choose a pad, or keep this sound without one.',
      });
  }
  const questions = new Map<string, string>();
  for (const { id, name } of files) {
    const padIndex = places.has(id) ? undefined : padMeantByName(name);
    if (padIndex === undefined) continue;
    if (free.delete(padIndex)) places.set(id, { id, padIndex, byOrder: false });
    else {
      const question = taken(padIndex);
      if (question) questions.set(id, question);
    }
  }
  return files.map(({ id }) => {
    const place = places.get(id);
    if (place) return place;
    const [padIndex = null] = free;
    if (padIndex !== null) free.delete(padIndex);
    return {
      id,
      padIndex,
      byOrder: padIndex !== null,
      question:
        questions.get(id) ??
        (padIndex === null ? 'No pad is free. This sound is kept without a pad.' : undefined),
    };
  });
}

const counted = (count: number) => `${count} sound${count === 1 ? '' : 's'}`;
const NAMED_AT_MOST = 8;
/** What an import did to a kit. It names the sounds that only their order gave a pad. */
export function drumImportText(
  { assets, selections }: PreparedAudioImport,
  { appliedIds, retainedIds, assignedCount, overflowCount }: ImportCommit,
) {
  const names = selections
      .filter(({ id, byOrder }) => byOrder && appliedIds.includes(id))
      .map(({ id }) => withoutExtension(assets.find((asset) => asset.id === id)!.file.name)),
    more = names.length - NAMED_AT_MOST,
    replaced = appliedIds.length - assignedCount - overflowCount;
  return [
    assignedCount &&
      `${counted(assignedCount)} ${assignedCount === 1 ? 'is on a pad' : 'are on pads'}.`,
    names.length &&
      `${names.length} by order only: ${names.slice(0, NAMED_AT_MOST).join(', ')}${more > 0 ? ` and ${more} more` : ''}.`,
    replaced && `${counted(replaced)} without a pad replaced.`,
    overflowCount && `${counted(overflowCount)} kept without a pad.`,
    retainedIds.length && `${counted(retainedIds.length)} not added.`,
  ]
    .filter(Boolean)
    .join(' ');
}
function identity(
  current: { file: File | null; audioBuffer: AudioBuffer | null } | undefined,
  expected: ExpectedAssetIdentity | undefined,
  label: string,
) {
  if (
    !current ||
    !expected ||
    current.file !== expected.file ||
    current.audioBuffer !== expected.audioBuffer
  )
    throw new Error(`${label} changed while imports were preparing. Review the destination again.`);
}
function drumSample(
  asset: PreparedImportAsset,
  isAssigned: boolean,
  assignedKey?: number,
): DrumSample {
  const { file, audioBuffer, metadata } = asset;
  return {
    file,
    audioBuffer,
    name: file.name,
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalBitDepth: metadata.bitDepth,
    originalSampleRate: metadata.sourceSampleRate,
    decodedSampleRate: audioBuffer.sampleRate,
    resampled: metadata.resampled,
    originalChannels: metadata.sourceChannels,
    fileSize: file.size,
    duration: audioBuffer.duration,
    isFloat: metadata.isFloat,
    playmode: 'oneshot',
    reverse: false,
    transpose: 0,
    pan: 0,
    gain: 0,
    hasBeenEdited: false,
    isAssigned,
    assignedKey,
    sourceIdentity: asset.sourceIdentity,
  };
}
function multisample(
  asset: PreparedImportAsset,
  rootNote: number,
  mapping: AppState['midiNoteMapping'],
): MultisampleFile {
  const { file, audioBuffer, metadata } = asset;
  return {
    file,
    audioBuffer,
    name: file.name,
    isLoaded: true,
    rootNote,
    note: midiNoteToString(rootNote, mapping),
    inPoint: 0,
    outPoint: audioBuffer.duration,
    loopStart: metadata.hasLoopData ? metadata.loopStart : audioBuffer.duration * 0.2,
    loopEnd: metadata.hasLoopData ? metadata.loopEnd : audioBuffer.duration * 0.8,
    originalBitDepth: metadata.bitDepth,
    originalSampleRate: metadata.sourceSampleRate,
    decodedSampleRate: audioBuffer.sampleRate,
    resampled: metadata.resampled,
    originalChannels: metadata.sourceChannels,
    fileSize: file.size,
    duration: audioBuffer.duration,
    isFloat: metadata.isFloat,
    sourceIdentity: asset.sourceIdentity,
    // Of a file that was cut to a section, its loop is not used.
    ...(metadata.bringsLoop && !asset.section && { bringsLoop: true }),
    ...(asset.section
      ? (() => {
          const bounds = normalizeSection(audioBuffer, asset.section);
          return { ...bounds, loopStart: bounds.inPoint, loopEnd: bounds.outPoint };
        })()
      : {}),
  };
}
export function finalizeAudioImport(prepared: PreparedAudioImport, state: AppState): ImportCommit {
  if (prepared.expectedProjectGeneration !== (state.projectGeneration ?? 0))
    throw new Error('The project was replaced while audio was preparing. Start this import again.');
  if (!prepared.assets.length) throw new Error('Prepared import is empty');
  let replacedOne = false;
  const byId = new Map(prepared.assets.map((asset) => [asset.id, asset]));
  const ids = new Set<string>();
  for (const selection of prepared.selections) {
    if (ids.has(selection.id) || !byId.has(selection.id))
      throw new Error('Import selections must reference each prepared file once');
    ids.add(selection.id);
  }
  // Not copied: background work recognises an instrument that nobody touched by this reference.
  let drums = state.drumSamples,
    multis = state.multisampleFiles;
  const appliedIds: string[] = [],
    retainedIds: string[] = [];
  let assignedCount = 0,
    overflowCount = 0,
    noRoom: string | undefined;
  for (const selection of prepared.selections) {
    const asset = byId.get(selection.id)!;
    const destination = selection.destination;
    if (prepared.instrument === 'drum') {
      if (destination.kind === 'multisample-root' || destination.kind === 'multisample-zone')
        throw new Error('Import destination does not match drum mode');
      const trial = [...drums];
      if (destination.kind === 'drum-unassigned') {
        trial.push(drumSample(asset, false));
      } else if (destination.kind === 'drum-asset') {
        const index = trial.findIndex(
          (sample) =>
            sample?.file === destination.expected.file &&
            sample?.audioBuffer === destination.expected.audioBuffer,
        );
        identity(trial[index], destination.expected, 'The unassigned replacement target');
        // By its place: a sound of an old project can wait here and still have the key of a pad.
        if (index < 24)
          throw new Error('The unassigned replacement target is no longer in the review tray.');
        trial[index] = drumSample(asset, false);
      } else {
        if (
          !Number.isInteger(destination.padIndex) ||
          destination.padIndex < 0 ||
          destination.padIndex >= 24
        )
          throw new Error('Drum pad destination is invalid');
        const current = trial[destination.padIndex],
          blocked = replaceBlockedText(trial, destination);
        if (destination.decision === 'replace') {
          identity(current, destination.expected, 'The drum replacement target');
          if (blocked) throw new Error(blocked);
          if (current.isLoaded)
            trial.push({ ...current, isAssigned: false, assignedKey: undefined });
        } else if (current?.isLoaded)
          throw new Error(
            'The target pad is occupied. Choose Replace, another empty pad, or Unassigned.',
          );
        else if (blocked) throw new Error(blocked);
        trial[destination.padIndex] = drumSample(asset, true, destination.padIndex);
      }
      try {
        planProjectAudioCapacity([...trial, ...multis], []);
        validateProjectArchiveMetadata({ ...state, drumSamples: trial, multisampleFiles: multis });
        drums = trial;
        appliedIds.push(asset.id);
        if (destination.kind === 'drum-pad') assignedCount++;
        else if (destination.kind === 'drum-unassigned') overflowCount++;
      } catch {
        retainedIds.push(asset.id);
      }
    } else {
      if (destination.kind !== 'multisample-root' && destination.kind !== 'multisample-zone')
        throw new Error('Import destination does not match multisample mode');
      const chosen = destination.kind === 'multisample-zone' ? destination.zone : undefined;
      const { rootNote } = destination.kind === 'multisample-zone' ? destination.zone : destination;
      if (!Number.isInteger(rootNote) || rootNote < 0 || rootNote > 127)
        throw new Error('Invalid root note. Edit the root to a whole MIDI value from 0 to 127');
      const trial = [...multis];
      let replaces = Boolean(chosen);
      const chosenIndex = chosen ? chosenZoneIndex(trial, chosen) : -1;
      const occupants = occupiedRootIndices(trial, rootNote);
      const index = occupants[0] ?? -1;
      if (destination.kind === 'multisample-zone') trial.splice(chosenIndex, 1);
      else if (destination.decision === 'replace') {
        identity(trial[index], destination.expected, 'The multisample replacement target');
        assertMultisampleOccupants(
          occupants.map((index) => trial[index]),
          destination.expectedOccupants ??
            (destination.expected ? [destination.expected] : undefined),
        );
        for (const occupied of [...occupants].reverse()) trial.splice(occupied, 1);
        replaces = true;
      } else if (index >= 0) {
        retainedIds.push(asset.id);
        continue;
      }
      const capacity = Math.max(0, Math.max(24, multis.length) - trial.length);
      if (capacity < 1) {
        noRoom ??= fullInstrument(multis.length).refusal;
        retainedIds.push(asset.id);
        continue;
      }
      let added = multisample(asset, rootNote, state.midiNoteMapping);
      if (chosen) added.included = chosen.included;
      if (state.multisampleSettings.autoZeroCrossing) {
        const adjusted = applyZeroCrossingToMarkers(
          asset.audioBuffer,
          added.inPoint,
          added.outPoint,
          added.loopStart,
          added.loopEnd,
        );
        added = {
          ...added,
          inPoint: adjusted.inPoint,
          outPoint: adjusted.outPoint,
          loopStart: adjusted.loopStart ?? added.loopStart,
          loopEnd: adjusted.loopEnd ?? added.loopEnd,
        };
      }
      if (chosen) trial.splice(chosenIndex, 0, added);
      else {
        trial.push(added);
        trial.sort((a, b) => b.rootNote - a.rootNote);
      }
      try {
        planProjectAudioCapacity([...drums, ...trial], []);
        validateProjectArchiveMetadata(
          withFileLoops({ ...state, drumSamples: drums, multisampleFiles: trial }),
        );
        multis = trial;
        appliedIds.push(asset.id);
        assignedCount++;
        replacedOne ||= replaces;
      } catch (reason) {
        // It was meant for one zone and nothing else, so whoever chose that is told why.
        if (chosen) throw reason;
        retainedIds.push(asset.id);
      }
    }
  }
  if (prepared.instrument === 'multisample') {
    const associated = associateImportedCrossfades(multis, state.importedMultisamplePreset).files;
    // A name can have become unique because a zone gave its place to another sound. That is
    // no reason to change the zones that nobody chose, now or at a later import.
    const kept = keepCrossfades(multis, state.importedMultisamplePreset);
    multis = replacedOne
      ? multis.map(
          (zone, index) => (state.multisampleFiles.includes(zone) ? kept : associated)[index],
        )
      : associated;
  }
  return {
    drumSamples: drums,
    multisampleFiles: multis,
    appliedIds,
    retainedIds,
    noRoom,
    assignedCount,
    overflowCount,
  };
}
