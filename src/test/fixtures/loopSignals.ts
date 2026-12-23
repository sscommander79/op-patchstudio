/** Deterministic synthetic sounds for the loop finder. Every generator is a pure function. */
export interface LoopSignal {
  name: string;
  sampleRate: number;
  channels: Float32Array[];
}

const TAU = 2 * Math.PI;

/** Small xorshift generator, uniform in -1..1. */
function noiseSource(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x80000000 - 1;
  };
}

function render(seconds: number, sampleRate: number, value: (time: number) => number) {
  const output = new Float32Array(Math.round(seconds * sampleRate));
  for (let frame = 0; frame < output.length; frame += 1) output[frame] = value(frame / sampleRate);
  return output;
}

const fadeIn = (time: number, seconds: number) => Math.min(1, time / seconds);

/** Sum of harmonics with 1/n amplitudes, the core of a saw-like oscillator. */
function harmonics(phase: number, count: number): number {
  let sum = 0;
  for (let harmonic = 1; harmonic <= count; harmonic += 1)
    sum += Math.sin(phase * harmonic) / harmonic;
  return sum;
}

function signal(name: string, sampleRate: number, ...channels: Float32Array[]): LoopSignal {
  return { name, sampleRate, channels };
}

export function sine(hz: number, seconds: number, sampleRate = 48_000): LoopSignal {
  return signal(
    `sine ${hz} Hz, ${seconds} s at ${sampleRate}`,
    sampleRate,
    render(seconds, sampleRate, (t) => 0.5 * fadeIn(t, 0.01) * Math.sin(TAU * hz * t)),
  );
}

/** A long stereo pad with two detuned voices per side, used for timing and responsiveness. */
export function stereoPad(seconds: number, sampleRate = 48_000): LoopSignal {
  const side = (hz: number, detune: number) =>
    render(
      seconds,
      sampleRate,
      (t) =>
        0.2 *
        fadeIn(t, 0.5) *
        (harmonics(TAU * hz * t, 5) + harmonics(TAU * (hz + detune) * t + 1, 5)),
    );
  return signal(`stereo pad ${seconds} s`, sampleRate, side(110.3, 0.7), side(110.3, 0.9));
}

export function positiveSignals(): LoopSignal[] {
  const rate = 48_000;
  const breath = noiseSource(0x1234567);
  const hissLeft = noiseSource(0x2468ace);
  return [
    sine(440.3, 4),
    signal(
      'harmonic tone 110.7 Hz',
      rate,
      render(4, rate, (t) => 0.3 * fadeIn(t, 0.01) * harmonics(TAU * 110.7 * t, 10)),
    ),
    signal(
      'detuned pair 220/221.3 Hz',
      rate,
      render(
        6,
        rate,
        (t) =>
          0.2 *
          fadeIn(t, 0.02) *
          (harmonics(TAU * 220 * t, 6) + harmonics(TAU * 221.3 * t + 0.7, 6)),
      ),
    ),
    signal(
      'vibrato pad 261.6 Hz, 5.1 Hz vibrato',
      rate,
      render(8, rate, (t) => {
        const depth = (261.6 * (2 ** (15 / 1200) - 1)) / 5.1;
        const phase = TAU * 261.6 * t + depth * Math.sin(TAU * 5.1 * t);
        return 0.3 * fadeIn(t, 0.4) * (1 + 0.1 * Math.sin(TAU * 0.23 * t)) * harmonics(phase, 4);
      }),
    ),
    signal(
      'stereo, different pitch and level per side',
      rate,
      render(6, rate, (t) => 0.4 * fadeIn(t, 0.05) * harmonics(TAU * 220.4 * t, 3)),
      render(6, rate, (t) => 0.15 * fadeIn(t, 0.05) * harmonics(TAU * 277.9 * t + 0.4, 3)),
    ),
    signal(
      'slowly changing filter pad with hiss and release',
      rate,
      render(9, rate, (t) => {
        const release = t < 7 ? 1 : Math.exp(-(t - 7) / 0.3);
        const phase = TAU * 146.9 * t;
        const cutoff = 0.5 + 0.3 * Math.sin(TAU * 0.11 * t);
        let tone = 0;
        for (let n = 1; n <= 8; n += 1) tone += (Math.sin(phase * n) / n) * cutoff ** (n - 1);
        return release * (0.4 * fadeIn(t, 0.3) * tone + 0.003 * hissLeft());
      }),
    ),
    signal(
      'breathy tone, noise 26 dB below',
      rate,
      render(5, rate, (t) => {
        const tone = 0.4 * Math.sin(TAU * 392.4 * t);
        // Uniform noise has an RMS of peak/sqrt(3).
        return fadeIn(t, 0.08) * (tone + 0.4 * Math.SQRT1_2 * 0.05 * Math.sqrt(3) * breath());
      }),
    ),
    signal(
      'low note 32.7 Hz at 44.1 kHz',
      44_100,
      render(6, 44_100, (t) => 0.3 * fadeIn(t, 0.02) * harmonics(TAU * 32.7 * t, 12)),
    ),
    sine(2093, 3),
    sine(4186, 3, 44_100),
    signal(
      'detuned pair at 22.05 kHz',
      22_050,
      render(
        5,
        22_050,
        (t) => 0.3 * fadeIn(t, 0.05) * (Math.sin(TAU * 311.1 * t) + Math.sin(TAU * 312 * t)),
      ),
    ),
    signal(
      'harmonic tone at 96 kHz',
      96_000,
      render(3, 96_000, (t) => 0.3 * fadeIn(t, 0.01) * harmonics(TAU * 523.3 * t, 6)),
    ),
    signal(
      'tone on a DC offset',
      rate,
      render(3, rate, (t) => 0.3 + 0.2 * Math.sin(TAU * 196.2 * t)),
    ),
    sine(440, 0.3),
  ];
}

export function negativeSignals(): LoopSignal[] {
  const rate = 48_000;
  const drum = noiseSource(0x13579b);
  const burst = noiseSource(0x9e3779);
  const steady = noiseSource(0x31415926);
  const right = noiseSource(0x27182818);
  const dither = noiseSource(0x55aa55);
  return [
    signal(
      'drum hit',
      rate,
      render(0.8, rate, (t) => {
        const sweep = TAU * (50 * t + (110 / 18) * (1 - Math.exp(-18 * t)));
        return 0.8 * Math.exp(-t / 0.16) * Math.sin(sweep) + 0.3 * Math.exp(-t / 0.02) * drum();
      }),
    ),
    signal(
      'noise burst',
      rate,
      render(1.5, rate, (t) => (t < 0.9 ? 0.5 * burst() : 0)),
    ),
    signal(
      'steady noise',
      rate,
      render(4, rate, () => 0.3 * steady()),
    ),
    signal(
      'fast decay',
      rate,
      render(2, rate, (t) => 0.8 * Math.exp(-t / 0.15) * harmonics(TAU * 220 * t, 4)),
    ),
    signal(
      'plucked note, 0.6 s decay',
      rate,
      render(4, rate, (t) => 0.6 * Math.exp(-t / 0.6) * harmonics(TAU * 196 * t, 5)),
    ),
    signal(
      'struck note fading into steady hum',
      rate,
      render(
        4,
        rate,
        (t) => 0.8 * Math.exp(-t / 0.12) * Math.sin(TAU * 330 * t) + 0.02 * Math.sin(TAU * 60 * t),
      ),
    ),
    signal(
      'rising pitch',
      rate,
      render(4, rate, (t) => 0.4 * fadeIn(t, 0.02) * Math.sin(TAU * (200 * t + 60 * t * t))),
    ),
    signal(
      'two short notes with a gap',
      rate,
      render(2, rate, (t) => {
        const local = t % 1;
        return local < 0.12
          ? 0.5 * Math.sin((Math.PI * local) / 0.12) * Math.sin(TAU * 440 * t)
          : 0;
      }),
    ),
    signal(
      'left tone, right noise',
      rate,
      render(4, rate, (t) => 0.4 * Math.sin(TAU * 220 * t)),
      render(4, rate, () => 0.3 * right()),
    ),
    signal('silence', rate, new Float32Array(rate * 2)),
    signal(
      'converter noise only',
      rate,
      render(2, rate, () => dither() / 65_536),
    ),
    sine(440, 0.03),
  ];
}
