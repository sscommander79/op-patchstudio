import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { useAudioImport } from '../../components/common/AudioImportContext';
import { useFileUpload } from '../../hooks/useFileUpload';
import { audioContextManager } from '../../utils/audioContext';
import { reviewWav } from '../fixtures/nativeReviewAudio';
import { resampledImportNotice } from '../../utils/sampleRateStatus';
import { serializeProject, deserializeProject } from '../../utils/projectSerialization';
import { exportProjectArchive, importProjectArchive } from '../../utils/projectArchive';

type Route = 'provider' | 'drum hook' | 'multisample hook';
function Harness({ route }: { route: Route }) {
  const upload = useFileUpload();
  const intake = useAudioImport();
  const { state } = useAppContext();
  const samples =
    route === 'multisample hook'
      ? state.multisampleFiles
      : state.drumSamples.filter((s) => s.isLoaded);
  return (
    <>
      {upload.resampleConsentDialog}
      <button
        onClick={() => {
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
          if (route === 'provider')
            intake?.beginFiles([file], { instrument: 'drum', drumPads: [0] });
          else if (route === 'drum hook') void upload.handleDrumSampleUpload(file, 0);
          else void upload.handleMultisampleUpload(file, 60);
        }}
      >
        Import low
      </button>
      <button
        onClick={() =>
          void (async () => {
            const { session, samples: saved } = serializeProject(state);
            const restored = await deserializeProject(
              session,
              async (id) => saved.find((s) => s.id === id) ?? null,
            );
            const archived = await importProjectArchive(await exportProjectArchive(state));
            const restoredSamples =
              route === 'multisample hook' ? restored.multisampleFiles : restored.drumSamples;
            const archivedSamples =
              route === 'multisample hook' ? archived.multisampleFiles : archived.drumSamples;
            screen.getByTestId('persisted').textContent = JSON.stringify(
              [restoredSamples[0], archivedSamples[0]].map((s) => ({
                original: s.originalSampleRate,
                decoded: s.audioBuffer?.sampleRate,
                resampled: s.resampled,
                notice: Boolean(resampledImportNotice(s)),
              })),
            );
          })()
        }
      >
        Save and reload
      </button>
      <output data-testid="samples">
        {JSON.stringify(
          samples.map((s) => ({
            original: s.originalSampleRate,
            decoded: s.audioBuffer?.sampleRate,
            resampled: s.resampled,
            notice: Boolean(resampledImportNotice(s)),
          })),
        )}
      </output>
      <output data-testid="persisted" />
    </>
  );
}
afterEach(async () => {
  vi.restoreAllMocks();
  await audioContextManager.closeAudioContext();
  audioContextManager.setFactory();
});
it.each(['provider', 'drum hook', 'multisample hook'] as const)(
  '%s requests low-rate consent and preserves accepted metadata',
  async (route) => {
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
    render(
      <AppContextProvider>
        <AudioImportProvider>
          <MultisampleRootChoiceProvider>
            <Harness route={route} />
          </MultisampleRootChoiceProvider>
        </AudioImportProvider>
      </AppContextProvider>,
    );
    fireEvent.click(screen.getByText('Import low'));
    await screen.findByRole('button', { name: 'Import resampled' });
    expect(screen.getByTestId('samples').textContent).toBe('[]');
    expect(deviceDecode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.getByTestId('samples').textContent).toBe('[]');
    expect(deviceDecode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Import low'));
    fireEvent.click(await screen.findByRole('button', { name: 'Import resampled' }));
    if (route === 'provider')
      fireEvent.click(await screen.findByRole('button', { name: 'Add selected sounds' }));
    const expected = { original: 4000, decoded: 48000, resampled: true, notice: true };
    await waitFor(() =>
      expect(screen.getByTestId('samples').textContent).toBe(JSON.stringify([expected])),
    );
    fireEvent.click(screen.getByText('Save and reload'));
    await waitFor(() =>
      expect(screen.getByTestId('persisted').textContent).toBe(
        JSON.stringify([expected, expected]),
      ),
    );
  },
);
