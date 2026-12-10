import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SliceAudioModal } from '../../components/drum/SliceAudioModal';
import { initialState } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';
import { reviewWav } from '../fixtures/nativeReviewAudio';
const player = vi.hoisted(() => ({ playWithADSR: vi.fn(), releaseNote: vi.fn() }));
vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => player }));
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it('offers low-rate slicer consent and cancels without decoding or applying', async () => {
  const deviceDecode = vi.fn();
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: deviceDecode,
      }) as unknown as AudioContext,
  });
  const apply = vi.fn();
  const file = new File(
    [
      reviewWav(
        Array.from({ length: 400 }, () => 0),
        16,
        1,
        1,
        4000,
      ),
    ],
    'low.wav',
  );
  render(
    <SliceAudioModal
      isOpen
      onClose={vi.fn()}
      request={{ kind: 'file', file }}
      existingSamples={initialState.drumSamples}
      projectAssets={[]}
      midiNoteMapping="C3"
      commitResult={undefined}
      analyzeAudio={async (audio) => ({ onsets: [0], ranges: [{ start: 0, end: audio.length }] })}
      onApply={apply}
    />,
  );
  const consent = await screen.findByRole('dialog', { name: 'Native sample rate unavailable' });
  expect(deviceDecode).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(within(consent).getByRole('button', { name: 'Cancel' }));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(deviceDecode).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
  expect(screen.queryByText('Sound 1 of 1')).not.toBeInTheDocument();
});
