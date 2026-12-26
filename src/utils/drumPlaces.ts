/**
 * The place of a sound in the drum list and the pad that plays it. The first 24 places are the pads,
 * and everything after them waits without a pad. The app shows and plays a sound by its place, and
 * the export goes by its key, so both have to say the same.
 */
import type { DrumSample } from '../context/AppContext';
import { capital, DRUM_PADS, padName, padNameAnd, type KnownPad } from './drumLayout';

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

type Places = readonly (DrumSample | undefined)[];

/** What a sound of a kit or of an instrument is known by. */
type Audio = Pick<DrumSample, 'isLoaded' | 'file' | 'audioBuffer'>;
/** Whether both are the same sound, whatever its settings are now, or no sound at all. */
export const sameSound = (a: Audio | undefined, b: Audio | undefined) =>
  a?.isLoaded && b?.isLoaded
    ? a.file === b.file && a.audioBuffer === b.audioBuffer
    : !a?.isLoaded && !b?.isLoaded;
/**
 * Where a sound is that was on this place, or -1: the very same one, or else the one on that place, or else
 * the only one with this audio. Of two that are equal nobody can say which is meant.
 */
export const placeOf = (
  samples: readonly (Audio | undefined)[],
  sound: Audio | undefined,
  was: number,
) => {
  if (!sound?.isLoaded) return -1;
  const itself = samples.indexOf(sound);
  if (itself >= 0) return itself;
  if (sameSound(samples[was], sound)) return was;
  const same = samples.flatMap((sample, place) => (sameSound(sample, sound) ? [place] : []));
  return same.length === 1 ? same[0] : -1;
};

/** The place of a sound that the export puts on this pad, although no sound is shown on it. */
const hiddenUser = (samples: Places, padIndex: number) =>
  samples[padIndex]?.isLoaded
    ? -1
    : samples.findIndex(
        (sample, index) => sample?.isLoaded && exportedPad(sample, index) === padIndex,
      );
/** Whether no sound is shown on this pad, but one is exported to it. */
export const isUsedUnseen = (samples: Places, padIndex: number) =>
  hiddenUser(samples, padIndex) >= 0;
/** Why nothing can be put on such a pad, naming its sound and what to do. Otherwise nothing. */
export function usedUnseenText(samples: Places, pad: KnownPad): string | undefined {
  const place = hiddenUser(samples, pad.padIndex);
  if (place < 0) return undefined;
  const shown =
    place < DRUM_PADS
      ? `on ${padName({ ...pad, padIndex: place })}`
      : 'with the sounds without a pad';
  return `${capital(padNameAnd(pad))} is used by “${samples[place]!.name}”, which is shown ${shown}. Move or swap it; then it goes to the pad that is shown.`;
}
/**
 * The same for a new sound that takes the place of the one that is shown on the pad, if one is.
 * `together` are the pads whose sounds are replaced in the same change, so they use no pad after it.
 */
export const replaceBlockedText = (
  samples: Places,
  pad: KnownPad,
  together: readonly number[] = [],
) =>
  usedUnseenText(
    samples.map((sample, index) =>
      index === pad.padIndex || together.includes(index) ? undefined : sample,
    ),
    pad,
  );
/**
 * Why a sound cannot be moved to a pad, or swapped with the one on it: another sound, shown elsewhere,
 * is exported to one of the pads that would be filled. Otherwise nothing.
 */
export function moveBlockedText(samples: Places, from: number, to: number): string | undefined {
  const others = samples.map((sample, index) =>
      index === from || index === to ? undefined : sample,
    ),
    swaps = from < DRUM_PADS && samples[to]?.isLoaded;
  return (
    usedUnseenText(others, { padIndex: to }) ??
    (swaps ? usedUnseenText(others, { padIndex: from }) : undefined)
  );
}
/**
 * The pads that new sounds can go to without a question: no sound is shown on them, and none is
 * exported to them. Files, slices and recordings all ask here, and again when they are added.
 */
export const freePads = (samples: Places): number[] =>
  Array.from({ length: DRUM_PADS }, (_, padIndex) => padIndex).filter(
    (padIndex) => !samples[padIndex]?.isLoaded && !isUsedUnseen(samples, padIndex),
  );

/** What the slicer says of a pad: a slice, the sound that is on it, one that is only exported to it, or nothing. */
export function slicePadText(
  keyIndex: number,
  samples: Places,
  ranges: readonly { id: string }[],
  mapping: Readonly<Record<string, number>>,
) {
  const slice = ranges.findIndex(({ id }) => mapping[id] === keyIndex);
  if (slice >= 0) return `Sound ${slice + 1}`;
  if (samples[keyIndex]?.isLoaded) return samples[keyIndex]!.name || 'Loaded';
  const unseen = samples[hiddenUser(samples, keyIndex)];
  return unseen ? `used by ${unseen.name}` : 'Empty';
}

/**
 * Sounds that are exported to another pad than the one they are shown on, or to none. Projects have
 * them that were saved after a pad was dragged to the unassigned sounds in an earlier version.
 */
function displacedDrums(samples: Places): string[] {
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
export function displacedDrumText(samples: Places) {
  const displaced = displacedDrums(samples);
  return displaced.length ? `${displaced.join('; ')}. ${DISPLACED_ADVICE}` : undefined;
}

/** The first of them, for a notice that has little room. */
export function displacedDrumNotice(samples: Places) {
  const displaced = displacedDrums(samples),
    more = displaced.length - 3;
  if (more <= 0) return displacedDrumText(samples);
  return `${displaced.slice(0, 3).join('; ')}; and ${more} more. “Download for OP-XY” shows the whole list before it downloads anything. ${DISPLACED_ADVICE}`;
}

/**
 * One message for every pad that would get more than one sound. The device plays only one, so such a
 * preset is not made. It happens when a displaced sound has the pad to which another one was moved.
 */
export function drumPadClashes(samples: Places): string[] {
  const pads = Array.from({ length: DRUM_PADS }, (): string[] => []);
  samples.forEach((sample, index) => {
    const exported = sample?.isLoaded ? exportedPad(sample, index) : undefined;
    if (!sample || exported === undefined) return;
    const shown = index < DRUM_PADS ? `on pad ${index + 1}` : 'with the sounds without a pad';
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
