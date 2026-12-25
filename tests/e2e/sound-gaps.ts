import type { Page } from '@playwright/test';

/**
 * Whether the sound itself was damaged by the browser, measured apart from what the application
 * makes of it. A test may repeat a recording because of this, and never because of an answer of
 * the application.
 */

interface Tapped {
  rate: number;
  samples: number[];
  /** The most seconds that this input lost against the wall clock. */
  stoodStill: number;
}

/** Records each input stream where it comes in, before any node of the application. */
export async function tapInputs(page: Page) {
  await page.addInitScript(() => {
    const inputs: Array<{ rate: number; blocks: Float32Array[]; stoodStill: number }> = [];
    const ready = new WeakMap<BaseAudioContext, Promise<unknown>>();
    const module = `registerProcessor('input-tap', class extends AudioWorkletProcessor {
      process([input]) {
        const behind = Date.now() / 1000 - currentFrame / sampleRate;
        this.least = Math.min(this.least ?? behind, behind);
        const block = input[0] ? input[0].slice() : new Float32Array(128);
        this.port.postMessage({ block, late: behind - this.least });
        return true;
      }
    })`;
    const { createMediaStreamSource, resume } = AudioContext.prototype;
    AudioContext.prototype.createMediaStreamSource = function (stream) {
      const source = createMediaStreamSource.call(this, stream);
      const url = URL.createObjectURL(new Blob([module], { type: 'text/javascript' }));
      ready.set(
        this,
        this.audioWorklet.addModule(url).then(() => {
          const tap = new AudioWorkletNode(this, 'input-tap');
          const input = { rate: this.sampleRate, blocks: [] as Float32Array[], stoodStill: 0 };
          inputs.push(input);
          tap.port.onmessage = ({ data }) => {
            input.blocks.push(data.block);
            input.stoodStill = Math.max(input.stoodStill, data.late);
          };
          source.connect(tap).connect(this.destination);
        }),
      );
      return source;
    };
    // The application starts its input with this, so the tap hears all that the application hears.
    AudioContext.prototype.resume = async function () {
      await ready.get(this);
      return resume.call(this);
    };
    Object.assign(window, {
      tappedInputs: () =>
        inputs.splice(0).map(({ rate, blocks, stoodStill }) => ({
          rate,
          stoodStill,
          samples: blocks.flatMap((block) => Array.from(block)),
        })),
    });
  });
  /** What has come in since the last time. */
  return () =>
    page.evaluate(() => (window as unknown as { tappedInputs: () => Tapped[] }).tappedInputs());
}

/** The part of `samples` that is no steady tone of these frequencies, from 0 to 1. */
function strangeness(samples: number[], frequencies: number[], rate: number) {
  const waves = [
    samples.map(() => 1),
    ...frequencies.flatMap((frequency) =>
      [Math.sin, Math.cos].map((wave) =>
        samples.map((_, frame) => wave((2 * Math.PI * frequency * frame) / rate)),
      ),
    ),
  ];
  const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0);
  // Least squares: the closest steady tone, by elimination.
  const rows = waves.map((wave) => [...waves.map((other) => dot(wave, other)), dot(wave, samples)]);
  rows.forEach((row, pivot) => {
    for (const other of rows) {
      if (other === row) continue;
      const factor = other[pivot] / row[pivot];
      for (let i = pivot; i < other.length; i += 1) other[i] -= factor * row[i];
    }
  });
  const sizes = rows.map((row, i) => row[row.length - 1] / row[i]);
  const rest = samples.map(
    (value, frame) => value - sizes.reduce((sum, size, i) => sum + size * waves[i][frame], 0),
  );
  return Math.sqrt(dot(rest, rest) / dot(samples, samples));
}

export interface HeardNote {
  /** The worst part of the held note: about 0 for a whole one. */
  worst: number;
  /** How many separate places are damaged. */
  gaps: number;
}

/** A whole note measures 0.004 at most, and one that lost 16 frames 0.06 at least. */
const DAMAGED = 0.05;

/**
 * Each held note, in the order of `frequencies`. The application may open its input anew for each.
 * A lost or repeated piece breaks the tone, so that no steady tone of its frequencies fits there any
 * more. The begin and the release are left out.
 */
export function heardNotes(inputs: Tapped[], frequencies: number[], held: number) {
  const rate = inputs[0]?.rate ?? 0;
  const samples = inputs.flatMap((input) => input.samples);
  const quiet = 0.05;
  const window = 1024;
  const notes: HeardNote[] = [];
  let frame = 0;
  for (const frequency of frequencies) {
    while (frame < samples.length && Math.abs(samples[frame]) < quiet) frame += 1;
    const from = frame + Math.round(0.02 * rate);
    const to = from + Math.round((held - 0.05) * rate);
    if (to > samples.length) break;
    const harmonics = [1, 2, 3, 4].map((times) => times * frequency);
    const parts: number[] = [];
    for (let start = from; start + window <= to; start += window / 2)
      parts.push(strangeness(samples.slice(start, start + window), harmonics, rate));
    notes.push({
      worst: Math.max(...parts),
      gaps: parts.filter((part, i) => part > DAMAGED && !(parts[i - 1] > DAMAGED)).length,
    });
    // On to the next one: after a tenth of a second without sound.
    let silent = 0;
    for (frame = to; frame < samples.length && silent < 0.1 * rate; frame += 1)
      silent = Math.abs(samples[frame]) < quiet ? silent + 1 : 0;
  }
  return { notes, stoodStill: Math.max(0, ...inputs.map((input) => input.stoodStill)) };
}

/**
 * Places in a recorded output where the source of the sound stood still: silence in both channels,
 * after which the tone goes on where it had stopped. A gain or a cut cannot do that, because the
 * tone would have gone on beneath it. The channels are the sine and the cosine of one tone.
 */
export function standstills([left, right]: number[][], frequency: number, rate: number) {
  const found: Array<{ frame: number; length: number }> = [];
  const phase = (frame: number) => Math.atan2(left[frame], right[frame]) / (2 * Math.PI);
  const isSilent = (frame: number) => left[frame] === 0 && right[frame] === 0;
  for (let frame = 1; frame < left.length; frame += 1) {
    if (!isSilent(frame) || isSilent(frame - 1)) continue;
    let end = frame;
    while (end < left.length && isSilent(end)) end += 1;
    if (end === left.length) break;
    const passed = phase(end) - phase(frame - 1) - frequency / rate;
    const cycles = Math.abs(passed - Math.round(passed));
    const length = end - frame;
    const beneath = (length * frequency) / rate;
    // Clearly nearer to a tone that stood still than to one that went on.
    if (length >= 128 && cycles < 0.01 && Math.abs(beneath - Math.round(beneath)) > 0.05)
      found.push({ frame, length });
    frame = end;
  }
  return found;
}
