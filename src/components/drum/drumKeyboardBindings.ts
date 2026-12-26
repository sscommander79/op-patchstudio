import { DRUM_LAYOUT } from '../../utils/drumLayout';

export const physicalKeyRows = [
  { name: 'upper', keys: ['W', 'E', 'R', 'Y', 'U'] },
  { name: 'lower', keys: ['A', 'S', 'D', 'F', 'G', 'H', 'J'] },
] as const;
// Z and X choose which twelve-pad bank the computer keys play.
export const bankKeys = { lower: 'Z', upper: 'X' } as const;

// Hints are generated from these bindings so help text cannot drift from what the keys do.
export const drumComputerKeyHint = {
  lowerRow: physicalKeyRows[1].keys,
  upperRow: physicalKeyRows[0].keys,
  bankKeys,
  switchBanks: `Use ${bankKeys.lower} or ${bankKeys.upper} to switch pad banks`,
} as const;

/** The computer keys of one octave, in the order of the pads that they play. */
export const padKeys = ['A', 'W', 'S', 'E', 'D', 'R', 'F', 'G', 'Y', 'H', 'U', 'J'] as const;
type PadKey = (typeof padKeys)[number];
/** The pad of each computer key, for the lower and the upper octave. */
export const drumKeyMap = [0, 1].map(
  (octave) =>
    Object.fromEntries(
      padKeys.map((key, place) => {
        const idx = octave * padKeys.length + place;
        return [key, { label: DRUM_LAYOUT[idx].label, idx }];
      }),
    ) as Record<PadKey, { label: string; idx: number }>,
);
