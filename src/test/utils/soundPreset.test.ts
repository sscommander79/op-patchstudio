import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import JSZip from 'jszip';
import type { AppState } from '../../context/AppContext';
import { appReducer, initialState } from '../../context/AppContext';
import { midiNoteToString } from '../../utils/audio';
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
import { autoSampleTakeSeconds } from '../../audio/recording/autoSampleCapacity';
import { RECORDING_LIMITS } from '../../audio/recording/captureSession';
import { soundSpaceRefusal } from '../../audio/recording/soundPlan';
import { collectGarbage, collectGarbageNow } from '../fixtures/garbage';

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
        takes: takes.map((item) => ({ ...item, name: midiNoteToString(item.rootNote, 'C4') })),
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
      [48, 0, 48, 'C2.wav'],
      [60, 49, 127, 'C3.wav'],
    ]);
    const batch = await JSZip.loadAsync(
      await (await buildLibraryBatchArchive(presets)).arrayBuffer(),
    );
    const audio = (path: string) => firstFrame(batch.file(path)!);
    expect(await audio('Bass.preset/C2.wav')).toEqual([0.25, -0.25]);
    expect(await audio('Bass.preset/C3.wav')).toEqual([0.5, -0.5]);
    expect(await audio('Lead.preset/C2.wav')).toEqual([0.75, -0.75]);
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

  describe('the audio that is in memory meanwhile', () => {
    /** Follows what is made from here on. Tells how many bytes of it something still holds. */
    function follow() {
      const made: Array<{ bytes: number; ref: WeakRef<object> }> = [],
        note = <T extends object>(item: T, bytes: number) => {
          made.push({ bytes, ref: new WeakRef(item) });
          return item;
        },
        following = <T extends { new (...args: never[]): object }>(
          type: T,
          bytesOf: (item: InstanceType<T>) => number,
        ) =>
          new Proxy(type, {
            construct: (target, args, own) => {
              const item = Reflect.construct(target, args, own) as InstanceType<T>;
              return note(item, bytesOf(item));
            },
          });
      const { Blob: blob, File: file, ArrayBuffer: buffer } = globalThis;
      globalThis.Blob = following(blob, ({ size }) => size);
      globalThis.File = following(file, ({ size }) => size);
      globalThis.ArrayBuffer = following(buffer, ({ byteLength }) => byteLength) as typeof buffer;
      return {
        note,
        held: () => made.reduce((sum, { bytes, ref }) => sum + (ref.deref() ? bytes : 0), 0),
        end: () => Object.assign(globalThis, { Blob: blob, File: file, ArrayBuffer: buffer }),
      };
    }
    /** Every distinct buffer in a value, as a structured clone has it. */
    function buffersIn(value: unknown, found = new Set<ArrayBuffer>()) {
      if (Object.prototype.toString.call(value) === '[object ArrayBuffer]')
        found.add(value as ArrayBuffer);
      else if (value && typeof value === 'object')
        for (const item of Object.values(value)) buffersIn(item, found);
      return found;
    }

    it('stays within the limit for the largest sound that is let in', async () => {
      const timing = { holdSeconds: 0.5, tailSeconds: 0 },
        range = { startNote: 40, endNote: 45, step: 1 },
        settings = {
          ...timing,
          ...range,
          velocity: 100,
          channel: 1,
          settleSeconds: 0,
          readinessTimeoutSeconds: 1,
        },
        sampleRate = 8_000,
        frames = Math.ceil(autoSampleTakeSeconds(timing) * sampleRate),
        letIn = (checkBytes: number) =>
          soundSpaceRefusal(settings, { sampleRate, checkBytes }) === undefined;
      // As much other audio as there can be, to the byte, so that the takes can be small.
      let other = 0;
      for (let step = 2 ** 28; step >= 1; step /= 2) if (letIn(other + step)) other += step;
      expect(letIn(other)).toBe(true);
      expect(letIn(other + 1)).toBe(false);

      const takes = Array.from({ length: 6 }, (_, index): SoundTake => {
          const audioBuffer = new AudioContext().createBuffer(2, frames, sampleRate);
          audioBuffer.getChannelData(0).fill(0.25);
          return { id: `take-${index}`, rootNote: 40 + index, audioBuffer };
        }),
        recorded = takes.length * frames * 2 * 4,
        memory = follow(),
        seen: number[] = [],
        { arrayBuffer } = Blob.prototype,
        { add } = IDBObjectStore.prototype;
      // Not with spies, which would hold everything that they were called with.
      Blob.prototype.arrayBuffer = async function () {
        await collectGarbage();
        const bytes = await arrayBuffer.call(this);
        memory.note(bytes, bytes.byteLength);
        seen.push(recorded + memory.held());
        return bytes;
      };
      IDBObjectStore.prototype.add = function (...args) {
        collectGarbageNow();
        // The database makes a copy of its own.
        const copy = [...buffersIn(args[0])].reduce((sum, { byteLength }) => sum + byteLength, 0);
        seen.push(recorded + memory.held() + copy);
        return add.apply(this, args);
      };
      try {
        expect(await save({ takes })).toMatchObject({ status: 'saved' });
      } finally {
        memory.end();
        Blob.prototype.arrayBuffer = arrayBuffer;
        IDBObjectStore.prototype.add = add;
      }
      expect(other + Math.max(...seen)).toBeLessThanOrEqual(RECORDING_LIMITS.ownedBytes);
      // It was really followed: the takes, and at least one form in which they are stored.
      expect(Math.max(...seen)).toBeGreaterThan(2 * recorded);
      // The file of a zone still has the audio itself.
      const [{ data }] = await stored();
      for (const { audioBlob, file } of data.multisampleFiles) {
        const [audio, copy] = await Promise.all([audioBlob.arrayBuffer(), file!.arrayBuffer()]);
        expect(audio.byteLength).toBe(24 + frames * 2 * 4);
        expect(new Uint8Array(copy)).toEqual(new Uint8Array(audio));
        expect(file).toBeInstanceOf(File);
      }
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
