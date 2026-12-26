import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DrumTool } from '../../components/drum/DrumTool';
import { appReducer, useAppContext, useProjectHistory } from '../../context/AppContext';
import { AUDIO_CONSTANTS } from '../../utils/constants';

const audioImportMocks = vi.hoisted(() => ({ beginFiles: vi.fn(), beginDrop: vi.fn() }));

// Mock dependencies
vi.mock('../../context/AppContext');
const mockUseAppContext = vi.mocked(useAppContext) as unknown as {
  mockReturnValue(value: unknown): void;
  mockImplementation(factory: () => unknown): void;
};
vi.mock('../../components/common/AudioImportContext', () => ({
  useAudioImport: () => audioImportMocks,
}));

// Mock the hooks and components
vi.mock('../../hooks/useFileUpload', () => ({
  useFileUpload: () => ({
    handleDrumSampleUpload: vi.fn(),
    clearDrumSample: vi.fn(),
  }),
}));

vi.mock('../../utils/audio', () => ({
  audioBufferToWav: vi.fn(() => new ArrayBuffer(8)),
  getPatchSizeWarning: vi.fn(() => ({ warning: false, percentage: 0 })),
  formatFileSize: vi.fn((bytes: number) => `${bytes} bytes`),
}));

vi.mock('../../utils/libraryUtils', () => ({
  savePresetToLibrary: vi.fn(() => Promise.resolve({ success: true })),
}));

vi.mock('../../utils/sessionStorageIndexedDB', () => ({
  sessionStorageIndexedDB: {
    resetSavedToLibraryFlag: vi.fn(() => Promise.resolve()),
  },
}));

// Mock common components
vi.mock('../../components/common/ConfirmationModal', () => ({
  ConfirmationModal: ({
    isOpen,
    message,
    onConfirm,
    onCancel,
  }: {
    isOpen: boolean;
    message: string;
    onConfirm(): void;
    onCancel(): void;
  }) =>
    isOpen ? (
      <div data-testid="confirmation-modal">
        <div>{message}</div>
        <button onClick={onConfirm}>confirm</button>
        <button onClick={onCancel}>cancel</button>
      </div>
    ) : null,
}));

vi.mock('../../components/common/RecordingModal', () => ({
  RecordingModal: ({
    isOpen,
    start,
    target,
  }: {
    isOpen: boolean;
    start: string;
    target: { padIndex?: number };
  }) =>
    isOpen ? (
      <div data-testid="recording-modal">{`${start}, pad ${target.padIndex ?? 'open'}`}</div>
    ) : null,
}));

vi.mock('../../components/common/AudioProcessingSection', () => ({
  AudioProcessingSection: ({
    onResetAudioSettingsConfirm,
  }: {
    onResetAudioSettingsConfirm(): void;
  }) => (
    <div data-testid="audio-processing-section">
      <button onClick={onResetAudioSettingsConfirm}>reset audio settings</button>
    </div>
  ),
}));

vi.mock('../../components/common/GeneratePresetSection', () => ({
  GeneratePresetSection: ({
    hasChangesFromDefaults,
    renameFiles,
    onRenameFilesChange,
    filenameSeparator,
    onFilenameSeparatorChange,
    onResetAll,
    onSaveToLibrary,
    onDownloadPreset,
    onSaveSettingsAsDefault,
  }: {
    hasChangesFromDefaults: boolean;
    renameFiles: boolean;
    onRenameFilesChange(value: boolean): void;
    filenameSeparator: string;
    onFilenameSeparatorChange(value: string): void;
    onResetAll(): void;
    onSaveToLibrary(): void;
    onDownloadPreset(): void;
    onSaveSettingsAsDefault(): void;
  }) => (
    <div data-testid="generate-preset-section">
      <span data-testid="has-changes-from-defaults">{hasChangesFromDefaults.toString()}</span>
      <button onClick={onResetAll}>reset all</button>
      <button onClick={onSaveSettingsAsDefault}>save as default</button>
      <button onClick={onSaveToLibrary}>save to library</button>
      <button onClick={onDownloadPreset}>download preset</button>
      <input
        data-testid="rename-files-toggle"
        type="checkbox"
        checked={renameFiles}
        onChange={(e) => onRenameFilesChange(e.target.checked)}
      />
      <select
        data-testid="filename-separator-select"
        value={filenameSeparator}
        onChange={(e) => onFilenameSeparatorChange(e.target.value)}
      >
        <option value=" ">space</option>
        <option value="-">hyphen</option>
      </select>
    </div>
  ),
}));

vi.mock('../../components/common/PatchSizeIndicator', () => ({
  PatchSizeIndicator: () => <div data-testid="patch-size-indicator" />,
}));
vi.mock('../../components/common/FileDetailsBadges', () => ({
  FileDetailsBadges: () => <div data-testid="file-details-badges" />,
}));

vi.mock('../../components/drum/DrumSampleTable', () => ({
  DrumSampleTable: ({
    onFileUpload,
    onFilesUpload,
    onClearSample,
    onRecordSample,
    onSliceSample,
  }: {
    onFileUpload(index: number, file: File): void;
    onFilesUpload(index: number, files: File[]): void;
    onClearSample(index: number): void;
    onRecordSample(index: number): void;
    onSliceSample(index: number): void;
  }) => (
    <div data-testid="drum-sample-table">
      <button onClick={() => onFileUpload(0, new File([''], 'test.wav'))}>upload sample</button>
      <button
        onClick={() =>
          onFilesUpload(0, [
            new File(['audio'], 'valid.weird'),
            new File([], 'empty.wav'),
            new File(['text'], 'unsupported.txt'),
          ])
        }
      >
        upload batch
      </button>
      <button onClick={() => onClearSample(0)}>clear sample</button>
      <button onClick={() => onRecordSample(0)}>record sample</button>
      <button onClick={() => onSliceSample(0)}>slice loaded sample</button>
    </div>
  ),
}));

vi.mock('../../components/drum/SliceAudioModal', () => ({
  SliceAudioModal: ({
    isOpen,
    request,
    onApply,
  }: {
    isOpen: boolean;
    request: { kind: string };
    onApply(id: string, prepared: { sourceIdentity: string }): void;
  }) =>
    isOpen ? (
      <div data-testid="slice-audio-modal">
        <span>{request.kind}</span>
        <button onClick={() => onApply('mock-operation', { sourceIdentity: 'source' })}>
          apply mocked slices
        </button>
      </div>
    ) : null,
}));

vi.mock('../../components/drum/DrumPresetSettings', () => ({
  DrumPresetSettings: () => <div data-testid="drum-preset-settings" />,
}));

vi.mock('./DrumBulkEditModal', () => ({
  DrumBulkEditModal: ({ isOpen, onClose }: { isOpen: boolean; onClose(): void }) =>
    isOpen ? (
      <div data-testid="bulk-edit-modal">
        <button onClick={onClose}>close</button>
      </div>
    ) : null,
}));

vi.mock('../../components/drum/DrumKeyboardContainer', () => ({
  DrumKeyboardContainer: ({
    hidden,
    onFileUpload,
    onSelectSample,
  }: {
    hidden: boolean;
    onFileUpload(index: number, file: File): void;
    onSelectSample(index: number): void;
  }) => (
    <div data-testid="drum-keyboard-container" hidden={hidden}>
      <button onClick={() => onFileUpload(0, new File([''], 'test.wav'))}>upload test</button>
      <button onClick={() => onSelectSample(3)}>select SD2</button>
    </div>
  ),
}));

// Mock window resize
Object.defineProperty(window, 'innerWidth', {
  writable: true,
  configurable: true,
  value: 1024,
});

describe('DrumTool', () => {
  const mockDispatch = vi.fn();

  const defaultState = {
    currentTab: 'drum' as const,
    drumSettings: {
      sampleRate: 0,
      bitDepth: 0,
      channels: 0,
      presetName: '',
      normalize: false,
      normalizeLevel: AUDIO_CONSTANTS.DRUM_NORMALIZATION_LEVEL,
      autoZeroCrossing: false,
      renameFiles: false, // always present
      filenameSeparator: ' ', // always present
      audioFormat: 'wav',
      presetSettings: {
        playmode: 'poly' as const,
        transpose: 0,
        velocity: 20,
        volume: 69,
        width: 0,
      },
    },
    drumSamples: Array.from({ length: 24 }, (_, index) => ({
      file: null,
      audioBuffer: null,
      name: '',
      isLoaded: false,
      inPoint: 0,
      outPoint: 0,
      playmode: 'oneshot' as const,
      reverse: false,
      tune: 0,
      pan: 0,
      gain: 0,
      hasBeenEdited: false,
      isAssigned: true,
      assignedKey: index,
      originalBitDepth: 16,
      originalSampleRate: 44100,
      originalChannels: 2,
      fileSize: 0,
      duration: 0,
      isFloat: false,
    })),
    multisampleSettings: {
      sampleRate: 0,
      bitDepth: 0,
      channels: 0,
      presetName: '',
      normalize: false,
      normalizeLevel: AUDIO_CONSTANTS.MULTISAMPLE_NORMALIZATION_LEVEL,
      cutAtLoopEnd: false,
      gain: 0,
      loopEnabled: true,
      loopOnRelease: true,
      renameFiles: false,
      filenameSeparator: ' ' as const,
    },
    multisampleFiles: [],
    selectedMultisample: null,
    isLoading: false,
    error: null,
    isDrumKeyboardPinned: false,
    isMultisampleKeyboardPinned: false,
    midiNoteMapping: 'C3' as const,
    notifications: [],
    importedDrumPreset: null,
    importedMultisamplePreset: null,
    isSessionRestorationModalOpen: false,
    sessionInfo: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();

    // A question works out what its yes would leave.
    vi.mocked(appReducer).mockImplementation((state) => state);
    // Mock useAppContext
    mockUseAppContext.mockReturnValue({
      state: defaultState,
      dispatch: mockDispatch,
    });
    vi.mocked(useProjectHistory).mockReturnValue({
      beginEdit: vi.fn(),
      endEdit: vi.fn(),
      cancelEdit: vi.fn(),
      canUndo: false,
      canRedo: false,
      historyLimited: false,
    });
  });

  it('should render without crashing', () => {
    render(<DrumTool />);
    fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));

    expect(screen.getByTestId('drum-keyboard-container')).toBeVisible();
    expect(screen.getByTestId('drum-sample-table')).toBeInTheDocument();
    expect(screen.getByTestId('drum-preset-settings')).toBeInTheDocument();
    expect(screen.getByTestId('audio-processing-section')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Focus', hidden: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('sends one complete desktop row batch to shared intake without caller filtering', async () => {
    render(<DrumTool />);
    fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
    await userEvent.click(screen.getByRole('button', { name: 'upload batch' }));
    expect(audioImportMocks.beginFiles).toHaveBeenCalledTimes(1);
    const [files, intent] = audioImportMocks.beginFiles.mock.calls[0];
    expect(files.map((file: File) => file.name)).toEqual([
      'valid.weird',
      'empty.wav',
      'unsupported.txt',
    ]);
    expect(intent).toEqual({ instrument: 'drum', drumPads: [0, 1, 2] });
  });

  it('targets an explicitly selected pad for one Add sounds file but keeps folder import in batch mode', async () => {
    render(<DrumTool />);
    await userEvent.click(screen.getByRole('button', { name: 'Open the empty kit →' }));
    await userEvent.click(screen.getByRole('button', { name: 'select SD2' }));
    const sound = new File(['audio'], 'snare.wav', { type: 'audio/wav' });
    fireEvent.change(screen.getByLabelText('choose drum audio files'), {
      target: { files: [sound] },
    });
    expect(audioImportMocks.beginFiles).toHaveBeenLastCalledWith([sound], {
      instrument: 'drum',
      drumPads: [3],
    });
    const folderSound = new File(['audio'], 'folder.wav', { type: 'audio/wav' });
    fireEvent.change(screen.getByLabelText('choose drum sample folder'), {
      target: { files: [folderSound] },
    });
    expect(audioImportMocks.beginFiles).toHaveBeenLastCalledWith([folderSound], {
      instrument: 'drum',
    });
  });

  it('routes an unassigned Focus replacement through identity-bound shared intake', async () => {
    const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000),
      file = new File(['tray'], 'tray.wav');
    const tray = {
      ...defaultState.drumSamples[0],
      file,
      audioBuffer,
      name: file.name,
      isLoaded: true,
      isAssigned: false,
      assignedKey: undefined,
      outPoint: audioBuffer.duration,
      duration: audioBuffer.duration,
      sourceIdentity: 'old-source',
      sliceProvenance: {
        sourceIdentity: 'old-source',
        sourceName: 'break.wav',
        startFrame: 0,
        endFrame: 8,
        sourceFrameCount: 8,
        sourceSampleRate: 8_000,
        sourceChannels: 1,
      },
    };
    mockUseAppContext.mockReturnValue({
      state: { ...defaultState, drumSamples: [...defaultState.drumSamples, tray] },
      dispatch: mockDispatch,
    });
    render(<DrumTool />);
    fireEvent.click(screen.getByRole('button', { name: 'tray.wav', hidden: true }));
    const replacement = new File(['replacement'], 'replacement.wav', { type: 'audio/wav' });
    fireEvent.change(screen.getByLabelText('Choose audio for the selected sound without a pad'), {
      target: { files: [replacement] },
    });
    expect(audioImportMocks.beginFiles).toHaveBeenCalledWith([replacement], {
      instrument: 'drum',
      drumReplacement: { file, audioBuffer },
    });
  });

  it('opens the shared slicer for an existing sample and dispatches its one prepared batch', async () => {
    const source = new AudioContext().createBuffer(1, 100, 48000);
    const loaded = {
      ...defaultState.drumSamples[0],
      file: new File(['x'], 'break.wav', { type: 'audio/wav' }),
      audioBuffer: source,
      name: 'break.wav',
      isLoaded: true,
      duration: source.duration,
      fileSize: 1,
    };
    mockUseAppContext.mockReturnValue({
      state: { ...defaultState, drumSamples: [loaded, ...defaultState.drumSamples.slice(1)] },
      dispatch: mockDispatch,
    });
    render(<DrumTool />);
    fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
    await userEvent.click(screen.getByRole('button', { name: 'slice loaded sample' }));
    expect(screen.getByTestId('slice-audio-modal')).toHaveTextContent('existing');
    await userEvent.click(screen.getByRole('button', { name: 'apply mocked slices' }));
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'COMMIT_PREPARED_SLICES',
      payload: { operationId: 'mock-operation', prepared: { sourceIdentity: 'source' } },
    });
  });

  it('should handle reset all button click', async () => {
    render(<DrumTool />);

    const resetButton = screen.getByText('Reset whole instrument');
    await userEvent.click(resetButton);

    // Should open confirmation modal
    await waitFor(() => {
      expect(screen.getByTestId('confirmation-modal')).toBeInTheDocument();
    });

    // Click confirm
    const confirmButton = screen.getByText('confirm');
    await userEvent.click(confirmButton);

    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'BATCH_EDIT',
      payload: expect.arrayContaining([
        { type: 'CLEAR_ALL_DRUM_SAMPLES' },
        { type: 'SET_DRUM_PRESET_NAME', payload: '' },
        { type: 'SET_DRUM_RENAME_FILES', payload: false },
        { type: 'SET_DRUM_FILENAME_SEPARATOR', payload: ' ' },
      ]),
      projectGeneration: 0,
    });
  });

  describe('the one screen', () => {
    /** Pads by their index, each with a sound of its own. */
    const kit = (...pads: number[]) => {
      const drumSamples: unknown[] = [...defaultState.drumSamples];
      for (const index of pads)
        drumSamples[index] = {
          ...defaultState.drumSamples[0],
          file: new File(['x'], `sound ${index}.wav`),
          audioBuffer: new AudioContext().createBuffer(1, 100, 48000),
          name: `sound ${index}.wav`,
          isLoaded: true,
          isAssigned: index < 24,
          transpose: 0,
        };
      return drumSamples;
    };
    const given = (state: object) =>
      mockUseAppContext.mockReturnValue({
        state: { ...defaultState, ...state },
        dispatch: mockDispatch,
      });
    const button = (name: string | RegExp) => screen.queryByRole('button', { name });
    const advanced = () => document.querySelectorAll('.drum-design > details[data-advanced]');

    it('opens an empty kit on its sources: four of them, and one line of links', () => {
      render(<DrumTool />);
      expect(
        screen.getByRole('heading', { name: 'where are your drum sounds?', level: 1 }),
      ).toBeVisible();
      const well = screen.getByRole('region', { name: 'add to your kit' });
      expect([...well.querySelectorAll(':scope > button')].map((row) => row.textContent)).toEqual([
        expect.stringMatching(/^Audio files/),
        expect.stringMatching(/^Record a whole kit/),
        expect.stringMatching(/^Record one sound/),
        expect.stringMatching(/^Slice a recording/),
      ]);
      expect(
        [...well.querySelectorAll('.drum-text-actions button')].map((link) => link.textContent),
      ).toEqual([
        'Folder →',
        'Library →',
        'Project backup →',
        'OP-1 preset →',
        'Open the empty kit →',
      ]);
      expect(screen.getByTestId('drum-keyboard-container')).not.toBeVisible();
      expect(screen.queryByRole('navigation')).toBeNull();
      expect(advanced()).toHaveLength(1);
      expect(advanced()[0]).not.toHaveAttribute('open');
      expect(screen.queryByText(/guide/i)).toBeNull();
    });

    it('goes to the empty kit and back to the sources', async () => {
      render(<DrumTool />);
      await userEvent.click(button('Open the empty kit →')!);
      expect(screen.getByRole('heading', { name: 'your drum kit', level: 1 })).toHaveFocus();
      expect(screen.getByTestId('drum-keyboard-container')).toBeVisible();
      expect(button(/^Audio files/)).toBeNull();
      await userEvent.click(button('Add sounds')!);
      expect(button(/^Audio files/)).toBeVisible();
      expect(
        screen.getByRole('heading', { name: 'where are your drum sounds?', level: 1 }),
      ).toHaveFocus();
    });

    it('shows a filled kit itself, and comes back from the sources without a change', async () => {
      given({ drumSamples: kit(0) });
      render(<DrumTool />);
      expect(screen.getByTestId('drum-keyboard-container')).toBeVisible();
      expect(screen.getByText('Pad 1, kick')).toBeVisible();
      await userEvent.click(button('Add sounds')!);
      expect(button('Open the empty kit →')).toBeNull();
      await userEvent.click(button('Back to the kit →')!);
      expect(screen.getByTestId('drum-keyboard-container')).toBeVisible();
      expect(mockDispatch).not.toHaveBeenCalled();
    });

    it('has each action once in view for the chosen pad', () => {
      given({ drumSamples: kit(0) });
      render(<DrumTool />);
      const inView = screen
        .getAllByRole('button')
        .filter((item) => !item.closest('details'))
        .map((item) => item.textContent);
      for (const name of ['Add sounds', 'Trim', 'Replace', 'Record here', 'Listen', 'Remove →'])
        expect(inView.filter((item) => item === name)).toEqual([name]);
      expect(inView).not.toContain('Undo');
      expect(inView).not.toContain('Clear kit');
    });

    it.each([
      ['Record a whole kit', 'kit, pad open'],
      ['Record one sound', 'one, pad open'],
    ])('%s opens the recorder for that', async (name, opened) => {
      render(<DrumTool />);
      await userEvent.click(button(new RegExp(`^${name}`))!);
      expect(screen.getByTestId('recording-modal')).toHaveTextContent(opened);
    });

    it('records one sound for the chosen pad and from the table', async () => {
      given({ drumSamples: kit(0) });
      render(<DrumTool />);
      await userEvent.click(button('select SD2')!);
      await userEvent.click(button('Record here')!);
      expect(screen.getByTestId('recording-modal')).toHaveTextContent('one, pad 3');
      fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
      await userEvent.click(button('record sample')!);
      expect(screen.getByTestId('recording-modal')).toHaveTextContent('one, pad 0');
    });

    const committed = { operationId: 'added', status: 'committed' as const };
    it.each(['importCommitResult', 'sliceCommitResult', 'recordingCommitResult'])(
      'shows the kit with the first new pad after %s',
      async (receipt) => {
        const before = kit(0);
        given({ drumSamples: before });
        const { rerender } = render(<DrumTool />);
        await userEvent.click(button('Add sounds')!);
        const after = [...before];
        after[4] = kit(4)[4];
        after[9] = kit(9)[9];
        given({ drumSamples: after, [receipt]: committed });
        rerender(<DrumTool />);
        expect(screen.getByTestId('drum-keyboard-container')).toBeVisible();
        expect(screen.getByText('Pad 5, rim')).toBeVisible();
        expect(screen.getByRole('heading', { name: 'your drum kit', level: 1 })).toHaveFocus();

        // Nobody chose that pad, so the next file is not meant for it.
        const file = new File(['audio'], 'next.wav');
        fireEvent.change(screen.getByLabelText('choose drum audio files'), {
          target: { files: [file] },
        });
        expect(audioImportMocks.beginFiles).toHaveBeenLastCalledWith([file], {
          instrument: 'drum',
        });
      },
    );

    it('keeps the chosen pad when sounds change without new ones being added', async () => {
      const before = kit(0, 4);
      given({ drumSamples: before, importCommitResult: committed });
      const { rerender } = render(<DrumTool />);
      await userEvent.click(button('select SD2')!);
      const louder = [...before];
      louder[4] = { ...(before[4] as object), gain: 3 };
      given({ drumSamples: louder, importCommitResult: committed });
      rerender(<DrumTool />);
      expect(screen.getByText('Pad 4, snare alt')).toBeVisible();
    });

    it('stays on the sources when nothing was added', async () => {
      const drumSamples = kit(0);
      given({ drumSamples });
      const { rerender } = render(<DrumTool />);
      await userEvent.click(button('Add sounds')!);
      given({ drumSamples, importCommitResult: { operationId: 'no', status: 'rejected' } });
      rerender(<DrumTool />);
      expect(button(/^Audio files/)).toBeVisible();
    });

    it('keeps the pad in view when its sound, the last one, is removed', async () => {
      given({ drumSamples: kit(0) });
      const { rerender } = render(<DrumTool />);
      await userEvent.click(button('Remove →')!);
      await userEvent.click(button('confirm')!);
      given({ drumSamples: [...defaultState.drumSamples] });
      rerender(<DrumTool />);
      expect(screen.getByText('Pad 1, kick')).toBeVisible();
      expect(button('Record here')).toBeEnabled();
    });

    it('says in view how many sounds have no pad', () => {
      given({ drumSamples: kit(0, 24, 25) });
      const { rerender } = render(<DrumTool />);
      expect(screen.getByText('2 sounds have no pad yet. Look under Advanced.')).toBeVisible();
      given({ drumSamples: kit(0) });
      rerender(<DrumTool />);
      expect(screen.queryByText(/no pad yet/)).toBeNull();
    });

    it('goes to the sources when all sounds are cleared', () => {
      given({ drumSamples: kit(0) });
      const { rerender } = render(<DrumTool />);
      given({ drumSamples: [...defaultState.drumSamples] });
      rerender(<DrumTool />);
      expect(button(/^Audio files/)).toBeVisible();
    });

    it('counts in the closed line what is not standard, for the pad and for the kit', () => {
      const drumSamples = kit(0);
      given({ drumSamples });
      const { rerender } = render(<DrumTool />);
      expect(advanced()[0].querySelector('summary')).toHaveTextContent('standard settings');
      drumSamples[0] = { ...(drumSamples[0] as object), gain: 3, reverse: true };
      given({ drumSamples, drumSettings: { ...defaultState.drumSettings, normalize: true } });
      rerender(<DrumTool />);
      expect(advanced()[0].querySelector('summary')).toHaveTextContent('3 changed');
      const headings = [...advanced()[0].querySelectorAll('h2')].map((item) => item.textContent);
      expect(headings).toEqual(['This sound', 'Whole kit']);
    });

    it.each([
      ['Lower row', [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23]],
      ['Upper row', [1, 3, 5, 8, 10, 13, 15, 17, 20, 22]],
    ])('loads files on the pads of the %s with a file chooser', (row, drumPads) => {
      render(<DrumTool />);
      const files = [new File(['a'], 'a.wav'), new File(['b'], 'b.wav')];
      fireEvent.change(screen.getByLabelText(`choose sounds for the ${row.toLowerCase()}`), {
        target: { files },
      });
      expect(audioImportMocks.beginFiles).toHaveBeenLastCalledWith(files, {
        instrument: 'drum',
        drumPads,
      });
    });
  });
});
