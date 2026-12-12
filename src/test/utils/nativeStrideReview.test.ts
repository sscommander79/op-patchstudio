import { expect, it } from 'vitest';
import { decodeAudioAtSourceRate, parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { reviewWav } from '../fixtures/nativeReviewAudio';

it.each(['pcm24', 'float32'] as const)(
  'honors padded WAV frame stride for %s',
  async (encoding) => {
    const float = encoding === 'float32';
    const width = float ? 4 : 3;
    const stride = width + 1;
    const values = float ? [-0.5, 0.25, 0.75] : [-4194304, 2097152, 6291456];
    const original = reviewWav(values, width * 8, 1, float ? 3 : 1);
    const bytes = new Uint8Array(44 + values.length * stride);
    bytes.set(new Uint8Array(original, 0, 44));
    const view = new DataView(bytes.buffer);
    view.setUint32(4, bytes.length - 8, true);
    view.setUint32(28, 44100 * stride, true);
    view.setUint16(32, stride, true);
    view.setUint32(40, values.length * stride, true);
    values.forEach((_, frame) => {
      bytes.set(new Uint8Array(original, 44 + frame * width, width), 44 + frame * stride);
      bytes[44 + frame * stride + width] = 0x5a;
    });
    const audio = await decodeAudioAtSourceRate(bytes.buffer, parseNativeAudioHeader(bytes.buffer));
    expect(audio.length).toBe(3);
    expect(Array.from(audio.getChannelData(0))).toEqual([-0.5, 0.25, 0.75]);
  },
);
it('rejects a WAV stride shorter than its packed frame with an ordinary error', () => {
  const bytes = reviewWav([0, 0], 24);
  new DataView(bytes).setUint16(32, 2, true);
  expect(() => parseNativeAudioHeader(bytes)).toThrow(/block alignment/i);
});
