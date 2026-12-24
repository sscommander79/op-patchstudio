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

/** The pad that a sound is exported to, or undefined for a sound without one. */
export function exportedPad(sample: DrumSample, index: number): number | undefined {
  const { isAssigned, assignedKey } = sample,
    onPad = index < DRUM_PADS && isAssigned !== false;
  if (!isAssigned && !onPad) return undefined;
  if (assignedKey !== undefined && assignedKey >= 0 && assignedKey < DRUM_PADS) return assignedKey;
  return onPad ? index : undefined;
}

/**
 * Sounds that are exported to another pad than the one they are shown on, or to none. Projects have
 * them that were saved after a pad was dragged to the unassigned sounds in an earlier version.
 */
function displacedDrums(samples: readonly (DrumSample | undefined)[]): string[] {
  return samples.flatMap((sample, index) => {
    if (!sample?.isLoaded) return [];
    const shown = index < DRUM_PADS ? index : undefined,
      exported = exportedPad(sample, index);
    if (exported === shown) return [];
    const pad = (place: number | undefined, on: string) =>
      place === undefined ? 'without a pad' : `${on} pad ${place + 1}`;
    return [`“${sample.name}” is ${pad(shown, 'on')} here and exported ${pad(exported, 'to')}`];
  });
}
const DISPLACED_ADVICE =
  'Nothing was changed, because both may be what you want. A sound that you move or swap goes to the pad that is shown.';

/** All of them, for the check before an export. */
export function displacedDrumText(samples: readonly (DrumSample | undefined)[]) {
  const displaced = displacedDrums(samples);
  return displaced.length ? `${displaced.join('; ')}. ${DISPLACED_ADVICE}` : undefined;
}

/** The first of them, for a notice that has little room. */
export function displacedDrumNotice(samples: readonly (DrumSample | undefined)[]) {
  const displaced = displacedDrums(samples),
    more = displaced.length - 3;
  if (more <= 0) return displacedDrumText(samples);
  return `${displaced.slice(0, 3).join('; ')}; and ${more} more. “Download OP-XY preset” shows the whole list before it downloads anything. ${DISPLACED_ADVICE}`;
}

/**
 * One message for every pad that would get more than one sound. The device plays only one, so such a
 * preset is not made. It happens when a displaced sound has the pad to which another one was moved.
 */
export function drumPadClashes(samples: readonly (DrumSample | undefined)[]): string[] {
  const pads = Array.from({ length: DRUM_PADS }, (): string[] => []);
  samples.forEach((sample, index) => {
    const exported = sample?.isLoaded ? exportedPad(sample, index) : undefined;
    if (!sample || exported === undefined) return;
    const shown = index < DRUM_PADS ? `on pad ${index + 1}` : 'with the unassigned sounds';
    pads[exported].push(`“${sample.name}” (shown ${shown})`);
  });
  return pads.flatMap((names, pad) =>
    names.length < 2
      ? []
      : [
          `Pad ${pad + 1} would get ${names.length} sounds: ${names.join(' and ')}. Give one of them another pad, or remove it.`,
        ],
  );
}
