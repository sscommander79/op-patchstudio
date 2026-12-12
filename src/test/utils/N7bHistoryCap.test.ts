import { expect, it } from 'vitest';
import { initialState } from '../../context/AppContext';
import {
  canRetainUndoSnapshot,
  HISTORY_ASSET_BYTES,
  retainedAssetBytes,
} from '../../utils/projectHistory';

it('F3: predicts losing the new Undo entry across the asset cap with injected small limits', () => {
  const original = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 8000 });
  const replacement = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 8000 });
  const sample = {
    ...initialState.drumSamples[0],
    audioBuffer: original,
    file: new File(['source'], 'a.wav'),
    isLoaded: true,
  };
  const before = { ...initialState, drumSamples: [sample] };
  const after = { ...before, drumSamples: [{ ...sample, audioBuffer: replacement }] };
  expect(retainedAssetBytes(after, [before])).toBe(32);
  expect(canRetainUndoSnapshot(before, after, 31)).toBe(false);
  expect(canRetainUndoSnapshot(before, after, 32)).toBe(true);
  expect(canRetainUndoSnapshot(before, after)).toBe(true);
  expect(HISTORY_ASSET_BYTES).toBe(128 * 1024 * 1024);
  const stillLive = {
    ...after,
    multisampleFiles: [{ ...sample, rootNote: 60, loopStart: 0, loopEnd: original.duration }],
  };
  expect(canRetainUndoSnapshot(before, stillLive, 0)).toBe(true);
});
