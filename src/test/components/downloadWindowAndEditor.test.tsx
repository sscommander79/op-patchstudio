import 'fake-indexeddb/auto';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProjectToolbar } from '../../components/common/ProjectToolbar';
import { DrumTool } from '../../components/drum/DrumTool';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
import {
  AppContextProvider,
  useAppContext,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { indexedDB } from '../../utils/indexedDB';
import { downloadBlob } from '../../utils/patchGeneration';

vi.mock('../../utils/patchGeneration', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../utils/patchGeneration')>()),
  downloadBlob: vi.fn(),
}));
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({
    play: vi.fn(),
    playWithADSR: vi.fn(),
    releaseNote: vi.fn(),
    stopCurrentPlayback: vi.fn(),
    stopAllNotes: vi.fn(),
  }),
}));
vi.mock('../../components/multisample/VirtualMidiKeyboard', () => ({
  VirtualMidiKeyboard: () => null,
}));
vi.mock('../../components/drum/DrumKeyboardContainer', () => ({
  DrumKeyboardContainer: () => null,
}));

type Instrument = 'drum' | 'multisample';
const LABEL = 'Download for OP-XY';

let state: AppState, dispatch: (action: AppAction) => void;
function Probe() {
  ({ state, dispatch } = useAppContext());
  return null;
}
const edit = (...payload: AppAction[]) => act(() => payload.forEach((action) => dispatch(action)));

function sound(name: string, midiNote: number, bringsLoop = false) {
  const audioBuffer = new AudioBuffer({ length: 800, sampleRate: 8000, numberOfChannels: 1 });
  return {
    file: new File(['x'], name),
    audioBuffer,
    metadata: {
      format: 'wav' as const,
      duration: 0.1,
      sampleRate: 8000,
      bitDepth: 16,
      channels: 1,
      isFloat: false,
      audioBuffer,
      fileSize: 4,
      midiNote,
      loopStart: bringsLoop ? 0.02 : 0,
      loopEnd: bringsLoop ? 0.08 : 0,
      hasLoopData: bringsLoop,
      bringsLoop,
    },
  };
}
const loadRecording = (midiNote: number, bringsLoop: boolean) =>
  edit({
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: { ...sound(`${midiNote}.wav`, midiNote, bringsLoop), rootNoteOverride: midiNote },
  });

/** The editor, with the toolbar that opens the download window, as in the app. */
function openEditor(instrument: Instrument) {
  render(
    <AppContextProvider>
      <Probe />
      <ProjectToolbar />
      <main>{instrument === 'drum' ? <DrumTool /> : <MultisampleTool />}</main>
    </AppContextProvider>,
  );
  edit({ type: 'SET_TAB', payload: instrument });
}
const closedLine = (within: Element) =>
  within.querySelector('details[data-advanced] > summary')!.textContent;
const editorLine = () => closedLine(screen.getByRole('main', { hidden: true }));
function openWindow() {
  fireEvent.click(screen.getByRole('button', { name: LABEL }));
  return screen.getByRole('dialog', { name: LABEL });
}
function closeWindow() {
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog')).toBeNull();
}

beforeEach(async () => {
  localStorage.clear();
  document.cookie.split('; ').forEach((cookie) => {
    document.cookie = `${cookie.split('=')[0]}=; max-age=0; path=/`;
  });
  vi.mocked(downloadBlob).mockClear();
  await indexedDB.clearAll();
});

describe.each(['drum', 'multisample'] as const)(
  'the settings of the download window (%s)',
  (instrument) => {
    const settings = () => (instrument === 'drum' ? state.drumSettings : state.multisampleSettings);
    const moved = () => {
      const { audioFormat, renameFiles, filenameSeparator } = settings();
      return { audioFormat, renameFiles, filenameSeparator };
    };
    const standard = { audioFormat: 'wav', renameFiles: false, filenameSeparator: ' ' };
    const changed = { audioFormat: 'aiff', renameFiles: true, filenameSeparator: '-' };

    beforeEach(() => {
      openEditor(instrument);
      if (instrument === 'drum')
        edit({ type: 'LOAD_DRUM_SAMPLE', payload: { index: 0, ...sound('kick.wav', 60) } });
      else loadRecording(60, false);
      // As in the files, so that only what a test sets is not standard.
      const kind = instrument === 'drum' ? 'DRUM' : 'MULTISAMPLE';
      edit(
        { type: `SET_${kind}_SAMPLE_RATE`, payload: 0 },
        { type: `SET_${kind}_BIT_DEPTH`, payload: 0 },
        { type: `SET_${kind}_CHANNELS`, payload: 0 },
      );
      const dialog = openWindow();
      fireEvent.change(within(dialog).getByLabelText('Audio format'), {
        target: { value: 'aiff' },
      });
      fireEvent.click(within(dialog).getByLabelText('Rename the sound files after the preset'));
      fireEvent.change(within(dialog).getByLabelText('Between the words of a file name'), {
        target: { value: '-' },
      });
      expect(moved()).toEqual(changed);
    });

    it('are counted there and not in the editor, and those of the editor only in the editor', () => {
      expect(closedLine(screen.getByRole('dialog'))).toBe('Advanced 3 changed');
      expect(editorLine()).toBe('Advanced standard settings');
      closeWindow();
      edit({
        type: instrument === 'drum' ? 'SET_DRUM_CHANNELS' : 'SET_MULTISAMPLE_CHANNELS',
        payload: 1,
      });
      expect(editorLine()).toBe('Advanced 1 changed');
      expect(closedLine(openWindow())).toBe('Advanced 3 changed');
    });

    it('stay when only the audio settings of the editor are reset', async () => {
      closeWindow();
      edit({
        type: instrument === 'drum' ? 'SET_DRUM_CHANNELS' : 'SET_MULTISAMPLE_CHANNELS',
        payload: 1,
      });
      fireEvent.click(screen.getByText('reset audio settings'));
      fireEvent.click(screen.getByRole('button', { name: 'ok' }));
      await waitFor(() => expect(editorLine()).toBe('Advanced standard settings'));
      expect(moved()).toEqual(changed);
    });

    it('are named and reset with the whole instrument, and one Undo brings them back', async () => {
      closeWindow();
      fireEvent.click(screen.getByText('Reset whole instrument'));
      expect(screen.getByRole('dialog')).toHaveTextContent('also those of the download window');
      fireEvent.click(screen.getByRole('button', { name: 'ok' }));
      await waitFor(() => expect(moved()).toEqual(standard));
      expect(editorLine()).toBe('Advanced standard settings');
      edit({ type: 'UNDO' });
      expect(moved()).toEqual(changed);
    });
  },
);

describe('the download takes the loop switch as the recordings give it', () => {
  async function download() {
    vi.mocked(downloadBlob).mockClear();
    const dialog = openWindow(),
      expected = buildDeviceExportPreflight(state, 'multisample').estimatedBytes;
    fireEvent.click(within(dialog).getByRole('button', { name: LABEL }));
    await waitFor(() => expect(downloadBlob).toHaveBeenCalledOnce());
    const zip = await JSZip.loadAsync(await vi.mocked(downloadBlob).mock.calls[0][0].arrayBuffer()),
      patch: { regions: Record<string, unknown>[] } = JSON.parse(
        await zip.file('patch.json')!.async('string'),
      ),
      files = await Promise.all(zip.file(/\.wav$/).map((file) => file.async('uint8array')));
    await within(dialog).findByRole('status', { name: 'Preset download status' });
    closeWindow();
    // What the window checks and what it makes are the same project.
    expect(files.reduce((sum, { byteLength }) => sum + byteLength, 0)).toBe(expected);
    return patch.regions.map((region) => region['loop.enabled']);
  }

  beforeEach(() => {
    openEditor('multisample');
    edit(
      { type: 'SET_MULTISAMPLE_PRESET_NAME', payload: 'Bells' },
      // As in the files, so that nothing has to be converted here.
      { type: 'SET_MULTISAMPLE_SAMPLE_RATE', payload: 0 },
      { type: 'SET_MULTISAMPLE_BIT_DEPTH', payload: 0 },
      { type: 'SET_MULTISAMPLE_CHANNELS', payload: 0 },
    );
  });

  it('on with loops only, off once one has none, and on when that one is left out', async () => {
    loadRecording(48, true);
    loadRecording(60, true);
    expect(await download()).toEqual([true, true]);
    loadRecording(72, false);
    expect(await download()).toEqual([false, false, false]);
    const last = state.multisampleFiles.findIndex(({ rootNote }) => rootNote === 72);
    edit({
      type: 'UPDATE_MULTISAMPLE_FILE',
      payload: { index: last, updates: { included: false } },
    });
    expect(await download()).toEqual([true, true]);
  });

  it('as it was set by hand, whatever the recordings bring', async () => {
    loadRecording(48, true);
    fireEvent.click(screen.getByRole('switch', { name: 'Looping' }));
    expect(await download()).toEqual([false]);
    loadRecording(60, true);
    expect(await download()).toEqual([false, false]);
    fireEvent.click(screen.getByRole('switch', { name: 'Looping' }));
    loadRecording(72, false);
    expect(await download()).toEqual([true, true, true]);
  });
});
