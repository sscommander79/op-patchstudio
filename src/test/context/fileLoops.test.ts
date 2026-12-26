import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { appReducer, initialState, type AppAction, type AppState } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { COOKIE_KEYS, cookieUtils } from '../../utils/cookies';
import {
  loadMultisampleDefaultSettings,
  saveMultisampleSettingsAsDefault,
  storedMultisampleBase,
} from '../../utils/defaultSettings';
import { onlySomeBringLoops } from '../../utils/fileLoops';
import { multisampleInstrumentResetActions } from '../../utils/instrumentReset';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { deserializeProject, serializeProject } from '../../utils/projectSerialization';
import { createLibraryPreset, deserializeLibraryPreset } from '../../utils/libraryUtils';
import {
  exportProjectArchive,
  importProjectArchive,
  PROJECT_ARCHIVE_LIMITS,
  validateProjectArchiveMetadata,
} from '../../utils/projectArchive';
import type { PreparedAudioImport, PreparedImportAsset } from '../../utils/audioImport';
import { presetImportActions } from '../utils/testHelpers';

/** Whether each file brings a loop: 'L' does, 'n' does not. */
const add = (kinds: string, firstKey = 40, generation = 0): AppAction => ({
  type: 'COMMIT_PREPARED_IMPORTS',
  payload: {
    operationId: 'import',
    prepared: {
      instrument: 'multisample',
      expectedProjectGeneration: generation,
      assets: [...kinds].map((kind, index) => asset(kind, firstKey + index)),
      selections: [...kinds].map((_, index) => ({
        id: `${firstKey + index}`,
        destination: { kind: 'multisample-root', rootNote: firstKey + index },
      })),
    } as PreparedAudioImport,
  },
});
function asset(kind: string, key: number): PreparedImportAsset {
  const audioBuffer = new AudioBuffer({ length: 8000, sampleRate: 8000, numberOfChannels: 1 });
  return {
    id: `${key}`,
    file: new File([kind], `${kind}${key}.wav`, { type: 'audio/wav' }),
    audioBuffer,
    metadata: {
      ...(kind === 'L'
        ? { hasLoopData: true, bringsLoop: true, loopStart: 0.3, loopEnd: 0.6 }
        : { hasLoopData: false, loopStart: 0.1, loopEnd: 0.9 }),
      bitDepth: 16,
      sampleRate: 8000,
      sourceSampleRate: 8000,
      channels: 1,
      sourceChannels: 1,
      duration: 1,
      isFloat: false,
      resampled: false,
    },
  } as unknown as PreparedImportAsset;
}
const run = (state: AppState, ...actions: AppAction[]) => actions.reduce(appReducer, state);
const loops = ({ multisampleSettings: { loopEnabled, loopSetBy } }: AppState) => [
  loopEnabled,
  loopSetBy,
];
const fresh = (): AppState => ({
  ...initialState,
  multisampleSettings: loadMultisampleDefaultSettings(),
});
async function regions(state: AppState) {
  const blob = await generateMultisamplePatch(state, 'Loops'),
    data = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    }),
    zip = await JSZip.loadAsync(data);
  return (
    JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ 'loop.enabled': boolean }>;
    }
  ).regions.map((region) => region['loop.enabled']);
}
beforeEach(() => cookieUtils.removeCookie(COOKIE_KEYS.MULTISAMPLE_DEFAULT_SETTINGS));

describe('sounds with and without a loop in one instrument', () => {
  it('has one switch, and it is written for every sound', async () => {
    const state = run(fresh(), add('Ln'), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true });
    expect(await regions(state)).toEqual([true, true]);
    expect(
      await regions(run(state, { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: false })),
    ).toEqual([false, false]);
  });
  it('a new instrument has no loop', async () => {
    expect(loops(fresh())).toEqual([false, 'files']);
    const state = run(fresh(), add('nn'));
    expect(loops(state)).toEqual([false, 'files']);
    expect(await regions(state)).toEqual([false, false]);
  });
  it('files that all bring a loop turn it on, with their own points', async () => {
    const state = run(fresh(), add('LL'));
    expect(loops(state)).toEqual([true, 'files']);
    expect(state.multisampleFiles.map((zone) => [zone.loopStart, zone.loopEnd])).toEqual([
      [0.3, 0.6],
      [0.3, 0.6],
    ]);
    expect(await regions(state)).toEqual([true, true]);
  });
  it.each([
    ['in one step', [add('Ln')]],
    ['in one step, the other way round', [add('nL')]],
    ['the one with a loop first', [add('L', 40), add('n', 50)]],
    ['the one with a loop last', [add('n', 40), add('L', 50)]],
    ['and more with a loop later', [add('LL', 40), add('n', 50), add('LLL', 60)]],
  ])('no sound loops because of another one: %s', async (_, steps) => {
    const state = run(fresh(), ...steps);
    expect(loops(state)).toEqual([false, 'files']);
    expect(onlySomeBringLoops(state)).toBe(true);
    expect(new Set(await regions(state))).toEqual(new Set([false]));
  });
  it('a recording has no loop', () => {
    const load = (key: number, hasLoopData: boolean): AppAction => {
      const { file, audioBuffer, metadata } = asset(hasLoopData ? 'L' : 'n', key);
      return {
        type: 'LOAD_MULTISAMPLE_FILE',
        payload: { file, audioBuffer, metadata, rootNoteOverride: key },
      } as unknown as AppAction;
    };
    expect(loops(run(fresh(), load(40, true)))).toEqual([true, 'files']);
    expect(loops(run(fresh(), load(40, true), load(50, false)))).toEqual([false, 'files']);
  });
  it('replacing the only sound asks the new one', () => {
    const one = run(fresh(), add('L')),
      replace = add('n');
    if (replace.type !== 'COMMIT_PREPARED_IMPORTS') throw new Error('wrong action');
    const [zone] = one.multisampleFiles;
    replace.payload.prepared.selections[0].destination = {
      kind: 'multisample-root',
      rootNote: 40,
      decision: 'replace',
      expected: { file: zone.file, audioBuffer: zone.audioBuffer },
    };
    expect(loops(run(one, replace))).toEqual([false, 'files']);
  });
  it('an instrument that was emptied starts again', () => {
    expect(
      loops(run(fresh(), add('n'), { type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 }, add('L'))),
    ).toEqual([true, 'files']);
  });
  it('is worked out again after every change of the recordings', () => {
    const zone = (index: number, included: boolean): AppAction => ({
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index, updates: { included } },
      }),
      remove = (payload: number): AppAction => ({ type: 'CLEAR_MULTISAMPLE_FILE', payload });
    // The highest key comes first, so the one without a loop has index 0.
    const both = run(fresh(), add('Ln'));
    expect(loops(both)).toEqual([false, 'files']);
    expect(loops(run(both, remove(0)))).toEqual([true, 'files']);
    expect(loops(run(both, remove(1)))).toEqual([false, 'files']);
    const without = run(both, zone(0, false));
    expect(loops(without)).toEqual([true, 'files']);
    expect(onlySomeBringLoops(without)).toBe(false);
    expect(loops(run(without, zone(0, true)))).toEqual([false, 'files']);
    expect(loops(run(without, zone(1, false)))).toEqual([false, 'files']);
    // What counts is the file, and not where the loop has been put since.
    const moved = { index: 1, updates: { loopStart: 0.1, loopEnd: 0.2 } };
    expect(loops(run(without, { type: 'UPDATE_MULTISAMPLE_FILE', payload: moved }))).toEqual([
      true,
      'files',
    ]);
  });
  it('follows Undo and Redo of a removal', () => {
    let history = createHistory(run(fresh(), add('Ln')));
    const step = (action: AppAction | { type: 'UNDO' | 'REDO' }) => {
      history = reduceHistory(history, action, appReducer);
      return loops(history.present);
    };
    expect(step({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 })).toEqual([true, 'files']);
    expect(step({ type: 'UNDO' })).toEqual([false, 'files']);
    expect(step({ type: 'REDO' })).toEqual([true, 'files']);
  });
  it('a file that says nothing complete about its loop brings none', () => {
    const half = add('L');
    if (half.type !== 'COMMIT_PREPARED_IMPORTS') throw new Error('wrong action');
    delete half.payload.prepared.assets[0].metadata.bringsLoop;
    const state = run(fresh(), half);
    expect(loops(state)).toEqual([false, 'files']);
    // Its points are still where the file has them.
    expect(state.multisampleFiles[0]).toMatchObject({ loopStart: 0.3, loopEnd: 0.6 });
  });
  it('is one step of Undo together with the files', () => {
    let history = createHistory(fresh());
    history = reduceHistory(history, add('LL'), appReducer);
    expect(loops(history.present)).toEqual([true, 'files']);
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(history.present.multisampleFiles).toHaveLength(0);
    expect(loops(history.present)).toEqual([false, 'files']);
  });
});

describe('what somebody has set stays', () => {
  it.each([true, false])('the switch, set to %s', (payload) => {
    const state = run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload }, add('Ln'));
    expect(loops(state)).toEqual([payload, 'chosen']);
  });
  it.each([true, false])('a standard from before with looping %s', (loopEnabled) => {
    cookieUtils.setCookie(
      COOKIE_KEYS.MULTISAMPLE_DEFAULT_SETTINGS,
      JSON.stringify({ basicSettings: { volume: 50, loopEnabled }, importedPreset: null }),
    );
    expect(loops(run(fresh(), add('Ln')))).toEqual([loopEnabled, undefined]);
  });
  it('a standard from before that says nothing about loops had them on', () => {
    cookieUtils.setCookie(
      COOKIE_KEYS.MULTISAMPLE_DEFAULT_SETTINGS,
      JSON.stringify({ sampleRate: 22050 }),
    );
    expect(loops(fresh())).toEqual([true, undefined]);
  });
  it('a standard saved now keeps the switch only when somebody has set it', () => {
    saveMultisampleSettingsAsDefault(run(fresh(), add('L')).multisampleSettings);
    expect(loops(fresh())).toEqual([false, 'files']);
    saveMultisampleSettingsAsDefault(
      run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }).multisampleSettings,
    );
    expect(loops(run(fresh(), add('n')))).toEqual([true, 'chosen']);
  });
  it('a saved project from before, also when a file without a loop is added to it', () => {
    const state = run({ ...fresh(), multisampleSettings: storedMultisampleBase }, add('n'));
    expect(loops(state)).toEqual([true, undefined]);
  });
});

describe('storing and resetting', () => {
  const reopen = async (
    state: AppState,
    change: (stored: AppState['multisampleSettings']) => void = () => {},
  ) => {
    const { session, samples } = serializeProject(state),
      settings = structuredClone(session.multisampleSettings);
    change(settings);
    return run(state, {
      type: 'RESTORE_SESSION',
      payload: await deserializeProject(
        { ...session, multisampleSettings: settings },
        async (id) => samples.find((sample) => sample.id === id) ?? null,
      ),
    });
  };
  it('a new instrument goes on after a reload as it was', async () => {
    const state = await reopen(run(fresh(), add('LL')));
    expect(loops(state)).toEqual([true, 'files']);
    expect(loops(run(state, add('n', 60, state.projectGeneration)))).toEqual([false, 'files']);
  });
  const before = (settings: AppState['multisampleSettings']) => {
    delete settings.loopSetBy;
    settings.loopEnabled = true;
  };
  it('also in a saved preset and in a project file, with what each sound brought', async () => {
    const state = run(fresh(), add('Ln')),
      remove: AppAction = { type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 },
      preset = await deserializeLibraryPreset(await createLibraryPreset(state, 'L', 'multisample')),
      archive = await importProjectArchive(await exportProjectArchive(state));
    for (const { multisampleFiles, multisampleSettings } of [preset, archive]) {
      const opened = { ...state, multisampleFiles, multisampleSettings };
      expect(loops(opened)).toEqual([false, 'files']);
      expect(loops(run(opened, remove))).toEqual([true, 'files']);
    }
  });
  it('an instrument that was saved empty, before, starts as a new one', async () => {
    expect(loops(await reopen(fresh(), before))).toEqual([false, 'files']);
  });
  it.each<[string, Partial<AppState['multisampleSettings']>]>([
    ['the level, which does nothing while normalising is off', { normalizeLevel: -0.1 }],
    ['the original quality, which a reset sets', { sampleRate: 0, bitDepth: 0, channels: 0 }],
  ])('also with what was standard at some time: %s', async (_, set) => {
    const state = await reopen(fresh(), (settings) => {
      before(settings);
      Object.assign(settings, set);
    });
    expect(loops(state)).toEqual([false, 'files']);
  });
  it.each<[string, Partial<AppState['multisampleSettings']>]>([
    ['a name', { presetName: 'Strings' }],
    ['a setting of the preset', { transpose: 12 }],
    ['an envelope', { ampEnvelope: { attack: 1, decay: 2, sustain: 3, release: 4 } }],
    ['the audio', { gain: 3 }],
    ['the names of the files', { renameFiles: true }],
    ['the format', { audioFormat: 'aiff' }],
    ['what happens on release', { loopOnRelease: false }],
  ])('but keeps its switch when somebody has set %s', async (_, set) => {
    const state = await reopen(fresh(), (settings) => {
      before(settings);
      Object.assign(settings, set);
    });
    expect(loops(state)).toEqual([true, undefined]);
  });
  it('is new too when it has only what somebody keeps as a standard', async () => {
    saveMultisampleSettingsAsDefault(
      run(fresh(), { type: 'SET_MULTISAMPLE_VOLUME', payload: 40 }).multisampleSettings,
    );
    expect(loops(await reopen(fresh(), before))).toEqual([false, 'files']);
  });
  it('can be backed up and opened again when what somebody keeps as a standard is from before', async () => {
    cookieUtils.setCookie(
      COOKIE_KEYS.MULTISAMPLE_DEFAULT_SETTINGS,
      JSON.stringify({ basicSettings: { volume: 50, loopEnabled: true }, importedPreset: null }),
    );
    const opened = await reopen(fresh(), before),
      { multisampleSettings } = await importProjectArchive(await exportProjectArchive(opened));
    expect(multisampleSettings).toEqual(opened.multisampleSettings);
    expect(loops(opened)).toEqual([true, undefined]);
  });
  it('but not when sounds are in it, or when it was switched on by somebody', async () => {
    expect(loops(await reopen(run(fresh(), add('n')), before))).toEqual([true, undefined]);
    expect(
      loops(await reopen(run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }))),
    ).toEqual([true, 'chosen']);
  });
  it('a reset of the whole instrument lets the files decide again', () => {
    const state = run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }, add('nn'));
    const reset = run(state, ...multisampleInstrumentResetActions());
    expect(loops(reset)).toEqual([false, 'files']);
    expect(loops(run(reset, add('L', 40, 1)))).toEqual([true, 'files']);
  });
  it.each(['chosen', undefined] as const)(
    'a reset of the switch gives it back to the files, also when it was set by: %s',
    (loopSetBy) => {
      const state = run(fresh(), add('LL')),
        set = (loopEnabled: boolean) => ({
          ...state,
          multisampleSettings: { ...state.multisampleSettings, loopEnabled, loopSetBy },
        });
      expect(loops(run(set(false), { type: 'RESET_MULTISAMPLE_LOOP' }))).toEqual([true, 'files']);
      const none = { ...set(true), multisampleFiles: run(fresh(), add('nn')).multisampleFiles };
      expect(loops(run(none, { type: 'RESET_MULTISAMPLE_LOOP' }))).toEqual([false, 'files']);
    },
  );
});

describe('the limits of a project', () => {
  /** A project whose description has only so many bytes left. */
  const nearlyFull = (state: AppState, left: number): AppState => {
    const padded = (length: number) => ({
      ...state,
      importedMultisamplePreset: { type: 'multisampler', regions: [], x: 'x'.repeat(length) },
    });
    let low = 0,
      high = PROJECT_ARCHIVE_LIMITS.manifestBytes;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      try {
        validateProjectArchiveMetadata(padded(middle));
        low = middle;
      } catch {
        high = middle - 1;
      }
    }
    return padded(low - left);
  };
  const sizeOf = (state: AppState) =>
    JSON.stringify(serializeProject(state, 'portable-project', { metadataOnly: true }).session)
      .length;
  it('are checked with the switch as it will be stored', () => {
    const looping = run(fresh(), add('L')),
      after = run(looping, add('n', 50));
    expect(loops(after)).toEqual([false, 'files']);
    // One sound more fits exactly, if looping stayed "true". It will be "false", which is one letter more.
    const { multisampleFiles, selectedMultisample } = after,
      wrong = { ...looping, multisampleFiles, selectedMultisample },
      full = nearlyFull(wrong, 0),
      start = {
        ...full,
        ...pick(looping),
        importedMultisamplePreset: full.importedMultisamplePreset,
      };
    expect(sizeOf(after)).toBe(sizeOf(wrong) + 1);
    const result = run(start, add('n', 50));
    expect(() => validateProjectArchiveMetadata(result)).not.toThrow();
    expect(result.multisampleFiles).toHaveLength(1);
    expect(result.importCommitResult?.status).toBe('rejected');
  });
  const pick = ({ multisampleFiles, multisampleSettings, selectedMultisample }: AppState) => ({
    multisampleFiles,
    multisampleSettings,
    selectedMultisample,
  });
});

describe('an imported patch.json', () => {
  const imported = (flags: Array<boolean | undefined>) =>
    presetImportActions({
      type: 'multisampler',
      regions: flags.map((flag) => (flag === undefined ? {} : { 'loop.enabled': flag })),
    });
  it.each<[string, Array<boolean | undefined>, unknown[]]>([
    ['with loops', [true, true], [true, 'chosen']],
    ['without loops', [false], [false, 'chosen']],
    ['with both', [true, false], [false, 'chosen']],
    ['that says it of some sounds only', [true, undefined], [false, 'chosen']],
    ['that says nothing about loops', [undefined], [false, 'files']],
    ['without sounds', [], [false, 'files']],
  ])('%s brings its own setting', (_, flags, result) => {
    expect(loops(run(fresh(), ...imported(flags)))).toEqual(result);
  });
  it.each<[boolean, boolean[], boolean]>([
    [true, [false], false],
    [false, [true, true], true],
    [true, [true, false], false],
  ])('comes over a switch that was set to %s before', (payload, flags, result) => {
    expect(
      loops(run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload }, ...imported(flags))),
    ).toEqual([result, 'chosen']);
  });
  it('and files that are added afterwards do not change it', () => {
    expect(loops(run(fresh(), ...imported([true]), add('n')))).toEqual([true, 'chosen']);
    expect(loops(run(fresh(), ...imported([true, false]), add('LL')))).toEqual([false, 'chosen']);
  });
});
