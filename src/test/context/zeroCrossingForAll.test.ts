import { describe, expect, it } from 'vitest';
import {
  appReducer,
  initialState,
  type AppState,
  type DrumSample,
  type MultisampleFile,
} from '../../context/AppContext';
import { applyZeroCrossingToMarkers } from '../../utils/audio';

const RATE = 44_100;
/** A sine whose value is never exactly zero, so that a marker has to look for its crossing. */
function sine(length: number, period = 100, level = 0.5) {
  const audio = new AudioContext().createBuffer(1, length, RATE);
  const data = audio.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = Math.sin((2 * Math.PI * (i + 0.01)) / period) * level;
  return audio;
}
const common = (audioBuffer: AudioBuffer) => ({
  file: new File(['x'], 'x.wav'),
  audioBuffer,
  name: 'x.wav',
  isLoaded: true,
  inPoint: 0,
  outPoint: audioBuffer.duration,
});
const drum = (audioBuffer: AudioBuffer, start: number, end: number): DrumSample => ({
  ...initialState.drumSamples[0],
  ...common(audioBuffer),
  inPoint: start / RATE,
  outPoint: end / RATE,
});
const zone = (audioBuffer: AudioBuffer, frames: number[]): MultisampleFile => ({
  ...common(audioBuffer),
  rootNote: 60,
  inPoint: frames[0] / RATE,
  loopStart: frames[1] / RATE,
  loopEnd: frames[2] / RATE,
  outPoint: frames[3] / RATE,
});
const frame = (seconds: number) => Math.round(seconds * RATE);
const snapDrum = (sample: DrumSample) =>
  appReducer(
    { ...initialState, drumSamples: [sample] },
    { type: 'APPLY_ZERO_CROSSING_TO_ALL_DRUM_SAMPLES' },
  ).drumSamples[0];
const snapZone = (file: MultisampleFile, state: Partial<AppState> = {}) =>
  appReducer(
    { ...initialState, ...state, multisampleFiles: [file] },
    { type: 'APPLY_ZERO_CROSSING_TO_ALL_MULTISAMPLE_FILES' },
  ).multisampleFiles[0];
const framesOf = (file: MultisampleFile) =>
  [file.inPoint, file.loopStart, file.loopEnd, file.outPoint].map(frame);

describe('zero crossing for all', () => {
  it('starts from the trim of each drum sound', () => {
    const result = snapDrum(drum(sine(20_000), 5_020, 15_030));
    expect(frame(result.inPoint)).toBe(5_050);
    expect(frame(result.outPoint)).toBeLessThanOrEqual(15_030);
    expect(frame(result.outPoint)).toBeGreaterThanOrEqual(14_530);
    expect(frame(result.outPoint) % 50).toBe(0);
  });

  it('starts from the trim and the loop of each zone', () => {
    const [start, loopStart, loopEnd, end] = framesOf(
      snapZone(zone(sine(20_000), [5_020, 7_020, 12_020, 15_030])),
    );
    expect(start).toBe(5_050);
    expect(end).toBeLessThanOrEqual(15_030);
    expect(end).toBeGreaterThanOrEqual(14_530);
    expect(Math.abs(loopStart - 7_020)).toBeLessThanOrEqual(500);
    expect(Math.abs(loopEnd - 12_020)).toBeLessThanOrEqual(500);
    for (const marker of [end, loopStart, loopEnd]) expect(marker % 50).toBe(0);
  });

  it('never makes a sound longer, whatever the frame that a marker is on', () => {
    const audio = sine(3_000);
    for (let start = 1; start < 400; start++) {
      const result = snapDrum(drum(audio, start, start + 1_500));
      expect(frame(result.inPoint)).toBeGreaterThanOrEqual(start);
      expect(frame(result.outPoint)).toBeLessThanOrEqual(start + 1_500);
    }
  });

  it.each([1, 2, 3, 30, 60, 220, 700])('keeps a range of %i frames from closing', (length) => {
    const audio = sine(3_000);
    const sample = snapDrum(drum(audio, 1_020, 1_020 + length));
    expect(frame(sample.outPoint)).toBeGreaterThan(frame(sample.inPoint));
    expect(frame(sample.inPoint)).toBeGreaterThanOrEqual(1_020);
    expect(frame(sample.outPoint)).toBeLessThanOrEqual(1_020 + length);
    const [start, loopStart, loopEnd, end] = framesOf(
      snapZone(zone(audio, [1_020, 1_020, 1_020 + length, 1_020 + length])),
    );
    expect(start).toBeLessThanOrEqual(loopStart);
    expect(loopStart).toBeLessThan(loopEnd);
    expect(loopEnd).toBeLessThanOrEqual(end);
  });

  it('keeps a loop that is too short to snap, inside the sound', () => {
    const [start, loopStart, loopEnd, end] = framesOf(
      snapZone(zone(sine(20_000), [5_020, 9_010, 9_040, 15_030])),
    );
    expect([loopStart, loopEnd]).toEqual([9_010, 9_040]);
    expect(start).toBeLessThan(loopStart);
    expect(end).toBeGreaterThan(loopEnd);
  });

  it('leaves the markers where they are when it is used again', () => {
    const once = snapZone(zone(sine(20_000), [5_020, 7_020, 12_020, 15_030]));
    // Of the crossings, some are nearer to zero than others.
    once.audioBuffer!.getChannelData(0).forEach((value, index, data) => {
      if (index % 50 === 0) data[index] = value * (1 - (index % 1_000) / 2_000);
    });
    expect(framesOf(snapZone(once))).toEqual(framesOf(once));
  });

  it('treats a sound that was never trimmed as before', () => {
    const audio = sine(20_000);
    const before = applyZeroCrossingToMarkers(
      audio,
      0,
      audio.duration,
      7_020 / RATE,
      12_020 / RATE,
    );
    const { inPoint, outPoint } = snapDrum(drum(audio, 0, audio.length));
    expect({ inPoint, outPoint }).toEqual({ inPoint: before.inPoint, outPoint: before.outPoint });
    expect(snapZone(zone(audio, [0, 7_020, 12_020, audio.length]))).toMatchObject({
      inPoint: before.inPoint,
      outPoint: before.outPoint,
      loopStart: before.loopStart,
      loopEnd: before.loopEnd,
    });
  });

  // What the action did before it knew of a trim. The default loop of 10,003 frames lies between
  // two frames at both ends.
  it.each([10_003, 10_001, 20_000, 44_099])(
    'gives a sound of %i frames with the default loop exactly what it gave before',
    (length) => {
      for (const period of [7, 33, 100, 340]) {
        const audio = sine(length, period);
        const loop = [audio.duration * 0.2, audio.duration * 0.8] as const;
        const before = applyZeroCrossingToMarkers(audio, 0, audio.duration, ...loop);
        const file = zone(audio, [0, 0, 0, length]);
        const result = snapZone({ ...file, loopStart: loop[0], loopEnd: loop[1] });
        const { inPoint, outPoint, loopStart, loopEnd } = before;
        expect(result).toMatchObject({ inPoint, outPoint, loopStart, loopEnd });
      }
    },
  );
});
