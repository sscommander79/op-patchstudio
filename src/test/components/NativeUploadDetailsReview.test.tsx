import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { useFileUpload } from '../../hooks/useFileUpload';
import { audioContextManager } from '../../utils/audioContext';
import { nativeAudioDecoder, NativeRateDecodeError } from '../../utils/nativeAudioDecoder';
import { reviewWav } from '../fixtures/nativeReviewAudio';

function Harness({ instrument }: { instrument: 'drum' | 'multisample' }) {
  const upload = useFileUpload();
  const { state } = useAppContext();
  const samples =
    instrument === 'drum' ? state.drumSamples.filter((s) => s.isLoaded) : state.multisampleFiles;
  return (
    <>
      {upload.resampleConsentDialog}
      <button
        onClick={() => {
          const file = new File([reviewWav([0, 16384])], 'fallback.wav');
          void (instrument === 'drum'
            ? upload.handleDrumSampleUpload(file, 0)
            : upload.handleMultisampleUpload(file, 60));
        }}
      >
        Upload fallback
      </button>
      <button
        onClick={() =>
          void upload.handleMultisampleUpload(
            new File([reviewWav([0, 0], 16, 1, 1, 48000)], 'next.wav'),
            59,
          )
        }
      >
        Upload next
      </button>
      <output data-testid="samples">
        {JSON.stringify(
          samples.map((sample) => ({
            name: sample.name,
            resampled: sample.resampled,
            decodedSampleRate: sample.decodedSampleRate,
            originalSampleRate: sample.originalSampleRate,
          })),
        )}
      </output>
    </>
  );
}
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
  });
}
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each([
  ['drum', 'Cancel'],
  ['drum', 'Import resampled'],
  ['multisample', 'Cancel'],
  ['multisample', 'Import resampled'],
] as const)(
  '%s upload honors %s with full metadata and FIFO cancellation release',
  async (instrument, decision) => {
    const decode = nativeAudioDecoder.decode;
    vi.spyOn(nativeAudioDecoder, 'decode').mockImplementation((bytes, header) => {
      if (header.sampleRate === 44100)
        return Promise.reject(new NativeRateDecodeError(44100, new Error('UI-layer injection')));
      return decode(bytes, header);
    });
    const deviceDecode = vi.fn(
      async () => new AudioBuffer({ numberOfChannels: 1, length: 2, sampleRate: 48000 }),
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
    render(
      <AppContextProvider>
        <MultisampleRootChoiceProvider>
          <Harness instrument={instrument} />
        </MultisampleRootChoiceProvider>
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByText('Upload fallback'));
    await screen.findByRole('button', { name: 'Import resampled' });
    expect(screen.getByTestId('samples').textContent).toBe('[]');
    expect(deviceDecode).not.toHaveBeenCalled();
    if (instrument === 'multisample') {
      fireEvent.click(screen.getByText('Upload next'));
      await flush();
      expect(screen.getByTestId('samples').textContent).toBe('[]');
    }
    fireEvent.click(screen.getByRole('button', { name: decision, exact: true }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await flush();
    if (decision === 'Cancel') {
      expect(deviceDecode).not.toHaveBeenCalled();
      if (instrument === 'drum') expect(screen.getByTestId('samples').textContent).toBe('[]');
      else
        await waitFor(() =>
          expect(JSON.parse(screen.getByTestId('samples').textContent!)).toEqual([
            {
              name: 'next.wav',
              resampled: false,
              decodedSampleRate: 48000,
              originalSampleRate: 48000,
            },
          ]),
        );
    } else {
      await waitFor(() =>
        expect(JSON.parse(screen.getByTestId('samples').textContent!)[0]).toEqual({
          name: 'fallback.wav',
          resampled: true,
          decodedSampleRate: 48000,
          originalSampleRate: 44100,
        }),
      );
      if (instrument === 'multisample')
        expect(
          JSON.parse(screen.getByTestId('samples').textContent!).map(
            (s: { name: string }) => s.name,
          ),
        ).toEqual(['fallback.wav', 'next.wav']);
    }
  },
);
