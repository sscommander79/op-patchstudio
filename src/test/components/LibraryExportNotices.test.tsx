import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPage } from '../../components/library/LibraryPage';
import { NotificationSystem } from '../../components/common/NotificationSystem';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { indexedDB, type PresetSummary } from '../../utils/indexedDB';
import * as batchExports from '../../utils/libraryBatchExport';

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
  vi.spyOn(batchExports, 'preflightSavedPreset').mockResolvedValue({ warnings: [], errors: [] });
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
  vi.restoreAllMocks();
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
