/** The points of a recording, in seconds. */
export const markerLabels = {
  inPoint: 'Playback start',
  outPoint: 'Playback end',
  loopStart: 'Loop start',
  loopEnd: 'Loop end',
} as const;
export type Marker = keyof typeof markerLabels;
export type Markers = Record<Marker, number>;
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** Note name for a MIDI value in the project's octave naming (C3 = 60 or C4 = 60). */
export function recordedNoteName(value: number, mapping: 'C3' | 'C4' = 'C3'): string {
  if (!Number.isInteger(value) || value < 0 || value > 127) return '';
  return `${NOTE_NAMES[value % 12]}${Math.floor(value / 12) - (mapping === 'C3' ? 2 : 1)}`;
}
/** What is wrong with one point, or null. */
export function markerError(key: Marker, draft: Markers, duration: number): string | null {
  if (!Number.isFinite(draft[key]) || draft[key] < 0 || draft[key] > duration)
    return `Keep this point within the selected audio (0–${duration.toFixed(3)} seconds).`;
  if (key === 'inPoint' || key === 'outPoint')
    return draft.inPoint < draft.outPoint ? null : 'Playback end must come after playback start.';
  if (draft.loopStart >= draft.loopEnd) return 'Loop end must come after loop start.';
  if (draft.loopStart < draft.inPoint || draft.loopEnd > draft.outPoint)
    return 'Keep the loop inside the playback section.';
  return null;
}
