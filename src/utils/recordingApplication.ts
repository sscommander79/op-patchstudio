import {
  occupiedRootIndices,
  validateMultisampleZones,
  assertMultisampleOccupants,
  chosenZoneIndex,
  fullInstrument,
  hasSameAudio,
} from './multisampleZones';
import { keepCrossfades } from './importedCrossfade';
import { freePads, replaceBlockedText } from './drumPlaces';
import { capital, DRUM_LAYOUT } from './drumLayout';
import { DRUM_PADS, padConflictText, padSound, type PadDestination } from './drumPads';
import { normalizeSection, type SampleSection } from './sampleSection';
import type { AppState, DrumSample, MultisampleFile } from '../context/AppContext';
import { SLICE_LIMITS, planProjectAudioCapacity } from './audioSlicing';
import { encodeStoredAudio, STORED_AUDIO_TYPE } from './storedAudio';
import { midiNoteToString } from './audio';

export interface RecordingTakeDraft {
  section?: SampleSection;
  id: string;
  name: string;
  /** Nobody has chosen the name, so the sound is called after the drum pad where it lands. */
  namedByApp?: boolean;
  audioBuffer: AudioBuffer;
  rootNote: number;
  /** The drum pad that this take is meant for. Without it the take goes where the target says. */
  pad?: PadDestination;
}
export interface ExpectedAssetIdentity {
  audioBuffer: AudioBuffer | null;
  file: File | null;
}
export type RecordingTarget =
  | {
      kind: 'drum';
      padIndex?: number;
      decision?: 'replace' | 'choose-empty';
      expected?: ExpectedAssetIdentity;
    }
  | {
      kind: 'multisample';
      expectedOccupants?: ExpectedAssetIdentity[];
      rootNote?: number;
      decision?: 'replace' | 'choose-free';
      expected?: ExpectedAssetIdentity;
      /** Replace exactly this zone, in its place, instead of whatever is exported on `rootNote`. */
      zone?: MultisampleFile;
    };
export interface PreparedRecordingAsset {
  section?: SampleSection;
  id: string;
  file: File;
  audioBuffer: AudioBuffer;
  rootNote: number;
  sample: DrumSample;
  pad?: PadDestination;
  namedByApp?: boolean;
}
/** Why nothing is added when the project is not the one any more in which Add was pressed. */
export const OTHER_PROJECT_OPENED =
  'Another project was opened, so nothing was added. The recordings are still here: add them again if they belong in this project.';
export interface PreparedRecordingApplication {
  instrument: 'drum' | 'multisample';
  assets: PreparedRecordingAsset[];
  retainedIds: string[];
  target: RecordingTarget;
  /** The project that was open when Add was pressed. */
  projectGeneration?: number;
}

/** The part of a project that takes are added to. */
export type RecordingProject = Pick<
  AppState,
  'drumSamples' | 'multisampleFiles' | 'midiNoteMapping' | 'importedMultisamplePreset'
>;

/**
 * How many takes a multisample has a place for, of which `replaced` places are those of zones that
 * go. The rest stays in review. A project from an earlier version may have more than 24 zones.
 */
export const placesForTakes = (zoneCount: number, replaced: number) =>
  Math.max(0, 24 - zoneCount) + replaced;

/** The name of the file that a take with this name is kept in. */
export function recordingFileName(value: string) {
  const base = (value.trim() || 'Recording').replace(/\.opfloat$/i, '').slice(0, 120);
  return `${base}.opfloat`;
}

function sampleFor(file: File, audioBuffer: AudioBuffer): DrumSample {
  return {
    file,
    audioBuffer,
    name: file.name,
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.length / audioBuffer.sampleRate,
    originalBitDepth: 32,
    originalSampleRate: audioBuffer.sampleRate,
    decodedSampleRate: audioBuffer.sampleRate,
    originalChannels: audioBuffer.numberOfChannels,
    fileSize: file.size,
    duration: audioBuffer.length / audioBuffer.sampleRate,
    isFloat: true,
    playmode: 'oneshot',
    reverse: false,
    transpose: 0,
    pan: 0,
    gain: 0,
    hasBeenEdited: false,
    isAssigned: false,
  };
}

/** A sound without a pad of its own, on the pad that it gets. */
function onPad({ sample, namedByApp }: PreparedRecordingAsset, padIndex: number): DrumSample {
  const { file } = sample,
    name = namedByApp && recordingFileName(capital(DRUM_LAYOUT[padIndex].name));
  return {
    ...sample,
    ...(name && file && { name, file: new File([file], name, { type: file.type }) }),
    isAssigned: true,
    assignedKey: padIndex,
  };
}

function assertIdentity(
  current: { audioBuffer: AudioBuffer | null; file: File | null } | undefined,
  expected: ExpectedAssetIdentity | undefined,
  label: string,
) {
  if (!hasSameAudio(current, expected))
    throw new Error(
      `${label} changed while recordings were preparing. No recordings were added; look at where they go again.`,
    );
}

function toMultisample(
  asset: PreparedRecordingAsset,
  mapping: AppState['midiNoteMapping'],
): MultisampleFile {
  const { audioBuffer, file } = asset;
  return {
    file,
    audioBuffer,
    name: file.name,
    isLoaded: true,
    rootNote: asset.rootNote,
    note: midiNoteToString(asset.rootNote, mapping),
    inPoint: 0,
    outPoint: audioBuffer.duration,
    loopStart: 0,
    loopEnd: audioBuffer.duration,
    originalBitDepth: 32,
    originalSampleRate: audioBuffer.sampleRate,
    decodedSampleRate: audioBuffer.sampleRate,
    originalChannels: audioBuffer.numberOfChannels,
    fileSize: file.size,
    duration: audioBuffer.duration,
    isFloat: true,
    ...(asset.section
      ? (() => {
          const bounds = normalizeSection(audioBuffer, asset.section);
          return { ...bounds, loopStart: bounds.inPoint, loopEnd: bounds.outPoint };
        })()
      : {}),
  };
}

/** What holds for all selected takes, also for those that stay in review. */
function validateSelection(takes: readonly RecordingTakeDraft[]) {
  if (!takes.length) throw new Error('Tick at least one recording to add');
  if (takes.length > 32) throw new Error('At most 32 recordings can wait here');
  if (takes.some(({ id }) => !id) || new Set(takes.map(({ id }) => id)).size < takes.length)
    throw new Error('Every selected recording must have a distinct identity');
}

/** What holds for the takes that are added. */
function validateDrafts(takes: readonly RecordingTakeDraft[], instrument: 'drum' | 'multisample') {
  let owned = 0;
  for (const take of takes) {
    const pcm = take.audioBuffer.length * take.audioBuffer.numberOfChannels * 4;
    if (
      !Number.isSafeInteger(pcm) ||
      take.audioBuffer.length < 1 ||
      take.audioBuffer.numberOfChannels < 1 ||
      take.audioBuffer.numberOfChannels > 2 ||
      take.audioBuffer.sampleRate < 8_000 ||
      take.audioBuffer.sampleRate > 96_000
    )
      throw new Error('A selected recording has unsupported audio dimensions');
    if (!Number.isInteger(take.rootNote) || take.rootNote < 0 || take.rootNote > 127)
      throw new Error(
        instrument === 'drum'
          ? 'Root notes must be whole MIDI values from 0 to 127'
          : 'Invalid root note. Edit the root to a whole MIDI value from 0 to 127',
      );
    owned += pcm + 2 * (24 + pcm);
  }
  if (owned > 256 * 1024 * 1024)
    throw new Error('Preparing these recordings would exceed the limit of 256 MiB');
}

/** Checks the pads of all takes together, so that either all of them can be used or none. */
function assertPads(
  takes: readonly { pad?: PadDestination }[],
  target: RecordingTarget,
  pads: AppState['drumSamples'],
) {
  const own = takes.flatMap(({ pad }) => pad ?? []);
  if (
    own.some(({ padIndex }) => !Number.isInteger(padIndex) || padIndex < 0 || padIndex >= DRUM_PADS)
  )
    throw new Error('The recording pad target is invalid');
  const first =
      target.kind === 'drum' && target.decision !== 'choose-empty' ? target.padIndex : undefined,
    byHand = own.length < takes.length && first !== undefined ? [first] : [],
    conflict = own.length
      ? padConflictText(own, pads, byHand)
      : byHand.map((padIndex) => replaceBlockedText(pads, { padIndex })).find(Boolean);
  if (conflict) throw new Error(conflict);
}

/** Resolves project capacity before encoding source copies where destination limits permit. */
export async function prepareRecordingApplication(options: {
  instrument: 'drum' | 'multisample';
  takes: readonly RecordingTakeDraft[];
  state: RecordingProject;
  target: RecordingTarget;
  /** How many of the takes were agreed to. More places can have become free since. */
  atMost?: number;
  signal?: AbortSignal;
}) {
  validateSelection(options.takes);
  if (options.target.kind !== options.instrument)
    throw new Error('Recording target does not match the instrument');
  let candidates = [...options.takes],
    retainedIds: string[] = [],
    existingZones = options.state.multisampleFiles;
  if (options.target.kind === 'multisample') {
    // First, because a take that stays in review may have any key, and need not be prepared.
    const places = Math.min(
      placesForTakes(existingZones.length, options.target.decision === 'replace' ? 1 : 0),
      options.atMost ?? Infinity,
    );
    retainedIds = candidates.slice(places).map((take) => take.id);
    candidates = candidates.slice(0, places);
    if (!candidates.length) throw new Error(fullInstrument(existingZones.length).refusal);
  }
  validateDrafts(candidates, options.instrument);
  if (options.instrument === 'drum')
    assertPads(candidates, options.target, options.state.drumSamples);
  if (options.target.kind === 'multisample') {
    const target = options.target;
    const occupiedByNote = new Map(
      options.state.multisampleFiles
        .filter((file) => file.included !== false)
        .map((file) => [file.rootNote, file]),
    );
    const replace = target.decision === 'replace',
      zone = replace ? target.zone : undefined;
    if (zone) {
      const index = chosenZoneIndex(existingZones, zone);
      existingZones = existingZones.filter((_, other) => other !== index);
    } else if (replace) {
      const existing = options.state.multisampleFiles.find(
        (file) => file.included !== false && file.rootNote === target.rootNote,
      );
      assertIdentity(existing, target.expected, 'The multisample replacement target');
      assertMultisampleOccupants(
        options.state.multisampleFiles.filter(
          (zone) => zone.included !== false && zone.rootNote === target.rootNote,
        ),
        target.expectedOccupants ?? (target.expected ? [target.expected] : undefined),
      );
      existingZones = existingZones.filter(
        (file) => file.included === false || file.rootNote !== target.rootNote,
      );
    }
    // A take that goes into a chosen zone uses its key only if that zone is exported.
    const uses = candidates.map((take, index) =>
      zone && index === 0 ? { ...take, included: zone.included } : take,
    );
    const duplicates = validateMultisampleZones(uses).conflicts;
    if (duplicates.length)
      throw new Error(
        duplicates[0].reason === 'invalid-root'
          ? 'Invalid root note. Edit the root before adding this recording.'
          : `Root note ${duplicates[0].rootNote} is assigned to more than one recording that is ticked`,
      );
    for (const take of zone ? candidates.slice(1) : candidates) {
      const occupied = occupiedByNote.get(take.rootNote);
      if (occupied && !(replace && take === candidates[0] && take.rootNote === target.rootNote))
        throw new Error(
          `Root note ${take.rootNote} is occupied. Choose another note or explicitly replace it.`,
        );
    }
  }
  const estimates = candidates.map((take) => ({
    audioBuffer: take.audioBuffer,
    fileSize: 24 + take.audioBuffer.length * take.audioBuffer.numberOfChannels * 4,
    hasSourceFile: true,
  }));
  planProjectAudioCapacity([...options.state.drumSamples, ...existingZones], estimates);
  const assets: PreparedRecordingAsset[] = [];
  for (const take of candidates) {
    // Long takes are read for a while, so the page gets a turn between any two of them.
    if (assets.length) await new Promise<void>((resolve) => setTimeout(resolve));
    if (options.signal?.aborted) throw new DOMException('Recording Apply canceled', 'AbortError');
    const payload = encodeStoredAudio(take.audioBuffer);
    const file = new File([payload], recordingFileName(take.name), { type: STORED_AUDIO_TYPE });
    assets.push({
      section: take.section,
      id: take.id,
      file,
      audioBuffer: take.audioBuffer,
      rootNote: take.rootNote,
      sample: sampleFor(file, take.audioBuffer),
      pad: take.pad,
      namedByApp: take.namedByApp,
    });
  }
  return {
    instrument: options.instrument,
    assets,
    retainedIds,
    target: options.target,
  } satisfies PreparedRecordingApplication;
}

export function finalizeRecordingApplication(
  prepared: PreparedRecordingApplication,
  state: RecordingProject,
) {
  if (!prepared.assets.length) throw new Error('Prepared recording assets are empty');
  if (prepared.instrument === 'drum') {
    const target = prepared.target as Extract<RecordingTarget, { kind: 'drum' }>;
    const drums = [...state.drumSamples];
    const assignedIds: string[] = [];
    assertPads(prepared.assets, target, drums);
    for (const { id, sample, pad } of prepared.assets) {
      if (!pad) continue;
      const replaced = padSound(drums, pad.padIndex);
      if (replaced) drums.push({ ...replaced, isAssigned: false, assignedKey: undefined });
      drums[pad.padIndex] = { ...sample, isAssigned: true, assignedKey: pad.padIndex };
      assignedIds.push(id);
    }
    const others = prepared.assets.filter(({ pad }) => !pad),
      first = others[0];
    let start = 0;
    if (first && target.padIndex !== undefined) {
      if (!Number.isInteger(target.padIndex) || target.padIndex < 0 || target.padIndex >= 24)
        throw new Error('The recording pad target is invalid');
      const current = drums[target.padIndex];
      if (target.decision === 'replace') {
        assertIdentity(current, target.expected, 'The drum replacement target');
        if (current?.isLoaded)
          drums.push({ ...current, isAssigned: false, assignedKey: undefined });
        drums[target.padIndex] = onPad(first, target.padIndex);
        start = 1;
      } else if (target.decision !== 'choose-empty') {
        if (current?.isLoaded)
          throw new Error(
            'The target pad is occupied. Choose Replace, choose an empty pad, or cancel.',
          );
        if (
          target.expected &&
          (current?.audioBuffer !== target.expected.audioBuffer ||
            current?.file !== target.expected.file)
        )
          throw new Error('The target pad changed while recordings were preparing.');
        drums[target.padIndex] = onPad(first, target.padIndex);
        start = 1;
      }
    }
    if (start) assignedIds.push(first.id);
    for (const asset of others.slice(start)) {
      // Looked at again for each, because the one before took a pad.
      const [empty] = freePads(drums);
      if (empty !== undefined) {
        drums[empty] = onPad(asset, empty);
        assignedIds.push(asset.id);
      } else drums.push({ ...asset.sample, isAssigned: false, assignedKey: undefined });
    }
    planProjectAudioCapacity([...drums, ...state.multisampleFiles], []);
    return {
      drumSamples: drums,
      multisampleFiles: state.multisampleFiles,
      appliedIds: prepared.assets.map((asset) => asset.id),
      retainedIds: prepared.retainedIds,
      assignedCount: assignedIds.length,
      overflowCount: prepared.assets.length - assignedIds.length,
    };
  }
  const target = prepared.target as Extract<RecordingTarget, { kind: 'multisample' }>;
  let multis = [...state.multisampleFiles];
  const zone = target.decision === 'replace' ? target.zone : undefined;
  if (zone) {
    const index = chosenZoneIndex(multis, zone);
    multis[index] = {
      ...toMultisample({ ...prepared.assets[0], rootNote: zone.rootNote }, state.midiNoteMapping),
      included: zone.included,
    };
  } else if (target.decision === 'replace') {
    const occupants = occupiedRootIndices(multis, target.rootNote ?? -1);
    const index = occupants[0] ?? -1;
    assertIdentity(multis[index], target.expected, 'The multisample replacement target');
    assertMultisampleOccupants(
      occupants.map((index) => multis[index]),
      target.expectedOccupants ?? (target.expected ? [target.expected] : undefined),
    );
    for (const occupied of [...occupants].reverse()) multis.splice(occupied, 1);
  }
  const checkedZones = [...multis];
  const capacity = placesForTakes(
    state.multisampleFiles.length,
    state.multisampleFiles.length - multis.length,
  );
  const inPlace = zone ? 1 : 0;
  const applying: PreparedRecordingAsset[] = [];
  const retained = [...prepared.retainedIds];
  for (const asset of prepared.assets.slice(inPlace)) {
    // Before its key is checked: it stays in review, so nothing has to be right with it yet.
    if (applying.length >= capacity) {
      retained.push(asset.id);
      continue;
    }
    if (!validateMultisampleZones([{ rootNote: asset.rootNote }]).valid)
      throw new Error('Invalid root note. Edit the root before adding this recording.');
    if (occupiedRootIndices(checkedZones, asset.rootNote).length)
      throw new Error(
        `Root note ${asset.rootNote} became occupied while recordings were preparing.`,
      );
    checkedZones.push(toMultisample(asset, state.midiNoteMapping));
    applying.push(asset);
  }
  multis.push(...applying.map((asset) => toMultisample(asset, state.midiNoteMapping)));
  // Nothing moves when a zone was only given a new recording.
  if (applying.length) multis.sort((a, b) => b.rootNote - a.rootNote);
  // The name of the sound that went can be unique now. The other zones keep their crossfade.
  if (target.decision === 'replace')
    multis = keepCrossfades(multis, state.importedMultisamplePreset);
  planProjectAudioCapacity([...state.drumSamples, ...multis], []);
  return {
    drumSamples: state.drumSamples,
    multisampleFiles: multis,
    appliedIds: [...prepared.assets.slice(0, inPlace), ...applying].map((asset) => asset.id),
    retainedIds: retained,
    assignedCount: inPlace + applying.length,
    overflowCount: retained.length,
  };
}

export function proposeUnusedRootNotes(
  files: readonly MultisampleFile[],
  count: number,
  start = 60,
  reservedRoots: readonly number[] = [],
) {
  const used = new Set([...files.map((file) => file.rootNote), ...reservedRoots]),
    notes: number[] = [],
    anchor = Math.max(0, Math.min(127, Math.round(start)));
  for (let note = anchor; note <= 127 && notes.length < count; note += 1)
    if (!used.has(note)) notes.push(note);
  for (let note = 0; note < anchor && notes.length < count; note += 1)
    if (!used.has(note)) notes.push(note);
  return notes;
}

export { SLICE_LIMITS as PROJECT_RECORDING_LIMITS };
