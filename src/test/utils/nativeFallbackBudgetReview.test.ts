import { afterEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { decodeAudioAtSourceRate, parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { reviewWav } from '../fixtures/nativeReviewAudio';

afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it('rejects exact fallback expansion before device decoding, including the stored header cost', async () => {
  const bytes = reviewWav([0, 0], 16, 1, 1, 4000);
  const deviceDecode = vi.fn(
    async () => new AudioBuffer({ numberOfChannels: 1, length: 24, sampleRate: 8000 }),
  );
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 8000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: deviceDecode,
      }) as unknown as AudioContext,
  });
  const header = { ...parseNativeAudioHeader(bytes), frames: (128 * 1024 * 1024) / 8 };
  // 2x upsampling exactly fills the payload-only limit; +24 exceeds it.
  await expect(decodeAudioAtSourceRate(bytes, header, true)).rejects.toThrow(
    /128 MiB decoded-audio project limit/,
  );
  expect(deviceDecode).not.toHaveBeenCalled();
});
it('skips estimates before fallback then rejects an oversized actual browser-decoded buffer', async () => {
  const bytes = reviewWav([0, 0], 16, 1, 2, 4000);
  const audio = { sampleRate: 48000, numberOfChannels: 32, length: 1048576 } as AudioBuffer;
  const deviceDecode = vi.fn(async () => audio);
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: deviceDecode,
      }) as unknown as AudioContext,
  });
  const header = { ...parseNativeAudioHeader(bytes), frames: 4_000_000 };
  expect(header.estimatedFrames).toBe(true);
  await expect(decodeAudioAtSourceRate(bytes, header, true)).rejects.toThrow(
    /128 MiB decoded-audio project limit/,
  );
  expect(deviceDecode).toHaveBeenCalledTimes(1);
});
