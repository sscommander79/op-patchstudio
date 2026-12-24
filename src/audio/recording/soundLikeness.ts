/**
 * Did the instrument really change its sound? When it did not get a program change, or needed
 * longer than the loading time, notes of the new sound are played with the old one. They are
 * noticed by comparing a note with the same note of the sound before, from a few numbers per take,
 * so that no audio has to be kept.
 *
 * Only a remark comes from this, and only when two takes are as alike as two recordings of one
 * sound. Sounds that never play the same way twice, such as slow detuned pads, go unnoticed.
 */
import type { SessionTake } from './captureSession';

export interface SoundPrint {
  sampleRate: number;
  /** Moments after the attack: the level in dB, and how much the sound repeats at some lags. */
  moments: Array<{ level: number; repeats: number[] }>;
}

/** Seconds after the attack. The last ones are left out for a short sound. */
const MOMENTS = [0.05, 0.3, 0.7];
const LEAST_MOMENTS = 2;
/** Long enough that breath and noise in a sound do not make two recordings of it differ. */
const FRAMES = 8192;
/** Up to one period of 40 Hz at 44.1 kHz. Together they tell nearly as much as a spectrum. */
const LAGS = Array.from({ length: 32 }, (_, index) => Math.round(1.24 ** index + index));
/** The attack is where the sound first comes this near to its peak. */
const ATTACK = 0.1;
const QUIETEST_DB = -60;
/**
 * How much two recordings of one sound can differ. Just after the attack they are nearly equal.
 * Later chorus, reverb and other slow movement have drifted apart. Measured on the 128 sounds of a
 * General MIDI instrument at three notes each: 99.4% of the repeats are within this, and four pairs
 * of different sounds are at all three notes, which are as good as the same.
 */
const FIRST = { db: 1, repeat: 0.03 },
  LATER = { db: 3, repeat: 0.15 };

export function soundPrint({
  audioBuffer,
  sampleRate,
  frames,
  framesBeforeNote = 0,
}: Pick<SessionTake, 'audioBuffer' | 'sampleRate' | 'frames' | 'framesBeforeNote'>):
  | SoundPrint
  | undefined {
  const channels = Array.from({ length: audioBuffer.numberOfChannels }, (_, channel) =>
    audioBuffer.getChannelData(channel),
  );
  let peak = 0;
  for (const data of channels)
    for (let frame = framesBeforeNote; frame < frames; frame += 1)
      peak = Math.max(peak, Math.abs(data[frame]));
  let attack = framesBeforeNote;
  while (attack < frames && channels.every((data) => Math.abs(data[attack]) < peak * ATTACK))
    attack += 1;
  const moments: SoundPrint['moments'] = [];
  for (const seconds of MOMENTS) {
    const start = attack + Math.round(seconds * sampleRate),
      sums = LAGS.map(() => 0);
    if (start + FRAMES + LAGS[LAGS.length - 1] + 1 > frames) break;
    let power = 0,
      steepness = 0;
    for (const data of channels) {
      // The steps between samples, so that the highs count as much as the ear gives them.
      const step = (frame: number) => data[frame + 1] - data[frame];
      for (let frame = start; frame < start + FRAMES; frame += 1) {
        const here = step(frame);
        power += data[frame] ** 2;
        steepness += here ** 2;
        for (let lag = 0; lag < LAGS.length; lag += 1) sums[lag] += here * step(frame + LAGS[lag]);
      }
    }
    const level = 10 * Math.log10(power / (FRAMES * channels.length) || Number.MIN_VALUE);
    if (level < QUIETEST_DB) break;
    moments.push({ level, repeats: sums.map((sum) => sum / steepness) });
  }
  return moments.length < LEAST_MOMENTS ? undefined : { sampleRate, moments };
}

export function isSameSound(a: SoundPrint | undefined, b: SoundPrint | undefined): boolean {
  if (!a || !b || a.sampleRate !== b.sampleRate) return false;
  return a.moments.slice(0, b.moments.length).every(({ level, repeats }, index) => {
    const other = b.moments[index],
      most = index ? LATER : FIRST,
      squares = repeats.reduce((sum, value, lag) => sum + (value - other.repeats[lag]) ** 2, 0);
    return (
      Math.abs(level - other.level) <= most.db && Math.sqrt(squares / repeats.length) <= most.repeat
    );
  });
}

/**
 * What to tell when these notes of a sound were like the sound before. `of` is in playing order.
 * Of the sounds after it only `last` tells whether there are any: when an instrument is slow, their
 * first notes are compared with notes that are wrong themselves, so nothing is noticed there.
 */
export function soundLikenessText({
  name,
  other,
  notes,
  of,
  changeBy,
  channel,
  last,
}: {
  name: string;
  other: string;
  notes: readonly number[];
  of: readonly number[];
  changeBy: 'program' | 'hand';
  channel: number;
  /** No sound comes after this one. */
  last: boolean;
}): string | undefined {
  const others = last ? '' : ' Listen to the sounds after it as well.';
  if (notes.length && notes.length === of.length)
    return `“${name}” sounds the same as “${other}”. ${
      changeBy === 'program'
        ? `The instrument may not follow program changes on channel ${channel}. Check its MIDI settings, or raise Loading time.${others}`
        : 'Check that the sound was changed on the instrument.'
    }`;
  const first = notes.length > 0 && notes.every((note, index) => note === of[index]);
  if (!first || changeBy !== 'program') return undefined;
  return `The first ${notes.length === 1 ? 'note' : `${notes.length} notes`} of “${name}” ${notes.length === 1 ? 'sounds' : 'sound'} like “${other}”. The instrument may need longer to load a sound. Raise Loading time and record it again.${others}`;
}
