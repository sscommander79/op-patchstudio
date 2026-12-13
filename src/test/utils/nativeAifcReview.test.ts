import { expect, it } from 'vitest';
import { decodeAudioAtSourceRate, parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { reviewAiff } from '../fixtures/nativeReviewAudio';

it.each([
  [16, [-24576, -8192, 8192, 24576]],
  [24, [-6291456, -2097152, 2097152, 6291456]],
] as const)('preserves COMM depth and exact signed %i-bit sowt samples', async (depth, values) => {
  const bytes = reviewAiff([...values], depth, 'sowt');
  const header = parseNativeAudioHeader(bytes);
  expect(header.bitDepth).toBe(depth);
  const audio = await decodeAudioAtSourceRate(bytes, header);
  expect(Array.from(audio.getChannelData(0))).toEqual([-0.75, -0.25, 0.25, 0.75]);
});
