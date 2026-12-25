import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LibraryPage } from '../../components/library/LibraryPage';
import { NotificationSystem } from '../../components/common/NotificationSystem';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { indexedDB, type PresetSummary } from '../../utils/indexedDB';
import { downloadBlob } from '../../utils/patchGeneration';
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

const status = () => screen.queryByRole('status', { name: 'Library export status' });
const button = (name: string) => screen.getByRole('button', { name: `Download ${name}` });

it('moves nothing under a press that is held while an export ends, and counts it', async () => {
  await open();
  download('Kit A');
  await started(1);
  fireEvent.pointerDown(button('Kit B'), { button: 0 });
  // The link that downloads the file is clicked by the page itself, which ends no press.
  fireEvent.click(document.body);
  await finish(0);
  expect(downloadBlob).toHaveBeenCalledTimes(1);
  expect(status()).toHaveTextContent('Preparing “Kit A”…');
  expect(screen.getByRole('button', { name: 'Cancel export' })).toBeVisible();
  expect(card('Download requested')).toBeNull();
  fireEvent.pointerUp(button('Kit B'), { button: 0 });
  download('Kit B');
  await started(2);
  expect(status()).toHaveTextContent('Preparing “Kit B”…');
  expect(card('Download requested')).toBeVisible();
});

it('shows the end of an export before anything can be pressed', async () => {
  await open();
  download('Kit A');
  await started(1);
  // As in a browser, where React would paint in a later task and a press could come in between.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  try {
    renders[0].resolve();
    for (let step = 0; step < 50; step++) await Promise.resolve();
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    expect(status()).toHaveTextContent('Download requested for Kit A.');
    expect(card('Download requested')).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('goes on to the waiting download while something is pressed', async () => {
  await open();
  download('Kit A');
  await started(1);
  download('Kit B');
  fireEvent.pointerDown(button('Kit C'), { button: 0 });
  await finish(0);
  await started(2);
  expect(status()).toHaveTextContent('Preparing “Kit A”…');
  fireEvent.pointerCancel(button('Kit C'));
  expect(status()).toHaveTextContent('Preparing “Kit B”…');
  expect(liveText()).toContain('Starting the waiting download of “Kit B”.');
});

it.each(['a press that becomes no click', 'a window that loses the focus', 'a context menu'])(
  'shows what it held back after %s',
  async (end) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await open();
    download('Kit A');
    await started(1);
    fireEvent.pointerDown(button('Kit B'), { button: 0 });
    await finish(0);
    await later(5_000);
    expect(status()).toHaveTextContent('Preparing “Kit A”…');
    if (end === 'a window that loses the focus') fireEvent.blur(window);
    else if (end === 'a context menu') fireEvent.contextMenu(button('Kit B'));
    else {
      fireEvent.pointerUp(document.body, { button: 0 });
      await later(400);
    }
    expect(status()).toHaveTextContent('Download requested for Kit A.');
    expect(renders).toHaveLength(1);
  },
);
