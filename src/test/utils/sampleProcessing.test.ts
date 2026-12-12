import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { Blob as NodeBlob, File as NodeFile } from 'node:buffer';
import { appReducer, initialState, type AppState } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { buildCleanupAction, DEFAULT_CLEANUP_OPTIONS } from '../../utils/audioCleanup';
import { getPeakSummary, queryPeaks } from '../../utils/waveformPeaks';
import { indexedDB as db } from '../../utils/indexedDB';
import { sessionStorageIndexedDB as sessions } from '../../utils/sessionStorageIndexedDB';

function stateFixture(): AppState {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 2, length: 200, sampleRate: 8000 });
  for (let channel = 0; channel < 2; channel++) {
    const data = audioBuffer.getChannelData(channel);
    for (let frame = 40; frame < 160; frame++)
      data[frame] = (channel ? -0.3 : 0.4) + 0.1 * Math.sin(frame / 5);
  }
  const file = new File(['original source'], 'source.wav');
  const sample = {
    ...initialState.drumSamples[0],
    audioBuffer,
    file,
    name: 'source.wav',
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalSampleRate: 8000,
    originalBitDepth: 16,
  };
  return {
    ...initialState,
    drumSamples: [sample, { ...sample, name: 'second.wav' }],
    multisampleFiles: [{ ...sample, rootNote: 60, loopStart: 0.005, loopEnd: 0.02 }],
  };
}
const pcm = (buffer: AudioBuffer) =>
  Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    Array.from(buffer.getChannelData(channel)),
  );
beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob);
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('indexedDB', new IDBFactory());
  await db.init();
  sessions.resetForTesting();
});
afterEach(() => vi.unstubAllGlobals());

describe('batch cleanup, Undo and session persistence', () => {
  it.each(['drum', 'multisample'] as const)(
    '%s cleanup is one exact Undo step and restores N7a original peaks',
    (instrument) => {
      const state = stateFixture();
      const originals = instrument === 'drum' ? state.drumSamples : state.multisampleFiles;
      const audio = originals[0].audioBuffer!;
      const originalPcm = pcm(audio),
        originalSummary = getPeakSummary(audio);
      let history = createHistory(state);
      history = reduceHistory(
        history,
        buildCleanupAction(state, instrument, instrument === 'drum' ? [0, 1] : [0], {
          ...DEFAULT_CLEANUP_OPTIONS,
          preRollMs: 0,
          fadeInMs: 2,
          fadeOutMs: 2,
          removeDc: true,
        }),
        appReducer,
      );
      const processed = (
        instrument === 'drum' ? history.present.drumSamples : history.present.multisampleFiles
      )[0];
      expect(processed.audioBuffer).not.toBe(audio);
      expect(processed.audioBuffer!.length).toBe(120);
      expect(processed.file).toBe(originals[0].file);
      expect(history.past).toHaveLength(1);
      expect(getPeakSummary(processed.audioBuffer!)).not.toBe(originalSummary);
      for (const channel of pcm(processed.audioBuffer!))
        expect(
          Math.abs(channel.reduce((sum, value) => sum + value, 0) / channel.length),
        ).toBeLessThan(1e-4);
      expect(pcm(audio)).toEqual(originalPcm);
      history = reduceHistory(history, { type: 'UNDO' }, appReducer);
      const restored =
        instrument === 'drum' ? history.present.drumSamples : history.present.multisampleFiles;
      restored.forEach((sample, index) =>
        expect(pcm(sample.audioBuffer!)).toEqual(pcm(originals[index].audioBuffer!)),
      );
      expect(getPeakSummary(restored[0].audioBuffer!)).toBe(originalSummary);
      expect(
        queryPeaks(originalSummary.channels[0], 0, audio.length, audio.getChannelData(0)).max,
      ).toBeGreaterThan(0.49);
      expect(history.past).toHaveLength(0);
    },
  );

  it.each(['drum', 'multisample'] as const)(
    '%s save/restore retains processed Float32 channels exactly and clears history',
    async (instrument) => {
      const state = stateFixture();
      const history = reduceHistory(
        createHistory(state),
        buildCleanupAction(state, instrument, [0], {
          ...DEFAULT_CLEANUP_OPTIONS,
          preRollMs: 0,
          fadeInMs: 2,
          removeDc: true,
        }),
        appReducer,
      );
      const processed = (
        instrument === 'drum' ? history.present.drumSamples : history.present.multisampleFiles
      )[0].audioBuffer!;
      await sessions.saveSession(history.present);
      const restored = await sessions.restoreSession();
      const reloaded = reduceHistory(
        history,
        { type: 'RESTORE_SESSION', payload: restored },
        appReducer,
      );
      const buffer = (
        instrument === 'drum' ? reloaded.present.drumSamples : reloaded.present.multisampleFiles
      )[0].audioBuffer!;
      expect(pcm(buffer)).toEqual(pcm(processed));
      expect(buffer.sampleRate).toBe(processed.sampleRate);
      expect(buffer.length).toBe(processed.length);
      expect(reloaded.past).toEqual([]);
      expect(reloaded.future).toEqual([]);
      expect(reduceHistory(reloaded, { type: 'UNDO' }, appReducer).present).toBe(reloaded.present);
    },
  );

  it('remaps trim and loop markers into the copied buffer and leaves unselected samples untouched', () => {
    const state = stateFixture();
    const action = buildCleanupAction(state, 'multisample', [0], {
      ...DEFAULT_CLEANUP_OPTIONS,
      preRollMs: 0,
    });
    const next = reduceHistory(createHistory(state), action, appReducer).present;
    expect(next.multisampleFiles[0]).toMatchObject({
      inPoint: 0,
      outPoint: 120 / 8000,
      loopStart: 0,
      loopEnd: 120 / 8000,
    });
    expect(next.drumSamples).toBe(state.drumSamples);
    const drum = reduceHistory(
      createHistory(state),
      buildCleanupAction(state, 'drum', [0], DEFAULT_CLEANUP_OPTIONS),
      appReducer,
    ).present;
    expect(drum.drumSamples[1]).toBe(state.drumSamples[1]);
  });
});
