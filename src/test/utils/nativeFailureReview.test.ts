import { afterEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import {
  decodeAudioAtSourceRate,
  nativeAudioDecoder,
  nativeRateFailure,
  parseNativeAudioHeader,
} from '../../utils/nativeAudioDecoder';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { reviewAiff, reviewWav } from '../fixtures/nativeReviewAudio';

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each(['corrupt', 'ima4', 'ADPCM', 'TypeError'])(
  'does not offer consent for ordinary %s decode errors',
  async (kind) => {
    const bytes = kind === 'ima4' ? reviewAiff([0, 0], 16, 'ima4') : reviewWav([0, 0], 16, 1, 2);
    const error =
      kind === 'TypeError'
        ? new TypeError('decoder bug')
        : new DOMException('Cannot decode data', 'EncodingError');
    audioContextManager.setFactory({
      createContext: () =>
        ({
          sampleRate: 48000,
          state: 'running',
          close: vi.fn(),
          decodeAudioData: vi.fn(),
        }) as unknown as AudioContext,
      createOfflineContext: () =>
        ({
          sampleRate: 44100,
          decodeAudioData: async () => {
            throw error;
          },
        }) as unknown as OfflineAudioContext,
    });
    if (kind === 'TypeError') vi.spyOn(nativeAudioDecoder, 'decode').mockRejectedValue(error);
    const header = parseNativeAudioHeader(bytes);
    await expect(decodeAudioAtSourceRate(bytes, header, true)).rejects.toBe(error);
    expect(nativeRateFailure(error)).toBeUndefined();
    const file = new File([bytes], kind === 'ima4' ? 'bad.aifc' : 'bad.wav');
    const result = await prepareAudioImportFiles(
      [{ id: 'bad', path: file.name, file }],
      'drum',
      0,
      'C3',
    );
    expect(result.assets).toEqual([]);
    expect(result.rejected).toHaveLength(1);
    expect(result.resampleOffers).toEqual([]);
  },
);
it('accepts browser-encoded WAV output at the native rate despite an estimated frame count', async () => {
  const bytes = reviewWav([0, 0], 16, 1, 2);
  const decoded = new AudioBuffer({ numberOfChannels: 1, length: 7, sampleRate: 44100 });
  audioContextManager.setFactory({
    createContext: () => {
      throw new Error('No fallback');
    },
    createOfflineContext: () =>
      ({
        sampleRate: 44100,
        decodeAudioData: async () => decoded,
      }) as unknown as OfflineAudioContext,
  });
  const audio = await decodeAudioAtSourceRate(bytes, parseNativeAudioHeader(bytes));
  expect(audio.sampleRate).toBe(44100);
  expect(audio.length).toBe(7);
});
