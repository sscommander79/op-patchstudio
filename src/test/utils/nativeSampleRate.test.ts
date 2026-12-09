import { afterEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { generateDrumPatch } from '../../utils/patchGeneration';
import { initialState } from '../../context/AppContext';
import { audioBufferToAiff } from '../../utils/aiffExport';
import { parseNativeAudioHeader, nativeAudioDecoder } from '../../utils/nativeAudioDecoder';
import JSZip from 'jszip';

export function sineWav(depth = 16, float = false) {
  const frames = 44100,
    width = depth / 8;
  const bytes = new ArrayBuffer(44 + frames * width),
    view = new DataView(bytes);
  const text = new TextEncoder();
  for (const [offset, id] of [
    [0, 'RIFF'],
    [8, 'WAVE'],
    [12, 'fmt '],
    [36, 'data'],
  ] as const)
    new Uint8Array(bytes, offset, 4).set(text.encode(id));
  view.setUint32(4, bytes.byteLength - 8, true);
  view.setUint32(16, 16, true);
  view.setUint16(20, float ? 3 : 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 44100, true);
  view.setUint32(28, 44100 * width, true);
  view.setUint16(32, width, true);
  view.setUint16(34, depth, true);
  view.setUint32(40, frames * width, true);
  for (let i = 0; i < frames; i++) {
    const sample = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 44100),
      offset = 44 + i * width;
    if (float) view.setFloat32(offset, sample, true);
    else if (depth === 8) view.setUint8(offset, Math.round(sample * 127) + 128);
    else if (depth === 16) view.setInt16(offset, Math.round(sample * 32767), true);
    else {
      const value = Math.round(sample * 8388607);
      view.setUint8(offset, value & 255);
      view.setUint8(offset + 1, (value >> 8) & 255);
      view.setUint8(offset + 2, (value >> 16) & 255);
    }
  }
  return bytes;
}
function findChunk(bytes: ArrayBuffer, name: string, little: boolean) {
  const v = new DataView(bytes);
  for (let p = 12; p + 8 <= bytes.byteLength; ) {
    if (new TextDecoder().decode(new Uint8Array(bytes, p, 4)) === name) return p + 8;
    const size = v.getUint32(p + 4, little);
    p += 8 + size + (size & 1);
  }
  throw new Error(`Missing ${name}`);
}
function frequency(samples: Float32Array, rate: number) {
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] <= 0 && samples[i] > 0) crossings++;
  return (crossings * rate) / samples.length;
}
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each([
  [8, false],
  [16, false],
  [24, false],
  [32, true],
] as const)(
  'decodes WAV %i float=%s at the header rate with an injected 48 kHz context',
  async (depth, float) => {
    audioContextManager.setFactory({
      createContext: () =>
        ({ sampleRate: 48000, state: 'running', close: vi.fn() }) as unknown as AudioContext,
    });
    expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
    const bytes = sineWav(depth, float);
    const adapter = vi.spyOn(nativeAudioDecoder, 'decode');
    const metadata = await readAudioMetadataFromArrayBuffer(bytes, 'native.wav', bytes.byteLength);
    expect(adapter).toHaveBeenCalledWith(
      bytes,
      expect.objectContaining({ sampleRate: 44100, frames: 44100 }),
    );
    expect(metadata.sourceSampleRate).toBe(44100);
    expect(metadata.audioBuffer.sampleRate).toBe(44100);
    expect(metadata.audioBuffer.length).toBe(44100);
    expect(metadata.isFloat).toBe(float);
    expect(
      Math.abs(frequency(metadata.audioBuffer.getChannelData(0), 44100) / 440 - 1),
    ).toBeLessThanOrEqual(0.005);
  },
);
it.each(['AIFF', 'AIFC'] as const)(
  'decodes %s PCM including signed samples at the header rate',
  async (kind) => {
    const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
    audio.copyToChannel(Float32Array.from([-0.75, -0.25, 0.25, 0.75]), 0);
    const aiff = new Uint8Array(
      await (await audioBufferToAiff(audio, { bitDepth: 16 })).arrayBuffer(),
    );
    // Seed exact signed PCM values independently of the encoder's rounding rule.
    const pcm = new DataView(aiff.buffer);
    const sound = findChunk(aiff.buffer, 'SSND', false) + 8;
    [-24576, -8192, 8192, 24576].forEach((value, i) => pcm.setInt16(sound + i * 2, value));
    let bytes = aiff.buffer;
    if (kind === 'AIFC') {
      // Independent AIFC NONE fixture: extend COMM by its compression tag and empty Pascal name.
      const result = new Uint8Array(aiff.length + 6);
      result.set(aiff.subarray(0, 38));
      result.set(new TextEncoder().encode('NONE'), 38);
      result.set(aiff.subarray(38), 44);
      result.set(new TextEncoder().encode('AIFC'), 8);
      const v = new DataView(result.buffer);
      v.setUint32(4, result.length - 8);
      v.setUint32(16, 24);
      bytes = result.buffer;
    }
    const parsed = parseNativeAudioHeader(bytes);
    expect(parsed.sampleRate).toBe(44100);
    const metadata = await readAudioMetadataFromArrayBuffer(bytes, 'native.aiff', bytes.byteLength);
    expect(metadata.audioBuffer.sampleRate).toBe(44100);
    expect(metadata.audioBuffer.length).toBe(4);
    expect(Array.from(metadata.audioBuffer.getChannelData(0))).toEqual([-0.75, -0.25, 0.25, 0.75]);
  },
);
it('Keep original exports 44100 frames at 44100 Hz, 440 Hz and identity within 1 LSB', async () => {
  audioContextManager.setFactory({
    createContext: () =>
      ({ sampleRate: 48000, state: 'running', close: vi.fn() }) as unknown as AudioContext,
  });
  expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
  const bytes = sineWav(),
    metadata = await readAudioMetadataFromArrayBuffer(bytes, 'sine.wav', bytes.byteLength);
  const sample = {
    ...initialState.drumSamples[0],
    file: new File([bytes], 'sine.wav'),
    name: 'sine',
    isLoaded: true,
    audioBuffer: metadata.audioBuffer,
    originalSampleRate: metadata.sourceSampleRate,
    originalBitDepth: 16,
    inPoint: 0,
    outPoint: 1,
  };
  const state = {
    ...initialState,
    drumSamples: [sample],
    drumSettings: {
      ...initialState.drumSettings,
      sampleRate: 0,
      bitDepth: 16,
      normalize: false,
      channels: 0,
    },
  };
  const zip = await JSZip.loadAsync(await generateDrumPatch(state, 'Native'));
  const out = await Object.values(zip.files)
    .find((f) => f.name.endsWith('.wav'))!
    .async('arraybuffer');
  const v = new DataView(out),
    src = new DataView(bytes);
  expect(v.getUint32(24, true)).toBe(44100);
  const data = findChunk(out, 'data', true);
  expect(v.getUint32(data - 4, true) / 2).toBe(44100);
  const samples = new Float32Array(44100);
  let maxError = 0;
  for (let i = 0; i < samples.length; i++) {
    const value = v.getInt16(data + i * 2, true);
    samples[i] = value / 32768;
    maxError = Math.max(maxError, Math.abs(value - src.getInt16(44 + i * 2, true)));
  }
  expect(maxError).toBeLessThanOrEqual(1);
  expect(Math.abs(frequency(samples, 44100) / 440 - 1)).toBeLessThanOrEqual(0.005);
});
