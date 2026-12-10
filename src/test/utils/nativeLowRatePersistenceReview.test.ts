import { expect, it } from 'vitest';
import { initialState, type AppState } from '../../context/AppContext';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';
import { reviewWav } from '../fixtures/nativeReviewAudio';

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
});
