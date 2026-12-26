import { useMultisampleRootChoice } from '../../components/multisample/useMultisampleRootChoice';
import type { ReactNode } from 'react';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { useFileUpload } from '../../hooks/useFileUpload';
import { fireEvent, render as rtlRender, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppContext } from '../../context/AppContext';
import { MultisampleFocusWorkspace } from '../../components/multisample/MultisampleFocusWorkspace';
import { MultisampleRecordingSettings } from '../../components/multisample/MultisampleRecordingSettings';
import { useRecordingPreview } from '../../hooks/useRecordingPreview';
import { ExportPreflight } from '../../components/common/ExportPreflight';
import { duplicateZone, legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';
import { MultisampleSampleTable } from '../../components/multisample/MultisampleSampleTable';
vi.mock('../../context/AppContext', async (original) => ({
  ...(await original<typeof import('../../context/AppContext')>()),
  useAppContext: vi.fn(),
}));
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ playWithADSR: vi.fn(), releaseNote: vi.fn() }),
}));
vi.mock('../../components/common/SmallWaveform', () => ({ SmallWaveform: () => null }));
vi.mock('../../components/common/WaveformZoomModal', () => ({ WaveformZoomModal: () => null }));
vi.mock('../../utils/audioFormats', async (original) => ({
  ...(await original<typeof import('../../utils/audioFormats')>()),
  readAudioMetadata: async () => {
    const zone = duplicateZone('drop.wav');
    return {
      duration: zone.outPoint,
      midiNote: 60,
      audioBuffer: zone.audioBuffer,
      hasLoopData: false,
    };
  },
}));
vi.mock('../../hooks/usePatchGeneration', () => ({
  usePatchGeneration: () => ({ generateMultisamplePatchFile: vi.fn() }),
}));
const dispatch = vi.fn();
const render = (ui: ReactNode) =>
  rtlRender(<MultisampleRootChoiceProvider>{ui}</MultisampleRootChoiceProvider>);
function Editor() {
  const sample = useAppContext().state.multisampleFiles[0],
    preview = useRecordingPreview(sample);
  return (
    <>
      <MultisampleFocusWorkspace
        selectedIndex={0}
        preview={preview}
        onSelect={vi.fn()}
        onReplace={vi.fn()}
      />
      <MultisampleRecordingSettings
        selectedIndex={0}
        sample={sample}
        preview={preview}
        onRecord={vi.fn()}
        onClear={vi.fn()}
      />
    </>
  );
}
beforeEach(() => {
  dispatch.mockClear();
  vi.mocked(useAppContext).mockReturnValue({
    importPresetFile: vi.fn(async () => {}),
    state: legacyDuplicateState(),
    dispatch,
  } as unknown as ReturnType<typeof useAppContext>);
});
describe('visible multisample root conflicts', () => {
  it('flags the focus zone and blocks export with both names', () => {
    render(
      <>
        <Editor />
        <ExportPreflight instrument="multisample" onClose={vi.fn()} />
      </>,
    );
    expect(screen.getByRole('img', { name: 'Root-note conflict for legacy-a.wav' })).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: 'Include this recording in the preset' }),
    ).toBeChecked();
    expect(screen.getByRole('button', { name: 'Download for OP-XY' })).toBeDisabled();
    expect(
      screen.getAllByText(/Root-note conflict.*legacy-a.wav.*legacy-b.wav/).length,
    ).toBeGreaterThan(0);
  });
  it('offers replace, nearest free key and cancel; cancel dispatches nothing', () => {
    const state = {
      ...legacyDuplicateState(),
      multisampleFiles: [duplicateZone('a.wav', 48), duplicateZone('b.wav', 60)],
    };
    vi.mocked(useAppContext).mockReturnValue({
      importPresetFile: vi.fn(async () => {}),
      state,
      dispatch,
    } as unknown as ReturnType<typeof useAppContext>);
    render(<Editor />);
    fireEvent.click(screen.getByRole('button', { name: 'Change key' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Key of this recording' }), {
      target: { value: '60' },
    });
    expect(screen.getByRole('dialog', { name: 'Root note already assigned' })).toBeVisible();
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Replace' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nearest free key' })).toBeVisible();
    fireEvent.click(screen.getByRole('dialog').querySelector('button[data-initial-focus]')!);
    expect(dispatch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Change key' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Key of this recording' }), {
      target: { value: '60' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Nearest free key' }));
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: { rootNote: 60, note: 'C3' },
        resolution: 'nearest',
        expected: state.multisampleFiles[0],
      },
      projectGeneration: 0,
    });
  });
});

it('fallback explicit-drop upload offers a choice and cancel leaves project state untouched', async () => {
  function Fallback() {
    const upload = useFileUpload();
    return (
      <>
        <button
          onClick={() => void upload.handleMultisampleUpload(new File(['new'], 'drop.wav'), 60)}
        >
          Drop onto 60
        </button>
      </>
    );
  }
  render(<Fallback />);
  fireEvent.click(screen.getByRole('button', { name: 'Drop onto 60' }));
  const dialog = await screen.findByRole('dialog', { name: 'Root note already assigned' });
  expect(screen.getByRole('button', { name: 'Replace' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Nearest free key' })).toBeVisible();
  fireEvent.click(dialog.querySelector('button[data-initial-focus]')!);
  expect(dispatch.mock.calls.some(([action]) => action.type === 'LOAD_MULTISAMPLE_FILE')).toBe(
    false,
  );
});

it.each([null, NaN, 60.5, -1, 128])(
  'flags invalid root %s with distinct accessible wording and an edit path',
  (rootNote) => {
    const state = legacyDuplicateState();
    state.multisampleFiles = [{ ...duplicateZone('invalid.wav'), rootNote: rootNote as number }];
    vi.mocked(useAppContext).mockReturnValue({
      importPresetFile: vi.fn(async () => {}),
      state,
      dispatch,
    } as ReturnType<typeof useAppContext>);
    function EditInvalid() {
      const choice = useMultisampleRootChoice();
      return (
        <button onClick={() => choice.request(0, { included: true })}>Review invalid root</button>
      );
    }
    render(
      <>
        <Editor />
        <EditInvalid />
      </>,
    );
    expect(screen.getByRole('img', { name: 'Invalid root note for invalid.wav' })).toBeVisible();
    expect(screen.queryByText(/Root-note conflict/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Review invalid root'));
    expect(screen.getByRole('dialog', { name: 'Invalid root note' })).toBeVisible();
    expect(
      within(screen.getByRole('dialog')).queryByRole('button', { name: 'Replace' }),
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Edit the root' }), {
      target: { value: '61' },
    });
    expect(dispatch).toHaveBeenCalledWith({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: {
        index: 0,
        updates: { included: true, rootNote: 61 },
        expected: state.multisampleFiles[0],
      },
      projectGeneration: 0,
    });
  },
);

it('table Enter commits through blur once, so one Cancel closes the only queued choice', () => {
  const state = {
    ...legacyDuplicateState(),
    multisampleFiles: [duplicateZone('high.wav', 72), duplicateZone('low.wav', 60)],
  };
  vi.mocked(useAppContext).mockReturnValue({
    importPresetFile: vi.fn(async () => {}),
    state,
    dispatch,
  } as ReturnType<typeof useAppContext>);
  render(
    <MultisampleSampleTable
      onFileUpload={vi.fn()}
      onClearSample={vi.fn()}
      onRecordSample={vi.fn()}
      onFilesSelected={vi.fn()}
    />,
  );
  const root = screen.getByDisplayValue('C4');
  root.focus();
  fireEvent.change(root, { target: { value: '60' } });
  expect(fireEvent.keyDown(root, { key: 'Enter' })).toBe(false);
  expect(screen.getByRole('dialog', { name: 'Root note already assigned' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(root).toHaveValue('C4');
  expect(dispatch).not.toHaveBeenCalled();
});
