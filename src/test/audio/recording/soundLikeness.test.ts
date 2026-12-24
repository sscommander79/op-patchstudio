import { describe, expect, it } from 'vitest';
import { isSameSound, soundLikenessText, soundPrint } from '../../../audio/recording/soundLikeness';

const RATE = 44_100;
interface Voice {
  /** Levels of the harmonics, the first one first. */
  harmonics: number[];
  hz?: number;
  level?: number;
  /** Seconds in which it loses 60 dB. */
  decay?: number;
  noise?: number;
  /** How strong a second copy is. It starts with the first one and drifts away from it. */
  chorus?: number;
}
let seed = 1;
const random = () => {
  seed = (seed * 48271) % 2147483647;
  return (seed / 2147483647) * 2 - 1;
};
/** Recorded with another delay, phase and background noise each time, as a real one would be. */
function recorded(
  { harmonics, hz = 220, level = 0.3, decay = Infinity, noise = 0, chorus = 0 }: Voice,
  { delay = 0.02, phase = 0, seconds = 1.2, drift = 0.2 } = {},
) {
  const audioBuffer = new AudioBuffer({
      numberOfChannels: 2,
      length: Math.round(seconds * RATE),
      sampleRate: RATE,
    }),
    data = audioBuffer.getChannelData(0);
  for (let frame = 0; frame < data.length; frame += 1) {
    const time = frame / RATE - delay;
    let value = random() * 0.0002;
    if (time >= 0) {
      const envelope = level * 10 ** ((-3 * time) / decay) * Math.min(1, time / 0.005);
      harmonics.forEach((amount, index) => {
        value +=
          envelope * amount * Math.sin(2 * Math.PI * hz * (index + 1) * time + phase * (index + 1));
        value +=
          chorus *
          envelope *
          amount *
          Math.sin(2 * Math.PI * (hz + drift) * (index + 1) * time + phase * (index + 1));
      });
      value += envelope * noise * random();
    }
    data[frame] = value;
  }
  // The other way round: a sum of the channels would be silent.
  audioBuffer.getChannelData(1).set(data.map((value) => -value));
  return { audioBuffer, sampleRate: RATE, frames: data.length };
}
const saw = Array.from({ length: 20 }, (_, index) => 1 / (index + 1)),
  square = saw.map((amount, index) => (index % 2 ? 0 : amount)),
  triangle = saw.map((amount, index) => (index % 2 ? 0 : amount ** 2 * (index % 4 ? -1 : 1)));
const alike = (a: Voice, b: Voice) =>
  isSameSound(
    soundPrint(recorded(a)),
    soundPrint(recorded(b, { delay: 0.031, phase: 1.3, seconds: 1.4, drift: 0.5 })),
  );

describe('whether two takes are the same sound', () => {
  it.each<[string, Voice]>([
    ['a sine', { harmonics: [1] }],
    ['a saw', { harmonics: saw }],
    ['a plucked square', { harmonics: square, decay: 2 }],
    ['a breathy tone', { harmonics: [1, 0.4], noise: 0.2 }],
    ['noise', { harmonics: [], noise: 1 }],
    ['a low note', { harmonics: saw, hz: 41 }],
    ['a sound with chorus', { harmonics: saw, chorus: 0.1 }],
    ['a pluck with chorus', { harmonics: triangle, chorus: 0.12, decay: 3 }],
  ])('recognises %s when it was recorded again', (_, voice) => {
    expect(alike(voice, voice)).toBe(true);
  });

  it.each<[string, Voice, Voice]>([
    ['a saw and a square', { harmonics: saw }, { harmonics: square }],
    ['a sine and a triangle', { harmonics: [1] }, { harmonics: triangle }],
    ['two filter settings', { harmonics: saw }, { harmonics: saw.map((a, i) => a * 0.8 ** i) }],
    ['a pad and a pluck', { harmonics: saw }, { harmonics: saw, decay: 2 }],
    ['two levels', { harmonics: saw }, { harmonics: saw, level: 0.2 }],
    ['two octaves', { harmonics: saw }, { harmonics: saw, hz: 440 }],
    ['two sounds with chorus', { harmonics: saw, chorus: 0.2 }, { harmonics: square, chorus: 0.2 }],
    ['a tone and noise', { harmonics: [1] }, { harmonics: [], noise: 1 }],
  ])('tells %s apart', (_, one, other) => {
    expect(alike(one, other)).toBe(false);
  });

  it('says nothing about takes that are too short, silent or at another rate', () => {
    const print = soundPrint(recorded({ harmonics: saw }));
    expect(soundPrint(recorded({ harmonics: saw }, { seconds: 0.2 }))).toBeUndefined();
    expect(soundPrint(recorded({ harmonics: saw, level: 0 }))).toBeUndefined();
    expect(isSameSound(print, undefined)).toBe(false);
    expect(isSameSound(print, print && { ...print, sampleRate: 48_000 })).toBe(false);
  });
});

describe('what is said about it', () => {
  const text = (notes: number[], changeBy: 'program' | 'hand' = 'program', last = false) =>
    soundLikenessText({
      name: 'Lead',
      other: 'Bass',
      notes,
      of: [48, 54, 60],
      changeBy,
      channel: 3,
      last,
    });
  it('gives the likely reason', () => {
    expect(text([])).toBeUndefined();
    expect(text([48, 54, 60])).toMatch(
      /“Lead” sounds the same as “Bass”.*program changes.*channel 3/,
    );
    expect(text([48, 54, 60], 'hand')).toMatch(/“Lead” sounds the same as “Bass”.*was changed/);
    expect(text([48])).toMatch(/first note of “Lead” sounds like “Bass”.*Loading time/);
    expect(text([48, 54])).toMatch(/first 2 notes of “Lead” sound like “Bass”.*Loading time/);
    // The same note of the sound after it is compared with a wrong one, and tells nothing.
    expect(text([48])).toMatch(/record it again\. Listen to the sounds after it as well\.$/);
    expect(text([48], 'program', true)).toMatch(/record it again\.$/);
    // A slow instrument that plays one note for each sound is noticed only like this.
    expect(text([48, 54, 60])).toMatch(/Loading time\. Listen to the sounds after it as well\.$/);
    expect(text([48, 54, 60], 'program', true)).toMatch(/raise Loading time\.$/);
    expect(text([48, 54, 60], 'hand')).not.toMatch(/after it/);
    // By hand nothing loads on its own, and a later note says nothing about loading.
    expect(text([48], 'hand')).toBeUndefined();
    expect(text([60])).toBeUndefined();
  });
});
