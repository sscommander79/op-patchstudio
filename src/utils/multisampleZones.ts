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
        names: [zone.name ?? `Zone ${index + 1}`],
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
        names: indices.map((index) => zones[index].name ?? `Zone ${index + 1}`),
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
      : `Root-note conflict at ${noteLabel(conflict.rootNote)} (MIDI ${conflict.rootNote}): ${conflict.names.join(', ')}. Change a root, exclude a zone, or remove it before exporting.`,
  );
}
export type RootResolution = 'replace' | 'nearest' | 'cancel';
/** Explicit user choice only. Unresolved collisions retain all zones for visible validation. */
export function assignMultisampleZone<T extends MultisampleZone>(
  zones: readonly T[],
  zone: T,
  index?: number,
  resolution?: RootResolution,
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
      ? others.filter((item) => item.included === false || item.rootNote !== zone.rootNote)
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
/** Every occupant removed by reviewed replacement must still be the reviewed audio. */
export function assertMultisampleOccupants<
  T extends { file: File | null; audioBuffer: AudioBuffer | null },
>(
  occupants: readonly T[],
  expected: readonly { file: File | null; audioBuffer: AudioBuffer | null }[] | undefined,
) {
  if (
    !expected ||
    expected.length !== occupants.length ||
    occupants.some(
      (zone, index) =>
        zone.file !== expected[index].file || zone.audioBuffer !== expected[index].audioBuffer,
    )
  )
    throw new Error(
      'The multisample replacement target changed. Review every occupying recording again.',
    );
}
