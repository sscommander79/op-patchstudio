import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { useFileUpload } from '../../hooks/useFileUpload';
import { audioContextManager } from '../../utils/audioContext';
import { reviewWav } from '../fixtures/nativeReviewAudio';
function Harness({ file }: { file: File }) {
  const upload = useFileUpload();
  const { state } = useAppContext();
  return (
    <>
      {upload.resampleConsentDialog}
      <button onClick={() => void upload.handleDrumSampleUpload(file, 0)}>Drop file</button>
      <output data-testid="loaded">{state.drumSamples.filter((s) => s.isLoaded).length}</output>
      <output data-testid="error">{state.error}</output>
    </>
  );
}
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it('refuses oversized consented drop-zone expansion before the fallback decoder runs', async () => {
  const frames = 2_796_203;
  const bytes = new Uint8Array(44 + frames * 2);
  bytes.set(new Uint8Array(reviewWav([0, 0], 16, 1, 1, 4000)));
  const view = new DataView(bytes.buffer);
  view.setUint32(4, bytes.length - 8, true);
  view.setUint32(40, frames * 2, true);
  const deviceDecode = vi.fn(
    async () => new AudioBuffer({ numberOfChannels: 1, length: 1, sampleRate: 48000 }),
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
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <AppContextProvider>
      <MultisampleRootChoiceProvider>
        <Harness file={new File([bytes], 'large-low.wav')} />
      </MultisampleRootChoiceProvider>
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByText('Drop file'));
  fireEvent.click(await screen.findByRole('button', { name: 'Import resampled' }));
  await waitFor(() =>
    expect(screen.getByTestId('error')).toHaveTextContent('128 MiB decoded-audio project limit'),
  );
  expect(deviceDecode).not.toHaveBeenCalled();
  expect(screen.getByTestId('loaded').textContent).toBe('0');
});
