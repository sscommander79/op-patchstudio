import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import {
  buildLibraryBatchArchive,
  libraryPresetFolderNames,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import type { LibraryPreset } from '../../utils/libraryUtils';
import * as libraryUtils from '../../utils/libraryUtils';
import * as patchGeneration from '../../utils/patchGeneration';
import * as batchExports from '../../utils/libraryBatchExport';
import { defaultDrumSettings, defaultMultisampleSettings } from '../../utils/defaultSettings';
import { encodeStoredAudio } from '../../utils/storedAudio';
import { percentToInternal } from '../../utils/valueConversions';

const preset = (id: string, name: string): LibraryPreset => ({
  id,
  name,
  type: 'drum',
  data: { drumSettings: {}, multisampleSettings: {}, drumSamples: [], multisampleFiles: [] },
  createdAt: 1,
  updatedAt: 1,
  isFavorite: false,
});
const rendered = async (name: string): Promise<Blob> => {
  const zip = new JSZip();
  zip.file('patch.json', JSON.stringify({ name, regions: [{ sample: 'pad..take.wav' }] }));
  zip.file('pad..take.wav', new Uint8Array([1, 2, 3]));
  return zip.generateAsync({ type: 'blob' });
};

afterEach(() => vi.restoreAllMocks());

describe('library batch export', () => {
  it('allocates safe, case-insensitive unique preset folders', () => {
    expect(
      libraryPresetFolderNames([
        preset('1', 'Stage/Keys'),
        preset('2', 'stagekeys'),
        preset('3', 'CON.txt'),
        preset('4', '../'),
      ]),
    ).toEqual(['StageKeys.preset', 'stagekeys-2.preset', 'Preset.preset', 'Preset-2.preset']);
  });

  it('packages complete device presets in selection order into one extraction-ready archive', async () => {
    const inputs = [preset('a', 'Stage drums'), preset('b', 'Stage keys')];
    const progress: string[] = [];
    const render = vi.fn(async (item: LibraryPreset) => rendered(item.name));
    const blob = await buildLibraryBatchArchive(inputs, {
      renderPreset: render,
      onProgress: ({ completed }) => progress.push(String(completed)),
    });
    const zip = await JSZip.loadAsync(blob);
    expect(render.mock.calls.map(([item]) => item.id)).toEqual(['a', 'b']);
    expect(await zip.file('Stage drums.preset/patch.json')?.async('string')).toContain(
      'Stage drums',
    );
    expect(await zip.file('Stage keys.preset/pad..take.wav')?.async('uint8array')).toEqual(
      new Uint8Array([1, 2, 3]),
    );
    expect(await zip.file('collection-order.txt')?.async('string')).toContain(
      '1. Stage drums.preset\n2. Stage keys.preset',
    );
    expect(progress).toEqual(['0', '1', '1', '2']);
  });

  it('rejects one failed preset or cancellation instead of returning a partial archive', async () => {
    const inputs = [preset('a', 'A'), preset('b', 'B')];
    await expect(
      buildLibraryBatchArchive(inputs, {
        renderPreset: async (item) =>
          item.id === 'a' ? rendered('A') : Promise.reject(new Error('bad audio')),
      }),
    ).rejects.toThrow('bad audio');
    const controller = new AbortController();
    await expect(
      buildLibraryBatchArchive(inputs, {
        signal: controller.signal,
        renderPreset: async (item) => {
          if (item.id === 'a') controller.abort();
          return rendered(item.name);
        },
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('rejects unexpected paths or missing patch.json from a rendered preset', async () => {
    const zip = new JSZip();
    zip.file('bad/entry.wav', 'audio');
    zip.file('patch.json', '{}');
    await expect(
      buildLibraryBatchArchive([preset('a', 'A')], {
        renderPreset: async () => zip.generateAsync({ type: 'blob' }),
      }),
    ).rejects.toThrow(/unsafe/);
    await expect(
      buildLibraryBatchArchive([preset('a', 'A')], { renderPreset: async () => new Blob() }),
    ).rejects.toThrow();
  });

  it('renders saved sparse pad assignment and settings from the preset rather than the open project', async () => {
    const audio = new AudioBuffer({ numberOfChannels: 1, length: 441, sampleRate: 44100 });
    audio.getChannelData(0)[0] = 0.5;
    const saved: LibraryPreset = {
      id: 'sparse',
      name: 'Saved kit',
      type: 'drum',
      createdAt: 1,
      updatedAt: 1,
      isFavorite: false,
      data: {
        drumSettings: {
          ...defaultDrumSettings,
          renameFiles: true,
          presetSettings: { ...defaultDrumSettings.presetSettings, volume: 33 },
        },
        multisampleSettings: defaultMultisampleSettings,
        multisampleFiles: [],
        midiNoteMapping: 'C4',
        drumSamples: [
          {
            originalIndex: 5,
            name: 'snare.wav',
            audioBlob: encodeStoredAudio(audio),
            file: new File(['source'], 'snare.wav', { type: 'audio/wav' }),
            isAssigned: true,
            assignedKey: 9,
            inPoint: 0,
            outPoint: audio.duration,
            playmode: 'oneshot',
            reverse: false,
            transpose: 2,
            pan: 0,
            gain: 0,
            originalSampleRate: 44100,
            originalBitDepth: 16,
            originalChannels: 1,
          },
        ],
      },
    };
    const zip = await JSZip.loadAsync(await renderSavedPreset(saved));
    const patch = JSON.parse(await zip.file('patch.json')!.async('string'));
    expect(patch.regions).toHaveLength(1);
    expect(patch.regions[0]).toMatchObject({ lokey: 62, hikey: 62, transpose: 2 });
    expect(patch.engine.volume).toBe(percentToInternal(33));
    expect(zip.file(patch.regions[0].sample)).not.toBeNull();
  });
  it('reports float conversion preflight warnings before returning every batch archive', async () => {
    const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
    audio.copyToChannel(Float32Array.from([1, -1, 1.5, 0]), 0);
    const saved: LibraryPreset = {
      ...preset('float', 'Float kit'),
      data: {
        drumSettings: { ...defaultDrumSettings, bitDepth: 0, sampleRate: 0, normalize: false },
        multisampleSettings: defaultMultisampleSettings,
        multisampleFiles: [],
        drumSamples: [
          {
            originalIndex: 0,
            name: 'float.wav',
            audioBlob: encodeStoredAudio(audio),
            file: new File(['source'], 'float.wav'),
            isAssigned: true,
            assignedKey: 0,
            inPoint: 0,
            outPoint: audio.duration,
            originalSampleRate: 44100,
            originalBitDepth: 32,
            originalChannels: 1,
            isFloat: true,
          },
        ],
      },
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      const onWarnings = vi.fn();
      let preflightFinished = false;
      const archive = await buildLibraryBatchArchive([saved], {
        onWarnings,
        onPreflight: async () => {
          expect(onWarnings).toHaveBeenCalledOnce();
          preflightFinished = true;
        },
        onProgress: () => {
          expect(onWarnings).toHaveBeenCalledOnce();
          expect(preflightFinished).toBe(true);
        },
      });
      expect(onWarnings).toHaveBeenCalledWith('Float kit', [
        '1 sound is 32-bit float and is changed to 24-bit. Too loud in places, which can distort: float.wav (1 value).',
      ]);
      const zip = await JSZip.loadAsync(await archive.arrayBuffer());
      const member = Object.values(zip.files).find((file) => file.name.endsWith('.wav'))!;
      expect(new DataView(await member.async('arraybuffer')).getUint16(34, true)).toBe(24);
    }
  });
});

function savedFloat(id: string): LibraryPreset {
  const audio = new AudioBuffer({ numberOfChannels: 1, length: 4, sampleRate: 44100 });
  audio.copyToChannel(Float32Array.from([1, -1, 0.5, -0.5]), 0);
  return {
    ...preset(id, id),
    data: {
      drumSettings: { ...defaultDrumSettings, normalize: false, bitDepth: 0, sampleRate: 0 },
      multisampleSettings: defaultMultisampleSettings,
      multisampleFiles: [],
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
}

// The signal is the seventh argument of the drum exporter and the eighth of the multisample one.
describe('a canceled library export stops its own audio jobs', () => {
  const stubs = () => ({
    drum: vi
      .spyOn(patchGeneration, 'generateDrumPatch')
      .mockImplementation(async (_state, name) => rendered(name!)),
    multisample: vi
      .spyOn(patchGeneration, 'generateMultisamplePatch')
      .mockImplementation(async (_state, name) => rendered(name!)),
  });
  const multisample = (id: string): LibraryPreset => {
    const saved = savedFloat(id);
    const zones = saved.data.drumSamples.map((sample) => ({ ...sample, rootNote: 60 }));
    return {
      ...saved,
      type: 'multisample',
      data: { ...saved.data, drumSamples: [], multisampleFiles: zones },
    };
  };

  it('gives a single render the signal, for both instruments', async () => {
    const spies = stubs();
    const { signal } = new AbortController();
    await renderSavedPreset(savedFloat('A'), signal);
    await renderSavedPreset(multisample('B'), signal);
    expect(spies.drum.mock.calls[0][6]).toBe(signal);
    expect(spies.multisample.mock.calls[0][7]).toBe(signal);
  });

  it('gives every render of a batch the signal of the batch', async () => {
    const spies = stubs();
    const { signal } = new AbortController();
    await buildLibraryBatchArchive([savedFloat('A'), multisample('B')], { signal });
    expect(spies.drum.mock.calls[0][6]).toBe(signal);
    expect(spies.multisample.mock.calls[0][7]).toBe(signal);
  });

  it('does not render once canceled', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(renderSavedPreset(savedFloat('A'), controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });
});

describe('bounded batch preparation', () => {
  it('restores each preset again for rendering instead of retaining decoded preflight buffers', async () => {
    const restore = vi.spyOn(libraryUtils, 'deserializeLibraryPreset');
    const archive = await buildLibraryBatchArchive([savedFloat('A'), savedFloat('B')], {
      onPreflight: async () => {
        expect(restore.mock.calls.map(([p]) => p.id)).toEqual(['A', 'B']);
      },
    });
    expect(restore.mock.calls.map(([p]) => p.id)).toEqual(['A', 'B', 'A', 'B']);
    const zip = await JSZip.loadAsync(archive);
    expect(zip.file('A.preset/patch.json')).not.toBeNull();
    expect(zip.file('B.preset/patch.json')).not.toBeNull();
  });
  it('returns only lightweight preflight messages without retaining state or decoded samples', async () => {
    const preflight = await batchExports.preflightSavedPreset(savedFloat('A'));
    expect(Object.keys(preflight).sort()).toEqual(['errors', 'warnings']);
    expect(preflight.errors).toEqual([]);
    expect(preflight.warnings.join(' ')).toContain('float and is changed to 24-bit');
  });
  it('checks cancellation immediately after async restore before publishing warnings', async () => {
    const controller = new AbortController();
    const restore = libraryUtils.deserializeLibraryPreset;
    vi.spyOn(libraryUtils, 'deserializeLibraryPreset').mockImplementationOnce(async (saved) => {
      const result = await restore(saved);
      controller.abort();
      return result;
    });
    const onWarnings = vi.fn(),
      onPreflight = vi.fn(),
      onProgress = vi.fn();
    await expect(
      buildLibraryBatchArchive([savedFloat('A')], {
        signal: controller.signal,
        onWarnings,
        onPreflight,
        onProgress,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(onWarnings).not.toHaveBeenCalled();
    expect(onPreflight).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });
});
