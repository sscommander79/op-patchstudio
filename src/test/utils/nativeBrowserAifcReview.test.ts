import { afterEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import { reviewAiff } from '../fixtures/nativeReviewAudio';
import {
  decodeAudioAtSourceRate,
  nativeRateFailure,
  parseNativeAudioHeader,
} from '../../utils/nativeAudioDecoder';
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it('accepts browser-decoded AIFC packet frame estimates at the native rate without consent', async () => {
  const bytes = reviewAiff([0, 0], 16, 'ima4');
  const deviceDecode = vi.fn();
  const browserDecode = vi.fn(
    async () => new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: 44100 }),
  );
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: deviceDecode,
      }) as unknown as AudioContext,
    createOfflineContext: () =>
      ({ sampleRate: 44100, decodeAudioData: browserDecode }) as unknown as OfflineAudioContext,
  });
  const file = new File([bytes], 'packets.aifc');
  const result = await prepareAudioImportFiles(
    [{ id: 'packets', path: file.name, file }],
    'drum',
    0,
    'C3',
  );
  expect(result.assets).toHaveLength(1);
  expect(result.resampleOffers).toEqual([]);
  expect(result.rejected).toEqual([]);
  expect(result.assets[0].audioBuffer.length).toBe(128);
  expect(result.assets[0].audioBuffer.sampleRate).toBe(44100);
  expect(result.assets[0].metadata).toMatchObject({
    sourceSampleRate: 44100,
    decodedSampleRate: 44100,
    resampled: false,
  });
  expect(
    resampledImportNotice({
      originalSampleRate: result.assets[0].metadata.sourceSampleRate,
      audioBuffer: result.assets[0].audioBuffer,
    }),
  ).toBeUndefined();
  expect(deviceDecode).not.toHaveBeenCalled();
  expect(browserDecode).toHaveBeenCalledTimes(1);
});

it.each(['ima4', 'ulaw'])(
  'bounds the decode-only context for huge %s frame estimates without consent',
  async (compression) => {
    const bytes = reviewAiff([0, 0], 16, compression);
    new DataView(bytes).setUint32(22, 0xffffffff);
    const lengths: number[] = [];
    audioContextManager.setFactory({
      createContext: () =>
        ({ sampleRate: 48000, state: 'running', close: vi.fn() }) as unknown as AudioContext,
      createOfflineContext: (_channels, length, rate) => {
        lengths.push(length);
        if (length > 128) throw new RangeError('Decode context allocation is too large');
        return {
          sampleRate: rate,
          decodeAudioData: async () =>
            new AudioBuffer({ numberOfChannels: 1, length: 128, sampleRate: rate }),
        } as unknown as OfflineAudioContext;
      },
    });
    let failure: unknown;
    const audio = await decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes)).catch(
      (error: unknown) => {
        failure = error;
        return undefined;
      },
    );
    expect(lengths).toHaveLength(1);
    expect(lengths[0]).toBeGreaterThanOrEqual(1);
    expect(lengths[0]).toBeLessThanOrEqual(128);
    expect(nativeRateFailure(failure)).toBeUndefined();
    expect(failure).toBeUndefined();
    expect(audio?.length).toBe(128);
    expect(audio?.sampleRate).toBe(44100);
  },
);
