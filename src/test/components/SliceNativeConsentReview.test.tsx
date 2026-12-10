import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SliceAudioModal } from '../../components/drum/SliceAudioModal';
import { initialState } from '../../context/AppContext';
import { audioContextManager } from '../../utils/audioContext';
import { nativeAudioDecoder, NativeRateDecodeError } from '../../utils/nativeAudioDecoder';
import { type PreparedSliceApplication } from '../../utils/audioSlicing';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import { reviewWav } from '../fixtures/nativeReviewAudio';
import { prepareAudioImportFiles } from '../../utils/audioImport';

const player = vi.hoisted(() => ({ playWithADSR: vi.fn(), releaseNote: vi.fn() }));
vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => player }));
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
it.each(['Cancel', 'Import resampled'])(
  'slicer waits for %s then preserves both rates in every committed slice',
  async (decision) => {
    const bytes = reviewWav(Array.from({ length: 4410 }, () => 16384));
    const file = new File([bytes], 'slice.wav', { type: 'audio/wav' });
    const deviceDecode = vi.fn(
      async () => new AudioBuffer({ numberOfChannels: 1, length: 4800, sampleRate: 48000 }),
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
      new NativeRateDecodeError(44100, new Error('Injected native failure')),
    );
    const applied: PreparedSliceApplication[] = [];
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
        onApply={(_id, value) => applied.push(value)}
      />,
    );
    const consent = await screen.findByRole('dialog', { name: 'Native sample rate unavailable' });
    expect(deviceDecode).not.toHaveBeenCalled();
    expect(applied).toEqual([]);
    fireEvent.click(within(consent).getByRole('button', { name: decision }));
    await settle();
    if (decision === 'Cancel') {
      expect(deviceDecode).not.toHaveBeenCalled();
      expect(applied).toEqual([]);
      expect(screen.queryByText('Sound 1 of 1')).not.toBeInTheDocument();
    } else {
      await screen.findByText('Sound 1 of 1');
      fireEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
      fireEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
      await waitFor(() => expect(applied).toHaveLength(1));
      const samples = applied[0].actions.flatMap((action) =>
        action.type === 'STORE_DRUM_SAMPLE_ASSET' ? [action.payload.sample] : [],
      );
      expect(samples).toHaveLength(2);
      for (const sample of samples) {
        expect(sample).toMatchObject({
          resampled: true,
          originalSampleRate: 44100,
          decodedSampleRate: 48000,
        });
        expect(resampledImportNotice(sample)).toMatch(/original 44100 Hz; decoded 48000 Hz/);
      }
    }
  },
);
it('budgets native import at its header rate and only consented fallback at the device rate', async () => {
  const file = new File([reviewWav(Array.from({ length: 441 }, () => 0))], 'budget.wav');
  audioContextManager.setFactory({
    createContext: () =>
      ({ sampleRate: 48000, state: 'running', close: vi.fn() }) as unknown as AudioContext,
  });
  const native = await prepareAudioImportFiles(
    [{ id: 'budget', path: file.name, file }],
    'drum',
    0,
    'C3',
    undefined,
    undefined,
    undefined,
    { maxDecodedBytes: 1800 },
  );
  expect(native.assets).toHaveLength(1);
  expect(native.excess).toEqual([]);
  const fallback = await prepareAudioImportFiles(
    [{ id: 'budget', path: file.name, file }],
    'drum',
    0,
    'C3',
    undefined,
    undefined,
    undefined,
    { maxDecodedBytes: 1800, allowResampled: true },
  );
  expect(fallback.assets).toEqual([]);
  expect(fallback.excess[0].reason).toMatch(/decoded-audio project limit/);
});

it('accepts a 4000 Hz slicing source at 48000 Hz and preserves original rate and decoded provenance', async () => {
  const file = new File(
    [
      reviewWav(
        Array.from({ length: 400 }, () => 16384),
        16,
        1,
        1,
        4000,
      ),
    ],
    'low.wav',
  );
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: async () =>
          new AudioBuffer({ numberOfChannels: 1, length: 4800, sampleRate: 48000 }),
      }) as unknown as AudioContext,
  });
  expect((await audioContextManager.getAudioContext()).sampleRate).toBe(48000);
  const analyzed: AudioBuffer[] = [];
  const applied: PreparedSliceApplication[] = [];
  render(
    <SliceAudioModal
      isOpen
      onClose={vi.fn()}
      request={{ kind: 'file', file }}
      existingSamples={initialState.drumSamples}
      projectAssets={[]}
      midiNoteMapping="C3"
      commitResult={undefined}
      analyzeAudio={async (audio) => {
        analyzed.push(audio);
        return { onsets: [0], ranges: [{ start: 0, end: audio.length }] };
      }}
      onApply={(_id, value) => applied.push(value)}
    />,
  );
  const consent = await screen.findByRole('dialog', { name: 'Native sample rate unavailable' });
  expect(analyzed).toEqual([]);
  fireEvent.click(within(consent).getByRole('button', { name: 'Import resampled' }));
  await screen.findByText('Sound 1 of 1');
  expect(analyzed).toHaveLength(1);
  expect(analyzed[0].sampleRate).toBe(48000);
  expect(screen.getByText(/Resampled import.*original 4000 Hz; decoded 48000 Hz/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
  await waitFor(() => expect(applied).toHaveLength(1));
  const slices = applied[0].actions.flatMap((action) =>
    action.type === 'STORE_DRUM_SAMPLE_ASSET' && action.payload.sample.sliceProvenance
      ? [action.payload.sample]
      : [],
  );
  expect(slices).toHaveLength(1);
  expect(slices[0]).toMatchObject({
    originalSampleRate: 4000,
    decodedSampleRate: 48000,
    resampled: true,
    sliceProvenance: { sourceSampleRate: 48000 },
  });
  expect(slices[0].audioBuffer?.sampleRate).toBe(48000);
});
