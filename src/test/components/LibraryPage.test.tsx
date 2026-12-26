import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within, cleanup } from '@testing-library/react';
import { LibraryPage } from '../../components/library/LibraryPage';
import { indexedDB } from '../../utils/indexedDB';
import { sessionStorageIndexedDB } from '../../utils/sessionStorageIndexedDB';
import {
  generateDrumPatch,
  generateMultisamplePatch,
  downloadBlob,
} from '../../utils/patchGeneration';
import type { LibraryPreset } from '../../utils/libraryUtils';
import { AUDIO_CONSTANTS } from '../../utils/constants';
import { encodeStoredAudio } from '../../utils/storedAudio';
import type { PresetSummary } from '../../utils/indexedDB';
import * as batchExports from '../../utils/libraryBatchExport';
import { checkedPreset } from '../utils/testHelpers';
import { projectEditIdentityMatches } from '../../utils/projectEditIdentity';

const stableDispatch = vi.hoisted(() => vi.fn());
let sessionInProgress = false;

// Mock dependencies
vi.mock('../../utils/indexedDB', () => ({
  indexedDB: {
    add: vi.fn(),
    get: vi.fn(),
    update: vi.fn(),
    updatePresetMetadata: vi.fn(),
    delete: vi.fn(),
    getAll: vi.fn(),
    getPresetSummaries: vi.fn(),
    getByIndex: vi.fn(),
    getLibraryCollections: vi.fn(),
    createLibraryCollection: vi.fn(),
    changeLibraryCollection: vi.fn(),
    deleteLibraryCollection: vi.fn(),
    deletePresetFromLibrary: vi.fn(),
    deletePresetsFromLibrary: vi.fn(),
    getPreset: vi.fn(),
  },
  STORES: {
    PRESETS: 'presets',
    SESSIONS: 'sessions',
    SAMPLES: 'samples',
    METADATA: 'metadata',
  },
}));
vi.mock('../../utils/projectEditIdentity', () => ({
  captureProjectEditIdentity: vi.fn(() => ({})),
  projectEditIdentityMatches: vi.fn(() => true),
}));

vi.mock('../../utils/sessionStorageIndexedDB', () => ({
  sessionStorageIndexedDB: {
    markSessionAsSavedToLibrary: vi.fn(),
    resetSavedToLibraryFlag: vi.fn(),
  },
}));

vi.mock('../../utils/patchGeneration', () => ({
  generateDrumPatch: vi.fn(),
  generateMultisamplePatch: vi.fn(),
  downloadBlob: vi.fn(),
}));

vi.mock('../../context/AppContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../context/AppContext')>()),
  useAppContext: () => ({
    state: {
      currentTab: 'library',
      drumSettings: {
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        presetName: 'Test Drum Kit',
        normalize: false,
        normalizeLevel: AUDIO_CONSTANTS.DRUM_NORMALIZATION_LEVEL,
        presetSettings: {
          playmode: 'poly',
          transpose: 0,
          velocity: 20,
          volume: 69,
          width: 0,
        },
        renameFiles: false,
        filenameSeparator: ' ',
      },
      multisampleSettings: {
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        presetName: 'Test Multisample',
        normalize: false,
        normalizeLevel: AUDIO_CONSTANTS.MULTISAMPLE_NORMALIZATION_LEVEL,
        cutAtLoopEnd: false,
        gain: 0,
        loopEnabled: true,
        loopOnRelease: true,
        renameFiles: false,
        filenameSeparator: ' ',
      },
      drumSamples: sessionInProgress ? [{ isLoaded: true }] : [],
      multisampleFiles: [],
      selectedMultisample: null,
      isDrumKeyboardPinned: false,
      isMultisampleKeyboardPinned: false,
      isLoading: false,
      error: null,
      notifications: [],
      importedDrumPreset: null,
      importedMultisamplePreset: null,
      isSessionRestorationModalOpen: false,
      sessionInfo: null,
    },
    dispatch: stableDispatch,
  }),
}));

// Mock AudioContext
const mockAudioContext = {
  decodeAudioData: vi.fn(() => Promise.resolve({})),
  sampleRate: 44100,
};

// Mock window.AudioContext
Object.defineProperty(window, 'AudioContext', {
  value: vi.fn(() => mockAudioContext),
  writable: true,
});

Object.defineProperty(window, 'webkitAudioContext', {
  value: vi.fn(() => mockAudioContext),
  writable: true,
});

// Mock window.innerWidth
Object.defineProperty(window, 'innerWidth', {
  value: 1280,
  writable: true,
});

describe('LibraryPage', () => {
  const mockIndexedDB = vi.mocked(indexedDB);
  const mockSessionStorage = vi.mocked(sessionStorageIndexedDB);
  const mockGenerateDrumPatch = vi.mocked(generateDrumPatch);
  const mockGenerateMultisamplePatch = vi.mocked(generateMultisamplePatch);
  const mockDownloadBlob = vi.mocked(downloadBlob);

  const mockPresets: Array<LibraryPreset & PresetSummary> = [
    {
      id: 'preset-1',
      name: 'Drum Kit 1',
      type: 'drum',
      data: {
        drumSettings: {},
        drumSamples: [],
        multisampleSettings: {},
        multisampleFiles: [],
        importedDrumPreset: null,
        importedMultisamplePreset: null,
      },
      createdAt: Date.now() - 86400000, // 1 day ago
      updatedAt: Date.now() - 86400000,
      isFavorite: false,
      sampleCount: 8,
      hasPreview: false,
    },
    {
      id: 'preset-2',
      name: 'Multisample 1',
      type: 'multisample',
      data: {
        drumSettings: {},
        drumSamples: [],
        multisampleSettings: {},
        multisampleFiles: [],
        importedDrumPreset: null,
        importedMultisamplePreset: null,
      },
      createdAt: Date.now(),
      updatedAt: Date.now(),
      isFavorite: true,
      sampleCount: 12,
      hasPreview: false,
    },
    {
      id: 'preset-3',
      name: 'Drum Kit 2',
      type: 'drum',
      data: {
        drumSettings: {},
        drumSamples: [],
        multisampleSettings: {},
        multisampleFiles: [],
        importedDrumPreset: null,
        importedMultisamplePreset: null,
      },
      createdAt: Date.now() - 172800000, // 2 days ago
      updatedAt: Date.now() - 172800000,
      isFavorite: false,
      sampleCount: 16,
      hasPreview: false,
    },
  ];

  beforeEach(() => {
    window.innerWidth = 1280;
    vi.clearAllMocks();
    sessionInProgress = false;
    mockIndexedDB.getPresetSummaries.mockResolvedValue(mockPresets);
    mockIndexedDB.getLibraryCollections.mockResolvedValue([]);
    mockIndexedDB.getPreset.mockImplementation(
      async (id: string) => mockPresets.find((preset) => preset.id === id) ?? null,
    );
    mockSessionStorage.markSessionAsSavedToLibrary.mockResolvedValue(undefined);
    mockGenerateDrumPatch.mockResolvedValue(new Blob());
    mockGenerateMultisamplePatch.mockResolvedValue(new Blob());
    mockDownloadBlob.mockImplementation(() => {});
  });

  afterEach(() => {
    window.innerWidth = 1280;
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('switches to full-width cards when resized to a medium viewport', async () => {
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    expect(screen.getByRole('table')).toBeInTheDocument();
    act(() => {
      window.innerWidth = 820;
      window.dispatchEvent(new Event('resize'));
    });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText('Browse collections')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Preview first sample of Drum Kit 1' }),
    ).toBeInTheDocument();
  });

  describe('Loading Presets', () => {
    it('does not start a redundant delayed read after the initial library load', async () => {
      vi.useFakeTimers();
      render(<LibraryPage />);

      await act(async () => {
        await Promise.resolve();
        vi.advanceTimersByTime(100);
        await Promise.resolve();
      });

      expect(mockIndexedDB.getPresetSummaries).toHaveBeenCalledTimes(1);
      expect(mockIndexedDB.getAll).not.toHaveBeenCalled();
    });

    it('keeps the newest result when overlapping library reads finish out of order', async () => {
      let resolveInitial!: (value: PresetSummary[]) => void;
      let resolveRefresh!: (value: PresetSummary[]) => void;
      const initialRead = new Promise<PresetSummary[]>((resolve) => {
        resolveInitial = resolve;
      });
      const refreshRead = new Promise<PresetSummary[]>((resolve) => {
        resolveRefresh = resolve;
      });
      mockIndexedDB.getPresetSummaries
        .mockReturnValueOnce(initialRead)
        .mockReturnValueOnce(refreshRead);

      render(<LibraryPage />);
      act(() => window.dispatchEvent(new Event('library-refresh')));

      const newestPreset = { ...mockPresets[0], id: 'newest', name: 'Newest preset' };
      await act(async () => resolveRefresh([newestPreset]));
      expect(await screen.findByText('Newest preset')).toBeInTheDocument();

      await act(async () => resolveInitial(mockPresets));
      expect(screen.getByText('Newest preset')).toBeInTheDocument();
      expect(screen.queryByText('Drum Kit 1')).not.toBeInTheDocument();
    });

    it('does not warn about replacing an empty instrument when only the other instrument has sounds', async () => {
      sessionInProgress = true; // drum has sounds; multisample is empty
      render(<LibraryPage />);
      const preset = mockPresets.find((item) => item.type === 'multisample')!;
      await screen.findByText(preset.name);
      fireEvent.click(screen.getByRole('button', { name: `Load ${preset.name}` }));
      await waitFor(() =>
        expect(stableDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'RESTORE_LIBRARY',
            payload: expect.objectContaining({ mode: 'multisample' }),
          }),
        ),
      );
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('keeps the selected Load confirmation owned through a background refresh', async () => {
      sessionInProgress = true;
      let resolveRefresh!: (value: PresetSummary[]) => void;
      mockIndexedDB.getPresetSummaries.mockResolvedValueOnce(mockPresets).mockReturnValueOnce(
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
      );
      render(<LibraryPage />);
      await screen.findByText('Drum Kit 1');

      const row = screen.getByText('Drum Kit 1').closest('tr');
      if (!row) throw new Error('Drum Kit 1 row was not rendered');
      fireEvent.click(within(row).getByRole('button', { name: 'Load Drum Kit 1' }));
      expect(screen.getByRole('dialog')).toHaveTextContent('Drum Kit 1');
      act(() => window.dispatchEvent(new Event('library-refresh')));
      expect(screen.getByRole('dialog')).toHaveTextContent('Drum Kit 1');

      await act(async () =>
        resolveRefresh([{ ...mockPresets[1], id: 'replacement', name: 'Refreshed preset' }]),
      );
      expect(screen.getByRole('dialog')).toHaveTextContent('Drum Kit 1');
      expect(screen.getByText('Refreshed preset')).toBeInTheDocument();

      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));
      await waitFor(() =>
        expect(stableDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'RESTORE_LIBRARY',
            payload: expect.objectContaining({ mode: 'drum' }),
          }),
        ),
      );
    });

    it('rejects a corrupt saved preset type without restoring or navigating', async () => {
      mockIndexedDB.getPreset.mockResolvedValueOnce({
        ...mockPresets[0],
        type: 'unknown',
      } as unknown as LibraryPreset);
      const navigate = vi.fn();
      window.addEventListener('opstudio-open-workspace', navigate);
      try {
        render(<LibraryPage />);
        await screen.findByText('Drum Kit 1');
        fireEvent.click(screen.getAllByRole('button', { name: /^Load / })[0]);
        await waitFor(() =>
          expect(stableDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: 'ADD_NOTIFICATION',
              payload: expect.objectContaining({ type: 'error' }),
            }),
          ),
        );
        expect(stableDispatch).not.toHaveBeenCalledWith(
          expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
        );
        expect(navigate).not.toHaveBeenCalled();
      } finally {
        window.removeEventListener('opstudio-open-workspace', navigate);
      }
    });

    it('does not apply decoded preset data after the current project changes', async () => {
      vi.mocked(projectEditIdentityMatches).mockReturnValueOnce(false);
      render(<LibraryPage />);
      await screen.findByText('Drum Kit 1');
      fireEvent.click(screen.getAllByRole('button', { name: /^Load / })[0]);
      await waitFor(() =>
        expect(stableDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'ADD_NOTIFICATION',
            payload: expect.objectContaining({
              type: 'error',
              message: 'Could not load this preset. Your current project is unchanged.',
            }),
          }),
        ),
      );
      expect(stableDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
      );
    });

    it('should load presets successfully on mount', async () => {
      render(<LibraryPage />);

      // First, wait for the loading to complete
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });

      // Then check that presets are loaded
      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
        expect(screen.getByText('Multisample 1')).toBeInTheDocument();
        expect(screen.getByText('Drum Kit 2')).toBeInTheDocument();
      });
    });

    it('should show loading state initially', () => {
      render(<LibraryPage />);

      expect(screen.getByText('loading...')).toBeInTheDocument();
    });

    it('reports a load failure instead of presenting an empty library, and retries on request', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockIndexedDB.getPresetSummaries.mockRejectedValueOnce(new Error('Database error'));

      render(<LibraryPage />);

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load saved presets');
      expect(screen.queryByText('No presets found')).not.toBeInTheDocument();
      expect(screen.queryByText('No saved presets yet')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Build a drum kit' })).not.toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Sort presets' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Retry loading library' }));
      expect(await screen.findByText('Drum Kit 1')).toBeInTheDocument();
      expect(screen.queryByText(/Could not load saved presets/)).not.toBeInTheDocument();
    });
  });

  describe('Filtering and Sorting', () => {
    beforeEach(async () => {
      render(<LibraryPage />);
      // Wait for loading to complete
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
      });
    });

    it('should filter presets by search term', async () => {
      const searchInput = screen.getByPlaceholderText('Search presets or tags');
      fireEvent.change(searchInput, { target: { value: 'Drum' } });

      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
        expect(screen.getByText('Drum Kit 2')).toBeInTheDocument();
        expect(screen.queryByText('Multisample 1')).not.toBeInTheDocument();
      });
    });

    it('edits local description and tags and makes the tag searchable without restoring the instrument', async () => {
      const original = mockPresets[0];
      const saved = {
        ...original,
        description: 'Bright analog percussion',
        tags: ['warm', 'analog'],
        updatedAt: Date.now(),
      };
      mockIndexedDB.updatePresetMetadata.mockResolvedValue(saved);
      fireEvent.click(screen.getByRole('button', { name: 'Edit details for Drum Kit 1' }));
      const dialog = screen.getByRole('dialog', { name: 'Edit details for Drum Kit 1' });
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Preset description' }), {
        target: { value: 'Bright analog percussion' },
      });
      fireEvent.change(within(dialog).getByRole('textbox', { name: 'Preset tags' }), {
        target: { value: 'warm, analog, WARM' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Save details' }));
      await waitFor(() =>
        expect(mockIndexedDB.updatePresetMetadata).toHaveBeenCalledWith('preset-1', {
          description: 'Bright analog percussion',
          tags: ['warm', 'analog'],
        }),
      );
      expect(
        screen.queryByRole('dialog', { name: 'Edit details for Drum Kit 1' }),
      ).not.toBeInTheDocument();
      fireEvent.change(
        screen.getByRole('searchbox', { name: 'Search presets, descriptions, and tags' }),
        { target: { value: 'analog' } },
      );
      expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
      expect(screen.queryByText('Multisample 1')).not.toBeInTheDocument();
      expect(stableDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
      );
    });

    it('should filter presets by type', async () => {
      const typeSelect = screen.getByRole('combobox', { name: 'Preset type' });
      fireEvent.change(typeSelect, { target: { value: 'drum' } });

      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
        expect(screen.getByText('Drum Kit 2')).toBeInTheDocument();
        expect(screen.queryByText('Multisample 1')).not.toBeInTheDocument();
      });
    });

    it('should filter presets by favorites', async () => {
      const favoritesCheckbox = screen.getByLabelText('Favorites only');
      fireEvent.click(favoritesCheckbox);

      await waitFor(() => {
        expect(screen.getByText('Multisample 1')).toBeInTheDocument();
        expect(screen.queryByText('Drum Kit 1')).not.toBeInTheDocument();
        expect(screen.queryByText('Drum Kit 2')).not.toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: /All presets/ }));
      expect(favoritesCheckbox).not.toBeChecked();
      expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
    });

    it('should sort presets by name', async () => {
      // Wait for loading to complete and table to be rendered
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });

      fireEvent.change(screen.getByRole('combobox', { name: 'Sort presets' }), {
        target: { value: 'name' },
      });

      await waitFor(() => {
        expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
          'aria-sort',
          'ascending',
        );
        const presetNames = within(screen.getByRole('table')).getAllByText(
          /^(Drum Kit [12]|Multisample 1)$/,
        );
        expect(presetNames[0]).toHaveTextContent('Drum Kit 1');
        expect(presetNames[1]).toHaveTextContent('Drum Kit 2');
        expect(presetNames[2]).toHaveTextContent('Multisample 1');
      });
      fireEvent.click(screen.getByRole('button', { name: 'Sort descending' }));
      expect(screen.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
        'aria-sort',
        'descending',
      );
      expect(screen.queryByRole('button', { name: 'Name' })).not.toBeInTheDocument();
    });

    it('should sort presets by type', async () => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Sort presets' }), {
        target: { value: 'type' },
      });

      await waitFor(() => {
        const presetNames = within(screen.getByRole('table')).getAllByText(
          /^(Drum Kit [12]|Multisample 1)$/,
        );
        expect(presetNames[0]).toHaveTextContent('Drum Kit 1');
        expect(presetNames[1]).toHaveTextContent('Drum Kit 2');
        expect(presetNames[2]).toHaveTextContent('Multisample 1');
      });
    });

    it('should sort presets by date', async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sort ascending' }));

      await waitFor(() => {
        const presetNames = within(screen.getByRole('table')).getAllByText(
          /^(Drum Kit [12]|Multisample 1)$/,
        );
        expect(presetNames.map((element) => element.textContent)).toEqual([
          'Drum Kit 2',
          'Drum Kit 1',
          'Multisample 1',
        ]);
      });
    });
  });

  describe('Pagination', () => {
    beforeEach(async () => {
      // Create more presets to test pagination
      const manyPresets = Array.from({ length: 25 }, (_, i) => ({
        ...mockPresets[0],
        id: `preset-${i + 1}`,
        name: `Preset ${i + 1}`,
      }));
      mockIndexedDB.getPresetSummaries.mockResolvedValue(manyPresets);

      render(<LibraryPage />);
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(screen.getByText('Preset 1')).toBeInTheDocument();
      });
    });

    it('mobile pagination advances ten summaries and returns without losing items', async () => {
      const width = window.innerWidth;
      try {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
        fireEvent(window, new Event('resize'));
        await screen.findByText('Preset 10');
        expect(screen.queryByText('Preset 11')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));
        await screen.findByText('Preset 11');
        expect(screen.queryByText('Preset 1')).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
        await screen.findByText('Preset 1');
      } finally {
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
        fireEvent(window, new Event('resize'));
      }
    });

    it('should navigate between pages', async () => {
      // Click next page button
      const nextButton = screen.getByText('Next');
      fireEvent.click(nextButton);

      await waitFor(() => {
        expect(screen.getByText('Preset 16')).toBeInTheDocument();
        expect(screen.queryByText('Preset 1')).not.toBeInTheDocument();
      });

      // Click previous page button
      const previousButton = screen.getByText('Previous');
      fireEvent.click(previousButton);

      await waitFor(() => {
        expect(screen.getByText('Preset 1')).toBeInTheDocument();
        expect(screen.queryByText('Preset 16')).not.toBeInTheDocument();
      });
    });

    it('should disable navigation buttons appropriately', async () => {
      const previousButton = screen.getByText('Previous');
      const nextButton = screen.getByText('Next');

      expect(previousButton).toBeDisabled();
      expect(nextButton).not.toBeDisabled();

      // Go to last page
      fireEvent.click(nextButton);
      await waitFor(() => {
        expect(screen.getByText('Preset 25')).toBeInTheDocument();
      });

      expect(previousButton).not.toBeDisabled();
      expect(nextButton).toBeDisabled();
    });

    it('returns to the first valid page when filters narrow results', async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      await screen.findByText('Preset 16');
      fireEvent.change(
        screen.getByRole('searchbox', { name: 'Search presets, descriptions, and tags' }),
        { target: { value: 'Preset 1' } },
      );
      // One page needs no pager. It is back as soon as there are two.
      expect(screen.queryByText(/^Page /)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
      expect(screen.getByText('Preset 1')).toBeInTheDocument();
      expect(screen.queryByText('Preset 25')).not.toBeInTheDocument();
      fireEvent.change(
        screen.getByRole('searchbox', { name: 'Search presets, descriptions, and tags' }),
        { target: { value: '' } },
      );
      expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    });
  });

  describe('Sample preview', () => {
    it('plays only the first saved sample for at most three seconds and stops without loading the project', async () => {
      const sound = new AudioBuffer({ numberOfChannels: 1, length: 80_000, sampleRate: 8_000 });
      const audioBlob = encodeStoredAudio(sound);
      mockIndexedDB.getPresetSummaries.mockResolvedValue([
        { ...mockPresets[0], name: 'Preview Kit', hasPreview: true },
      ]);
      mockIndexedDB.getPreset.mockResolvedValue({
        ...mockPresets[0],
        name: 'Preview Kit',
        data: {
          ...mockPresets[0].data,
          drumSamples: [
            {
              name: 'kick',
              originalIndex: 0,
              isAssigned: true,
              audioBlob,
              inPoint: 1,
              outPoint: 9,
            },
          ],
        },
      });
      const source = {
        buffer: null as AudioBuffer | null,
        onended: null as (() => void) | null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      const gain = { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
      const context = {
        state: 'running',
        destination: {},
        createBufferSource: vi.fn(() => source),
        createGain: vi.fn(() => gain),
        resume: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
      };
      vi.stubGlobal(
        'AudioContext',
        vi.fn(function MockPreviewAudioContext() {
          return context;
        }),
      );
      render(<LibraryPage />);
      await screen.findByText('Preview Kit');
      fireEvent.click(screen.getByRole('button', { name: 'Preview first sample of Preview Kit' }));
      expect(
        await screen.findByRole('status', { name: 'Library preview status' }),
      ).toHaveTextContent(/Preparing the first sample|Playing the first raw saved sample/);
      await waitFor(() => expect(source.start).toHaveBeenCalledWith(0, 1, 3));
      expect(gain.gain.value).toBe(0.35);
      expect(stableDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'Stop preview of Preview Kit' }));
      await waitFor(() => expect(context.close).toHaveBeenCalledOnce());
      expect(source.stop).toHaveBeenCalledOnce();
      fireEvent.click(screen.getByRole('button', { name: 'Preview first sample of Preview Kit' }));
      await waitFor(() => expect(source.start).toHaveBeenCalledTimes(2));
      // The row has its own Stop as long as it is shown. Another one below the table stands in for it.
      const search = (value: string) =>
          fireEvent.change(
            screen.getByRole('searchbox', { name: 'Search presets, descriptions, and tags' }),
            { target: { value } },
          ),
        below = () => screen.queryByRole('button', { name: 'Stop library preview' });
      expect(below()).not.toBeInTheDocument();
      search('something else');
      expect(below()).toBeInTheDocument();
      search('');
      expect(below()).not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'Library preview status' })).toHaveTextContent(
        /Playing the first raw saved sample/,
      );
      search('something else');
      fireEvent.click(below()!);
      await waitFor(() => expect(context.close).toHaveBeenCalledTimes(2));
      expect(below()).not.toBeInTheDocument();
      search('');
      await waitFor(() => expect(context.close).toHaveBeenCalledTimes(2));
      fireEvent.click(screen.getByRole('button', { name: 'Preview first sample of Preview Kit' }));
      await waitFor(() => expect(source.start).toHaveBeenCalledTimes(3));
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      act(() => document.dispatchEvent(new Event('visibilitychange')));
      await waitFor(() => expect(context.close).toHaveBeenCalledTimes(3));
      expect(
        screen.queryByRole('status', { name: 'Library preview status' }),
      ).not.toBeInTheDocument();
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    });

    it.each([
      [1280, 15],
      [390, 10],
    ])(
      'offers Stop below the list at %ipx only while the row is on another page',
      async (width, size) => {
        const before = window.innerWidth;
        Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
        try {
          const presets = Array.from({ length: size + 1 }, (_, index) => ({
            ...mockPresets[0],
            id: `preset-${index + 1}`,
            name: `Preset ${index + 1}`,
            hasPreview: true,
          }));
          mockIndexedDB.getPresetSummaries.mockResolvedValue(presets);
          // The device never gets ready, so the preview goes on for the whole test.
          vi.stubGlobal(
            'AudioContext',
            class {
              state = 'suspended';
              resume = () => new Promise(() => {});
              close = async () => {};
            },
          );
          const audioBlob = new Blob(['sound']);
          mockIndexedDB.getPreset.mockResolvedValue({
            ...mockPresets[0],
            id: 'preset-1',
            name: 'Preset 1',
            data: {
              ...mockPresets[0].data,
              drumSamples: [{ name: 'kick', originalIndex: 0, isAssigned: true, audioBlob }],
            },
          });
          render(<LibraryPage />);
          fireEvent.click(
            await screen.findByRole('button', { name: 'Preview first sample of Preset 1' }),
          );
          await screen.findByRole('button', { name: 'Stop preview of Preset 1' });
          const below = () => screen.queryByRole('button', { name: 'Stop library preview' });
          expect(below()).not.toBeInTheDocument();
          fireEvent.click(screen.getByRole('button', { name: 'Next' }));
          expect(below()).toBeInTheDocument();
          fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
          expect(below()).not.toBeInTheDocument();
          expect(
            screen.getByRole('button', { name: 'Stop preview of Preset 1' }),
          ).toBeInTheDocument();
        } finally {
          Object.defineProperty(window, 'innerWidth', { configurable: true, value: before });
        }
      },
    );

    it('does not start sound after Stop during a delayed decode', async () => {
      const sound = new AudioBuffer({ numberOfChannels: 1, length: 8_000, sampleRate: 8_000 });
      const audioBlob = encodeStoredAudio(sound),
        bytes = await audioBlob.arrayBuffer();
      let finishDecode!: (value: ArrayBuffer) => void;
      vi.spyOn(audioBlob, 'arrayBuffer').mockReturnValue(
        new Promise((resolve) => {
          finishDecode = resolve;
        }),
      );
      mockIndexedDB.getPresetSummaries.mockResolvedValue([
        { ...mockPresets[0], name: 'Slow Kit', hasPreview: true },
      ]);
      mockIndexedDB.getPreset.mockResolvedValue({
        ...mockPresets[0],
        name: 'Slow Kit',
        data: {
          ...mockPresets[0].data,
          drumSamples: [
            {
              name: 'kick',
              originalIndex: 0,
              isAssigned: true,
              audioBlob,
              inPoint: 0,
              outPoint: 1,
            },
          ],
        },
      });
      const source = { connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
      const context = {
        state: 'running',
        destination: {},
        createBufferSource: vi.fn(() => source),
        createGain: vi.fn(),
        resume: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
      };
      vi.stubGlobal(
        'AudioContext',
        vi.fn(function MockPreviewAudioContext() {
          return context;
        }),
      );
      render(<LibraryPage />);
      await screen.findByText('Slow Kit');
      fireEvent.click(screen.getByRole('button', { name: 'Preview first sample of Slow Kit' }));
      expect(
        await screen.findByRole('status', { name: 'Library preview status' }),
      ).toHaveTextContent(/Preparing the first sample/);
      await screen.findByRole('button', { name: 'Stop preview of Slow Kit' });
      fireEvent.click(screen.getByRole('button', { name: 'Stop preview of Slow Kit' }));
      await act(async () => finishDecode(bytes));
      expect(source.start).not.toHaveBeenCalled();
      expect(context.close).toHaveBeenCalledOnce();
      expect(stableDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
      );
    });
  });

  describe('Selection Management', () => {
    beforeEach(async () => {
      render(<LibraryPage />);
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
      });
    });

    it('should select and deselect individual presets', async () => {
      const checkboxes = within(screen.getByRole('table')).getAllByRole('checkbox');
      const firstPresetCheckbox = checkboxes[1]; // Skip the "select all" checkbox

      fireEvent.click(firstPresetCheckbox);
      expect(firstPresetCheckbox).toBeChecked();

      fireEvent.click(firstPresetCheckbox);
      expect(firstPresetCheckbox).not.toBeChecked();
    });

    it('should select all presets', async () => {
      const table = within(screen.getByRole('table'));
      const selectAllCheckbox = table.getAllByRole('checkbox')[0];
      fireEvent.click(selectAllCheckbox);

      const allCheckboxes = table.getAllByRole('checkbox');
      allCheckboxes.forEach((checkbox) => {
        expect(checkbox).toBeChecked();
      });
    });

    it('should clear selection', async () => {
      // Select some presets
      const table = within(screen.getByRole('table'));
      const checkboxes = table.getAllByRole('checkbox');
      fireEvent.click(checkboxes[1]);
      fireEvent.click(checkboxes[2]);

      // Clear selection
      const clearButton = screen.getByText('Delete selected');
      fireEvent.click(clearButton);
      expect(screen.getByRole('dialog')).toHaveTextContent('2 selected presets');
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));

      await waitFor(() => {
        expect(mockIndexedDB.deletePresetsFromLibrary).toHaveBeenCalledWith(
          expect.arrayContaining(['preset-1', 'preset-2']),
        );
      });

      // Checkboxes should be unchecked
      const allCheckboxes = table.getAllByRole('checkbox');
      allCheckboxes.forEach((checkbox) => {
        expect(checkbox).not.toBeChecked();
      });
    });

    it('never counts or deletes selected presets that the current filters hide', async () => {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Multisample 1' }));
      expect(screen.getByRole('group', { name: 'Selected preset actions' })).toHaveTextContent(
        '2 selected',
      );

      fireEvent.change(screen.getByPlaceholderText('Search presets or tags'), {
        target: { value: 'Drum' },
      });
      await waitFor(() => expect(screen.queryByText('Multisample 1')).not.toBeInTheDocument());
      expect(screen.getByRole('group', { name: 'Selected preset actions' })).toHaveTextContent(
        '1 selected',
      );

      fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Delete the 1 selected preset from the library?',
      );
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));
      await waitFor(() =>
        expect(mockIndexedDB.deletePresetsFromLibrary).toHaveBeenCalledWith(['preset-1']),
      );
    });
  });

  it('creates a collection and adds selected preset references without loading the instrument', async () => {
    const collections: Array<{
      key: string;
      id: string;
      name: string;
      presetIds: string[];
      createdAt: number;
      updatedAt: number;
    }> = [];
    mockIndexedDB.getLibraryCollections.mockImplementation(async () => [...collections]);
    mockIndexedDB.createLibraryCollection.mockImplementation(async (name) => {
      const item = {
        key: 'library-collection:evening',
        id: 'evening',
        name,
        presetIds: [],
        createdAt: 1,
        updatedAt: 1,
      };
      collections.push(item);
      return item;
    });
    mockIndexedDB.changeLibraryCollection.mockImplementation(async (id, change) => {
      const item = collections.find((collection) => collection.id === id)!;
      if (change.type === 'add') item.presetIds = [...item.presetIds, ...change.presetIds];
      return item;
    });
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    fireEvent.click(screen.getByRole('button', { name: 'New collection' }));
    const createDialog = screen.getByRole('dialog', { name: 'New collection' });
    fireEvent.change(within(createDialog).getByRole('textbox', { name: 'Collection name' }), {
      target: { value: 'Evening set' },
    });
    fireEvent.click(within(createDialog).getByRole('button', { name: 'Create collection' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Collection Evening set' })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /All presets/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add to collection' }));
    const addDialog = screen.getByRole('dialog', { name: 'Add to collection' });
    expect(within(addDialog).getByRole('combobox', { name: 'Choose collection' })).toHaveValue(
      'evening',
    );
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Add to collection' }));
    await waitFor(() =>
      expect(mockIndexedDB.changeLibraryCollection).toHaveBeenCalledWith('evening', {
        type: 'add',
        presetIds: ['preset-1'],
      }),
    );
    expect(stableDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
    );
  });

  describe('a question keeps the presets it was opened for', () => {
    const onlyFavorite = (id: string) =>
      mockPresets.slice(0, 2).map((preset) => ({ ...preset, isFavorite: preset.id === id }));
    const box = (name: string) => screen.getByRole('checkbox', { name, hidden: true });
    /** Two selected, one shown as a favorite. The other becomes it while the question is open. */
    async function askThenSwapTheSelection(action: string) {
      mockIndexedDB.getPresetSummaries.mockResolvedValue(onlyFavorite('preset-1'));
      render(<LibraryPage />);
      await screen.findByText('Drum Kit 1');
      fireEvent.click(box('Select Drum Kit 1'));
      fireEvent.click(box('Select Multisample 1'));
      fireEvent.click(box('Favorites only'));
      fireEvent.click(screen.getByRole('button', { name: action }));
      const question = screen.getByRole('dialog');
      mockIndexedDB.getPresetSummaries.mockResolvedValue(onlyFavorite('preset-2'));
      await act(async () => {
        window.dispatchEvent(new Event('library-refresh'));
      });
      expect(box('Select Multisample 1')).toBeChecked();
      return question;
    }

    it('deletes only what the delete question was about', async () => {
      const question = await askThenSwapTheSelection('Delete selected');
      expect(question).toHaveTextContent('Delete the 1 selected preset from the library?');
      fireEvent.click(within(question).getByRole('button', { name: 'ok' }));
      await waitFor(() =>
        expect(stableDispatch).toHaveBeenCalledWith(
          expect.objectContaining({
            type: 'ADD_NOTIFICATION',
            payload: expect.objectContaining({ message: 'Deleted 1 preset from the library.' }),
          }),
        ),
      );
      expect(mockIndexedDB.deletePresetsFromLibrary.mock.calls).toEqual([[['preset-1']]]);
    });

    it('adds only what the collection question was about', async () => {
      const collection = {
        key: 'library-collection:evening',
        id: 'evening',
        name: 'Evening set',
        presetIds: [],
        createdAt: 1,
        updatedAt: 1,
      };
      mockIndexedDB.getLibraryCollections.mockResolvedValue([collection]);
      mockIndexedDB.changeLibraryCollection.mockResolvedValue(collection);
      const question = await askThenSwapTheSelection('Add to collection');
      expect(question).toHaveTextContent('Add 1 selected preset without copying audio.');
      fireEvent.click(within(question).getByRole('button', { name: 'Add to collection' }));
      await waitFor(() => expect(mockIndexedDB.changeLibraryCollection).toHaveBeenCalled());
      expect(mockIndexedDB.changeLibraryCollection.mock.calls).toEqual([
        ['evening', { type: 'add', presetIds: ['preset-1'] }],
      ]);
    });
  });

  describe('Empty State', () => {
    it('should show empty state when no presets exist', async () => {
      mockIndexedDB.getPresetSummaries.mockResolvedValue([]);
      render(<LibraryPage />);

      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });

      // When no presets exist, the empty state replaces the table and its header
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('No saved presets yet');
        expect(screen.getByRole('combobox', { name: 'Sort presets' })).toBeInTheDocument();
      });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { level: 2, name: '0 presets' })).toBeInTheDocument();

      const navigate = vi.fn();
      window.addEventListener('opstudio-open-workspace', navigate);
      try {
        fireEvent.click(screen.getByRole('button', { name: 'Build a drum kit' }));
        fireEvent.click(screen.getByRole('button', { name: 'Make a multisample instrument' }));
        expect(navigate.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([
          'drum',
          'multisample',
        ]);
      } finally {
        window.removeEventListener('opstudio-open-workspace', navigate);
      }
      expect(stableDispatch).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
      );
    });

    it('should show filtered empty state when no presets match filters', async () => {
      render(<LibraryPage />);
      await waitFor(() => {
        expect(screen.queryByText('loading...')).not.toBeInTheDocument();
      });
      await waitFor(() => {
        expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
      });

      const searchInput = screen.getByPlaceholderText('Search presets or tags');
      fireEvent.change(searchInput, { target: { value: 'Nonexistent' } });

      // When filtering results in no matches, the empty state replaces the table and its header
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent('No presets match your search');
        expect(screen.queryByText('Drum Kit 1')).not.toBeInTheDocument(); // No presets shown
      });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
      expect(
        screen.getByText('3 presets in this section are hidden by the search or filters above.'),
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: 'Clear search and filters' }));
      expect(searchInput).toHaveValue('');
      expect(screen.getByRole('table')).toBeInTheDocument();
      expect(screen.getByText('Drum Kit 1')).toBeInTheDocument();
    });
  });

  it('reports a library read failure without claiming the preset was deleted', async () => {
    mockIndexedDB.getPresetSummaries.mockResolvedValue([{ ...mockPresets[0], hasPreview: true }]);
    mockIndexedDB.getPreset.mockRejectedValueOnce(new Error('Storage unavailable'));
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    fireEvent.click(screen.getByRole('button', { name: 'Preview first sample of Drum Kit 1' }));
    await waitFor(() =>
      expect(stableDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'ADD_NOTIFICATION',
          payload: expect.objectContaining({
            message: 'Could not read this saved preset. Try previewing again.',
          }),
        }),
      ),
    );
  });

  describe('Error Handling', () => {
    it('should handle audio context creation failure', async () => {
      const originalAudioContext = window.AudioContext;
      const ThrowingAudioContext = function () {
        throw new Error('AudioContext not supported');
      } as unknown as typeof AudioContext;
      window.AudioContext = ThrowingAudioContext;
      mockIndexedDB.getPresetSummaries.mockResolvedValue([{ ...mockPresets[0], hasPreview: true }]);
      mockIndexedDB.getPreset.mockResolvedValue({
        ...mockPresets[0],
        data: {
          ...mockPresets[0].data,
          drumSamples: [
            {
              name: 'legacy.wav',
              originalIndex: 0,
              audioBlob: new Blob([new Uint8Array([1, 2, 3])], { type: 'audio/wav' }),
            },
          ],
        },
      });

      try {
        render(<LibraryPage />);
        await screen.findByText('Drum Kit 1');
        fireEvent.click(screen.getByRole('button', { name: 'Load Drum Kit 1' }));
        await waitFor(() =>
          expect(stableDispatch).toHaveBeenCalledWith(
            expect.objectContaining({
              type: 'ADD_NOTIFICATION',
              payload: expect.objectContaining({
                type: 'error',
                message: 'Could not load this preset. Your current project is unchanged.',
              }),
            }),
          ),
        );
        expect(stableDispatch).not.toHaveBeenCalledWith(
          expect.objectContaining({ type: 'RESTORE_LIBRARY' }),
        );
      } finally {
        window.AudioContext = originalAudioContext;
      }
    });
  });
  it.each([false, true])(
    'paints single float warnings before rendering and keeps them after download (hidden=%s)',
    async (hidden) => {
      const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
      audio.copyToChannel(Float32Array.from([1, -1, 1.5, 0]), 0);
      const saved = {
        ...mockPresets[0],
        data: {
          ...mockPresets[0].data,
          drumSettings: { bitDepth: 0, sampleRate: 0, normalize: false },
          drumSamples: [
            {
              originalIndex: 0,
              name: 'float.wav',
              file: new File(['source'], 'float.wav'),
              audioBlob: encodeStoredAudio(audio),
              isFloat: true,
              originalBitDepth: 32,
              originalSampleRate: 44100,
              originalChannels: 1,
              isAssigned: true,
              assignedKey: 0,
              inPoint: 0,
              outPoint: audio.duration,
            },
          ],
        },
      };
      mockIndexedDB.getPreset.mockResolvedValue(saved);
      const frames: FrameRequestCallback[] = [];
      vi.stubGlobal(
        'requestAnimationFrame',
        vi.fn((callback: FrameRequestCallback) => {
          frames.push(callback);
          return frames.length;
        }),
      );
      let resolveRender!: (blob: Blob) => void;
      mockGenerateDrumPatch.mockImplementationOnce(() => {
        expect(screen.getByLabelText('Library export preflight')).toBeVisible();
        expect(screen.getByLabelText('Library export preflight')).toHaveTextContent(
          'float and is changed to 24-bit',
        );
        return new Promise((resolve) => {
          resolveRender = resolve;
        });
      });
      render(<LibraryPage />);
      await screen.findByText('Drum Kit 1');
      fireEvent.click(screen.getByRole('button', { name: 'Download Drum Kit 1' }));
      await waitFor(() =>
        expect(screen.getByLabelText('Library export preflight')).toHaveTextContent(
          'changed to 24-bit',
        ),
      );
      expect(mockGenerateDrumPatch).not.toHaveBeenCalled();
      expect(mockDownloadBlob).not.toHaveBeenCalled();
      if (!hidden) {
        await act(async () => {
          frames.shift()!(0);
        });
        expect(mockGenerateDrumPatch).not.toHaveBeenCalled();
        await act(async () => {
          frames.shift()!(16);
        });
      }
      // The hidden-tab case never fires rAF; the bounded timer must release export.
      await waitFor(() => expect(mockGenerateDrumPatch).toHaveBeenCalledOnce());
      await act(async () => {
        resolveRender(new Blob(['archive']));
      });
      await waitFor(() => expect(mockDownloadBlob).toHaveBeenCalledOnce());
      expect(screen.getByLabelText('Library export preflight')).toBeVisible();
      expect(screen.getByLabelText('Library export preflight')).toHaveTextContent(
        'changed to 24-bit',
      );
    },
  );

  it('ignores late warnings from a canceled export after another export starts', async () => {
    const pending: Array<{
      options: batchExports.BatchExportOptions;
      resolve: (blob: Blob) => void;
    }> = [];
    vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
      (_presets, options) =>
        new Promise((resolve) => {
          pending.push({ options: options!, resolve });
        }),
    );
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
    await waitFor(() => expect(pending).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
    await act(async () => {
      pending[0].resolve(new Blob());
    });
    fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
    await waitFor(() => expect(pending).toHaveLength(2));
    act(() => {
      pending[1].options.onWarnings?.('New', ['current warning']);
      pending[0].options.onWarnings?.('Old', ['stale warning']);
    });
    expect(screen.getByLabelText('Library export preflight')).toHaveTextContent('current warning');
    expect(screen.getByLabelText('Library export preflight')).not.toHaveTextContent(
      'stale warning',
    );
    await act(async () => {
      pending[1].resolve(new Blob());
    });
    expect(mockDownloadBlob).toHaveBeenCalledOnce();
  });

  it('Cancel export aborts the pending batch and never downloads its late result', async () => {
    let resolveArchive!: (value: Blob) => void;
    const build = vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveArchive = resolve;
        }),
    );
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
    await waitFor(() => expect(build).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
    expect(build.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      resolveArchive(new Blob(['not downloaded']));
    });
    await waitFor(() =>
      expect(screen.getByRole('status', { name: 'Library export status' })).toHaveTextContent(
        'Export canceled. No ZIP was downloaded.',
      ),
    );
    expect(mockDownloadBlob).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Export selected' })).toBeEnabled();
  });
  it('keeps batch float preflight warnings visible before and after every download', async () => {
    const warning =
      '1 sound is 32-bit float and is changed to 24-bit. Too loud in places, which can distort: float.wav (1 value).';
    const resolvers: Array<(value: Blob) => void> = [];
    const build = vi
      .spyOn(batchExports, 'buildLibraryBatchArchive')
      .mockImplementation(async (_presets, options) => {
        options?.onWarnings?.('Drum Kit 1', [warning]);
        return new Promise((resolve) => resolvers.push(resolve));
      });
    render(<LibraryPage />);
    await screen.findByText('Drum Kit 1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
    for (let attempt = 0; attempt < 2; attempt++) {
      fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
      await waitFor(() => expect(build).toHaveBeenCalledTimes(attempt + 1));
      const preflight = screen.getByLabelText('Library export preflight');
      expect(preflight).toBeVisible();
      expect(preflight).toHaveTextContent(warning);
      expect(within(preflight).getAllByRole('listitem')).toHaveLength(1);
      await act(async () => resolvers[attempt](new Blob(['archive'])));
      await waitFor(() => expect(mockDownloadBlob).toHaveBeenCalledTimes(attempt + 1));
      expect(preflight).toBeVisible();
      expect(preflight).toHaveTextContent(warning);
    }
  });

  describe('Downloads requested while an export is running', () => {
    type Render = {
      name: string;
      resolve: () => Promise<void>;
      reject: (m: string) => Promise<void>;
    };
    function holdRenders() {
      const renders: Render[] = [];
      vi.spyOn(batchExports, 'prepareSavedPreset').mockImplementation(async (preset) =>
        checkedPreset([`${preset.name} note`]),
      );
      vi.spyOn(batchExports, 'renderSavedPreset').mockImplementation(
        (preset) =>
          new Promise((resolve, reject) =>
            renders.push({
              name: preset.name,
              resolve: () => act(async () => resolve(new Blob([preset.name]))),
              reject: (message) => act(async () => reject(new Error(message))),
            }),
          ),
      );
      return renders;
    }
    const download = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name: `Download ${name}` }));
    const started = (renders: Render[], count: number) =>
      waitFor(() => expect(renders).toHaveLength(count));
    const downloaded = () => mockDownloadBlob.mock.calls.map(([, filename]) => filename);
    const waiting = () => screen.queryByRole('list', { name: 'Waiting downloads' });
    const currentExport = (name: string) =>
      screen.getByRole('group', { name: `Current export: “${name}”` });
    const announced = (text: RegExp) =>
      expect(screen.getByText(text).closest('[aria-live="polite"]')).not.toBeNull();
    const notified = (title: string, message: RegExp) =>
      expect(stableDispatch).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'ADD_NOTIFICATION',
          payload: expect.objectContaining({
            title,
            message: expect.stringMatching(message),
          }),
        }),
      );
    /** The queue pop-ups on screen, applying adds and removes as the reducer does. */
    function queuePopups() {
      let shown: Array<{ id: string; title: string; message: string }> = [];
      for (const [action] of stableDispatch.mock.calls) {
        if (action.type === 'ADD_NOTIFICATION') shown = [...shown, action.payload];
        if (action.type === 'REMOVE_NOTIFICATION')
          shown = shown.filter((item) => item.id !== action.payload);
      }
      return shown
        .filter((item) => ['Download waiting', 'Already downloading'].includes(item.title))
        .map((item) => item.message);
    }
    async function open() {
      const view = render(<LibraryPage />);
      await screen.findByText('Drum Kit 1');
      return view;
    }
    function holdBatch() {
      const batch: { resolve?: () => Promise<void>; signal?: AbortSignal } = {};
      vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
        (_presets, options) =>
          new Promise((resolve) => {
            batch.signal = options?.signal;
            batch.resolve = () => act(async () => resolve(new Blob(['batch'])));
          }),
      );
      return batch;
    }
    it('aborts the signal the running render was given when the export is canceled', async () => {
      holdRenders();
      await open();
      download('Drum Kit 1');
      await waitFor(() => expect(batchExports.renderSavedPreset).toHaveBeenCalledTimes(1));
      const signal = vi.mocked(batchExports.renderSavedPreset).mock.calls[0][1];
      expect(signal?.aborted).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      expect(signal?.aborted).toBe(true);
    });
    async function startBatch(batch: ReturnType<typeof holdBatch>) {
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
      fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
      await waitFor(() => expect(batch.resolve).toBeDefined());
    }

    it('says so at once, then downloads once after the running batch finishes', async () => {
      const renders = holdRenders();
      const batch = holdBatch();
      await open();
      await startBatch(batch);
      download('Drum Kit 2');
      announced(/“Drum Kit 2” will download when the current export finishes/);
      notified('Download waiting', /Drum Kit 2/);
      expect(waiting()).toHaveTextContent('Drum Kit 2');
      expect(renders).toHaveLength(0);

      await batch.resolve!();
      await started(renders, 1);
      announced(/Starting the waiting download of “Drum Kit 2”/);
      expect(waiting()).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel export' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Export selected' })).toBeDisabled();
      await renders[0].resolve();
      expect(downloaded()).toEqual(['Selected presets.zip', 'Drum Kit 2.preset.zip']);
      expect(screen.getByRole('button', { name: 'Export selected' })).toBeEnabled();
      expect(screen.queryByRole('button', { name: 'Cancel export' })).not.toBeInTheDocument();
    });

    it('runs two waiting downloads one at a time in the order requested', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      await started(renders, 1);
      download('Multisample 1');
      download('Drum Kit 2');
      expect(within(waiting()!).getAllByRole('listitem')).toHaveLength(2);
      await renders[0].resolve();
      await started(renders, 2);
      expect(renders[1].name).toBe('Multisample 1');
      expect(within(waiting()!).getAllByRole('listitem')).toHaveLength(1);
      await renders[1].resolve();
      await started(renders, 3);
      await renders[2].resolve();
      expect(downloaded()).toEqual([
        'Drum Kit 1.preset.zip',
        'Multisample 1.preset.zip',
        'Drum Kit 2.preset.zip',
      ]);
    });

    it('never downloads twice when the same preset is requested again', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 1');
      announced(/“Drum Kit 1” is already being prepared/);
      expect(waiting()).not.toBeInTheDocument();
      download('Drum Kit 2');
      download('Drum Kit 2');
      announced(/“Drum Kit 2” is already waiting to download/);
      const first = screen.getByText(/already waiting to download/);
      download('Drum Kit 2');
      // A repeated click replaces the node, so a screen reader hears it again.
      expect(screen.getByText(/already waiting to download/)).not.toBe(first);
      expect(within(waiting()!).getAllByRole('listitem')).toHaveLength(1);
      await started(renders, 1);
      await renders[0].resolve();
      await started(renders, 2);
      await renders[1].resolve();
      expect(renders).toHaveLength(2);
      expect(downloaded()).toEqual(['Drum Kit 1.preset.zip', 'Drum Kit 2.preset.zip']);
    });

    it('cancels a waiting download without touching the running one', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel waiting download of Drum Kit 2 (Drum)' }),
      );
      announced(/Canceled the waiting download of “Drum Kit 2”/);
      expect(waiting()).not.toBeInTheDocument();
      expect(currentExport('Drum Kit 1')).toHaveFocus();
      await renders[0].resolve();
      expect(renders).toHaveLength(1);
      expect(downloaded()).toEqual(['Drum Kit 1.preset.zip']);
    });

    it('keeps focus among the export controls when the focused waiting item starts', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      screen.getByRole('button', { name: 'Cancel waiting download of Drum Kit 2 (Drum)' }).focus();
      await renders[0].resolve();
      expect(currentExport('Drum Kit 2')).toHaveFocus();
    });

    it('stops calling the export group current once nothing is running', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      await started(renders, 1);
      expect(currentExport('Drum Kit 1')).toBeInTheDocument();
      await renders[0].resolve();
      expect(screen.queryByRole('group', { name: /^Current export/ })).not.toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Last export' })).toBeInTheDocument();
    });

    it('gives each export its own Cancel control, so an old one does nothing', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      const cancelFirst = screen.getByRole('button', { name: 'Cancel export' });
      await renders[0].resolve();
      await started(renders, 2);
      expect(cancelFirst).not.toBeInTheDocument();
      fireEvent.click(cancelFirst);
      await renders[1].resolve();
      expect(downloaded()).toEqual(['Drum Kit 1.preset.zip', 'Drum Kit 2.preset.zip']);
    });

    it('runs the waiting download after the running batch is canceled', async () => {
      const renders = holdRenders();
      const batch = holdBatch();
      await open();
      await startBatch(batch);
      download('Drum Kit 2');
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      expect(batch.signal?.aborted).toBe(true);
      expect(renders).toHaveLength(0);
      await batch.resolve!();
      await started(renders, 1);
      // The canceled batch's cleanup must leave the newer export's controls in place.
      expect(screen.getByRole('status', { name: 'Library export status' })).toHaveTextContent(
        'Preparing “Drum Kit 2”…',
      );
      expect(screen.getByRole('button', { name: 'Cancel export' })).toBeInTheDocument();
      await renders[0].resolve();
      expect(downloaded()).toEqual(['Drum Kit 2.preset.zip']);
    });

    it('queues the canceled preset again when it is requested while cancelling', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      await started(renders, 1);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      download('Drum Kit 1');
      expect(waiting()).toHaveTextContent('Drum Kit 1');
      await renders[0].resolve();
      await started(renders, 2);
      await renders[1].resolve();
      expect(downloaded()).toEqual(['Drum Kit 1.preset.zip']);
    });

    it('keeps a failure and warnings, by name, while the waiting one runs and after', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      await renders[0].reject('encoder broke');
      await started(renders, 2);
      const check = () => {
        expect(screen.getByRole('alert')).toHaveTextContent('Drum Kit 1: encoder broke');
        const warnings = screen.getByLabelText('Library export preflight');
        expect(warnings).toHaveTextContent('Drum Kit 1: Drum Kit 1 note');
        expect(warnings).toHaveTextContent('Drum Kit 2: Drum Kit 2 note');
      };
      check();
      await renders[1].resolve();
      check();
      expect(downloaded()).toEqual(['Drum Kit 2.preset.zip']);
      // A new request made while idle starts a clean report.
      download('Multisample 1');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByLabelText('Library export preflight')).not.toBeInTheDocument();
    });

    it.each([
      ['selected presets', 'Selected presets'],
      ['a collection', 'Collection “Evening set”'],
    ])(
      'names the batch on warnings from %s, apart from the same preset downloaded singly',
      async (kind, batchName) => {
        mockIndexedDB.getLibraryCollections.mockResolvedValue([
          {
            key: 'library-collection:evening',
            id: 'evening',
            name: 'Evening set',
            presetIds: ['preset-1'],
            createdAt: 1,
            updatedAt: 1,
          },
        ]);
        const renders = holdRenders();
        let finishBatch: (() => Promise<void>) | undefined;
        vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
          (_presets, options) =>
            new Promise((resolve) => {
              options?.onWarnings?.('Drum Kit 1', ['Drum Kit 1 note']);
              finishBatch = () => act(async () => resolve(new Blob(['batch'])));
            }),
        );
        await open();
        if (kind === 'a collection') {
          fireEvent.click(await screen.findByRole('button', { name: 'Collection Evening set' }));
          fireEvent.click(screen.getByRole('button', { name: 'Export collection (1)' }));
        } else {
          fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
          fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
        }
        await waitFor(() => expect(finishBatch).toBeDefined());
        download('Drum Kit 1');
        await finishBatch!();
        await started(renders, 1);
        const warnings = () =>
          within(screen.getByLabelText('Library export preflight'))
            .getAllByRole('listitem')
            .map((item) => item.textContent);
        const expected = [
          `${batchName}, Drum Kit 1: Drum Kit 1 note`,
          'Drum Kit 1: Drum Kit 1 note',
        ];
        expect(warnings()).toEqual(expected);
        await renders[0].resolve();
        expect(warnings()).toEqual(expected);
      },
    );

    it('keeps one queue pop-up, replaced by the latest click', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      expect(queuePopups()).toEqual([
        '“Drum Kit 2” will download when the current export finishes.',
      ]);
      download('Multisample 1');
      expect(queuePopups()).toEqual([
        '“Multisample 1” will download after the downloads ahead of it.',
      ]);
      for (let click = 0; click < 5; click++) download('Drum Kit 2');
      expect(queuePopups()).toEqual(['“Drum Kit 2” is already waiting to download.']);
      const ids = stableDispatch.mock.calls
        .filter(([action]) => action.payload?.title === 'Download waiting')
        .map(([action]) => action.payload.id);
      // Each card has its own id; the lists above show only one is ever up.
      expect(new Set(ids).size).toBe(ids.length);
      await started(renders, 1);
    });

    it('withdraws the promise when that waiting download is canceled', async () => {
      holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel waiting download of Drum Kit 2 (Drum)' }),
      );
      expect(queuePopups()).toEqual([]);
    });

    it('shows the newest event and still keeps the other download waiting', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      download('Multisample 1');
      await started(renders, 1);
      fireEvent.click(
        screen.getByRole('button', { name: 'Cancel waiting download of Drum Kit 2 (Drum)' }),
      );
      expect(card().map((item) => item.message)).toEqual([
        'Canceled the waiting download of “Drum Kit 2”.',
      ]);
      expect(queuePopups()).toEqual([]);
      expect(waiting()).toHaveTextContent('Multisample 1');
      await renders[0].resolve();
      await started(renders, 2);
      expect(renders[1].name).toBe('Multisample 1');
    });

    it('removes the promise when the download starts', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      await renders[0].resolve();
      expect(queuePopups()).toEqual([]);
    });

    it.each(['it finishes', 'it is canceled'])(
      'removes "already downloading" when %s',
      async (how) => {
        const renders = holdRenders();
        await open();
        download('Drum Kit 1');
        download('Drum Kit 1');
        expect(queuePopups()).toHaveLength(1);
        await started(renders, 1);
        if (how === 'it is canceled')
          fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
        else await renders[0].resolve();
        expect(queuePopups()).toEqual([]);
      },
    );

    it('keeps a preset queued again behind another while it cancels', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      download('Drum Kit 1');
      expect(queuePopups()).toEqual([
        '“Drum Kit 1” will download after the downloads ahead of it.',
      ]);
      await renders[0].resolve();
      await started(renders, 2);
      expect(renders[1].name).toBe('Drum Kit 2');
      expect(card().map((item) => item.message)).toEqual([
        'Drum Kit 1: canceled. Starting the waiting download of “Drum Kit 2”.',
      ]);
      expect(waiting()).toHaveTextContent('Drum Kit 1');
      await renders[1].resolve();
      await started(renders, 3);
      expect(renders[2].name).toBe('Drum Kit 1');
    });

    it('removes the promise when the library is left', async () => {
      holdRenders();
      const view = await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      view.unmount();
      expect(queuePopups()).toEqual([]);
    });

    /** The pinned queue card as the reducer would hold it, whatever its title. */
    function card() {
      let shown: Array<Record<string, unknown> & { id: string }> = [];
      for (const [action] of stableDispatch.mock.calls) {
        if (action.type === 'ADD_NOTIFICATION') shown = [...shown, action.payload];
        if (action.type === 'REMOVE_NOTIFICATION')
          shown = shown.filter((item) => item.id !== action.payload);
      }
      return shown.filter((item) => item.id.startsWith('library-download-queue'));
    }
    const liveText = () => document.querySelector('.studio-library-queue-notice')!.textContent;
    const status = () => screen.getByRole('status', { name: 'Library export status' });

    it('mirrors one announced message in a pinned card that is not announced again', async () => {
      holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      expect(card()).toEqual([
        expect.objectContaining({ pinned: true, silent: true, message: liveText() }),
      ]);
    });

    it('drops every promise about the running export as soon as it is canceled', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 1');
      await started(renders, 1);
      const cancel = screen.getByRole('button', { name: 'Cancel export' });
      fireEvent.click(cancel);
      expect(document.body).not.toHaveTextContent('will download once');
      expect(liveText()).toBe('Canceling “Drum Kit 1”.');
      expect(card().map((item) => item.message)).toEqual(['Canceling “Drum Kit 1”.']);
      expect(status()).toHaveTextContent('Canceling “Drum Kit 1”…');
      expect(cancel).toHaveAttribute('aria-disabled', 'true');
      await renders[0].resolve();
      expect(downloaded()).toEqual([]);
      expect(liveText()).toBe('');
      expect(card()).toEqual([]);
    });

    it.each(['reading', 'checking', 'rendering'])(
      'downloads nothing when canceled while %s',
      async (stage) => {
        let release: (() => Promise<void>) | undefined;
        const held = <T,>(value: T) =>
          new Promise<T>((resolve) => {
            release = () => act(async () => resolve(value));
          });
        const renders = holdRenders();
        if (stage === 'reading')
          mockIndexedDB.getPreset.mockImplementationOnce(() => held(mockPresets[0]));
        if (stage === 'checking')
          vi.mocked(batchExports.prepareSavedPreset).mockImplementationOnce(() =>
            held(checkedPreset(['late warning'])),
          );
        await open();
        download('Drum Kit 1');
        if (stage === 'rendering') await started(renders, 1);
        else await waitFor(() => expect(release).toBeDefined());
        fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
        if (stage === 'rendering') await renders[0].resolve();
        else await release!();
        await waitFor(() => expect(status()).toHaveTextContent('Export canceled.'));
        expect(renders).toHaveLength(stage === 'rendering' ? 1 : 0);
        expect(downloaded()).toEqual([]);
        expect(document.body).not.toHaveTextContent('late warning');
      },
    );

    it('keeps a batch success on screen while the queued download runs and after', async () => {
      const renders = holdRenders();
      const batch = holdBatch();
      await open();
      await startBatch(batch);
      download('Drum Kit 2');
      await batch.resolve!();
      const success = 'Selected presets: Download requested for 1 preset in one ZIP.';
      const finished = () => screen.getByRole('list', { name: 'Finished exports' });
      expect(finished()).toHaveTextContent(success);
      expect(liveText()).toBe(
        'Selected presets: download requested. Starting the waiting download of “Drum Kit 2”.',
      );
      await started(renders, 1);
      await renders[0].resolve();
      expect(finished()).toHaveTextContent(success);
      expect(status()).toHaveTextContent('Download requested for Drum Kit 2.');
    });

    it.each(['one', 'selected'])(
      'removes a waiting download at once when %s delete succeeds',
      async (how) => {
        const renders = holdRenders();
        await open();
        download('Drum Kit 1');
        download('Drum Kit 2');
        await started(renders, 1);
        if (how === 'one')
          fireEvent.click(screen.getByRole('button', { name: 'Delete Drum Kit 2' }));
        else {
          fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 2' }));
          fireEvent.click(screen.getByRole('button', { name: 'Delete selected' }));
        }
        await act(async () => {
          fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));
        });
        expect(waiting()).not.toBeInTheDocument();
        expect(liveText()).toBe(
          '“Drum Kit 2” is no longer in the library and will not be downloaded.',
        );
        await renders[0].resolve();
        expect(renders).toHaveLength(1);
      },
    );

    it('changes nothing in the queue when a delete fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      holdRenders();
      mockIndexedDB.deletePresetFromLibrary.mockRejectedValueOnce(new Error('blocked'));
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      const promise = liveText();
      fireEvent.click(screen.getByRole('button', { name: 'Delete Drum Kit 2' }));
      await act(async () => {
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'ok' }));
      });
      expect(waiting()).toHaveTextContent('Drum Kit 2');
      expect(liveText()).toBe(promise);
    });

    it('skips a waiting preset that a refresh shows was deleted elsewhere', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      download('Multisample 1');
      mockIndexedDB.getPresetSummaries.mockResolvedValue(
        mockPresets.filter((preset) => preset.id !== 'preset-3'),
      );
      await act(async () => {
        window.dispatchEvent(new Event('library-refresh'));
      });
      expect(liveText()).toBe(
        '“Drum Kit 2” is no longer in the library and will not be downloaded.',
      );
      await started(renders, 1);
      await renders[0].resolve();
      await started(renders, 2);
      expect(renders[1].name).toBe('Multisample 1');
    });

    it('does not claim a preset is still saved when it could not be read', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      mockIndexedDB.getPreset.mockRejectedValueOnce(new Error('storage closed'));
      await open();
      download('Drum Kit 1');
      await waitFor(() =>
        notified(
          'Download failed',
          /^Could not read “Drum Kit 1” from the library\. Nothing was downloaded\.$/,
        ),
      );
      expect(screen.getByRole('alert')).toHaveTextContent('Drum Kit 1: storage closed');
    });

    it('uses the fetched name of a preset renamed since it was listed', async () => {
      const renders = holdRenders();
      mockIndexedDB.getPreset.mockResolvedValue({ ...mockPresets[0], name: 'Fresh Kit' });
      const view = await open();
      download('Drum Kit 1');
      await started(renders, 1);
      expect(currentExport('Fresh Kit')).toBeInTheDocument();
      expect(screen.getByLabelText('Library export preflight')).toHaveTextContent(
        'Fresh Kit: Fresh Kit note',
      );
      view.unmount();
      notified('Download canceled', /“Fresh Kit”/);
    });

    it.each(['renamed', 'unreadable'])(
      'names collection reports from the fetched collection (%s)',
      async (how) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const collection = {
          key: 'library-collection:evening',
          id: 'evening',
          name: 'Evening set',
          presetIds: ['preset-1'],
          createdAt: 1,
          updatedAt: 1,
        };
        mockIndexedDB.getLibraryCollections.mockResolvedValue([collection]);
        vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
          async (_presets, options) => {
            options?.onWarnings?.('Drum Kit 1', ['batch note']);
            throw new Error('archive broke');
          },
        );
        await open();
        fireEvent.click(await screen.findByRole('button', { name: 'Collection Evening set' }));
        if (how === 'renamed')
          mockIndexedDB.getLibraryCollections.mockResolvedValue([
            { ...collection, name: 'Night set' },
          ]);
        else mockIndexedDB.getLibraryCollections.mockRejectedValueOnce(new Error('unreadable'));
        fireEvent.click(screen.getByRole('button', { name: 'Export collection (1)' }));
        const alert = await screen.findByRole('alert');
        if (how === 'renamed') {
          expect(alert).toHaveTextContent('Collection “Night set”: archive broke');
          expect(screen.getByLabelText('Library export preflight')).toHaveTextContent(
            'Collection “Night set”, Drum Kit 1: batch note',
          );
        } else expect(alert).toHaveTextContent('Collection “Evening set”: unreadable');
      },
    );

    /** The regions that would speak this text. */
    const speakers = (text: RegExp) =>
      Array.from(document.querySelectorAll('[aria-live], [role="status"], [role="alert"]')).filter(
        (region) =>
          region.getAttribute('aria-live') !== 'off' && text.test(region.textContent ?? ''),
      );

    it('speaks a cancellation and a hand-over once each', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      expect(status()).toHaveTextContent('Canceling “Drum Kit 1”…');
      expect(speakers(/Cancel(l)?ing/)).toHaveLength(1);
      await renders[0].resolve();
      await started(renders, 2);
      expect(status()).toHaveTextContent('Preparing “Drum Kit 2”…');
      // The hand-over and the preset's warning are two events, each with its own one region.
      expect(speakers(/(Preparing|download of) “Drum Kit 2”/)).toHaveLength(1);
      expect(speakers(/Drum Kit 2 note/)).toHaveLength(1);
      await renders[1].resolve();
      expect(speakers(/Download requested for Drum Kit 2/)).toHaveLength(1);
    });

    it('names a lone batch success, its progress and a later cancellation', async () => {
      let progress: ((name: string) => void) | undefined;
      let finish: (() => Promise<void>) | undefined;
      vi.spyOn(batchExports, 'buildLibraryBatchArchive').mockImplementation(
        (_presets, options) =>
          new Promise((resolve) => {
            progress = (name) => options?.onProgress?.({ completed: 1, total: 1, name });
            finish = () => act(async () => resolve(new Blob(['batch'])));
          }),
      );
      const renders = holdRenders();
      await open();
      fireEvent.click(screen.getByRole('checkbox', { name: 'Select Drum Kit 1' }));
      fireEvent.click(screen.getByRole('button', { name: 'Export selected' }));
      await waitFor(() => expect(finish).toBeDefined());
      act(() => progress!('Drum Kit 1'));
      expect(status()).toHaveTextContent('Selected presets: Exporting 1 of 1: Drum Kit 1');
      await finish!();
      expect(status()).toHaveTextContent('Selected presets: Download requested for 1 preset');

      download('Drum Kit 2');
      await started(renders, 1);
      fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
      await renders[0].resolve();
      expect(status()).toHaveTextContent('Drum Kit 2: Export canceled. No ZIP was downloaded.');
    });

    it.each(['failed', 'canceled'])(
      'names the export when an earlier success is followed by a %s one',
      async (how) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const renders = holdRenders();
        await open();
        download('Drum Kit 1');
        download('Drum Kit 2');
        await started(renders, 1);
        await renders[0].resolve();
        await started(renders, 2);
        if (how === 'failed') await renders[1].reject('encoder broke');
        else {
          fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
          await renders[1].resolve();
          expect(status()).toHaveTextContent('Drum Kit 2: Export canceled. No ZIP was downloaded.');
        }
        expect(screen.getByRole('list', { name: 'Finished exports' })).toHaveTextContent(
          'Download requested for Drum Kit 1.',
        );
        if (how === 'failed')
          notified('Download failed', /^Could not prepare “Drum Kit 2” for download\./);
      },
    );

    it('takes a new name from a refresh for the row, its Cancel, the card and leaving', async () => {
      holdRenders();
      const view = await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      download('Multisample 1');
      download('Drum Kit 2');
      mockIndexedDB.getPresetSummaries.mockResolvedValue(
        mockPresets.map((preset) =>
          preset.id === 'preset-3' ? { ...preset, name: 'Fresh Kit' } : preset,
        ),
      );
      const kept = screen.getByRole('button', { name: /^Cancel waiting download of Drum Kit 2/ });
      kept.focus();
      await act(async () => {
        window.dispatchEvent(new Event('library-refresh'));
      });
      // The same row under a new name: focus has no reason to move.
      expect(kept).toHaveFocus();
      const rows = within(waiting()!).getAllByRole('listitem');
      expect(rows.map((row) => row.textContent)).toEqual([
        'Waiting to download: Fresh Kit (Drum)Cancel',
        'Waiting to download: Multisample 1 (Multisample)Cancel',
      ]);
      expect(
        screen.getByRole('button', { name: 'Cancel waiting download of Fresh Kit (Drum)' }),
      ).toBeInTheDocument();
      expect(card().map((item) => item.message)).toEqual([
        '“Fresh Kit” is already waiting to download.',
      ]);
      view.unmount();
      notified('Download canceled', /“Drum Kit 1”, “Fresh Kit”, “Multisample 1”/);
    });

    it.each(['favorite', 'details'])(
      'takes a newer name from a %s update for what is waiting',
      async (how) => {
        holdRenders();
        await open();
        download('Drum Kit 1');
        download('Drum Kit 2');
        mockIndexedDB.updatePresetMetadata.mockResolvedValue({
          ...mockPresets[2],
          name: 'Fresh Kit',
          isFavorite: true,
        });
        if (how === 'favorite')
          fireEvent.click(screen.getByRole('button', { name: 'Add Drum Kit 2 to favorites' }));
        else {
          fireEvent.click(screen.getByRole('button', { name: 'Edit details for Drum Kit 2' }));
          fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
        }
        await waitFor(() => expect(waiting()).toHaveTextContent('Fresh Kit'));
        expect(card().map((item) => item.message)).toEqual([liveText()]);
        expect(liveText()).toBe('“Fresh Kit” will download when the current export finishes.');
      },
    );

    it.each(['canceled', 'finished', 'failed'])(
      'keeps focus on the page when the focused Cancel goes with a %s export',
      async (how) => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const renders = holdRenders();
        await open();
        download('Drum Kit 1');
        await started(renders, 1);
        const cancel = screen.getByRole('button', { name: 'Cancel export' });
        cancel.focus();
        // Enter on a focused button arrives as a click.
        if (how === 'canceled') fireEvent.click(cancel);
        if (how === 'failed') await renders[0].reject('encoder broke');
        else await renders[0].resolve();
        expect(screen.queryByRole('button', { name: 'Cancel export' })).not.toBeInTheDocument();
        // A failure leaves no export group behind, so focus goes to the heading above its error.
        expect(
          how === 'failed'
            ? screen.getByRole('heading', { level: 1 })
            : screen.getByRole('group', { name: 'Last export' }),
        ).toHaveFocus();
      },
    );

    describe('presets that share a name', () => {
      const saved = (day: number) => new Date(2026, 0, day, 10, 30, 15).getTime();
      const kick = (id: string, type: 'drum' | 'multisample', day: number, rank: number) => ({
        ...mockPresets[0],
        id,
        name: 'Kick',
        type,
        createdAt: saved(day),
        updatedAt: rank,
      });
      const at = (day: number) => `saved ${new Date(saved(day)).toLocaleString()}`;
      async function openKicks(presets: ReturnType<typeof kick>[]) {
        const all = [...presets, { ...mockPresets[2], updatedAt: 0 }];
        mockIndexedDB.getPresetSummaries.mockResolvedValue(all);
        mockIndexedDB.getPreset.mockImplementation(
          async (id: string) => all.find((preset) => preset.id === id) ?? null,
        );
        const renders = holdRenders();
        const rendered: string[] = [];
        vi.mocked(batchExports.renderSavedPreset).mockImplementation(
          (preset) =>
            new Promise((resolve, reject) => {
              rendered.push(preset.id);
              renders.push({
                name: preset.name,
                resolve: () => act(async () => resolve(new Blob([preset.id]))),
                reject: (message) => act(async () => reject(new Error(message))),
              });
            }),
        );
        render(<LibraryPage />);
        await screen.findByText('Drum Kit 2');
        const buttons = screen.getAllByRole('button', { name: anyKickDownload });
        return { renders, rendered, buttons };
      }
      const anyKickDownload = /^Download Kick( \(|$)/;
      const rows = () => within(waiting()!).getAllByRole('listitem');
      const cancel = (label: string) =>
        screen.getByRole('button', { name: `Cancel waiting download of ${label}` });

      it('shows the type, and when saved if the type matches too', async () => {
        const { renders, rendered, buttons } = await openKicks([
          kick('first-drum', 'drum', 2, 30),
          kick('keys', 'multisample', 3, 20),
          kick('second-drum', 'drum', 4, 10),
        ]);
        download('Drum Kit 2');
        buttons.forEach((button) => fireEvent.click(button));
        const labels = [`Kick (Drum, ${at(2)})`, 'Kick (Multisample)', `Kick (Drum, ${at(4)})`];
        rows().forEach((row, index) => {
          expect(row).toHaveTextContent(`Waiting to download: ${labels[index]}`);
          expect(cancel(labels[index])).toBeInTheDocument();
        });
        expect(queuePopups()).toEqual([
          `“Kick” (Drum, ${at(4)}) will download after the downloads ahead of it.`,
        ]);

        await started(renders, 1);
        await renders[0].resolve();
        await started(renders, 2);
        // The first Kick is downloading; canceling its namesake leaves it alone.
        fireEvent.click(cancel(labels[2]));
        announced(new RegExp(`Canceled the waiting download of “Kick” \\(Drum, `));
        await renders[1].resolve();
        await started(renders, 3);
        await renders[2].resolve();
        expect(rendered).toEqual(['preset-3', 'first-drum', 'keys']);
      });

      it('adds a short id when name, type and saved time all match', async () => {
        const { buttons } = await openKicks([
          kick('copy-aaaa1111', 'drum', 2, 20),
          kick('copy-bbbb2222', 'drum', 2, 10),
        ]);
        download('Drum Kit 2');
        buttons.forEach((button) => fireEvent.click(button));
        expect(cancel(`Kick (Drum, ${at(2)}, ID 1111)`)).toBeInTheDocument();
        expect(cancel(`Kick (Drum, ${at(2)}, ID 2222)`)).toBeInTheDocument();
      });

      it('keeps removed twins apart once both are gone from the list', async () => {
        const twins = [kick('first', 'drum', 2, 30), kick('second', 'drum', 3, 20)];
        const { buttons } = await openKicks(twins);
        download('Drum Kit 2');
        buttons.forEach((button) => fireEvent.click(button));
        mockIndexedDB.getPresetSummaries.mockResolvedValue([mockPresets[2]]);
        await act(async () => {
          window.dispatchEvent(new Event('library-refresh'));
        });
        expect(screen.queryByRole('button', { name: anyKickDownload })).not.toBeInTheDocument();
        const message = `“Kick” (Drum, ${at(2)}), “Kick” (Drum, ${at(3)}) are no longer in the library and will not be downloaded.`;
        expect(liveText()).toBe(message);
        expect(card().map((item) => item.message)).toEqual([message]);
      });

      it('keeps failure notices apart after their inline reports are cleared', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { renders, buttons } = await openKicks([
          kick('drum', 'drum', 2, 30),
          kick('keys', 'multisample', 3, 20),
        ]);
        buttons.forEach((button) => fireEvent.click(button));
        await started(renders, 1);
        await renders[0].reject('encoder broke');
        await started(renders, 2);
        await renders[1].reject('encoder broke');
        download('Drum Kit 2');
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        const failures = stableDispatch.mock.calls
          .map(([action]) => action)
          .filter((action) => action.payload?.title === 'Download failed')
          .map((action) => action.payload.message);
        expect(failures).toEqual([
          'Could not prepare “Kick” (Drum) for download. Nothing was downloaded.',
          'Could not prepare “Kick” (Multisample) for download. Nothing was downloaded.',
        ]);
      });

      it('keeps the distinguishing detail on the success messages', async () => {
        const { renders, buttons } = await openKicks([
          kick('drum', 'drum', 2, 30),
          kick('keys', 'multisample', 3, 20),
        ]);
        fireEvent.click(buttons[0]);
        await started(renders, 1);
        await renders[0].resolve();
        expect(status()).toHaveTextContent('Download requested for Kick (Drum).');
        notified('Download requested', /download "Kick" \(Drum\)\./);
      });

      it('tells them apart in failures, warnings and the leaving notice', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const { renders, buttons } = await openKicks([
          kick('drum', 'drum', 2, 30),
          kick('keys', 'multisample', 3, 20),
        ]);
        buttons.forEach((button) => fireEvent.click(button));
        await started(renders, 1);
        await renders[0].reject('encoder broke');
        await started(renders, 2);
        expect(screen.getByRole('alert')).toHaveTextContent('Kick (Drum): encoder broke');
        const warnings = screen.getByLabelText('Library export preflight');
        expect(warnings).toHaveTextContent('Kick (Drum): Kick note');
        expect(warnings).toHaveTextContent('Kick (Multisample): Kick note');
        fireEvent.click(screen.getAllByRole('button', { name: anyKickDownload })[0]);
        cleanup();
        notified('Download canceled', /“Kick” \(Multisample\), “Kick” \(Drum\)/);
      });

      const deleteTheKicks = async () => {
        mockIndexedDB.getPresetSummaries.mockResolvedValue([mockPresets[2]]);
        await act(async () => {
          window.dispatchEvent(new Event('library-refresh'));
        });
      };
      it.each([
        ['types', 'multisample' as const, (): string => 'Drum'],
        ['saved times', 'drum' as const, (): string => `Drum, ${at(2)}`],
      ])(
        'keeps the detail that told twins apart by %s after both are deleted and one fails',
        async (_by, type, detail) => {
          vi.spyOn(console, 'error').mockImplementation(() => {});
          const { renders, buttons } = await openKicks([
            kick('one', 'drum', 2, 30),
            kick('two', type, 3, 20),
          ]);
          buttons.forEach((button) => fireEvent.click(button));
          await started(renders, 1);
          await deleteTheKicks();
          await renders[0].reject('encoder broke');
          expect(screen.getByRole('alert')).toHaveTextContent(`Kick (${detail()}): encoder broke`);
          notified('Download failed', new RegExp(`“Kick” \\(${detail()}\\) for download`));
        },
      );

      it('keeps the detail when both are deleted and the running one succeeds', async () => {
        const { renders, buttons } = await openKicks([
          kick('drum', 'drum', 2, 30),
          kick('keys', 'multisample', 3, 20),
        ]);
        buttons.forEach((button) => fireEvent.click(button));
        await started(renders, 1);
        await deleteTheKicks();
        await renders[0].resolve();
        expect(status()).toHaveTextContent('Download requested for Kick (Drum).');
        notified('Download requested', /download "Kick" \(Drum\)\./);
      });

      it('asks about one of two namesakes by the label of its row', async () => {
        await openKicks([kick('drum', 'drum', 2, 30), kick('keys', 'multisample', 3, 20)]);
        fireEvent.click(screen.getByRole('button', { name: 'Delete Kick (Multisample)' }));
        expect(screen.getByRole('dialog')).toHaveTextContent(
          'Delete "Kick (Multisample)" from the library?',
        );
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'cancel' }));
        fireEvent.click(screen.getByRole('button', { name: 'Delete Drum Kit 2' }));
        expect(screen.getByRole('dialog')).toHaveTextContent(
          'Delete "Drum Kit 2" from the library?',
        );
      });

      it.each([1280, 820])(
        'names every action of same-named rows apart at %ipx, and shows what differs',
        async (width) => {
          window.innerWidth = width;
          await openKicks([
            kick('first', 'drum', 2, 30),
            kick('second', 'drum', 3, 20),
            kick('keys', 'multisample', 4, 10),
          ]);
          for (const label of [
            `Kick (Drum, ${at(2)})`,
            `Kick (Drum, ${at(3)})`,
            'Kick (Multisample)',
          ])
            for (const name of [
              `Select ${label}`,
              `Load ${label}`,
              `Download ${label}`,
              `Preview first sample of ${label}`,
              `Edit details for ${label}`,
              `Delete ${label}`,
              `Add ${label} to favorites`,
            ])
              expect(
                screen.getByRole(/^Select/.test(name) ? 'checkbox' : 'button', { name }),
              ).toBeInTheDocument();
          // The type already sets the multisample row apart; the two drum rows show when saved.
          expect(screen.getByText(new RegExp(`^Drum, ${at(2)}`))).toBeInTheDocument();
          expect(screen.getByText(new RegExp(`^Drum, ${at(3)}`))).toBeInTheDocument();
          expect(screen.queryByText(/^Multisample, saved/)).not.toBeInTheDocument();
          expect(screen.getByRole('button', { name: 'Download Drum Kit 2' })).toBeInTheDocument();
        },
      );
    });

    it('names a success by what is known when it is published', async () => {
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      await started(renders, 1);
      // A namesake appears while the preset is rendering.
      mockIndexedDB.getPresetSummaries.mockResolvedValue([
        ...mockPresets,
        { ...mockPresets[1], id: 'namesake', name: 'Drum Kit 1' },
      ]);
      await act(async () => {
        window.dispatchEvent(new Event('library-refresh'));
      });
      await renders[0].resolve();
      expect(status()).toHaveTextContent('Download requested for Drum Kit 1 (Drum).');
      notified('Download requested', /download "Drum Kit 1" \(Drum\)\./);
    });

    it('reports a preset deleted while it was waiting and carries on', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      download('Multisample 1');
      await started(renders, 1);
      mockIndexedDB.getPreset.mockImplementation(async (id: string) =>
        id === 'preset-3' ? null : (mockPresets.find((preset) => preset.id === id) ?? null),
      );
      await renders[0].resolve();
      await started(renders, 2);
      expect(renders[1].name).toBe('Multisample 1');
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Drum Kit 2: Saved preset no longer exists',
      );
      notified('Download failed', /“Drum Kit 2” is no longer in the library/);
      await renders[1].resolve();
      expect(downloaded()).toEqual(['Drum Kit 1.preset.zip', 'Multisample 1.preset.zip']);
    });

    it('cancels everything and says what was dropped when the library is left', async () => {
      const renders = holdRenders();
      const view = await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      view.unmount();
      notified('Download canceled', /Drum Kit 1.*Drum Kit 2.*Nothing was downloaded/);
      await renders[0].resolve();
      expect(renders).toHaveLength(1);
      expect(downloaded()).toEqual([]);
    });

    it('says nothing on leaving when no export is running', async () => {
      const view = await open();
      stableDispatch.mockClear();
      view.unmount();
      expect(stableDispatch).not.toHaveBeenCalled();
    });

    it('moves focus to the heading when the export group goes after a hand-over', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const renders = holdRenders();
      await open();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      screen.getByRole('button', { name: 'Cancel export' }).focus();
      await renders[0].resolve();
      await started(renders, 2);
      expect(currentExport('Drum Kit 2')).toHaveFocus();
      await renders[1].reject('encoder broke');
      expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
    });

    it('announces each new warning once, from a region that was there before it', async () => {
      const renders = holdRenders();
      await open();
      const log = screen.getByRole('log', { name: 'Export warnings' });
      expect(log).toHaveAttribute('aria-live', 'polite');
      expect(log).toHaveAttribute('aria-relevant', 'additions');
      expect(log).toBeEmptyDOMElement();
      download('Drum Kit 1');
      download('Drum Kit 2');
      await started(renders, 1);
      const first = within(log).getByText('Drum Kit 1: Drum Kit 1 note');
      expect(speakers(/Drum Kit 1 note/)).toEqual([log]);
      const added: (string | null)[] = [];
      const observer = new MutationObserver((changes) =>
        changes.forEach((change) =>
          change.addedNodes.forEach((node) => added.push(node.textContent)),
        ),
      );
      observer.observe(log, { childList: true, subtree: true });
      await renders[0].resolve();
      await started(renders, 2);
      observer.disconnect();
      expect(added).toEqual(['Drum Kit 2: Drum Kit 2 note']);
      expect(within(log).getByText('Drum Kit 1: Drum Kit 1 note')).toBe(first);
    });
  });
});
