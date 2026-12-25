import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialState, type AppState } from '../../context/AppContext';
import * as audioExport from '../../utils/audioExport';
import { buildDeviceExportPreflight } from '../../utils/deviceExportPreflight';
import { findFitPlan } from '../../utils/fitToSize';
import {
  buildLibraryBatchArchive,
  preflightSavedPreset,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import type { LibraryPreset } from '../../utils/libraryUtils';
import { generateDrumPatch, generateMultisamplePatch } from '../../utils/patchGeneration';
import { encodeStoredAudio } from '../../utils/storedAudio';

const REFUSAL =
  '“surround.wav” has 6 channels. An OP-XY preset can only hold mono and stereo sounds. Convert the file to mono or stereo in an audio editor and add it again.';

function sound(name: string, channels: number) {
  const audioBuffer = new AudioBuffer({
    numberOfChannels: channels,
    length: 64,
    sampleRate: 44_100,
  });
  return {
    file: new File(['source'], name, { type: 'audio/wav' }),
    audioBuffer,
    name,
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    originalSampleRate: 44_100,
    originalBitDepth: 16,
    originalChannels: channels,
  };
}
function project(channels: 0 | 1 = 0, surround = 6): AppState {
  const files = [sound('stereo.wav', 2), sound('surround.wav', surround)];
  return {
    ...initialState,
    drumSettings: { ...initialState.drumSettings, presetName: 'Kit', channels },
    multisampleSettings: { ...initialState.multisampleSettings, presetName: 'Keys', channels },
    drumSamples: files.map((file, index) => ({ ...initialState.drumSamples[index], ...file })),
    multisampleFiles: files.map((file, index) => ({
      ...file,
      rootNote: 60 + index,
      loopStart: 0,
      loopEnd: file.outPoint,
    })),
  };
}
const saved = (type: 'drum' | 'multisample'): LibraryPreset => {
  const { drumSettings, multisampleSettings, drumSamples, multisampleFiles } = project();
  return {
    id: 'saved',
    name: 'Saved',
    type,
    createdAt: 1,
    updatedAt: 1,
    isFavorite: false,
    data: {
      drumSettings,
      multisampleSettings,
      midiNoteMapping: 'C3',
      drumSamples:
        type === 'drum'
          ? drumSamples.map(({ audioBuffer, ...rest }, originalIndex) => ({
              ...rest,
              originalIndex,
              audioBlob: encodeStoredAudio(audioBuffer!),
            }))
          : [],
      multisampleFiles:
        type === 'multisample'
          ? multisampleFiles.map(({ audioBuffer, ...rest }) => ({
              ...rest,
              audioBlob: encodeStoredAudio(audioBuffer!),
            }))
          : [],
    },
  } as unknown as LibraryPreset;
};

afterEach(() => vi.restoreAllMocks());

describe.each(['drum', 'multisample'] as const)('a %s sound of 6 channels', (instrument) => {
  const generate = instrument === 'drum' ? generateDrumPatch : generateMultisamplePatch;

  it('is listed among the things to fix before the download', () => {
    expect(buildDeviceExportPreflight(project(), instrument).errors).toEqual([REFUSAL]);
  });

  it.each(['mono', 'keep'])('stops a %s export before any sound is encoded', async (channels) => {
    const encode = vi.spyOn(audioExport, 'exportAudioBuffer');
    await expect(generate(project(), 'Kit', undefined, undefined, channels)).rejects.toThrow(
      REFUSAL,
    );
    expect(encode).not.toHaveBeenCalled();
  });

  it.each([0, 1] as const)('stops Fit to size (channel setting %i)', async (channels) => {
    await expect(findFitPlan(project(channels), instrument)).rejects.toThrow(REFUSAL);
  });

  it('stops the library download of one preset and of several', async () => {
    const preset = saved(instrument);
    expect((await preflightSavedPreset(preset)).errors).toEqual([REFUSAL]);
    await expect(renderSavedPreset(preset)).rejects.toThrow(REFUSAL);
    await expect(buildLibraryBatchArchive([preset])).rejects.toThrow(REFUSAL);
  });
});

it('says nothing about mono and stereo sounds, or about sounds that are not exported', () => {
  expect(buildDeviceExportPreflight(project(0, 1), 'drum').errors).toEqual([]);
  const state = project();
  state.multisampleFiles[1].included = false;
  state.drumSamples[1] = { ...state.drumSamples[1], isAssigned: false, assignedKey: undefined };
  expect(buildDeviceExportPreflight(state, 'multisample').errors).toEqual([]);
  expect(buildDeviceExportPreflight(state, 'drum').errors).toEqual([]);
});
