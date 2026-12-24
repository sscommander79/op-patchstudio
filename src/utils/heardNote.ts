/**
 * Does a recording sound at the note that was sent?
 *
 * "The heard note" is the note of the whole repeating waveform, provided that its lowest partial is
 * really there and its overtones belong to it. The sent note is never used to decide what is heard,
 * so it cannot turn a doubtful sound into "all is well" or into a warning.
 *
 * How: `repeatLength` (shared with the import suggestion) finds how often the sound repeats. That
 * length may be off by a whole factor, so the notes at simple ratios to it are tested against the
 * partials in the spectrum. A note passes only when every clear partial is one of its harmonics AND
 * the harmonics that only this note explains are strong enough. The first rule excludes notes that
 * are too high, the second notes that are too low, so two octaves can never both pass.
 */
import { analysisReader, checkNoteAnalysis, repeatLength } from './noteSuggestion';
import { sectionForAnalysis, type SampleSection } from './sampleSection';

export type NoteComparison =
  /** The sound is at the sent note. */
  | { kind: 'same'; heardNote: number; cents: number }
  /** `semitones` = heard minus sent: -12 sounds one octave below the sent note. */
  | { kind: 'different'; heardNote: number; semitones: number; cents: number }
  /** Not certain. Says nothing about the take, neither good nor bad. */
  | { kind: 'unclear' };

type AnalysisAudio = Pick<
  AudioBuffer,
  'length' | 'sampleRate' | 'numberOfChannels' | 'getChannelData'
>;
interface Peak {
  hz: number;
  level: number;
}

/** C1 and C7 with room for a sound up to 35 cents out of tune. */
const LOWEST_HZ = 32;
const HIGHEST_HZ = 2140;
/** Slower movement is rumble, not a tone. */
const LOWEST_PARTIAL_HZ = 20;
const FRAME = 4096;
const WINDOWS = 12;
const MOST_CENTS_OFF = 35;
/** Semitones within a frame (about a third of a second), in the typical frame of a take. */
const MOST_MOVEMENT = 0.15;
/** Partials this far from a harmonic still belong to it (chorus, vibrato, stiff strings). */
const HARMONIC_CENTS = 60;
const HARMONICS = 12;
/** Levels relative to the strongest partial. */
const FAINTEST_PARTIAL = 0.01;
const FAINTEST_FOREIGN = 0.125;
const FAINTEST_LOWER_NOTE = 0.06;
const FAINTEST_LOWER_ROW = 0.09;
const WEAKEST_FUNDAMENTAL = 0.3;
/** Only a starting point, so a rough repeat will do. */
const ROUGH_REPEAT = 0.35;
/** The shortest repeat can be a half or a multiple of the real one. */
const RATIOS = [1 / 3, 1 / 2, 1, 2, 3];

const noteOf = (hz: number) => 69 + 12 * Math.log2(hz / 440);

/** Magnitudes of a Hann-windowed frame, up to half the rate. */
function spectrum(samples: Float64Array): Float64Array {
  const size = samples.length,
    re = new Float64Array(size),
    im = new Float64Array(size);
  for (let i = 0, j = 0; i < size; i++) {
    re[j] = samples[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    let bit = size >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
  }
  for (let span = 1; span < size; span *= 2) {
    for (let k = 0; k < span; k++) {
      const angle = (-Math.PI * k) / span,
        c = Math.cos(angle),
        s = Math.sin(angle);
      for (let a = k; a < size; a += span * 2) {
        const b = a + span,
          x = re[b] * c - im[b] * s,
          y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
  return Float64Array.from({ length: size / 2 }, (_, i) => Math.hypot(re[i], im[i]));
}

/** Clear peaks with levels relative to the strongest. Noise peaks are left out. */
function partialsOf(samples: Float64Array, rate: number): Peak[] {
  const bins = spectrum(samples),
    width = rate / samples.length;
  // The filter lets some sound above 0.42 of the rate through and folds it back.
  const last = Math.floor((0.42 * rate) / width),
    first = Math.ceil(LOWEST_PARTIAL_HZ / width);
  const noise = bins.slice(first, last).sort()[Math.floor((last - first) / 2)] ?? 0;
  const found: Peak[] = [];
  let strongest = 0;
  for (let i = Math.max(1, first); i < last; i++) {
    if (bins[i] <= bins[i - 1] || bins[i] < bins[i + 1] || bins[i] < 4 * noise) continue;
    const left = Math.log(bins[i - 1] + 1e-12),
      center = Math.log(bins[i] + 1e-12),
      right = Math.log(bins[i + 1] + 1e-12),
      curve = left - 2 * center + right,
      shift = curve ? (0.5 * (left - right)) / curve : 0;
    found.push({ hz: (i + shift) * width, level: bins[i] });
    strongest = Math.max(strongest, bins[i]);
  }
  return found
    .map(({ hz, level }) => ({ hz, level: level / strongest }))
    .filter(({ level }) => level >= FAINTEST_PARTIAL);
}

/** The exact frequency if the peaks prove a note near `hz`, or null. */
function provenFundamental(partials: Peak[], hz: number, resolution: number): number | null {
  const reach = (at: number) =>
    Math.max(1.25 * resolution, at * (Math.pow(2, HARMONIC_CENTS / 1200) - 1));
  // Move to the measured harmonics first: the repeat length is coarse for high notes.
  for (let n = 1; n <= 6; n++) {
    let weight = 0,
      sum = 0;
    for (let k = 1; k <= n; k++)
      for (const p of partials)
        if (Math.abs(p.hz - k * hz) <= reach(k * hz)) {
          weight += p.level * k;
          sum += p.level * p.hz;
        }
    if (weight) hz = sum / weight;
  }
  if (hz < LOWEST_HZ || hz > HIGHEST_HZ) return null;

  const levels = new Float64Array(HARMONICS + 1);
  let fundamental = 0,
    fundamentalSum = 0;
  for (const { hz: at, level } of partials) {
    const n = Math.round(at / hz);
    if (n > HARMONICS) {
      // Too close together to be told apart up here; only a quiet continuation is acceptable.
      if (level > 0.5) return null;
      continue;
    }
    if (n >= 1 && Math.abs(at - n * hz) <= reach(n * hz)) {
      levels[n] = Math.max(levels[n], level);
      if (n === 1) {
        fundamental += level;
        fundamentalSum += level * at;
      }
      continue;
    }
    // Between harmonics: what could belong to a lower note counts at a much lower level.
    const lower =
      at < 0.85 * hz ||
      [2, 3, 4].some((d) => {
        const step = hz / d;
        return Math.abs(at - Math.round(at / step) * step) <= Math.min(reach(at), step / 4);
      });
    if (level >= (lower ? FAINTEST_LOWER_NOTE : FAINTEST_FOREIGN)) return null;
  }
  // A row of partials of a note two or three times lower, each too faint to count by itself.
  for (const d of [2, 3]) {
    const row = partials.filter(({ hz: at }) => {
      const n = Math.round((at * d) / hz);
      return n % d && Math.abs(at - (n * hz) / d) <= Math.max(0.5 * resolution, 0.015 * at);
    });
    if (
      row.some((p) => p.hz < hz) &&
      row.reduce((sum, p) => sum + p.level, 0) >= FAINTEST_LOWER_ROW
    )
      return null;
  }
  // Without a real fundamental a low note looks like a chord of its harmonics, and distortion adds
  // a faint one to a real chord. One stronger harmonic is common; two are the notes of a chord.
  if (levels[1] < WEAKEST_FUNDAMENTAL) return null;
  if (levels.subarray(2).filter((level) => 0.9 * level > levels[1]).length > 1) return null;
  // Its overtones must point at the same note, or it is another sound under them.
  if (Math.abs(fundamentalSum / fundamental - hz) > Math.max(0.35 * resolution, 0.0175 * hz))
    return null;

  // Could these be the harmonics of a note `m` times higher, plus something low under it?
  for (let m = 2; m <= HARMONICS / 2; m++) {
    let higher = 0,
      higherOvertones = 0,
      own = 0;
    for (let n = 2; n <= HARMONICS; n++) {
      if (n % m) own += levels[n];
      else {
        higher += levels[n];
        if (n > m) higherOvertones += levels[n];
      }
    }
    if (levels[1] >= 2 * higher) continue;
    if (own < 0.03 || own < 0.5 * higherOvertones) return null;
  }
  return hz;
}

function windowNote(samples: Float64Array, rate: number): number | null {
  const middle = samples.slice(FRAME / 4, (3 * FRAME) / 4);
  const period = repeatLength(middle, rate, ROUGH_REPEAT, LOWEST_HZ, HIGHEST_HZ);
  if (period === null) return null;
  const partials = partialsOf(samples, rate);
  let heard: number | null = null;
  for (const ratio of RATIOS) {
    const hz = provenFundamental(partials, (rate / period) * ratio, rate / FRAME);
    if (hz === null) continue;
    if (heard !== null && Math.abs(noteOf(hz) - noteOf(heard)) > 0.1) return null;
    heard = hz;
  }
  return heard === null ? null : noteOf(heard);
}

/** How far the pitch moves, in semitones, from the first to the second half of a frame. */
function movement(samples: Float64Array, rate: number): number {
  const [before, after] = [0, FRAME / 2].map((from) =>
    repeatLength(samples.slice(from, from + FRAME / 2), rate, ROUGH_REPEAT, LOWEST_HZ, HIGHEST_HZ),
  );
  const moved = before && after ? 12 * Math.log2(before / after) : 0;
  // A larger jump is one repeat found twice as long as the other, not a movement.
  return Math.abs(moved) < 3 ? moved : 0;
}

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Mean power of consecutive 20 ms blocks. */
async function blockPowers(
  data: Float32Array,
  block: number,
  signal?: AbortSignal,
): Promise<Float64Array> {
  const powers = new Float64Array(Math.floor(data.length / block));
  for (let b = 0; b < powers.length; b++) {
    if (b % 100 === 99) {
      await pause();
      checkNoteAnalysis(signal);
    }
    let power = 0;
    for (let i = b * block, end = i + block; i < end; i++) power += data[i] * data[i];
    powers[b] = power / block;
  }
  return powers;
}

async function channelNote(
  data: Float32Array,
  powers: Float64Array,
  block: number,
  sampleRate: number,
  signal?: AbortSignal,
): Promise<number | null> {
  const reader = analysisReader(sampleRate),
    { stride, rate } = reader,
    frameLength = FRAME * stride;
  // Only the clearly sounding part: not the silence around it or a tail that sinks into noise.
  const loudest = powers.reduce((a, b) => Math.max(a, b), 0),
    sounding: number[] = [];
  powers.forEach((power, b) => {
    if (power > Math.max(1e-6, loudest * 1e-2)) sounding.push(b);
  });
  // Skip the first 40 ms: attacks are often noisy or still gliding.
  const starts = sounding
    .filter((b) => b >= sounding[0] + 2 && b * block + frameLength <= sounding.at(-1)! * block)
    .map((b) => b * block);
  // Too short to see whether the note holds (under about 0.45 s of clear sound).
  if (starts.length < 3) return null;

  const heard: { note: number; energy: number }[] = [],
    moves: number[] = [];
  let allEnergy = 0;
  for (let w = 0; w < WINDOWS; w++) {
    // Yield between bounded windows so cancel and the recording controls stay responsive.
    await pause();
    checkNoteAnalysis(signal);
    const start = starts[Math.round(((starts.length - 1) * w) / (WINDOWS - 1))];
    const samples = reader.read(data, start, FRAME);
    let full = 0,
      kept = 0;
    for (let i = start; i < start + frameLength; i++) full += data[i] * data[i];
    for (const sample of samples) kept += sample * sample;
    allEnergy += full;
    // Mostly above the analysed range: what is left of it says nothing about the note.
    if (!(kept * stride >= full * 0.5)) continue;
    const note = windowNote(samples, rate);
    if (note === null) continue;
    heard.push({ note, energy: full });
    moves.push(movement(samples, rate));
  }
  // Most of the sound, by time and by energy, must give an answer, and always the same one.
  if (heard.length < WINDOWS * 0.75) return null;
  if (heard.reduce((sum, { energy }) => sum + energy, 0) < allEnergy * 0.6) return null;
  // Vibrato moves both ways and a glide into the note soon stops; a glide through it goes on.
  moves.sort((a, b) => a - b);
  if (Math.abs(moves[Math.floor(moves.length / 2)]) > MOST_MOVEMENT) return null;
  const average = heard.reduce((sum, { note }) => sum + note, 0) / heard.length;
  return heard.every(({ note }) => Math.abs(note - average) < 0.35) ? average : null;
}

async function heardNote(audio: AnalysisAudio, signal?: AbortSignal): Promise<number | null> {
  const { sampleRate, length } = audio;
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || !length) return null;
  const block = Math.round(sampleRate / 50);
  const channels: { data: Float32Array; powers: Float64Array; loudest: number }[] = [];
  for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) {
    const data = audio.getChannelData(c),
      powers = await blockPowers(data, block, signal);
    channels.push({ data, powers, loudest: powers.reduce((a, b) => Math.max(a, b), 0) });
  }
  const loudest = Math.max(...channels.map((channel) => channel.loudest));
  const notes: number[] = [];
  for (const { data, powers, loudest: level } of channels) {
    // A side that is 30 dB quieter only carries crosstalk or hiss.
    if (!(level > Math.max(1e-6, loudest * 1e-3))) continue;
    const note = await channelNote(data, powers, block, sampleRate, signal);
    if (note === null) return null;
    notes.push(note);
  }
  if (!notes.length || Math.max(...notes) - Math.min(...notes) > 0.3) return null;
  return notes.reduce((a, b) => a + b, 0) / notes.length;
}

/**
 * Compares what a recording sounds like with the MIDI note that was sent to the instrument.
 * `unclear` means "no opinion": the caller shows nothing and changes nothing.
 * `cents` is the distance of the sound from `heardNote` (A4 = 440 Hz), -35 to 35.
 * Rejects with an AbortError when `signal` is aborted. Reads the audio, never changes it.
 */
export async function compareWithSentNote(
  audio: AnalysisAudio,
  sentNote: number,
  { section, signal }: { section?: SampleSection; signal?: AbortSignal } = {},
): Promise<NoteComparison> {
  checkNoteAnalysis(signal);
  const note = await heardNote(
    section ? sectionForAnalysis(audio as AudioBuffer, section) : audio,
    signal,
  );
  checkNoteAnalysis(signal);
  if (note === null || !Number.isInteger(sentNote)) return { kind: 'unclear' };
  const rounded = Math.round(note),
    cents = Math.round((note - rounded) * 100) || 0; // never -0
  if (Math.abs(cents) > MOST_CENTS_OFF) return { kind: 'unclear' };
  return rounded === sentNote
    ? { kind: 'same', heardNote: rounded, cents }
    : { kind: 'different', heardNote: rounded, semitones: rounded - sentNote, cents };
}
