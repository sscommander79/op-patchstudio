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
  return validateMultisampleZones(zones).conflicts.map(
    (conflict) =>
      `${conflict.reason === 'duplicate-root' ? 'Root-note conflict' : 'Invalid root note'} at ${noteLabel(conflict.rootNote)} (MIDI ${conflict.rootNote}): ${conflict.names.join(', ')}. Change a root, exclude a zone, or remove it before exporting.`,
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
  if (conflict && resolution === 'nearest') {
    const rootNote = nearestFreeRoot(others, zone.rootNote);
    if (rootNote === null)
      throw new Error('No free MIDI key is available. Replace a zone or cancel.');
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
