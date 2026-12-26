import { describe, expect, it } from 'vitest';
import { appReducer, initialState, type AppAction, type AppState } from '../../context/AppContext';
import type { PreparedAudioImport } from '../../utils/audioImport';
import { createHistory, HISTORY_ASSET_BYTES, reduceHistory } from '../../utils/projectHistory';

/** Reports a size without allocating it. */
function audio(frames: number) {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 44100 });
  Object.defineProperty(audioBuffer, 'length', { value: frames });
  Object.defineProperty(audioBuffer, 'duration', { value: frames / 44100 });
  return audioBuffer;
}
const zone = (name: string, audioBuffer: AudioBuffer) => ({
  file: new File(['audio'], name),
  audioBuffer,
  name,
  isLoaded: true,
  rootNote: 60,
  note: 'C4',
  inPoint: 0,
  outPoint: audioBuffer.duration,
  loopStart: 0,
  loopEnd: audioBuffer.duration,
});
const TOO_LARGE = HISTORY_ASSET_BYTES / 4 + 1;
const project = (): AppState => ({
  ...initialState,
  multisampleFiles: [zone('large.wav', audio(TOO_LARGE)) as never],
});
const small = zone('small.wav', audio(8));

const cleanup = (state: AppState, operationId = 'question'): AppAction => ({
  type: 'COMMIT_GUARDED_EDIT',
  payload: {
    operationId,
    expected: { multisampleFiles: state.multisampleFiles },
    edits: [
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { audioBuffer: small.audioBuffer } },
      },
    ],
  },
});
const replace = (state: AppState, operationId = 'question'): AppAction => ({
  type: 'COMMIT_PREPARED_IMPORTS',
  payload: {
    operationId,
    prepared: {
      instrument: 'multisample',
      expectedProjectGeneration: state.projectGeneration ?? 0,
      assets: [
        {
          id: 'small',
          path: 'small.wav',
          file: small.file,
          audioBuffer: small.audioBuffer,
          metadata: { format: 'wav', sampleRate: 44100, bitDepth: 16, midiNote: -1 },
        },
      ],
      selections: [
        {
          id: 'small',
          destination: {
            kind: 'multisample-root',
            rootNote: 60,
            decision: 'replace',
            expected: {
              file: state.multisampleFiles[0].file,
              audioBuffer: state.multisampleFiles[0].audioBuffer,
            },
          },
        },
      ],
    } as PreparedAudioImport,
  },
});
const yes: AppAction = { type: 'APPLY_WITHOUT_UNDO', payload: { operationId: 'question' } };
const notice = { id: 'n', type: 'info' as const, title: 'stopped', message: 'Nothing changed.' };
const withdraw: AppAction = {
  type: 'WITHDRAW_UNDO_QUESTION',
  payload: { operationId: 'question', notice },
};

const edited = (state: AppState) => state.guardedEditResults?.at(-1);

describe.each([
  ['a cleanup', cleanup, edited, 'applied', 'stale'],
  ['an import', replace, (state: AppState) => state.importCommitResult, 'committed', 'rejected'],
] as const)('%s that Undo cannot keep', (_name, propose, result, applied, refused) => {
  const open = () => {
    let history = createHistory(project());
    const go = (action: AppAction) => (history = reduceHistory(history, action, appReducer));
    go({ type: 'SET_DRUM_PRESET_NAME', payload: 'Earlier edit' });
    const before = history.present;
    go(propose(before));
    return { go, before, now: () => history };
  };
  const buffer = (state: AppState) => state.multisampleFiles[0].audioBuffer;

  it('is not applied, and asking is no edit', () => {
    const { before, now } = open();
    expect(result(now().present)).toMatchObject({ operationId: 'question', status: 'undo-loss' });
    expect(now().present.multisampleFiles).toBe(before.multisampleFiles);
    expect(now().present.undoQuestions).toHaveLength(1);
    expect(now().past).toHaveLength(1);
  });

  it('is applied once by a yes; the same yes does nothing a second time', () => {
    const { go, now } = open();
    go(yes);
    expect(result(now().present)).toMatchObject({ status: applied });
    expect(buffer(now().present)).toBe(small.audioBuffer);
    expect(now().past).toEqual([]);
    const { present } = now();
    go(yes);
    expect(now().present).toBe(present);
  });

  it.each<[string, AppAction]>([
    [
      'a loop crossfade',
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { loopCrossfade: { fraction: 0.25 } } },
      },
    ],
    [
      'a loop point',
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { loopStart: 1 } } },
    ],
    ['a setting of this instrument', { type: 'SET_MULTISAMPLE_GAIN', payload: 3 }],
    ['a setting of the other instrument', { type: 'SET_DRUM_PRESET_NAME', payload: 'Later' }],
    [
      'tuning on the other instrument',
      { type: 'UPDATE_DRUM_SAMPLE', payload: { index: 3, updates: { transpose: 2 } } },
    ],
    ['the note mapping', { type: 'SET_MIDI_NOTE_MAPPING', payload: 'C4' }],
    ['Undo', { type: 'UNDO' }],
  ])(
    'refuses the yes after %s, keeps that edit and its history, and can ask again',
    (_edit, edit) => {
      const { go, before, now } = open();
      go(edit);
      const changed = now();
      go(yes);
      expect(result(now().present)).toMatchObject({ operationId: 'question', status: refused });
      expect(buffer(now().present)).toBe(buffer(before));
      expect(now().past).toEqual(changed.past);
      expect(now().future).toEqual(changed.future);
      // The spent question cannot be used once more either.
      const { present } = now();
      go(yes);
      expect(now().present).toBe(present);

      go(propose(now().present));
      expect(result(now().present)).toMatchObject({ status: 'undo-loss' });
      go(yes);
      expect(result(now().present)).toMatchObject({ status: applied });
    },
  );

  it.each<[string, AppAction]>([
    ['a notification', { type: 'ADD_NOTIFICATION', payload: { ...notice, id: 'other' } }],
    ['a save status', { type: 'SET_SESSION_SAVE_STATUS', payload: { status: 'saving' } as never }],
  ])('is not disturbed by %s', (_what, harmless) => {
    const { go, now } = open();
    go(harmless);
    go(yes);
    expect(result(now().present)).toMatchObject({ status: applied });
  });

  it('can be withdrawn, which is told once and never after success', () => {
    const { go, before, now } = open();
    go(withdraw);
    go(withdraw);
    go(yes);
    expect(now().present.notifications).toEqual([notice]);
    expect(now().present.multisampleFiles).toBe(before.multisampleFiles);
    expect(now().present.undoQuestions).toEqual([]);

    const answered = open();
    answered.go(yes);
    answered.go(withdraw);
    expect(answered.now().present.notifications).not.toContainEqual(notice);
  });

  it('tells a refused yes once, however often it is withdrawn', () => {
    const { go, now } = open();
    go({ type: 'SET_MIDI_NOTE_MAPPING', payload: 'C4' });
    go(yes);
    go(withdraw);
    go(withdraw);
    expect(now().present.notifications).toEqual([notice]);
    expect(now().present.undoQuestions).toEqual([]);
  });

  it('is not applied by a flag on the change itself', () => {
    const state = project();
    const action = propose(state) as { type: string; payload: object };
    const forced = { ...action, payload: { ...action.payload, withoutUndo: true } } as AppAction;
    expect(appReducer(state, forced).multisampleFiles).toBe(state.multisampleFiles);
  });
});

it('a cleanup and an import can both wait, and each yes answers only its own question', () => {
  const state = project();
  const asked = [cleanup(state, 'one'), replace(state, 'two')].reduce(appReducer, state);
  expect(asked.undoQuestions).toHaveLength(2);
  const answered = appReducer(asked, {
    type: 'APPLY_WITHOUT_UNDO',
    payload: { operationId: 'two' },
  });
  expect(answered.importCommitResult).toMatchObject({ operationId: 'two', status: 'committed' });
  expect(edited(answered)).toMatchObject({ operationId: 'one', status: 'undo-loss' });
  expect(answered.undoQuestions).toMatchObject([{ operationId: 'one' }]);
  // The project has changed, so the other yes is worth nothing any more.
  const late = appReducer(answered, {
    type: 'APPLY_WITHOUT_UNDO',
    payload: { operationId: 'one' },
  });
  expect(edited(late)).toMatchObject({ operationId: 'one', status: 'stale' });
  expect(late.multisampleFiles).toBe(answered.multisampleFiles);
});

it('each guarded edit has its own answer, and only the last few are kept', () => {
  const stale = (operationId: string): AppAction => ({
    type: 'COMMIT_GUARDED_EDIT',
    payload: { operationId, expected: { drumSamples: [] }, edits: [] },
  });
  const ids = Array.from({ length: 30 }, (_, index) => `${index}`),
    after = [...ids, '29'].map(stale).reduce(appReducer, project()),
    kept = after.guardedEditResults!.map(({ operationId }) => operationId);
  expect(kept).toEqual(ids.slice(-8));
});
