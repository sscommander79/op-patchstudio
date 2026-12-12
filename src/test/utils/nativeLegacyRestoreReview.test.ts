import { afterEach, expect, it, vi } from 'vitest';
import { decodeStoredAudio } from '../../utils/storedAudio';
import { isResampledSource, resampledImportNotice } from '../../utils/sampleRateStatus';
import { reviewWav } from '../fixtures/nativeReviewAudio';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each(['native unavailable', 'malformed header'])(
  'restores legacy containers when %s without rewriting stored data',
  async (cause) => {
    const bytes = reviewWav([16384, -16384]);
    if (cause === 'malformed header')
      new Uint8Array(bytes, 12, 4).set(new TextEncoder().encode('bad!'));
    const blob = new Blob([bytes], { type: 'audio/wav' });
    const before = new Uint8Array(await blob.arrayBuffer());
    const fallback = new AudioBuffer({ numberOfChannels: 1, length: 2, sampleRate: 48000 });
    fallback.copyToChannel(Float32Array.from([0.5, -0.5]), 0);
    const Original = AudioBuffer;
    vi.stubGlobal(
      'AudioBuffer',
      class extends Original {
        constructor(options: AudioBufferOptions) {
          if (options.sampleRate === 44100)
            throw new DOMException('Native rate unavailable', 'NotSupportedError');
          super(options);
        }
      },
    );
    const context = { decodeAudioData: async () => fallback } as unknown as AudioContext;
    const restored = await decodeStoredAudio(blob, context);
    expect(restored.sampleRate).toBe(48000);
    expect(Array.from(restored.getChannelData(0))).toEqual([0.5, -0.5]);
    const sample = { audioBuffer: restored, originalSampleRate: 44100 };
    expect(isResampledSource(sample)).toBe(true);
    expect(resampledImportNotice(sample)).toMatch(
      /original 44100 Hz; decoded 48000 Hz.*Keep original is disabled.*explicit sample rate/,
    );
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(before);
  },
);
