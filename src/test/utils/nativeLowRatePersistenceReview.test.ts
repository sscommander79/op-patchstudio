import { expect, it } from 'vitest';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { reviewWav } from '../fixtures/nativeReviewAudio';
import { reviewAiff } from '../fixtures/nativeReviewAudio';
import { readAudioMetadataFromArrayBuffer } from '../../utils/audioFormats';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import JSZip from 'jszip';

it('persists an accepted 4000 Hz source at the device rate with both rates intact', async () => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 48, sampleRate: 48000 });
  const state: AppState = {
    ...initialState,
    drumSamples: [
      {
        ...initialState.drumSamples[0],
        name: 'low-rate.wav',
        file: new File([reviewWav([0, 16384, 0, -16384], 16, 1, 1, 4000)], 'low-rate.wav'),
        audioBuffer,
        isLoaded: true,
        originalSampleRate: 4000,
        decodedSampleRate: 48000,
        resampled: true,
        duration: audioBuffer.duration,
        inPoint: 0,
        outPoint: audioBuffer.duration,
      },
    ],
  };
  const { session, samples } = serializeProject(state);
  const restored = await deserializeProject(
    session,
    async (id) => samples.find((sample) => sample.id === id) ?? null,
  );
  expect(restored.drumSamples[0]).toMatchObject({
    originalSampleRate: 4000,
    decodedSampleRate: 48000,
    resampled: true,
  });
  expect(restored.drumSamples[0].audioBuffer?.sampleRate).toBe(48000);
  const archive = await exportProjectArchive(state);
  const imported = await importProjectArchive(archive);
  expect(imported.drumSamples[0]).toMatchObject({
    originalSampleRate: 4000,
    decodedSampleRate: 48000,
    resampled: true,
  });
  expect(imported.drumSamples[0].audioBuffer?.sampleRate).toBe(48000);
  expect(resampledImportNotice(imported.drumSamples[0])).toMatch(
    /original 4000 Hz; decoded 48000 Hz/,
  );
});

it('archives a native fractional-rate AIFF without adding a resample notice', async () => {
  const rate = 22254.545454545456;
  const bytes = reviewAiff([16384, -16384], 16, undefined, rate);
  const metadata = await readAudioMetadataFromArrayBuffer(
    bytes,
    'fractional.aiff',
    bytes.byteLength,
  );
  const state: AppState = {
    ...initialState,
    drumSamples: [
      {
        ...initialState.drumSamples[0],
        name: 'fractional.aiff',
        file: new File([bytes], 'fractional.aiff'),
        audioBuffer: metadata.audioBuffer,
        isLoaded: true,
        originalSampleRate: metadata.sourceSampleRate,
        decodedSampleRate: metadata.decodedSampleRate,
        resampled: metadata.resampled,
        duration: metadata.duration,
        inPoint: 0,
        outPoint: metadata.duration,
      },
    ],
  };
  const restored = await importProjectArchive(await exportProjectArchive(state));
  expect(restored.drumSamples[0].originalSampleRate).toBe(rate);
  expect(restored.drumSamples[0].audioBuffer?.sampleRate).toBeCloseTo(rate, 2);
  expect(resampledImportNotice(restored.drumSamples[0])).toBeUndefined();
});

it.each(['0', '-1', '1e999', '-1e999', '768001'])(
  'rejects archive descriptive rate %s',
  async (rate) => {
    const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 2, sampleRate: 48000 });
    const state: AppState = {
      ...initialState,
      drumSamples: [
        {
          ...initialState.drumSamples[0],
          name: 'valid.wav',
          audioBuffer,
          isLoaded: true,
          originalSampleRate: 48000,
          duration: audioBuffer.duration,
          outPoint: audioBuffer.duration,
        },
      ],
    };
    const archive = await exportProjectArchive(state);
    const zip = await JSZip.loadAsync(await archive.arrayBuffer());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    manifest.samples[0].metadata.sampleRate = 'INVALID_RATE';
    zip.file('manifest.json', JSON.stringify(manifest).replace('"INVALID_RATE"', rate));
    const corrupt = new Blob([await zip.generateAsync({ type: 'uint8array' })]);
    await expect(importProjectArchive(corrupt)).rejects.toThrow(/sample rate|finite/i);
  },
);
