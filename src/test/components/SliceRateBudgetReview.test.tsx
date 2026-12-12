import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SliceAudioModal } from '../../components/drum/SliceAudioModal';
import { initialState } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';
import { SLICE_LIMITS } from '../../utils/audioSlicing';
import { nativeAudioDecoder, NativeRateDecodeError } from '../../utils/nativeAudioDecoder';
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

async function withSmallDecodedLimit(run: () => Promise<void>) {
  const descriptor = Object.getOwnPropertyDescriptor(SLICE_LIMITS, 'decodedSourceBytes')!;
  Object.defineProperty(SLICE_LIMITS, 'decodedSourceBytes', { ...descriptor, value: 1800 });
  try {
    await run();
  } finally {
    Object.defineProperty(SLICE_LIMITS, 'decodedSourceBytes', descriptor);
  }
}
it('admits a native slicer source under the header-rate budget even when 48 kHz would exceed it', async () => {
  await withSmallDecodedLimit(async () => {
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
    const file = new File(
      [reviewWav(Array.from({ length: 441 }, () => 16384))],
      'native-budget.wav',
    );
    const analyze = vi.fn(async (audio: AudioBuffer) => ({
      onsets: [0],
      ranges: [{ start: 0, end: audio.length }],
    }));
    render(
      <SliceAudioModal
        isOpen
        onClose={vi.fn()}
        request={{ kind: 'file', file }}
        existingSamples={initialState.drumSamples}
        projectAssets={[]}
        midiNoteMapping="C3"
        commitResult={undefined}
        analyzeAudio={analyze}
        onApply={vi.fn()}
      />,
    );
    await screen.findByText('Sound 1 of 1');
    expect(analyze.mock.calls[0][0].sampleRate).toBe(44100);
    expect(analyze.mock.calls[0][0].length).toBe(441);
    expect(deviceDecode).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('dialog', { name: 'Native sample rate unavailable' }),
    ).not.toBeInTheDocument();
  });
});
it('refuses a consented slicer fallback over the device-rate budget before fallback decoding', async () => {
  await withSmallDecodedLimit(async () => {
    const deviceDecode = vi.fn(
      async () => new AudioBuffer({ numberOfChannels: 1, length: 480, sampleRate: 48000 }),
    );
    audioContextManager.setFactory({
      createContext: () =>
        ({
          sampleRate: 48000,
          state: 'running',
          close: vi.fn(),
          decodeAudioData: deviceDecode,
        }) as unknown as AudioContext,
    });
    vi.spyOn(nativeAudioDecoder, 'decode').mockRejectedValue(
      new NativeRateDecodeError(44100, new Error('Injected native limitation')),
    );
    const apply = vi.fn();
    const file = new File(
      [reviewWav(Array.from({ length: 441 }, () => 16384))],
      'fallback-budget.wav',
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
    fireEvent.click(within(consent).getByRole('button', { name: 'Import resampled' }));
    await screen.findByText('Decoded source exceeds the 64 MiB slicing limit at the decode rate');
    expect(deviceDecode).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(screen.queryByText('Sound 1 of 1')).not.toBeInTheDocument();
  });
});
