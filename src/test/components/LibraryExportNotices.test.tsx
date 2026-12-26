import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPage } from '../../components/library/LibraryPage';
import { NotificationSystem } from '../../components/common/NotificationSystem';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { indexedDB, type PresetSummary } from '../../utils/indexedDB';
import { downloadBlob } from '../../utils/patchGeneration';
import * as batchExports from '../../utils/libraryBatchExport';
import * as libraryUtils from '../../utils/libraryUtils';
import { defaultDrumSettings, defaultMultisampleSettings } from '../../utils/defaultSettings';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { checkedPreset } from '../utils/testHelpers';

// The queue card, the page's live region and the controls, with the real provider and host.
vi.mock('../../utils/indexedDB', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/indexedDB')>();
  return {
    ...actual,
    indexedDB: {
      getPresetSummaries: vi.fn(),
      getLibraryCollections: vi.fn(async () => []),
      getPreset: vi.fn(),
    },
  };
});
vi.mock('../../utils/patchGeneration', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/patchGeneration')>()),
  downloadBlob: vi.fn(),
}));

const PRESETS = ['A', 'B', 'C', 'D'].map((name, index) => ({
  id: `preset-${name}`,
  name: `Kit ${name}`,
  type: 'drum' as const,
  createdAt: index + 1,
  updatedAt: 10 - index,
  isFavorite: false,
  sampleCount: 1,
  hasPreview: false,
})) as unknown as PresetSummary[];

let renders: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];

beforeEach(() => {
  renders = [];
  vi.mocked(indexedDB.getPresetSummaries).mockResolvedValue(PRESETS);
  vi.mocked(indexedDB.getPreset).mockImplementation(
    async (id) => (PRESETS.find((preset) => preset.id === id) ?? null) as never,
  );
  vi.spyOn(batchExports, 'prepareSavedPreset').mockResolvedValue(checkedPreset([]));
  vi.spyOn(batchExports, 'renderSavedPreset').mockImplementation(
    () =>
      new Promise((resolve, reject) =>
        renders.push({ resolve: () => resolve(new Blob()), reject }),
      ),
  );
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(downloadBlob).mockClear();
});

function Studio() {
  const { state, dispatch } = useAppContext();
  useEffect(() => dispatch({ type: 'SET_TAB', payload: 'library' }), [dispatch]);
  return (
    <>
      <LibraryPage />
      <NotificationSystem
        notifications={state.notifications}
        onDismiss={(id) => dispatch({ type: 'REMOVE_NOTIFICATION', payload: id })}
      />
    </>
  );
}

const download = (name: string) =>
  fireEvent.click(screen.getByRole('button', { name: `Download ${name}` }));
const liveText = () => document.querySelector('.studio-library-queue-notice')!.textContent;
const region = () => screen.getByRole('region', { name: 'Notifications' });
const cards = () => Array.from(region().querySelectorAll('[data-notification-type]'));
const started = (count: number) => waitFor(() => expect(renders).toHaveLength(count));

it('keeps the current queue message first and quiet above lasting failures', async () => {
  render(
    <AppContextProvider>
      <Studio />
    </AppContextProvider>,
  );
  await screen.findByText('Kit A');
  for (const [count, name] of ['Kit A', 'Kit B'].entries()) {
    download(name);
    await started(count + 1);
    await act(async () => renders[count].reject(new Error('encoder broke')));
  }
  download('Kit C');
  await started(3);
  download('Kit D');
  const [first, ...rest] = cards();
  expect(rest.filter((card) => card.textContent?.includes('Download failed'))).toHaveLength(2);
  expect(first).toHaveTextContent(liveText()!);
  expect(first).toHaveTextContent('“Kit D” will download when the current export finishes.');
  expect(first).toHaveAttribute('aria-live', 'off');
  expect(first.closest('[data-notification-stack]')).toBeNull();
  expect(rest.every((card) => card.closest('[data-notification-stack]'))).toBe(true);

  download('Kit C');
  expect(cards()[0]).toHaveTextContent('“Kit C” is already being prepared. It will download once.');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
  expect(cards()[0]).toHaveTextContent('Canceling “Kit C”.');
  expect(liveText()).toBe('Canceling “Kit C”.');
  expect(document.body).not.toHaveTextContent('will download once');
});

const open = async () => {
  render(
    <AppContextProvider>
      <Studio />
    </AppContextProvider>,
  );
  await screen.findByText('Kit A');
};
const card = (title: string) =>
  screen.queryByRole('button', { name: `Dismiss ${title} notification` });
const later = (milliseconds: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(milliseconds);
  });
const finish = (index: number) => act(async () => renders[index].resolve());

it('keeps a true promise on screen for as long as it is true', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await open();
  download('Kit A');
  await started(1);
  await act(async () => renders[0].reject(new Error('encoder broke')));
  download('Kit B');
  await started(2);
  download('Kit C');
  await later(30_000);
  expect(card('Download waiting')).toBeInTheDocument();
  expect(cards()[0]).toHaveTextContent('“Kit C” will download when the current export finishes.');
});

it('keeps a dismissed card away through progress and a rename', async () => {
  let progress: (() => void) | undefined;
  vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
    (_presets, options) =>
      new Promise(() => {
        progress = () => options?.onProgress?.({ completed: 1, total: 1, name: 'Kit A' });
      }),
  );
  await open();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Select Kit A' }));
  fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
  await waitFor(() => expect(progress).toBeDefined());
  download('Kit B');
  fireEvent.click(card('Download waiting')!);
  act(() => progress!());
  vi.mocked(indexedDB.getPresetSummaries).mockResolvedValue(
    PRESETS.map((preset) => (preset.id === 'preset-B' ? { ...preset, name: 'Kit New' } : preset)),
  );
  await act(async () => {
    window.dispatchEvent(new Event('library-refresh'));
  });
  expect(screen.getByRole('list', { name: 'Waiting downloads' })).toHaveTextContent('Kit New');
  expect(card('Download waiting')).not.toBeInTheDocument();
  download('Kit New');
  expect(card('Download waiting')).toBeInTheDocument();
});

it('ends a cancellation message by itself, on the card and on the page', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await open();
  download('Kit A');
  download('Kit B');
  await started(1);
  fireEvent.click(screen.getByRole('button', { name: /^Cancel waiting download of Kit B/ }));
  await finish(0);
  expect(card('Waiting download canceled')).toBeInTheDocument();
  expect(liveText()).toBe('Canceled the waiting download of “Kit B”.');
  await later(5000);
  expect(card('Waiting download canceled')).not.toBeInTheDocument();
  expect(liveText()).toBe('');
});

it('downloads nothing from before a persisted pagehide and works on return', async () => {
  await open();
  download('Kit A');
  download('Kit B');
  await started(1);
  act(() => {
    window.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
  });
  await finish(0);
  expect(renders).toHaveLength(1);
  expect(downloadBlob).not.toHaveBeenCalled();
  expect(screen.queryByRole('list', { name: 'Waiting downloads' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cancel export' })).not.toBeInTheDocument();
  expect(card('Download canceled')).toBeInTheDocument();
  download('Kit B');
  await started(2);
  await finish(1);
  expect(downloadBlob).toHaveBeenCalledTimes(1);
});

it('gives each notice its own id, even within one clock tick', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1_000);
  await open();
  download('Kit A');
  await started(1);
  await finish(0);
  download('Kit B');
  await started(2);
  await act(async () => renders[1].reject(new Error('encoder broke')));
  fireEvent.click(card('Download requested')!);
  expect(card('Download failed')).toBeInTheDocument();
});

/** How many live regions speak this text, following each element's nearest setting. */
function spoken(text: RegExp) {
  const regions = new Set<Element>();
  document.body.querySelectorAll('*').forEach((element) => {
    const own = text.test(element.textContent ?? '');
    if (!own || Array.from(element.children).some((child) => text.test(child.textContent ?? '')))
      return;
    const region = element.closest('[aria-live], [role="alert"], [role="status"]');
    if (region && region.getAttribute('aria-live') !== 'off') regions.add(region);
  });
  return regions.size;
}

it('speaks a success and a failure from one region each', async () => {
  await open();
  download('Kit A');
  await started(1);
  await finish(0);
  expect(spoken(/Download requested for Kit A|asked to download "Kit A"/)).toBe(1);
  download('Kit B');
  await started(2);
  await act(async () => renders[1].reject(new Error('encoder broke')));
  expect(spoken(/encoder broke|Could not prepare “Kit B”/)).toBe(1);
});

it('does not let a press begun on a replaced card close its replacement', async () => {
  await open();
  download('Kit A');
  download('Kit B');
  await started(1);
  const pressed = card('Download waiting')!;
  // A newer message takes the card's place before the press is released.
  download('Kit B');
  expect(cards()[0]).toHaveTextContent('“Kit B” is already waiting to download.');
  fireEvent.click(pressed);
  expect(card('Download waiting')).toBeInTheDocument();
  fireEvent.click(card('Download waiting')!);
  expect(card('Download waiting')).not.toBeInTheDocument();
});

it('decodes a preset once for one download', async () => {
  vi.mocked(batchExports.prepareSavedPreset).mockRestore();
  vi.mocked(batchExports.renderSavedPreset).mockRestore();
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  vi.mocked(indexedDB.getPreset).mockResolvedValue({
    ...PRESETS[0],
    data: {
      drumSettings: defaultDrumSettings,
      multisampleSettings: defaultMultisampleSettings,
      multisampleFiles: [],
      drumSamples: [
        {
          originalIndex: 0,
          name: 'kick.wav',
          file: new File(['source'], 'kick.wav'),
          audioBlob: encodeStoredAudio(audio),
          originalBitDepth: 16,
          originalSampleRate: 44100,
          originalChannels: 1,
          isAssigned: true,
          assignedKey: 0,
          inPoint: 0,
          outPoint: audio.duration,
        },
      ],
    },
  } as never);
  const decode = vi.spyOn(libraryUtils, 'deserializeLibraryPreset');
  await open();
  download('Kit A');
  await waitFor(() => expect(downloadBlob).toHaveBeenCalledTimes(1));
  expect(vi.mocked(downloadBlob).mock.calls[0][1]).toBe('Kit A.preset.zip');
  expect(decode).toHaveBeenCalledTimes(1);
});
