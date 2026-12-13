import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useFileUpload } from '../../hooks/useFileUpload';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { nativeAudioDecoder, NativeRateDecodeError } from '../../utils/nativeAudioDecoder';
import { audioContextManager } from '../../utils/audioContext';
import { sineWav } from '../fixtures/nativeRateAudio';
import { File as NodeFile, Blob as NodeBlob } from 'node:buffer';
function Harness() {
  const upload = useFileUpload();
  const { state } = useAppContext();
  return (
    <>
      {upload.resampleConsentDialog}
      <button
        onClick={() => void upload.handleDrumSampleUpload(new File([sineWav()], 'sine.wav'), 0)}
      >
        Upload fallback
      </button>
      <output>{state.drumSamples.filter((s) => s.isLoaded).length}</output>
    </>
  );
}
beforeEach(async () => {
  vi.stubGlobal('File', NodeFile);
  vi.stubGlobal('Blob', NodeBlob);
  const Original = globalThis.AudioBuffer as unknown as new (
    c: number,
    l: number,
    r: number,
  ) => AudioBuffer;
  vi.stubGlobal(
    'AudioBuffer',
    class extends Original {
      constructor(o: AudioBufferOptions) {
        super(o.numberOfChannels ?? 1, o.length, o.sampleRate);
      }
    },
  );
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory({
    createContext: () =>
      ({
        sampleRate: 48000,
        state: 'running',
        close: vi.fn(),
        decodeAudioData: async () =>
          new AudioBuffer({ numberOfChannels: 1, length: 48000, sampleRate: 48000 }),
      }) as unknown as AudioContext,
  });
  vi.spyOn(nativeAudioDecoder, 'decode').mockRejectedValue(
    new NativeRateDecodeError(44100, new Error('Injected failure')),
  );
});
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
  vi.unstubAllGlobals();
});
it.each(['Import resampled', 'Cancel'])('fallback hook waits for %s', async (decision) => {
  render(
    <AppContextProvider>
      <MultisampleRootChoiceProvider>
        <Harness />
      </MultisampleRootChoiceProvider>
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByText('Upload fallback'));
  await screen.findByRole('button', { name: 'Import resampled' });
  expect(screen.getByRole('status').textContent).toBe('0');
  fireEvent.click(screen.getByRole('button', { name: decision }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
  });
  expect(screen.getByRole('status').textContent).toBe(decision === 'Cancel' ? '0' : '1');
});
