/**
 * The place of a sound in the drum list and the pad that plays it. The first 24 places are the pads,
 * and everything after them waits without a pad. The app shows and plays a sound by its place, and
 * the export goes by its key, so both have to say the same.
 */
import type { DrumSample } from '../context/AppContext';
import { DRUM_PADS } from './drumPads';

/** The sound with the key that belongs to its place. */
export const atPlace = (sample: DrumSample, index: number): DrumSample => ({
  ...sample,
  isAssigned: index < DRUM_PADS,
  assignedKey: index < DRUM_PADS ? index : undefined,
});

/**
 * Sounds that are exported to another pad than the one they are shown on, or to none. Projects have
 * them that were saved after a pad was dragged to the unassigned sounds in an earlier version.
 */
export function displacedDrumText(samples: readonly (DrumSample | undefined)[]) {
  const displaced = samples.flatMap((sample, index) => {
    if (!sample?.isLoaded) return [];
    const shown = index < DRUM_PADS ? index : undefined,
      key = sample.isAssigned === false ? undefined : (sample.assignedKey ?? shown);
    if (key === shown) return [];
    const pad = (place: number | undefined, on: string) =>
      place === undefined ? 'without a pad' : `${on} pad ${place + 1}`;
    return [`“${sample.name}” is ${pad(shown, 'on')} here and exported ${pad(key, 'to')}`];
  });
  if (!displaced.length) return undefined;
  const named = displaced.slice(0, 3).join('; '),
    more = displaced.length - 3;
  return `${named}${more > 0 ? `; and ${more} more` : ''}. Nothing was changed, because both may be what you want. A sound that you move or swap goes to the pad that is shown.`;
}
