import { afterEach, expect, it, vi } from 'vitest';
import { audioContextManager } from '../../utils/audioContext';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { decodeAudioAtSourceRate, parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { isResampledSource, resampledImportNotice } from '../../utils/sampleRateStatus';
import { serializeLibraryAudioAsset } from '../../utils/audioAssetSerialization';
import { restoreLibrarySamples } from '../../utils/libraryUtils';
import { initialState } from '../../context/AppContext';
import { reviewAiff } from '../fixtures/nativeReviewAudio';

afterEach(() => {
  vi.unstubAllGlobals();
  audioContextManager.setFactory();
});
it.each(['pcm', 'browser'] as const)(
  'preserves a fractional AIFF rate through %s decode and storage without a notice',
  async (route) => {
    const Original = AudioBuffer;
    vi.stubGlobal(
      'AudioBuffer',
      class extends Original {
        constructor(options: AudioBufferOptions) {
          super({ ...options, sampleRate: Math.fround(options.sampleRate) });
        }
      },
    );
    const rate = 22254.545454545456;
    const bytes = reviewAiff([16384, -16384], 16, undefined, rate);
    const header = parseNativeAudioHeader(bytes);
    audioContextManager.setFactory({
      createContext: () => {
        throw new Error('Device decoder must not be used');
      },
      createOfflineContext: () =>
        ({
          sampleRate: Math.fround(rate),
          decodeAudioData: async () =>
            new AudioBuffer({ numberOfChannels: 1, length: 2, sampleRate: rate }),
        }) as unknown as OfflineAudioContext,
    });
    const audio =
      route === 'pcm'
        ? (await readAudioMetadataFromArrayBuffer(bytes, 'fractional.aiff', bytes.byteLength))
            .audioBuffer
        : await decodeAudioAtSourceRate(bytes, { ...header, encoding: 'browser' });
    const sample = {
      ...initialState.drumSamples[0],
      isLoaded: true,
      name: 'fractional.aiff',
      audioBuffer: audio,
      originalSampleRate: header.sampleRate,
      decodedSampleRate: audio.sampleRate,
    };
    expect(header.sampleRate).toBe(rate);
    expect(audio.sampleRate).toBe(Math.fround(rate));
    expect(isResampledSource(sample)).toBe(false);
    expect(resampledImportNotice(sample)).toBeUndefined();
    const metadata = await readAudioMetadataFromArrayBuffer(
      bytes,
      'fractional.aiff',
      bytes.byteLength,
    );
    expect(metadata.sourceSampleRate).toBe(rate);
    expect(metadata.resampled).toBe(false);
    const { source, audioBlob } = serializeLibraryAudioAsset(sample);
    const [restored] = await restoreLibrarySamples(
      [{ ...source, audioBlob, originalIndex: 0 }],
      'drum',
    );
    expect(restored.originalSampleRate).toBe(rate);
    expect(resampledImportNotice(restored)).toBeUndefined();
  },
);
