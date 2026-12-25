/**
 * The 24 drum pads of the OP-XY: the sound that each is named after, and the note that plays that
 * sound on a General MIDI drum kit. The note only matters for recording from an instrument. The key
 * that plays a pad on the OP-XY depends on the pad alone.
 */
export const DRUM_LAYOUT = [
  { name: 'kick', note: 36 },
  { name: 'kick alt', note: 35 },
  { name: 'snare', note: 38 },
  { name: 'snare alt', note: 40 },
  { name: 'rim', note: 37 },
  { name: 'hand clap', note: 39 },
  { name: 'tambourine', note: 54 },
  { name: 'shaker', note: 70 },
  { name: 'closed hi-hat', note: 42 },
  { name: 'clave', note: 75 },
  { name: 'open hi-hat', note: 46 },
  { name: 'cabasa', note: 69 },
  { name: 'low tom', note: 45 },
  { name: 'ride cymbal', note: 51 },
  { name: 'mid-tom', note: 47 },
  { name: 'crash cymbal', note: 49 },
  { name: 'hi-tom', note: 50 },
  { name: 'cowbell', note: 56 },
  { name: 'triangle', note: 81 },
  { name: 'low tom alt', note: 41 },
  { name: 'low conga', note: 64 },
  { name: 'wood stick', note: 76 },
  { name: 'hi-conga', note: 63 },
  { name: 'guiro', note: 73 },
] as const satisfies ReadonlyArray<{ name: string; note: number }>;
export const DRUM_PADS = DRUM_LAYOUT.length;

/** "pad 9, closed hi-hat", counted as the user sees it. */
export const namedPad = (padIndex: number) => `pad ${padIndex + 1}, ${DRUM_LAYOUT[padIndex].name}`;
/** A pad as the user knows it. */
export interface KnownPad {
  /** Counted from 0, as everywhere in the project. */
  padIndex: number;
  /**
   * The notes of a kit went to the pads in order. Nobody knows which sound that gives a pad, so it
   * is not called by the one that it has in the layout of the OP-XY.
   */
  numbered?: boolean;
}
export const padName = ({ padIndex, numbered }: KnownPad) =>
  numbered ? `pad ${padIndex + 1}` : namedPad(padIndex);
/** The same where the sentence goes on: "pad 3, snare, is", "pad 3 is". */
export const padNameAnd = (pad: KnownPad) => `${padName(pad)}${pad.numbered ? '' : ','}`;
export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
/** The field for the note of a pad. Its name also says which number is wrong. */
export const padNoteField = (padIndex: number) => `Note for ${namedPad(padIndex)}`;

/** How the notes of a kit are given to the pads, as the user chose it. */
export interface PadLayout {
  /** The first note is for the first pad, the next note for the next one. The rest does not count. */
  inOrder: boolean;
  /** Notes that were chosen in place of the standard ones, by the index of their pad. */
  notes: Readonly<Record<number, number>>;
  /** Pads that nothing is recorded for. */
  leftOut: readonly number[];
}
/** Most kits do not have their sounds on the notes of General MIDI, so nothing is assumed about them. */
export const STANDARD_LAYOUT: PadLayout = { inOrder: true, notes: {}, leftOut: [] };

export const padNote = ({ notes }: PadLayout, padIndex: number) =>
  notes[padIndex] ?? DRUM_LAYOUT[padIndex].note;
export function changePadNote(layout: PadLayout, padIndex: number, note: number): PadLayout {
  const { [padIndex]: _, ...others } = layout.notes;
  return {
    ...layout,
    notes: note === DRUM_LAYOUT[padIndex].note ? others : { ...others, [padIndex]: note },
  };
}
export const leavePadOut = (layout: PadLayout, padIndex: number, out: boolean): PadLayout => ({
  ...layout,
  leftOut: [...layout.leftOut.filter((other) => other !== padIndex), ...(out ? [padIndex] : [])],
});
export const standardNotes = (layout: PadLayout): PadLayout => ({ ...layout, notes: {} });

const within = (value: unknown, below: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) < below;
/** A stored layout. Whatever cannot be used in it is the standard, and changes nothing else. */
export function readPadLayout(stored: unknown): PadLayout {
  const { inOrder, notes, leftOut } = (stored ?? {}) as Record<string, unknown>,
    byPad = (notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {}) as Record<
      string,
      unknown
    >;
  return {
    inOrder: typeof inOrder === 'boolean' ? inOrder : STANDARD_LAYOUT.inOrder,
    notes: Object.fromEntries(
      DRUM_LAYOUT.flatMap((_, padIndex) => {
        const note = byPad[padIndex];
        return within(note, 128) ? [[padIndex, note]] : [];
      }),
    ),
    leftOut: Array.isArray(leftOut)
      ? DRUM_LAYOUT.map((_, padIndex) => padIndex).filter((padIndex) => leftOut.includes(padIndex))
      : [],
  };
}
