import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import JSZip from 'jszip';
import type { AppState } from '../../context/AppContext';
import { appReducer, initialState } from '../../context/AppContext';
import { indexedDB as database, STORES } from '../../utils/indexedDB';
import {
  SessionStorageManagerIndexedDB,
  sessionStorageIndexedDB,
} from '../../utils/sessionStorageIndexedDB';
import {
  deserializeLibraryPreset,
  savePresetToLibrary,
  type LibraryPreset,
} from '../../utils/libraryUtils';
import {
  buildLibraryBatchArchive,
  libraryPresetFolderNames,
  renderSavedPreset,
} from '../../utils/libraryBatchExport';
import {
  finalizeRecordingApplication,
  prepareRecordingApplication,
} from '../../utils/recordingApplication';
import { defaultMultisampleSettings } from '../../utils/defaultSettings';
import { saveSoundPreset, type SoundTake } from '../../utils/soundPreset';

const take = (rootNote: number, level: number): SoundTake => {
  const audioBuffer = new AudioContext().createBuffer(2, 64, 44_100);
  audioBuffer.getChannelData(0).fill(Math.fround(level));
  audioBuffer.getChannelData(1).fill(Math.fround(-level));
  return { id: `take-${rootNote}-${level}`, rootNote, audioBuffer };
};
const stored = async () => (await database.getAllPresets()) as LibraryPreset[];
const save = (options: Partial<Parameters<typeof saveSoundPreset>[0]> = {}) =>
  saveSoundPreset({
    name: 'Bass',
    otherNames: [],
    takes: [take(48, 0.25), take(60, 0.5)],
    midiNoteMapping: 'C3',
    ...options,
  });
/** What differs between any two saves of the same thing. */
const comparable = ({ data, ...preset }: LibraryPreset) => ({
  ...preset,
  id: '',
  createdAt: 0,
  updatedAt: 0,
  data: {
    ...data,
    multisampleFiles: data.multisampleFiles.map(({ audioBlob, file, ...rest }) => ({
      ...rest,
      audio: [audioBlob.size, audioBlob.type],
      file: [file!.name, file!.size, file!.type],
    })),
  },
});

/** Rendering without any change, which is right where rate and channels stay the same. */
class PlainOfflineContext {
  destination = {};
  private buffer?: AudioBuffer;
  createGain = () => ({ gain: { value: 1 }, connect: () => undefined });
  startRendering = async () => this.buffer;
  createBufferSource() {
    const keep = (buffer: AudioBuffer) => (this.buffer = buffer);
    return {
      set buffer(value: AudioBuffer) {
        keep(value);
      },
      connect: () => undefined,
      start: () => undefined,
    };
  }
}
/** The first two samples of a 16-bit WAV file, as fractions of full scale. */
async function firstFrame(file: JSZip.JSZipObject) {
  const bytes = await file.async('uint8array'),
    text = await file.async('binarystring'),
    data = new DataView(bytes.buffer, bytes.byteOffset + text.indexOf('data') + 8);
  return [0, 2].map((at) => Number((data.getInt16(at, true) / 32768).toFixed(2)));
}

describe('saving a recorded sound as a preset of its own', () => {
  beforeAll(async () => {
    vi.stubGlobal('OfflineAudioContext', PlainOfflineContext);
    vi.stubGlobal('indexedDB', new IDBFactory());
    await database.init();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.clearAll();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('is the preset that adding the takes to an empty project and saving that would give', async () => {
    const takes = [take(48, 0.25), take(60, 0.5)],
      empty: AppState = {
        ...initialState,
        multisampleSettings: { ...defaultMultisampleSettings, presetName: 'Bass' },
        importedMultisamplePreset: null,
        multisampleFiles: [],
        midiNoteMapping: 'C4',
      },
      target = { kind: 'multisample' } as const,
      prepared = await prepareRecordingApplication({
        instrument: 'multisample',
        takes: takes.map((item) => ({ ...item, name: `MIDI ${item.rootNote}` })),
        state: empty,
        target,
      }),
      { multisampleFiles } = finalizeRecordingApplication(prepared, empty);
    await savePresetToLibrary({ ...empty, multisampleFiles }, 'Bass', 'multisample');
    const [usual] = await stored();
    await database.clearAll();
    expect(await save({ takes, midiNoteMapping: 'C4' })).toMatchObject({ status: 'saved' });
    const [detached] = await stored();
    expect(comparable(detached)).toEqual(comparable(usual));
    expect(detached.sampleCount).toBe(2);
  });

  it('opens with the recorded audio on the recorded roots, and exports and batch-exports', async () => {
    await save();
    await save({ name: 'Lead', takes: [take(48, 0.75), take(60, 1)] });
    const presets = (await stored()).sort((a, b) => a.name.localeCompare(b.name));
    const opened = await Promise.all(presets.map(deserializeLibraryPreset));
    expect(
      opened.map(({ multisampleFiles }) =>
        multisampleFiles.map(({ rootNote, note, audioBuffer }) => [
          rootNote,
          note,
          audioBuffer!.getChannelData(0)[0],
          audioBuffer!.getChannelData(1)[63],
        ]),
      ),
    ).toEqual([
      [
        [60, 'C3', 0.5, -0.5],
        [48, 'C2', 0.25, -0.25],
      ],
      [
        [60, 'C3', 1, -1],
        [48, 'C2', 0.75, -0.75],
      ],
    ]);
    const single = await JSZip.loadAsync(await (await renderSavedPreset(presets[0])).arrayBuffer()),
      patch = JSON.parse(await single.file('patch.json')!.async('string'));
    expect(patch.name).toBe('Bass');
    expect(
      patch.regions.map((region: Record<string, unknown>) => [
        region['pitch.keycenter'],
        region.lokey,
        region.hikey,
        region.sample,
      ]),
    ).toEqual([
      [48, 0, 48, 'MIDI 48.wav'],
      [60, 49, 127, 'MIDI 60.wav'],
    ]);
    const batch = await JSZip.loadAsync(
      await (await buildLibraryBatchArchive(presets)).arrayBuffer(),
    );
    const audio = (path: string) => firstFrame(batch.file(path)!);
    expect(await audio('Bass.preset/MIDI 48.wav')).toEqual([0.25, -0.25]);
    expect(await audio('Bass.preset/MIDI 60.wav')).toEqual([0.5, -0.5]);
    expect(await audio('Lead.preset/MIDI 48.wav')).toEqual([0.75, -0.75]);
  });

  it('has the default settings, whatever the user made the start of new projects', async () => {
    // Read from cookies when the page opens, so this is where they are.
    const { multisampleSettings: usual, importedMultisamplePreset: imported } = initialState;
    initialState.multisampleSettings = { ...defaultMultisampleSettings, gain: 11 };
    initialState.importedMultisamplePreset = { name: 'Mine' } as never;
    try {
      await save();
    } finally {
      initialState.multisampleSettings = usual;
      initialState.importedMultisamplePreset = imported;
    }
    const [{ data }] = await stored();
    expect(data.multisampleSettings).toEqual({ ...defaultMultisampleSettings, presetName: 'Bass' });
    expect(data.importedMultisamplePreset).toBeNull();
    expect(data.drumSamples).toEqual([]);
    expect(defaultMultisampleSettings.presetName).toBe('');
  });

  it('takes the first free name, also inside the preset, and leaves the later sounds theirs', async () => {
    await save({ name: 'bass' });
    const second = await save({ otherNames: ['Bass 2', 'Lead'] });
    expect(second).toMatchObject({ status: 'saved', name: 'Bass 3' });
    const saved = (await stored()).find(({ name }) => name === 'Bass 3')!;
    expect(saved.data.multisampleSettings!.presetName).toBe('Bass 3');
    expect(saved.id).toBe((second as { presetId: string }).presetId);
  });

  it('is called what its folder on the device will be called', async () => {
    await save({ name: 'Preset' });
    expect(await save({ name: 'CON.Pad' })).toMatchObject({ status: 'saved', name: 'Preset 2' });
    const presets = await stored(),
      saved = presets.find(({ name }) => name === 'Preset 2')!;
    expect(saved.data.multisampleSettings!.presetName).toBe('Preset 2');
    expect(libraryPresetFolderNames(presets).sort()).toEqual(['Preset 2.preset', 'Preset.preset']);
  });

  it('stops between takes while it prepares', async () => {
    const stop = new AbortController(),
      transaction = vi.spyOn(database, 'addNamedPreset'),
      saving = save({ signal: stop.signal });
    setTimeout(() => stop.abort());
    expect(await saving).toEqual({ status: 'stopped' });
    expect(transaction).not.toHaveBeenCalled();
    expect(await stored()).toEqual([]);
  });

  it('says in plain words that the storage is full, or why else nothing was saved', async () => {
    const failing = (error: Error) =>
      vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
        throw error;
      });
    failing(new DOMException('x', 'QuotaExceededError'));
    expect(await save()).toEqual({
      status: 'failed',
      message: expect.stringMatching(/storage .*is full.*“Bass” was not saved.*Library/),
    });
    vi.restoreAllMocks();
    failing(new Error('The disk went away.'));
    expect(await save()).toEqual({
      status: 'failed',
      message: '“Bass” could not be saved. The disk went away.',
    });
    vi.restoreAllMocks();
    expect(await stored()).toEqual([]);
    // Takes that cannot be a preset fail as well, instead of throwing.
    expect(await save({ takes: [take(48, 0.1), take(48, 0.2)] })).toMatchObject({
      status: 'failed',
    });
  });

  describe('leaves the open project alone', () => {
    const outcomes = {
      saved: () => save(),
      stopped: () => {
        const stop = new AbortController(),
          add = IDBObjectStore.prototype.add;
        vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
          this: IDBObjectStore,
          ...args: Parameters<IDBObjectStore['add']>
        ) {
          const request = add.apply(this, args);
          if (this.name === STORES.PRESET_SUMMARIES)
            request.addEventListener('success', () => stop.abort());
          return request;
        });
        return save({ signal: stop.signal });
      },
      failed: () => {
        vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(() => {
          throw new DOMException('x', 'QuotaExceededError');
        });
        return save();
      },
    };
    it.each(Object.keys(outcomes) as Array<keyof typeof outcomes>)(
      'when it was %s',
      async (status) => {
        const open = appReducer(
          { ...initialState, importedMultisamplePreset: { name: 'Imported' } as never },
          { type: 'SET_MULTISAMPLE_PRESET_NAME', payload: 'My project' },
        );
        const tab = SessionStorageManagerIndexedDB.createForTesting();
        await tab.saveSession(open);
        const session = await database.getAllSessions(),
          samples = await database.getAllSamples(),
          marker = vi.spyOn(sessionStorageIndexedDB, 'markSessionAsSavedToLibrary');
        expect(session[0]).toMatchObject({
          savedToLibrary: false,
          importedMultisamplePreset: { name: 'Imported' },
        });
        expect((await outcomes[status]()).status).toBe(status);
        expect(marker).not.toHaveBeenCalled();
        expect(await database.getAllSessions()).toEqual(session);
        expect(await database.getAllSamples()).toEqual(samples);
        vi.restoreAllMocks();
        tab.dispose();
        expect(await stored()).toHaveLength(status === 'saved' ? 1 : 0);
      },
    );
  });
});
