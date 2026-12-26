/** Enforcement points: table/focus flags and keyboard warnings derive this report on read;
 * device preflight and the generator block conflicts. Explicit mutation choices validate
 * before committing; load actions derive a non-destructive notification. Undo/redo and
 * deserializers preserve source state, leaving those same read-time gates authoritative.
 */
/** The sole root/range policy. Missing `included` means included, including legacy data. */
export interface MultisampleZone {
  rootNote: number;
  name?: string;
  included?: boolean;
}
export interface ZoneConflict {
  reason: 'duplicate-root' | 'invalid-root';
  rootNote: number;
  indices: number[];
  names: string[];
}
export interface ZoneRange {
  index: number;
  rootNote: number;
  lokey: number;
  hikey: number;
}
export function validateMultisampleZones(zones: readonly MultisampleZone[]) {
  const conflicts: ZoneConflict[] = [];
  const roots = new Map<number, number[]>();
  zones.forEach((zone, index) => {
    if (zone.included === false) return;
    if (!Number.isInteger(zone.rootNote) || zone.rootNote < 0 || zone.rootNote > 127) {
      conflicts.push({
        reason: 'invalid-root',
        rootNote: zone.rootNote,
        indices: [index],
        names: [zone.name ?? `Recording ${index + 1}`],
      });
      return;
    }
    roots.set(zone.rootNote, [...(roots.get(zone.rootNote) ?? []), index]);
  });
  for (const [rootNote, indices] of roots)
    if (indices.length > 1)
      conflicts.push({
        reason: 'duplicate-root',
        rootNote,
        indices,
        names: indices.map((index) => zones[index].name ?? `Recording ${index + 1}`),
      });
  const ranges: ZoneRange[] = [];
  if (!conflicts.length) {
    const sorted = [...roots.entries()].sort(([a], [b]) => a - b);
    sorted.forEach(([rootNote, [index]], position) =>
      ranges.push({
        index,
        rootNote,
        lokey: position ? sorted[position - 1][0] + 1 : 0,
        hikey: position === sorted.length - 1 ? 127 : rootNote,
      }),
    );
  }
  return { valid: !conflicts.length, conflicts, ranges };
}
export function nearestFreeRoot(zones: readonly MultisampleZone[], root: number): number | null {
  if (!Number.isInteger(root) || root < 0 || root > 127) return null;
  const occupied = new Set(
    zones.filter((zone) => zone.included !== false).map((zone) => zone.rootNote),
  );
  for (let distance = 0; distance <= 127; distance++)
    for (const candidate of distance ? [root - distance, root + distance] : [root])
      if (candidate >= 0 && candidate <= 127 && !occupied.has(candidate)) return candidate;
  return null;
}
export function zoneConflictMessages(
  zones: readonly MultisampleZone[],
  noteLabel: (root: number) => string = (root) => `MIDI ${root}`,
): string[] {
  return validateMultisampleZones(zones).conflicts.map((conflict) =>
    conflict.reason === 'invalid-root'
      ? `Invalid root note for ${conflict.names.join(', ')}: ${String(conflict.rootNote)}. Edit the root to a whole MIDI value from 0 to 127 before exporting.`
      : `Root-note conflict at ${noteLabel(conflict.rootNote)} (MIDI ${conflict.rootNote}): ${conflict.names.join(', ')}. Change a key, leave a recording out, or remove it before the download.`,
  );
}
export type RootResolution = 'replace' | 'nearest' | 'cancel';
/** Explicit user choice only. Unresolved collisions retain all zones for visible validation. */
export function assignMultisampleZone<T extends MultisampleZone>(
  zones: readonly T[],
  zone: T,
  index?: number,
  resolution?: RootResolution,
  /** What the question about Replace has named. Another one that has the key by now stays. */
  replaces: readonly T[] = zones,
): T[] {
  if (resolution === 'cancel') return zones as T[];
  const others = zones.filter((_, i) => i !== index);
  const trial = [...others, zone];
  const conflict = validateMultisampleZones(trial).conflicts.find((item) =>
    item.indices.includes(trial.length - 1),
  );
  if (conflict?.reason === 'invalid-root' && resolution) return zones as T[];
  if (conflict && resolution === 'nearest') {
    const rootNote = nearestFreeRoot(others, zone.rootNote);
    if (rootNote === null) return zones as T[];
    zone = { ...zone, rootNote };
  }
  const retained =
    conflict && resolution === 'replace'
      ? others.filter(
          (item) =>
            item.included === false || item.rootNote !== zone.rootNote || !replaces.includes(item),
        )
      : others;
  return [...retained, zone];
}

/** Indices of included zones occupying a requested root, using the invariant report. */
export function occupiedRootIndices(zones: readonly MultisampleZone[], rootNote: number): number[] {
  const candidate = zones.length;
  return (
    validateMultisampleZones([...zones, { rootNote }])
      .conflicts.find(
        (conflict) => conflict.reason === 'duplicate-root' && conflict.indices.includes(candidate),
      )
      ?.indices.filter((index) => index !== candidate) ?? []
  );
}

/** Included audio sources only, retaining original indices for every consumer. */
export function exportableMultisampleZones<
  T extends MultisampleZone & { file?: File | null; audioBuffer?: AudioBuffer | null },
>(zones: readonly T[]) {
  return zones
    .map((zone, index) => ({ zone, index }))
    .filter(
      (item): item is { zone: T & { file: File; audioBuffer: AudioBuffer }; index: number } =>
        item.zone.included !== false && Boolean(item.zone.file && item.zone.audioBuffer),
    );
}
function sourceRanges<T extends MultisampleZone>(
  sources: { zone: T; index: number }[],
): ZoneRange[] {
  return validateMultisampleZones(sources.map((item) => item.zone)).ranges.map((range) => ({
    ...range,
    index: sources[range.index].index,
  }));
}
/** Uniqueness is checked on ALL included zones; coverage uses only sources exported. */
export function multisampleExportRanges(
  zones: Parameters<typeof exportableMultisampleZones>[0],
): ZoneRange[] {
  if (!validateMultisampleZones(zones).valid) return [];
  return sourceRanges(exportableMultisampleZones(zones));
}
/** Audition only: the first included occupant in table order represents each valid root. */
export function multisampleAuditionRanges(
  zones: Parameters<typeof exportableMultisampleZones>[0],
): ZoneRange[] {
  const seen = new Set<number>();
  return sourceRanges(
    exportableMultisampleZones(zones).filter(({ zone }) => {
      if (!validateMultisampleZones([zone]).valid || seen.has(zone.rootNote)) return false;
      seen.add(zone.rootNote);
      return true;
    }),
  );
}

export function zoneConflictLabel(conflict: ZoneConflict): string {
  return conflict.reason === 'invalid-root' ? 'Invalid root note' : 'Root-note conflict';
}
/**
 * The one way to say that no zone can be added: while a recording is being replaced, before a new
 * zone is tried, and when it was refused.
 */
export const fullInstrument = (zones: number) => {
  const wayOut = 'Replace a recording, or remove one first.',
    limit = `This instrument has ${zones} recordings and can have no more.`;
  return {
    replacing: `${limit} A recording can still be replaced.`,
    notice: `${limit} ${wayOut}`,
    refusal: `Nothing was added, because the instrument already had ${zones} recordings. ${wayOut}`,
  };
};
interface ZoneAudio {
  file: File | null;
  audioBuffer: AudioBuffer | null;
}
/** The same recording. Editing a sound keeps these two objects; a new recording replaces them. */
export const hasSameAudio = (a: ZoneAudio | undefined, b: ZoneAudio | undefined) =>
  Boolean(a && b && a.file === b.file && a.audioBuffer === b.audioBuffer);

type ChosenZone = MultisampleZone & ZoneAudio;
/**
 * The place of the selected zone after zones were replaced, sorted or put back: where it is now, or
 * else where the sound is that took its place. The number alone would point at a neighbour.
 */
export function selectionAfter(
  before: { selectedMultisample: number | null; multisampleFiles: readonly ChosenZone[] },
  { multisampleFiles: after }: { multisampleFiles: readonly ChosenZone[] },
): number | null {
  const index = before.selectedMultisample,
    selected = before.multisampleFiles[index ?? -1];
  if (index === null || !selected) return index;
  const itself = after.indexOf(selected);
  if (itself >= 0) return itself;
  if (hasSameAudio(after[index], selected)) return index;
  const same = after.findIndex((zone) => hasSameAudio(zone, selected));
  if (same >= 0) return same;
  // Processing gives a zone new audio but not a new source, and it can do so to several at once.
  const fromSource = (zones: readonly ChosenZone[]) =>
    zones.flatMap((zone, place) => (selected.file && zone.file === selected.file ? [place] : []));
  const [source, ...others] = fromSource(after);
  if (source !== undefined && !others.length && fromSource(before.multisampleFiles).length === 1)
    return source;
  const successor = after.findIndex(
    (zone) =>
      zone.rootNote === selected.rootNote &&
      (zone.included === false) === (selected.included === false) &&
      !before.multisampleFiles.some((old) => hasSameAudio(old, zone)),
  );
  return successor >= 0 ? successor : index;
}
/**
 * Where a zone that someone chose earlier is now, or why it cannot be replaced any more. It is
 * known by itself or by its audio, never by its key or place, which other zones can have as well.
 */
export function locateChosenZone(
  zones: readonly ChosenZone[],
  chosen: ChosenZone,
): { index: number } | { refusal: string } {
  const itself = zones.indexOf(chosen);
  if (itself >= 0) return { index: itself };
  const matches =
    chosen.file || chosen.audioBuffer
      ? zones.flatMap((zone, index) => (hasSameAudio(zone, chosen) ? [index] : []))
      : [];
  return matches.length === 1
    ? { index: matches[0] }
    : {
        refusal: `“${chosen.name}” can no longer be replaced: it was removed or changed after you chose it.`,
      };
}
/** Tells what replacing a chosen zone does, naming that zone as it is now, or why it cannot. */
export function chosenZoneText(
  zones: readonly ChosenZone[],
  chosen: ChosenZone,
  noteLabel: (root: number) => string,
  sentence: (zone: string) => string,
): string {
  const found = locateChosenZone(zones, chosen);
  if ('refusal' in found) return found.refusal;
  const zone = zones[found.index],
    shared = zones.some((other) => other !== zone && other.rootNote === zone.rootNote);
  return [
    sentence(`“${zone.name}” at ${noteLabel(zone.rootNote)}`),
    ...(zone.included === false ? ['It stays excluded from device export.'] : []),
    ...(shared ? ['Other recordings on the same key are not changed.'] : []),
  ].join(' ');
}
/**
 * The place of a chosen zone, at the moment it is replaced. The replacement takes over its key and
 * whether it is exported, so these must still be what was agreed to.
 */
export function chosenZoneIndex(zones: readonly ChosenZone[], chosen: ChosenZone): number {
  const found = locateChosenZone(zones, chosen);
  if ('refusal' in found) throw new Error(`${found.refusal} Nothing was added.`);
  const zone = zones[found.index];
  if (
    zone.rootNote !== chosen.rootNote ||
    (zone.included === false) !== (chosen.included === false)
  )
    throw new Error(
      `The key or export setting of “${chosen.name}” changed before it could be replaced. Nothing was added. Look at it, then add the sound again.`,
    );
  return found.index;
}

/** Whether the recordings on a key are exactly the ones that were there when it was reviewed. */
export const areExpectedOccupants = (
  occupants: readonly ZoneAudio[],
  expected: readonly ZoneAudio[] | undefined,
) =>
  expected?.length === occupants.length &&
  occupants.every((zone, index) => hasSameAudio(zone, expected[index]));

/** Every occupant removed by reviewed replacement must still be the reviewed audio. */
export function assertMultisampleOccupants(
  occupants: readonly ZoneAudio[],
  expected: readonly ZoneAudio[] | undefined,
) {
  if (!areExpectedOccupants(occupants, expected))
    throw new Error(
      'The multisample replacement target changed. Review every occupying recording again.',
    );
}
