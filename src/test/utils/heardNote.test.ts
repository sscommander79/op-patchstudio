import { afterEach, describe, expect, it, vi } from 'vitest';
import { compareWithSentNote, type NoteComparison } from '../../utils/heardNote';

// Every sound is generated with fixed seeds, odd tunings and random phases, so no test depends on
// a waveform lining up with a sample or an analysis window.
type Random = () => number;
function random(seed: number): Random {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hertz = (note: number) => 440 * Math.pow(2, (note - 69) / 12);
const level = (db: number) => Math.pow(10, db / 20);
const TABLE = Float64Array.from({ length: 65536 }, (_, i) => Math.sin((2 * Math.PI * i) / 65536));
/** [ratio to the note, amplitude] */
type Spectrum = [number, number][];
const upTo = (count: number, amplitude: (n: number) => number): Spectrum =>
  Array.from({ length: count }, (_, i): [number, number] => [i + 1, amplitude(i + 1)]);
const WAVES: Record<string, Spectrum> = {
  sine: [[1, 1]],
  saw: upTo(30, (n) => 1 / n),
  square: upTo(30, (n) => (n % 2 ? 1 / n : 0)),
  triangle: upTo(9, (n) => (n % 2 ? 1 / (n * n) : 0)),
};
interface Shape {
  rate?: number;
  seconds?: number;
  seed?: number;
  /** Pitch movement in cents over time. */
  bend?: (t: number) => number;
  partial?: (n: number, t: number) => number;
}
/** Band-limited: partials above the rate's limit are left out. */
function tone(note: number, spectrum: Spectrum, shape: Shape = {}): Float32Array {
  const { rate = 44100, seconds = 0.9, seed = 1, bend, partial } = shape;
  const rnd = random(seed),
    out = new Float32Array(Math.round(rate * seconds)),
    turns = new Float64Array(out.length);
  let turn = 0;
  for (let i = 0; i < out.length; i++) {
    turns[i] = turn;
    turn += (hertz(note) / rate) * (bend ? Math.pow(2, bend(i / rate) / 1200) : 1);
  }
  for (const [n, amplitude] of spectrum) {
    const phase = rnd();
    if (!amplitude || hertz(note) * n > rate * 0.46) continue;
    for (let i = 0; i < out.length; i++) {
      const gain = partial ? amplitude * partial(n, i / rate) : amplitude;
      out[i] += gain * TABLE[((n * turns[i] + phase) * 65536) & 65535];
    }
  }
  return scaled(out);
}
function scaled(data: Float32Array, peak = 0.4): Float32Array {
  const loudest = data.reduce((a, b) => Math.max(a, Math.abs(b)), 0);
  return loudest ? data.map((v) => (v * peak) / loudest) : data;
}
function mix(...parts: [Float32Array, number][]): Float32Array {
  const out = new Float32Array(Math.max(...parts.map(([part]) => part.length)));
  for (const [part, gain] of parts) part.forEach((v, i) => (out[i] += v * gain));
  return scaled(out);
}
const shaped = (data: Float32Array, envelope: (t: number) => number, rate = 44100) =>
  data.map((v, i) => v * envelope(i / rate));
function noise(seconds: number, seed: number, rate = 44100): Float32Array {
  const rnd = random(seed);
  return Float32Array.from({ length: Math.round(rate * seconds) }, () => 0.8 * (rnd() - 0.5));
}
function audio(rate: number, ...channels: Float32Array[]): AudioBuffer {
  return {
    sampleRate: rate,
    length: channels[0].length,
    duration: channels[0].length / rate,
    numberOfChannels: channels.length,
    getChannelData: (channel: number) => channels[channel],
  } as unknown as AudioBuffer;
}
const compare = (data: Float32Array, sent: number, rate = 44100) =>
  compareWithSentNote(audio(rate, data), sent);
/** Notes in turn, `[note, seconds]`, each starting where the last one stopped. */
function sequence(rate: number, seconds: number, turns: [number, number][], wave = 'sine') {
  const out = new Float32Array(Math.round(rate * seconds)),
    voices = new Map(
      turns.map(([note]) => [note, tone(note, WAVES[wave], { rate, seconds, seed: note })]),
    );
  for (let turn = 0, at = 0; at < out.length; turn++) {
    const [note, length] = turns[turn % turns.length],
      end = Math.min(out.length, at + Math.round(length * rate));
    out.set(voices.get(note)!.subarray(at, end), at);
    at = end;
  }
  return out;
}
/** Sounds with silence between them: [sound, gain, silence after it in seconds]. */
function inARow(rate: number, ...parts: [Float32Array, number, number][]): Float32Array {
  const lengths = parts.map(([sound, , rest]) => sound.length + Math.round(rest * rate)),
    out = new Float32Array(lengths.reduce((a, b) => a + b, 0));
  let at = 0;
  parts.forEach(([sound, gain], i) => {
    out.set(
      sound.map((v) => (v * gain) / 0.4),
      at,
    );
    at += lengths[i];
  });
  return out;
}
const summary = (result: NoteComparison) =>
  result.kind === 'unclear' ? 'unclear' : `${result.kind} ${result.heardNote}`;

// Generous, because sounds are generated and analysed on machines that may be busy.
describe('comparing a recording with the note that was sent', { timeout: 60000 }, () => {
  describe('gives a confident answer', () => {
    const cases = Object.keys(WAVES)
      .filter((wave) => wave !== 'triangle')
      .flatMap((wave) => [36, 48, 60, 72].map((note): [string, number] => [wave, note]));
    it.each(cases)('for a %s at MIDI note %i', async (wave, note) => {
      const rate = [44100, 48000, 96000][(note % 7) % 3],
        heard = tone(note + 0.07, WAVES[wave], { rate, seed: note });
      const result = await compare(heard, note, rate);
      expect(result).toMatchObject({ kind: 'same', heardNote: note });
      expect(Math.abs((result.kind === 'same' ? result.cents : NaN) - 7)).toBeLessThanOrEqual(3);
      expect(await compare(heard, note + 12, rate)).toMatchObject({
        kind: 'different',
        heardNote: note,
        semitones: -12,
      });
      expect(await compare(heard, note - 1, rate)).toMatchObject({ semitones: 1 });
    });

    it.each([24, 25, 95, 96])('at the ends of the range: note %i', async (note) => {
      for (const wave of ['sine', 'square', 'triangle'])
        expect(summary(await compare(tone(note - 0.06, WAVES[wave]), note))).toBe(`same ${note}`);
    });

    // Partial levels measured on recordings of real instruments.
    it.each<[string, number, number, Spectrum]>([
      ['a bass two octaves down', 48, -24, [[1, 1], [2, 0.5], [3, 0.09], [4, 0.09], [5, 0.045]]], // prettier-ignore
      [
        'a nearly pure bass two octaves down',
        72,
        -24,
        [
          [1, 1],
          [2, 0.07],
          [3, 0.07],
        ],
      ],
      [
        'a bass one octave down',
        60,
        -12,
        [
          [1, 1],
          [2, 0.03],
          [3, 0.07],
        ],
      ],
      ['one with a louder second harmonic', 48, -12, [[1, 0.47], [2, 1], [3, 0.04], [5, 0.1], [6, 0.08], [8, 0.04]]], // prettier-ignore
      ['one with a louder third harmonic', 36, -12, [[1, 0.92], [2, 0.63], [3, 1], [4, 0.72], [5, 0.05], [6, 0.1], [7, 0.1]]], // prettier-ignore
    ])('for %s', async (_name, sent, semitones, spectrum) => {
      const bass = shaped(tone(sent + semitones + 0.03, spectrum), (t) => Math.exp(-t / 0.5));
      expect(await compare(bass, sent)).toMatchObject({
        kind: 'different',
        semitones,
        heardNote: sent + semitones,
      });
    });

    it('for chorus, vibrato, a filter sweep and a short glide into the note', async () => {
      const voices = [-0.14, -0.05, 0.06, 0.13].map((off, i): [Float32Array, number] => [
        tone(57 + off, WAVES.saw, { seed: i }),
        1,
      ]);
      expect(summary(await compare(mix(...voices), 57))).toBe('same 57');
      const vibrato = tone(64, WAVES.saw, { bend: (t) => 22 * Math.sin(34 * t + 1) });
      expect(summary(await compare(vibrato, 64))).toBe('same 64');
      const sweep = tone(33, WAVES.saw, {
        partial: (n, t) => 1 / Math.hypot(1 - (n / (2 + 14 * t)) ** 2, n / (2 + 14 * t) / 4),
      });
      expect(summary(await compare(sweep, 33))).toBe('same 33');
      const glide = tone(31, WAVES.sine, { bend: (t) => 2400 * Math.exp(-t / 0.012) });
      expect(summary(await compare(glide, 31))).toBe('same 31');
    });

    it('when the second or third harmonic is much louder than the fundamental', async () => {
      const loud = (at: number) => upTo(8, (n) => (n === 1 ? 1 : n === at ? 2.2 : 0.35 / n));
      for (const at of [2, 3])
        for (const note of [41, 58, 70])
          expect(summary(await compare(tone(note, loud(at)), note))).toBe(`same ${note}`);
    });

    it('for a loud attack, a long decay, a tremolo and a note that starts again', async () => {
      const rate = 48000,
        held = (note: number, seconds = 8) => tone(note, WAVES.saw, { rate, seconds, seed: note }),
        shapes: ((t: number) => number)[] = [
          (t) => (1 + 6 * Math.exp(-t / 0.04)) * Math.exp(-t / 2),
          (t) => Math.exp(-t / 0.8),
          (t) => 0.6 + 0.4 * Math.sin(25 * t),
          (t) => (t % 1.1 < 0.9 ? 1 : 0),
        ];
      for (const [i, shape] of shapes.entries())
        for (const note of [38, 53, 74])
          expect(summary(await compare(shaped(held(note), shape, rate), note, rate)), `${i}`).toBe(
            `same ${note}`,
          );
    });

    it('for a low note with a fast tremolo', async () => {
      const rate = 48000;
      for (const note of [28, 29]) {
        const held = tone(note, WAVES.sine, { rate, seconds: 4 }),
          sound = shaped(held, (t) => 0.6 + 0.4 * Math.sin(40 * t), rate);
        expect(summary(await compare(sound, note, rate))).toBe(`same ${note}`);
      }
    });

    it('for a note that loses its odd harmonics, or its pitch, for a moment', async () => {
      // A chorus or phaser can do that. A tenth of a second then sounds much like the octave.
      const dips = (t: number) => t % 1.3 > 1.2;
      for (const note of [45, 57, 76])
        for (const wave of ['saw', 'square']) {
          const partial = (n: number, t: number) => (n % 2 && dips(t) ? 0.095 : 1),
            strong: Spectrum = WAVES[wave].flatMap(([n, a]) => (n % 2 ? [[n, a]] : [[n, a], [n, a]])), // prettier-ignore
            sound = tone(note, [...strong, [2, 0.5]], { rate: 48000, seconds: 6, partial });
          expect(summary(await compare(sound, note, 48000))).toBe(`same ${note}`);
        }
      const hiss = noise(6, 9, 48000),
        covered = tone(57, WAVES.saw, { rate: 48000, seconds: 6 }).map((v, i) =>
          dips(i / 48000) ? hiss[i] : v,
        );
      expect(summary(await compare(covered, 57, 48000))).toBe('same 57');
    });

    it('with silence around the sound and a long decay into noise', async () => {
      const rate = 48000,
        data = new Float32Array(rate * 4),
        hiss = noise(4, 5, rate);
      data.set(
        shaped(tone(50, WAVES.saw, { rate, seconds: 3 }), (t) => Math.exp(-t / 0.35), rate),
        rate * 0.7,
      );
      expect(
        summary(
          await compare(
            data.map((v, i) => v + 0.02 * hiss[i]),
            50,
            rate,
          ),
        ),
      ).toBe('same 50');
    });
  });

  describe('stays silent', () => {
    const none = async (data: Float32Array, rate = 44100) =>
      expect(await compare(data, 60, rate)).toEqual({ kind: 'unclear' });

    it('for silence, an offset, noise and broken samples', async () => {
      await none(new Float32Array(44100));
      await none(new Float32Array(44100).fill(0.4));
      await none(new Float32Array(44100).fill(NaN));
      for (let seed = 1; seed < 6; seed++) await none(noise(0.8, seed));
    });

    it('for very short sounds', async () => {
      await none(tone(69, WAVES.saw, { seconds: 0.2 }));
      const padded = new Float32Array(44100);
      padded.set(tone(69, WAVES.saw, { seconds: 0.2 }), 9000);
      await none(padded);
    });

    it('for chords, including fifths and fourths that repeat like one low note', async () => {
      const chords = [[0, 7], [0, 5], [0, 3], [0, 1], [0, 4, 7], [0, 3, 7], [0, 5, 9], [0, 7, 12], [0, 7, 12, 16]]; // prettier-ignore
      for (const chord of chords)
        for (const [i, wave] of ['sine', 'saw', 'square'].entries())
          await none(
            mix(
              ...chord.map((step, k): [Float32Array, number] => [
                tone(47 + i + step, WAVES[wave], { seed: k + 3, seconds: 0.7 }),
                1,
              ]),
            ),
          );
    });

    it('for a note with a quieter second one close to it', async () => {
      for (const [step, gain] of [[2, 0.3], [2, 0.5], [6, 0.35]]) // prettier-ignore
        await none(
          mix([tone(64, WAVES.sine), 1], [tone(64 + step, WAVES.sine, { seed: 2 }), gain]),
        );
      const low = mix([tone(28, WAVES.sine), 1], [tone(41, WAVES.sine, { seed: 2 }), 1.5]);
      await none(low.map((v) => Math.tanh(10 * v)));
    });

    it('for two sounds that take turns or lie far apart', async () => {
      const late = tone(50, WAVES.saw, { seconds: 1.4 });
      const first = noise(1.4, 6);
      await none(late.map((v, i) => (i < 0.55 * 44100 ? 0.6 * first[i] : v)));
      // The previous note, an octave lower, outlasts the new one.
      const note = shaped(tone(72, WAVES.sine, { seconds: 2 }), (t) => Math.exp(-t / 0.3));
      const tail = shaped(tone(60, WAVES.sine, { seconds: 2, seed: 2 }), (t) => Math.exp(-t / 2));
      for (const gain of [0.4, 0.5]) await none(mix([note, 1], [tail, gain]));
      const bright = upTo(12, (n) => 1 / n);
      for (const high of [74, 76, 79])
        await none(mix([tone(26, bright), 1], [tone(high, bright, { seed: 2 }), 0.65]));
    });

    it('for a distorted fifth, which gains a faint tone an octave below', async () => {
      for (const wave of ['sine', 'saw', 'triangle', 'square'])
        for (const drive of [4, 12]) {
          const fifth = mix([tone(48, WAVES[wave]), 1], [tone(55, WAVES[wave], { seed: 2 }), 0.9]);
          await none(fifth.map((v) => Math.tanh(drive * (2.5 * v + 0.3)) - Math.tanh(drive * 0.3)));
        }
    });

    it('for octaves when the lower note is not certain, and names the lower note when it is', async () => {
      const octave = (gain: number) =>
        mix([tone(45, WAVES.saw), gain], [tone(57, WAVES.saw, { seed: 2 }), 1]);
      await none(octave(0.4));
      await none(octave(0.8));
      expect(summary(await compare(octave(2.5), 45))).toBe('same 45');
    });

    it('for a sine sub-oscillator, unless it is too faint to matter', async () => {
      const patch = (wave: string, db: number) =>
        mix([tone(62, WAVES[wave]), 1], [tone(50, WAVES.sine, { seed: 2 }), level(db)]);
      for (const wave of ['sine', 'saw', 'square']) {
        for (const db of [-18, -12, -6, 0]) expect(await compare(patch(wave, db), 62)).toEqual({ kind: 'unclear' }); // prettier-ignore
        expect(summary(await compare(patch(wave, -36), 62))).toBe('same 62');
      }
    });

    it('for a note with only a faint tone an octave below it', async () => {
      // Measured on Pigments: the sent note is 20 dB below its octave.
      for (const faint of [0.1, 0.2])
        await none(tone(60, [[1, faint], [2, 1], [3, 0.04], [5, 0.02]])); // prettier-ignore
      // A whole row of faint partials belongs to the lower note.
      await none(tone(38, [[1, 0.045], [2, 0.035], [3, 1], [4, 0.03], [5, 0.03], [6, 0.1]])); // prettier-ignore
    });

    it('for a missing or very weak fundamental', async () => {
      for (const first of [0, 0.03, 0.12])
        await none(
          tone(
            40,
            upTo(12, (n) => (n === 1 ? first : 1 / n)),
          ),
        );
    });

    it('for bells, drums and a high tone outside the range', async () => {
      const ringing = (spectrum: Spectrum, base: number, decay: number) =>
        tone(base, spectrum, { partial: (n, t) => Math.exp((-t * Math.sqrt(n)) / decay) });
      await none(ringing([[0.5, 0.6], [1, 1], [1.2, 0.7], [1.5, 0.5], [2, 1], [2.5, 0.4], [3, 0.5]], 65, 0.8)); // prettier-ignore
      await none(ringing([[1, 1], [2.76, 0.7], [5.4, 0.5]], 60, 0.6)); // prettier-ignore
      await none(ringing([[1, 1], [1.59, 0.7], [2.14, 0.5], [2.3, 0.4], [2.65, 0.3]], 45, 0.5)); // prettier-ignore
      await none(shaped(mix([noise(0.8, 4), 1], [tone(54, WAVES.sine, { seconds: 0.8 }), 0.5]), (t) => Math.exp(-t / 0.12))); // prettier-ignore
      await none(tone(108, WAVES.sine));
      await none(mix([tone(45, WAVES.sine), 0.1], [tone(122, WAVES.sine), 1]));
      await none(tone(120, WAVES.sine, { rate: 48000 }), 48000);
      await none(tone(17, WAVES.saw));
    });

    it('for a changing note', async () => {
      for (const steps of [12, -12, 7, 1])
        await none(tone(52, WAVES.saw, { bend: (t) => (t < 0.45 ? 0 : steps * 100) }));
      await none(tone(52, WAVES.saw, { bend: (t) => 700 * t }));
      // Still a third of a semitone away while it is loud, and gone before it arrives.
      for (const wave of ['sine', 'saw', 'square'])
        await none(
          shaped(tone(45, WAVES[wave], { bend: (t) => 200 * Math.exp(-t / 0.29) }), (t) =>
            Math.exp(-t / 0.25),
          ),
        );
      await none(tone(52, WAVES.saw, { seconds: 2.2, bend: (t) => (t < 0.45 ? 500 : 0) }));
    });

    it('for a high note whose overtones above the analysed range contradict its octave', async () => {
      // The 5th to 9th harmonics show that the strong octave belongs to a note an octave lower.
      const cases: [number, Spectrum][] = [
        [84, [[1, 0.04], [2, 1], [4, 0.35], [5, 0.6], [6, 0.55]]],
        [83, [[1, 0.03], [2, 1], [5, 0.45], [7, 0.4], [9, 0.35]]],
        [88, [[1, 0.03], [2, 1], [3, 0.01], [5, 0.3], [7, 0.3]]],
      ]; // prettier-ignore
      for (const [note, spectrum] of cases)
        for (const rate of [44100, 48000, 96000])
          expect(await compare(tone(note, spectrum, { rate }), note, rate)).toEqual({
            kind: 'unclear',
          });
    });

    it('for notes that take turns, also when every window hears the same one', async () => {
      const rate = 48000,
        sounds = [
          // 12 windows about one second apart all hear the first note of these.
          sequence(rate, 11.5, [[57, 0.5], [69, 0.5]]),
          sequence(rate, 11.42, [[69, 0.5], [57, 0.5]]),
          sequence(rate, 11.5, [[57, 0.25], [69, 0.25]], 'saw'),
          sequence(rate, 6, [[57, 0.3], [69, 0.21], [57, 0.4], [69, 0.33]], 'saw'),
          sequence(rate, 17, [[60, 0.25], [60, 0.25], [60, 0.25], [72, 0.25]], 'square'),
          sequence(rate, 9, [[57, 0.37], [64, 0.37]]),
        ]; // prettier-ignore
      for (const sound of sounds) {
        await none(sound, rate);
        // Short steps with silence between them.
        await none(sound.map((v, i) => (i % 12000 < 9000 ? v : 0)), rate); // prettier-ignore
      }
      // The second note is quieter, but there half of the time.
      const accents = sequence(rate, 11.5, [
        [57, 0.5],
        [69, 0.5],
      ]);
      await none(accents.map((v, i) => (Math.floor(i / 24000) % 2 ? 0.3 * v : v)), rate); // prettier-ignore
    });

    it('for a low note that takes turns with its neighbour', async () => {
      for (const [low, high] of [[28, 29], [30.23, 32.23], [24, 25]]) // prettier-ignore
        await none(sequence(48000, 11.42, [[low, 0.5], [high, 0.5]]), 48000); // prettier-ignore
    });

    it('for a second note in between that is short or quiet, down to its limit', async () => {
      const rate = 48000;
      /** `rest` notes of A4, and then a shorter one at another note. */
      const pattern = (note: number, main: number, other: number, gain: number, wave = 'sine') => {
        const turns: [number, number][] = [[69, main], [note, other]]; // prettier-ignore
        const at = (i: number) => (i / rate) % (main + other) >= main;
        return sequence(rate, 11.42, turns, wave).map((v, i) => (at(i) ? gain * v : v));
      };
      await none(pattern(57, 0.75, 0.25, 0.6), rate);
      await none(pattern(81, 0.875, 0.125, 0.8), rate);
      for (const note of [57, 64, 70, 76, 81, 88, 97, 103])
        for (const wave of ['sine', 'saw']) await none(pattern(note, 1.4, 0.1, 0.25, wave), rate);
      // A quarter of the level is 12 dB below, and 60 ms is enough. A shorter or fainter one can stay unnoticed, but is never the answer.
      await none(pattern(57, 1.17, 0.07, 0.25), rate);
      expect(summary(await compare(pattern(57, 1.4, 0.1, 0.1), 69, rate))).toBe('same 69');
      expect(summary(await compare(pattern(81, 1.17, 0.03, 1), 69, rate))).toBe('same 69');
    });

    it('for a loud note at the end that is too short for a window', async () => {
      const rate = 48000,
        sound = (note: number, seconds: number) => tone(note, WAVES.sine, { rate, seconds });
      await none(inARow(rate, [sound(69, 4), 0.1, 0.6], [sound(57, 0.32), 0.8, 0.2]), rate);
      for (const seconds of [0.1, 0.2])
        await none(inARow(rate, [sound(69, 4), 0.1, 0.6], [sound(57, seconds), 0.8, 0.2]), rate);
    });

    it('for a short sound that a later click makes look longer', async () => {
      const rate = 48000,
        click = noise(0.005, 3, rate);
      for (const wave of ['sine', 'saw'])
        for (const rest of [0.245, 0.3, 0.5]) {
          const short = tone(69, WAVES[wave], { rate, seconds: 0.2 });
          await none(inARow(rate, [short, 0.4, rest], [click, 0.4, 0.3]), rate);
        }
    });

    it('for a note about halfway between two keys', async () => {
      for (const cents of [42, 50, 58])
        for (const wave of ['sine', 'saw']) await none(tone(52 + cents / 100, WAVES[wave]));
    });
  });

  it('reports instruments tuned away from 440 Hz with their cents', async () => {
    const at432 = tone(69 + 12 * Math.log2(432 / 440), WAVES.saw);
    expect(await compare(at432, 69)).toMatchObject({ kind: 'same', cents: -32 });
    const at415 = tone(69 + 12 * Math.log2(415 / 440), WAVES.saw);
    expect(await compare(at415, 69)).toMatchObject({ kind: 'different', semitones: -1 });
  });

  it('checks both sides of a stereo recording', async () => {
    const rate = 44100,
      left = tone(57, WAVES.saw),
      stereo = (right: Float32Array) => compareWithSentNote(audio(rate, left, right), 57);
    expect(summary(await stereo(left.map((v) => -v)))).toBe('same 57');
    expect(summary(await stereo(new Float32Array(left.length)))).toBe('same 57');
    expect(summary(await stereo(tone(64, WAVES.saw).map((v) => v * 0.01)))).toBe('same 57');
    expect(summary(await stereo(tone(69, WAVES.saw)))).toBe('unclear');
    expect(summary(await stereo(noise(0.9, 8)))).toBe('unclear');
  });

  it('listens only to the given section and never changes the audio', async () => {
    const data = new Float32Array(44100 * 2);
    data.set(tone(50, WAVES.saw, { seconds: 1 }), 0);
    data.set(tone(62, WAVES.saw, { seconds: 1 }), 44100);
    const before = data.slice(),
      take = audio(44100, data);
    expect(summary(await compareWithSentNote(take, 62))).toBe('unclear');
    expect(
      await compareWithSentNote(take, 62, { section: { inPoint: 0, outPoint: 1 } }),
    ).toMatchObject({ kind: 'different', semitones: -12 });
    expect(
      await compareWithSentNote(take, 62, { section: { inPoint: 1, outPoint: 2 } }),
    ).toMatchObject({ kind: 'same' });
    expect(data).toEqual(before);
  });

  describe('leaves room for the recorder', () => {
    afterEach(() => vi.restoreAllMocks());
    const wait = globalThis.setTimeout;
    /** Calls `atPause` with its number at every pause in the work, and measures the work between. */
    function watchPauses(atPause: (count: number) => void = () => {}) {
      const work: number[] = [];
      let since = process.cpuUsage();
      const stretch = () => {
        const { user, system } = process.cpuUsage(since);
        work.push((user + system) / 1000);
      };
      vi.spyOn(globalThis, 'setTimeout').mockImplementation(((resume: () => void) => {
        stretch();
        atPause(work.length);
        return wait(() => {
          since = process.cpuUsage();
          resume();
        }, 0);
      }) as unknown as typeof setTimeout);
      return { work, stretch };
    }
    const longTake = () => {
      const left = tone(45, WAVES.saw, { rate: 48000, seconds: 20 });
      return audio(48000, left, left.map((v) => -v)); // prettier-ignore
    };

    it('by doing 20 stereo seconds in small stretches', async () => {
      const take = longTake();
      await compareWithSentNote(take, 45); // The first run also compiles the code.
      const { work, stretch } = watchPauses();
      expect(summary(await compareWithSentNote(take, 45))).toBe('same 45');
      stretch();
      // Processor time, so that a busy machine makes no difference.
      const all = work.reduce((a, b) => a + b, 0);
      expect(Math.max(...work)).toBeLessThan(Math.max(20, all / 4));
      // Loudness and the final check look at every second; each pauses at least every two seconds.
      expect(work.length).toBeGreaterThanOrEqual(2 * (9 + 12 + 10));
    });

    it('by stopping at once when it is cancelled, in every part of the work', async () => {
      const take = longTake();
      const stopAt = async (pause: number) => {
        const controller = new AbortController(),
          sides = vi.spyOn(take, 'getChannelData'),
          { work } = watchPauses((count) => count === pause && controller.abort());
        await expect(
          compareWithSentNote(take, 45, { signal: controller.signal }),
        ).rejects.toMatchObject({ name: 'AbortError' });
        const read = sides.mock.calls.map(([side]) => side);
        vi.restoreAllMocks();
        expect(work).toHaveLength(pause);
        return read;
      };
      // Measuring the loudness: the rest of this side and the whole other side are skipped.
      expect(await stopAt(1)).toEqual([0]);
      expect(await stopAt(5)).toEqual([0]);
      // Listening in the windows, and the final check of the first side.
      expect(await stopAt(25)).toEqual([0, 1]);
      expect(await stopAt(36)).toEqual([0, 1]);
    });

    it('by not starting when it is already cancelled', async () => {
      const take = audio(44100, tone(57, WAVES.saw));
      await expect(
        compareWithSentNote(take, 57, { signal: AbortSignal.abort() }),
      ).rejects.toMatchObject({ name: 'AbortError' });
    });
  });

  it('never names a wrong note in a random sweep, and still answers most clear sounds', async () => {
    const counts = { right: 0, unclear: 0 },
      wrong: string[] = [];
    let clear = 0,
      clearAnswered = 0;
    for (let i = 0; i < 104; i++) {
      const rnd = random(4100 + i),
        between = (low: number, high: number) => low + (high - low) * rnd(),
        rate = [44100, 48000, 22050][Math.floor(rnd() * 3)],
        note = Math.floor(between(24, 97)),
        seconds = between(0.5, 1),
        kind = ['sine', 'saw', 'square', 'triangle', 'bright', 'weak', 'second', 'third'][i % 8];
      const spectrum: Spectrum =
        WAVES[kind] ??
        upTo(12, (n) => {
          if (n === 1) return kind === 'weak' ? level(between(-45, -8)) : 1;
          if (n === 2 && kind === 'second') return level(between(-6, 12));
          if (n === 3 && kind === 'third') return level(between(-6, 12));
          return level(between(kind === 'bright' ? -20 : -9, 0)) / n;
        });
      const depth = rnd() < 0.3 ? between(3, 30) : 0,
        speed = between(20, 45),
        tuning = between(-0.28, 0.28);
      const voices = (rnd() < 0.3 ? [-1, 0.2, 1] : [0]).map((side): [Float32Array, number] => [
        tone(note + tuning + side * between(0.02, 0.15), spectrum, {
          rate,
          seconds,
          seed: i * 7 + side,
          bend: depth ? (t) => depth * Math.sin(speed * t) : undefined,
        }),
        1,
      ]);
      const hiss = level(between(-50, -8)),
        decay = between(0.25, 3);
      const sound = shaped(mix(...voices), (t) => Math.exp(-t / decay), rate);
      const result = await compare(mix([sound, 1], [noise(seconds, i, rate), hiss]), note, rate);
      if (result.kind === 'same') counts.right++;
      else if (result.kind === 'unclear') counts.unclear++;
      else wrong.push(`${i}: ${kind} at ${note} heard as ${result.heardNote}`);
      if (i % 8 < 4) {
        clear++;
        if (result.kind === 'same') clearAnswered++;
      }
    }
    expect(wrong).toEqual([]);
    expect(counts.right + counts.unclear).toBe(104);
    expect(clearAnswered / clear).toBeGreaterThan(0.75);
  });
});
