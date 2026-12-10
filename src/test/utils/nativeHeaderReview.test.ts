import { expect, it } from 'vitest';
import {
  decodeAudioAtSourceRate,
  parseNativeAudioHeader,
  NativeRateDecodeError,
} from '../../utils/nativeAudioDecoder';
import { reviewAiff, reviewWav } from '../fixtures/nativeReviewAudio';

it.each([0, 0xffffffff, 1000])(
  'clamps unfinished WAV data size %i to present bytes',
  async (size) => {
    const bytes = reviewWav([-16384, 16384]);
    new DataView(bytes).setUint32(40, size, true);
    const header = parseNativeAudioHeader(bytes);
    expect(header.frames).toBe(2);
    const audio = await decodeAudioAtSourceRate(bytes, header);
    expect(Array.from(audio.getChannelData(0))).toEqual([-0.5, 0.5]);
  },
);
it('ignores an incomplete trailing PCM frame', async () => {
  const original = reviewWav([-16384, 16384]);
  const bytes = new Uint8Array(original.byteLength + 1);
  bytes.set(new Uint8Array(original));
  new DataView(bytes.buffer).setUint32(40, 5, true);
  const audio = await decodeAudioAtSourceRate(bytes.buffer, parseNativeAudioHeader(bytes.buffer));
  expect(audio.length).toBe(2);
  expect(Array.from(audio.getChannelData(0))).toEqual([-0.5, 0.5]);
});
it.each(['wav', 'aiff'])(
  'ignores malformed trailing chunks after %s sound and format',
  async (kind) => {
    const original = kind === 'wav' ? reviewWav([16384]) : reviewAiff([16384]);
    const bytes = new Uint8Array(original.byteLength + 8);
    bytes.set(new Uint8Array(original));
    bytes.set(new TextEncoder().encode('ID3 '), original.byteLength);
    new DataView(bytes.buffer).setUint32(original.byteLength + 4, 1000, kind === 'wav');
    const audio = await decodeAudioAtSourceRate(bytes.buffer, parseNativeAudioHeader(bytes.buffer));
    expect(Array.from(audio.getChannelData(0))).toEqual([0.5]);
  },
);
it('classifies a positive sub-8 kHz source as a native-rate limitation', async () => {
  const bytes = reviewWav([16384], 16, 1, 1, 4000);
  const header = parseNativeAudioHeader(bytes);
  expect(header.sampleRate).toBe(4000);
  await expect(decodeAudioAtSourceRate(bytes, header)).rejects.toBeInstanceOf(
    NativeRateDecodeError,
  );
  await expect(decodeAudioAtSourceRate(bytes, header)).rejects.toMatchObject({ sourceRate: 4000 });
});
