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
import { multisampleInstrumentResetActions } from '../../utils/instrumentReset';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { deserializeProject, serializeProject } from '../../utils/projectSerialization';
import type { PreparedAudioImport, PreparedImportAsset } from '../../utils/audioImport';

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
        ? { hasLoopData: true, loopStart: 0.3, loopEnd: 0.6 }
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
    expect(loops(state)).toEqual([false, 'mixed']);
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
    expect(loops(run(fresh(), load(40, true), load(50, false)))).toEqual([false, 'mixed']);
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
    expect(loops(run(state, add('n', 60, state.projectGeneration)))).toEqual([false, 'mixed']);
  });
  const before = (settings: AppState['multisampleSettings']) => {
    delete settings.loopSetBy;
    settings.loopEnabled = true;
  };
  it('an instrument that was saved empty, before, starts as a new one', async () => {
    expect(loops(await reopen(fresh(), before))).toEqual([false, 'files']);
  });
  it('but not when sounds are in it, or when it was switched on by somebody', async () => {
    expect(loops(await reopen(run(fresh(), add('n')), before))).toEqual([true, undefined]);
    expect(
      loops(await reopen(run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }))),
    ).toEqual([true, 'chosen']);
  });
  it('a reset of the whole instrument lets the files decide again', () => {
    const state = run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }, add('nn'));
    const reset = run(state, ...multisampleInstrumentResetActions(2));
    expect(loops(reset)).toEqual([false, 'files']);
    expect(loops(run(reset, add('L', 40, 1)))).toEqual([true, 'files']);
  });
});

describe('an imported patch.json', () => {
  const imported = (flags: Array<boolean | undefined>): AppAction => ({
    type: 'IMPORT_MULTISAMPLE_PRESET',
    payload: {
      type: 'multisampler',
      regions: flags.map((flag) => (flag === undefined ? {} : { 'loop.enabled': flag })),
    },
  });
  it.each<[string, Array<boolean | undefined>, unknown[]]>([
    ['with loops', [true, true], [true, 'chosen']],
    ['without loops', [false], [false, 'chosen']],
    ['with both', [true, false], [false, 'mixed']],
    ['that says nothing about loops', [undefined], [false, 'files']],
    ['without sounds', [], [false, 'files']],
  ])('%s brings its own setting', (_, flags, result) => {
    expect(loops(run(fresh(), imported(flags)))).toEqual(result);
  });
  it('changes nothing that somebody has set', () => {
    expect(
      loops(
        run(fresh(), { type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true }, imported([false])),
      ),
    ).toEqual([true, 'chosen']);
  });
});
