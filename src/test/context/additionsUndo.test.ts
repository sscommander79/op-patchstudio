import { beforeEach, describe, expect, it } from 'vitest';
import { appReducer, initialState, type AppAction, type AppState } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { decidePad } from '../../utils/drumPads';
import { prepareRecordingApplication } from '../../utils/recordingApplication';
import { prepareSliceApplication } from '../../utils/audioSlicing';
import {
  drumInstrumentResetActions,
  multisampleInstrumentResetActions,
} from '../../utils/instrumentReset';
import { generateStudioSeedKit } from '../../utils/studioDemo';
import { baseDrumJson } from '../../components/drum/baseDrumJson';
import { presetImportActions } from '../utils/testHelpers';

const RATE = 48_000;
function audio(frames: number) {
  const result = new AudioContext().createBuffer(1, frames, RATE);
  result.copyToChannel(new Float32Array(frames).fill(0.25), 0);
  return result;
}
const metadata = (audioBuffer: AudioBuffer) => ({
  format: 'wav' as const,
  sampleRate: RATE,
  bitDepth: 16,
  channels: 1,
  duration: audioBuffer.duration,
  audioBuffer,
  fileSize: 1,
  midiNote: -1,
  loopStart: 0,
  loopEnd: 0,
  hasLoopData: false,
});
let history: ReturnType<typeof createHistory>;
const dispatch = (action: AppAction) => {
  history = reduceHistory(history, action, appReducer);
};
const moveSlider = (gain: number) =>
  dispatch({ type: 'UPDATE_DRUM_SAMPLE', payload: { index: 0, updates: { gain } } });
/** How far the slider is, and how many sounds are in the kit. */
const now = () => [
  history.present.drumSamples[0].gain,
  history.present.drumSamples.filter(({ isLoaded }) => isLoaded).length,
];
const undo = () => {
  dispatch({ type: 'UNDO' });
  return now();
};

/** What adds a sound to pad 2, prepared as the app does it. */
const additions: Record<string, () => Promise<AppAction>> = {
  files: async () => {
    const audioBuffer = audio(8);
    return {
      type: 'COMMIT_PREPARED_IMPORTS',
      payload: {
        operationId: 'files',
        prepared: {
          instrument: 'drum',
          expectedProjectGeneration: history.present.projectGeneration ?? 0,
          assets: [
            {
              id: 'new',
              path: 'new.wav',
              sourceIdentity: 'new',
              file: new File(['new'], 'new.wav'),
              audioBuffer,
              metadata: metadata(audioBuffer),
            },
          ],
          selections: [
            { id: 'new', destination: { kind: 'drum-pad', padIndex: 1, decision: 'choose-empty' } },
          ],
        },
      },
    };
  },
  'sounds of an OP-1 preset': async () => {
    const { drumSamples, drumSettings, importedDrumPreset } = history.present,
      audioBuffer = audio(10);
    return {
      type: 'IMPORT_OP1_DRUM_PRESET',
      payload: {
        operationId: 'op1',
        filename: 'op1.aif',
        expected: { drumSamples, drumSettings, importedDrumPreset },
        presetName: 'OP-1',
        samples: [
          {
            keyIndex: 0,
            file: new File(['op1'], 'op1.wav'),
            audioBuffer,
            metadata: metadata(audioBuffer),
            name: 'op1',
          },
        ],
      },
    };
  },
  recordings: async () => ({
    type: 'COMMIT_PREPARED_RECORDINGS',
    payload: {
      operationId: 'recordings',
      prepared: await prepareRecordingApplication({
        instrument: 'drum',
        takes: [
          {
            id: 'take',
            name: 'Take',
            audioBuffer: audio(9),
            rootNote: 60,
            pad: decidePad(1, history.present.drumSamples, false),
          },
        ],
        state: history.present,
        target: { kind: 'drum' },
      }),
    },
  }),
  slices: async () => {
    const [source] = history.present.drumSamples;
    return {
      type: 'COMMIT_PREPARED_SLICES',
      payload: {
        operationId: 'slices',
        prepared: await prepareSliceApplication({
          source: {
            audioBuffer: source.audioBuffer!,
            file: source.file!,
            metadata: metadata(source.audioBuffer!),
            existingIndex: 0,
          },
          ranges: [{ start: 0, end: 4 }],
          mapping: [1],
          existingSamples: history.present.drumSamples,
          projectAssets: history.present.drumSamples,
        }),
      },
    };
  },
};

describe.each(Object.keys(additions))('added %s, while a slider is held', (kind) => {
  beforeEach(() => {
    history = createHistory({ ...initialState });
    const audioBuffer = audio(12);
    dispatch({
      type: 'LOAD_DRUM_SAMPLE',
      payload: {
        index: 0,
        file: new File(['kick'], 'kick.wav'),
        audioBuffer,
        metadata: metadata(audioBuffer),
      },
    });
  });

  it('are a step of their own, between what was moved before and after them', async () => {
    dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
    moveSlider(2);
    moveSlider(4);
    dispatch(await additions[kind]());
    expect(now()).toEqual([4, 2]);
    moveSlider(6);
    moveSlider(8);
    dispatch({ type: 'END_EDIT', payload: 'slider' });
    expect(now()).toEqual([8, 2]);
    expect(undo()).toEqual([4, 2]);
    expect(undo()).toEqual([4, 1]);
    expect(undo()).toEqual([0, 1]);
    for (const step of [
      [4, 1],
      [4, 2],
      [8, 2],
    ]) {
      dispatch({ type: 'REDO' });
      expect(now()).toEqual(step);
    }
  });

  it('leave no empty step when nothing was moved', async () => {
    dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
    dispatch(await additions[kind]());
    dispatch({ type: 'END_EDIT', payload: 'slider' });
    expect(undo()).toEqual([0, 1]);
    expect(undo()).toEqual([0, 0]);
  });

  it('stay when the change that was open is given up afterwards', async () => {
    dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
    moveSlider(4);
    dispatch(await additions[kind]());
    moveSlider(8);
    dispatch({ type: 'CANCEL_EDIT', payload: 'slider' });
    expect(now()).toEqual([4, 2]);
    expect(undo()).toEqual([4, 1]);
  });
});

it('the demo kit is a step of its own too, while a slider is held', async () => {
  history = createHistory({ ...initialState });
  dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload: 40 });
  dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
  dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload: 50 });
  dispatch({
    type: 'COMMIT_STUDIO_SEED',
    payload: {
      operationId: 'seed',
      expectedProjectGeneration: history.present.projectGeneration ?? 0,
      mode: 'add',
      kit: await generateStudioSeedKit(),
    },
  });
  const volume = () => history.present.drumSettings.presetSettings.volume;
  expect(now()[1]).toBeGreaterThan(1);
  dispatch({ type: 'END_EDIT', payload: 'slider' });
  expect([undo()[1], volume()]).toEqual([0, 50]);
  expect([undo()[1], volume()]).toEqual([0, 40]);
});

describe('a preset or a checked edit that arrives while a slider is held', () => {
  const volume = () => history.present.drumSettings.presetSettings.volume;
  const rate = () => history.present.drumSettings.sampleRate;
  const slideTo = (payload: number) => dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload });
  const guarded = (expected: Partial<AppState>): AppAction[] => [
    {
      type: 'COMMIT_GUARDED_EDIT',
      payload: {
        operationId: 'edit',
        expected,
        edits: [
          { type: 'SET_DRUM_SAMPLE_RATE', payload: 22_050 },
          { type: 'SET_DRUM_PRESET_VOLUME', payload: 70 },
        ],
      },
    },
  ];
  beforeEach(() => {
    history = createHistory({ ...initialState });
    slideTo(40);
    dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
    slideTo(50);
  });

  it.each([
    ['the preset', () => presetImportActions(baseDrumJson)],
    ['the edit', () => guarded({})],
  ])('%s is a step of its own', (_, actions) => {
    actions().forEach(dispatch);
    const arrived = volume();
    expect([40, 50, 60]).not.toContain(arrived);
    slideTo(60);
    dispatch({ type: 'END_EDIT', payload: 'slider' });
    const steps = [volume()];
    for (let step = 0; step < 3; step += 1) {
      dispatch({ type: 'UNDO' });
      steps.push(volume());
    }
    expect(steps).toEqual([60, arrived, 50, 40]);
  });

  it.each([
    ['a preset that is none', () => presetImportActions({ type: 'text' })],
    ['an edit for another state', () => guarded({ drumSamples: [] })],
  ])('%s ends nothing', (_, actions) => {
    actions().forEach(dispatch);
    slideTo(60);
    dispatch({ type: 'END_EDIT', payload: 'slider' });
    dispatch({ type: 'UNDO' });
    expect([volume(), rate()]).toEqual([40, initialState.drumSettings.sampleRate]);
  });
});

describe.each<[string, () => AppAction]>([
  ['Remove', () => ({ type: 'CLEAR_DRUM_SAMPLE', payload: 0 })],
  ['Clear all', () => ({ type: 'CLEAR_ALL_DRUM_SAMPLES' })],
  ['Reset', () => ({ type: 'BATCH_EDIT', payload: drumInstrumentResetActions() })],
  ['Remove', () => ({ type: 'CLEAR_MULTISAMPLE_FILE', payload: 0 })],
  ['Clear all', () => ({ type: 'CLEAR_ALL_MULTISAMPLE_FILES' })],
  ['Reset', () => ({ type: 'BATCH_EDIT', payload: multisampleInstrumentResetActions() })],
])('%s, while a slider is held (case %#)', (_, remove) => {
  const sounds = () =>
    [...history.present.drumSamples, ...history.present.multisampleFiles].filter(
      ({ isLoaded }) => isLoaded,
    ).length;
  /** A slider of the kit and one of the instrument, so that each reset leaves one of them. */
  const volumes = () => [
    history.present.drumSettings.presetSettings.volume,
    history.present.multisampleSettings.volume,
  ];
  const move = (volume: number) => {
    dispatch({ type: 'SET_DRUM_PRESET_VOLUME', payload: volume });
    dispatch({ type: 'SET_MULTISAMPLE_VOLUME', payload: volume });
  };
  it('is a step of its own', () => {
    history = createHistory({ ...initialState });
    const audioBuffer = audio(12),
      sound = { file: new File(['a'], 'a.wav'), audioBuffer, metadata: metadata(audioBuffer) };
    dispatch({ type: 'LOAD_DRUM_SAMPLE', payload: { index: 0, ...sound } });
    dispatch({ type: 'LOAD_MULTISAMPLE_FILE', payload: sound });
    move(40);
    dispatch({ type: 'BEGIN_EDIT', payload: 'slider' });
    move(50);
    dispatch(remove());
    move(60);
    dispatch({ type: 'END_EDIT', payload: 'slider' });
    expect([sounds(), ...volumes()]).toEqual([1, 60, 60]);
    dispatch({ type: 'UNDO' });
    expect(sounds()).toBe(1);
    dispatch({ type: 'UNDO' });
    expect([sounds(), ...volumes()]).toEqual([2, 50, 50]);
    dispatch({ type: 'UNDO' });
    expect([sounds(), ...volumes()]).toEqual([2, 40, 40]);
  });
});
