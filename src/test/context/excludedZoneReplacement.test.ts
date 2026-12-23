import { describe, expect, it, vi } from 'vitest';
import {
  appReducer,
  initialState,
  type AppAction,
  type AppState,
  type MultisampleFile,
} from '../../context/AppContext';
import type { PreparedAudioImport } from '../../utils/audioImport';
import { SLICE_LIMITS } from '../../utils/audioSlicing';
import { validateMultisampleZones } from '../../utils/multisampleZones';
import * as projectHistory from '../../utils/projectHistory';
import { createHistory, HISTORY_ASSET_BYTES, reduceHistory } from '../../utils/projectHistory';
import { deserializeProject, serializeProject } from '../../utils/projectSerialization';
import { prepareRecordingApplication } from '../../utils/recordingApplication';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

type Route = 'recorder' | 'import';
const included = (name: string, rootNote = 60) => duplicateZone(name, rootNote);
const excluded = (name: string, rootNote = 60): MultisampleFile => ({
  ...duplicateZone(name, rootNote),
  included: false,
});
const project = (multisampleFiles: MultisampleFile[]): AppState => ({
  ...initialState,
  multisampleFiles,
});
const names = (state: AppState) => state.multisampleFiles.map((zone) => zone.name);
const fresh = duplicateZone('new.wav');
/** The recorder names its files itself. */
const newName = (route: Route) => (route === 'recorder' ? 'new.wav.opfloat' : 'new.wav');
const receipt = (route: Route, state: AppState) =>
  route === 'recorder' ? state.recordingCommitResult : state.importCommitResult;

/** Goes through preparation, and returns the change that is then handed to the project. */
async function change(
  route: Route,
  state: AppState,
  zone: MultisampleFile,
  audioBuffer = fresh.audioBuffer!,
): Promise<AppAction> {
  if (route === 'recorder')
    return {
      type: 'COMMIT_PREPARED_RECORDINGS',
      payload: {
        operationId: 'replace',
        prepared: await prepareRecordingApplication({
          instrument: 'multisample',
          state,
          target: { kind: 'multisample', rootNote: zone.rootNote, decision: 'replace', zone },
          takes: [{ id: 'new', name: 'new.wav', rootNote: zone.rootNote, audioBuffer }],
        }),
      },
    };
  const prepared: PreparedAudioImport = {
    instrument: 'multisample',
    expectedProjectGeneration: 0,
    assets: [
      {
        id: 'new',
        sourceIdentity: 'new',
        path: 'new.wav',
        file: fresh.file!,
        audioBuffer,
        metadata: {
          format: 'wav',
          sampleRate: 8000,
          sourceSampleRate: 8000,
          channels: 1,
          sourceChannels: 1,
          bitDepth: 16,
          duration: audioBuffer.duration,
          fileSize: 6,
          audioBuffer,
          midiNote: 72,
          loopStart: 0,
          loopEnd: audioBuffer.duration,
          hasLoopData: false,
        } as never,
      },
    ],
    selections: [{ id: 'new', destination: { kind: 'multisample-zone', zone } }],
  };
  return { type: 'COMMIT_PREPARED_IMPORTS', payload: { operationId: 'replace', prepared } };
}
/** Reports a length without allocating it. */
function sized(zone: MultisampleFile, frames: number): MultisampleFile {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 44100 });
  Object.defineProperty(audioBuffer, 'length', { value: frames });
  Object.defineProperty(audioBuffer, 'duration', { value: frames / 44100 });
  return { ...zone, audioBuffer, outPoint: audioBuffer.duration, loopEnd: audioBuffer.duration };
}

describe.each<Route>(['recorder', 'import'])('replacing one excluded zone (%s)', (route) => {
  it('replaces exactly it among zones on the same key, which stay as they are', async () => {
    const target = excluded('target.wav');
    const before = project([
      excluded('first.wav'),
      included('kept.wav'),
      target,
      excluded('last.wav'),
      included('other.wav', 48),
    ]);
    const after = appReducer(before, await change(route, before, target));
    expect(receipt(route, after)).toMatchObject({ status: 'committed', appliedIds: ['new'] });
    expect(names(after)).toEqual([
      'first.wav',
      'kept.wav',
      newName(route),
      'last.wav',
      'other.wav',
    ]);
    expect(after.multisampleFiles[2]).toMatchObject({ rootNote: 60, note: 'C3', included: false });
    expect(after.multisampleFiles[2].audioBuffer).toBe(fresh.audioBuffer);
    for (const index of [0, 1, 3, 4])
      expect(after.multisampleFiles[index]).toEqual(before.multisampleFiles[index]);
    expect(validateMultisampleZones(after.multisampleFiles).valid).toBe(true);
  });

  it('adds no zone when it is the only one on its key', async () => {
    const target = excluded('target.wav');
    const before = project([target]);
    const after = appReducer(before, await change(route, before, target));
    expect(names(after)).toEqual([newName(route)]);
    expect(after.multisampleFiles[0].included).toBe(false);
  });

  it('follows it when zones are reordered or its markers change meanwhile', async () => {
    const target = excluded('target.wav');
    const before = project([excluded('first.wav'), included('kept.wav'), target]);
    const action = await change(route, before, target);
    const edits: AppAction[] = [
      { type: 'REORDER_MULTISAMPLE_FILES', payload: { fromIndex: 2, toIndex: 0 } },
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 0, updates: { inPoint: 0.0005 } } },
    ];
    const after = appReducer(edits.reduce(appReducer, before), action);
    expect(names(after)).toEqual([newName(route), 'first.wav', 'kept.wav']);
    expect(after.multisampleFiles[0].included).toBe(false);
  });

  it.each<[string, AppAction, RegExp]>([
    ['removed', { type: 'CLEAR_MULTISAMPLE_FILE', payload: 1 }, /was removed or changed/],
    [
      'given other audio',
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 1, updates: { audioBuffer: duplicateZone('x').audioBuffer } },
      },
      /was removed or changed/,
    ],
    [
      'given another key',
      { type: 'UPDATE_MULTISAMPLE_FILE', payload: { index: 1, updates: { rootNote: 61 } } },
      /key or export setting .* changed/,
    ],
    [
      'included in the export',
      {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 1, updates: { included: true }, resolution: 'replace' },
      },
      /key or export setting .* changed/,
    ],
  ])('refuses by name when it was %s after the decision', async (_how, edit, reason) => {
    const target = excluded('target.wav');
    const before = project([included('kept.wav'), target, excluded('twin.wav')]);
    const action = await change(route, before, target);
    const edited = appReducer(before, edit);
    const after = appReducer(edited, action);
    expect(after.multisampleFiles).toBe(edited.multisampleFiles);
    expect(receipt(route, after)).toMatchObject({
      status: 'rejected',
      error: expect.stringMatching(reason),
    });
    expect(receipt(route, after)?.error).toContain('“target.wav”');
    expect(receipt(route, after)?.error).toContain('Nothing was added.');
  });

  it('works in a full project of 24 zones, and in an older one with more', async () => {
    for (const count of [24, 26]) {
      const zones = Array.from({ length: count }, (_, index) => included(`${index}.wav`, index));
      const target = (zones[5] = excluded('target.wav', 7));
      const before = project(zones);
      const after = appReducer(before, await change(route, before, target));
      expect(after.multisampleFiles).toHaveLength(count);
      expect(after.multisampleFiles[5]).toMatchObject({ name: newName(route), included: false });
    }
  });

  it('counts the space of the audio that goes, and refuses only what really does not fit', async () => {
    const frames = SLICE_LIMITS.projectDecodedBytes / 4 - 1000;
    const target = sized(excluded('target.wav'), frames);
    const before = project([included('kept.wav'), target]);
    const fitting = appReducer(before, await change(route, before, target));
    expect(receipt(route, fitting)).toMatchObject({ status: 'committed' });

    const kept = sized(included('kept.wav'), frames);
    const full = project([kept, excluded('small.wav')]);
    const long = duplicateZone('long.wav').audioBuffer!;
    Object.defineProperty(long, 'length', { value: 2000 });
    const refused = async () => {
      const after = appReducer(full, await change(route, full, full.multisampleFiles[1], long));
      expect(after.multisampleFiles).toBe(full.multisampleFiles);
      throw new Error(receipt(route, after)?.error);
    };
    await expect(refused()).rejects.toThrow(/exceed the 128 MiB decoded-project limit/);
  });

  it('is one Undo step, both ways, and survives a reload of the session', async () => {
    const target = excluded('target.wav');
    const before = project([included('kept.wav'), target]);
    let history = createHistory(before);
    history = reduceHistory(history, await change(route, before, target), appReducer);
    expect(history.past).toHaveLength(1);
    const replaced = names(history.present);

    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(names(history.present)).toEqual(['kept.wav', 'target.wav']);
    expect(history.present.multisampleFiles[1].audioBuffer).toBe(target.audioBuffer);
    expect(history.present.multisampleFiles[1].included).toBe(false);
    history = reduceHistory(history, { type: 'REDO' }, appReducer);
    expect(names(history.present)).toEqual(replaced);

    const saved = serializeProject(history.present);
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await deserializeProject(
        saved.session,
        async (id) => saved.samples.find((sample) => sample.id === id) ?? null,
      ),
    });
    expect(names(restored)).toEqual(replaced);
    expect(restored.multisampleFiles.map((zone) => zone.included !== false)).toEqual([true, false]);
    expect([...restored.multisampleFiles[1].audioBuffer!.getChannelData(0)]).toEqual([
      ...fresh.audioBuffer!.getChannelData(0),
    ]);

    // The very same choice works again on the restored project.
    const again = restored.multisampleFiles[1];
    const action = await change(route, { ...restored, projectGeneration: 0 }, again);
    const after = appReducer({ ...restored, projectGeneration: 0 }, action);
    expect(after.multisampleFiles).toHaveLength(2);
    expect(receipt(route, after)).toMatchObject({ status: 'committed' });
  });

  it('leaves the crossfade of a zone with the same name as it was, also after a reload', async () => {
    const preset = {
      type: 'multisampler',
      regions: [{ sample: 'tone.wav', 'loop.crossfade': 4, framecount: 8 }],
    } as never;
    const target = excluded('tone.wav');
    // Two sounds have the name, so the preset does not say which of them the crossfade is for.
    const before = appReducer(
      project([included('tone.wav', 48), target, included('own.wav', 36)]),
      { type: 'SET_IMPORTED_MULTISAMPLE_PRESET', payload: preset },
    );
    before.multisampleFiles[2] = {
      ...before.multisampleFiles[2],
      loopCrossfade: { fraction: 0.2 },
    };
    const [sibling, chosen, own] = before.multisampleFiles;
    expect(sibling.loopCrossfade).toBeUndefined();
    const after = appReducer(before, await change(route, before, chosen));
    expect(receipt(route, after)).toMatchObject({ status: 'committed' });
    expect(after.multisampleFiles[0]).toEqual(sibling);
    expect(after.multisampleFiles[2]).toEqual(own);

    const saved = serializeProject(after);
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await deserializeProject(
        saved.session,
        async (id) => saved.samples.find((sample) => sample.id === id) ?? null,
      ),
    });
    expect(restored.multisampleFiles.map((zone) => zone.loopCrossfade?.fraction ?? 0)).toEqual([
      0, 0, 0.2,
    ]);
  });

  it('asks before it drops audio that Undo cannot keep, and a yes replaces that zone only', async () => {
    const target = sized(excluded('target.wav'), HISTORY_ASSET_BYTES / 4 - 8);
    const before = project([included('kept.wav'), target]);
    // The file of the sound counts as well, so this one is just too large.
    Object.defineProperty(target.file!, 'size', { value: 64 });
    const asked = appReducer(before, await change(route, before, target));
    expect(receipt(route, asked)).toEqual({ operationId: 'replace', status: 'undo-loss' });
    expect(asked.multisampleFiles).toBe(before.multisampleFiles);
    expect(asked.notifications).toEqual(before.notifications);

    const yes: AppAction = { type: 'APPLY_WITHOUT_UNDO', payload: { operationId: 'replace' } };
    const after = appReducer(asked, yes);
    expect(names(after)).toEqual(['kept.wav', newName(route)]);
    expect(after.undoQuestions).toEqual([]);

    const edited = appReducer(asked, { type: 'SET_MULTISAMPLE_GAIN', payload: 2 });
    const refused = appReducer(edited, yes);
    expect(refused.multisampleFiles).toBe(edited.multisampleFiles);
    expect(receipt(route, refused)).toMatchObject({
      status: 'rejected',
      untold: true,
      error: expect.stringMatching(/project changed while this question was open/),
    });
    // Told once: by the dialog that asked, or by whoever withdraws the question.
    expect(refused.notifications).toEqual(before.notifications);
  });
});

describe('recordings that Undo could not keep', () => {
  it('can be withdrawn, and then a late yes does nothing', async () => {
    const keeps = vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
    const target = excluded('target.wav');
    const before = project([target]);
    const asked = appReducer(before, await change('recorder', before, target));
    keeps.mockRestore();
    const payload = { operationId: 'replace' };
    const withdrawn = appReducer(asked, { type: 'WITHDRAW_UNDO_QUESTION', payload });
    expect(withdrawn.undoQuestions).toEqual([]);
    expect(appReducer(withdrawn, { type: 'APPLY_WITHOUT_UNDO', payload })).toBe(withdrawn);
  });
});

describe('an import with an imported preset', () => {
  it('gives the new sound its crossfade, and no other zone one', async () => {
    const preset = {
      type: 'multisampler',
      regions: ['new.wav', 'other.wav'].map((sample) => ({
        sample,
        'loop.crossfade': 4,
        framecount: 8,
      })),
    } as never;
    const target = excluded('target.wav');
    const before = {
      ...project([included('other.wav', 48), target]),
      importedMultisamplePreset: preset,
    };
    const after = appReducer(before, await change('import', before, target));
    expect(after.multisampleFiles[0]).toEqual(before.multisampleFiles[0]);
    expect(after.multisampleFiles[1]).toMatchObject({
      name: 'new.wav',
      loopCrossfade: { fraction: 0.5 },
    });
  });

  it('leaves the crossfade of a zone whose name the new sound has too, also after a reload', async () => {
    const target = excluded('target.wav');
    const before = appReducer(project([included('new.wav', 48), target]), {
      type: 'SET_IMPORTED_MULTISAMPLE_PRESET',
      payload: {
        type: 'multisampler',
        regions: [{ sample: 'new.wav', 'loop.crossfade': 4, framecount: 8 }],
      } as never,
    });
    const [sibling, chosen] = before.multisampleFiles;
    expect(sibling.loopCrossfade?.fraction).toBe(0.5);
    const after = appReducer(before, await change('import', before, chosen));
    expect(names(after)).toEqual(['new.wav', 'new.wav']);
    expect(after.multisampleFiles[0]).toEqual(sibling);
    const { session, samples } = serializeProject(after);
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await deserializeProject(
        session,
        async (id) => samples.find((sample) => sample.id === id) ?? null,
      ),
    });
    expect(restored.multisampleFiles.map((zone) => zone.loopCrossfade?.fraction ?? 0)).toEqual([
      0.5, 0,
    ]);
  });

  it('gives sessions saved earlier what they always got', async () => {
    const before = {
      ...project([included('tone.wav')]),
      importedMultisamplePreset: {
        type: 'multisampler',
        regions: [{ sample: 'tone.wav', 'loop.crossfade': 4, framecount: 8 }],
      } as never,
    };
    const { session, samples } = serializeProject(before);
    // As it was written before a missing crossfade was told apart.
    session.multisampleFiles[0].loopCrossfade = undefined;
    const restored = appReducer(initialState, {
      type: 'RESTORE_SESSION',
      payload: await deserializeProject(
        session,
        async (id) => samples.find((sample) => sample.id === id) ?? null,
      ),
    });
    expect(restored.multisampleFiles[0].loopCrossfade?.fraction).toBe(0.5);
  });
});

describe('several takes with one excluded target', () => {
  it('replaces it with the first take and adds the others, also on the same key', async () => {
    const target = excluded('target.wav');
    const before = project([target]);
    const take = (id: string, rootNote: number) => ({
      id,
      name: id,
      rootNote,
      audioBuffer: duplicateZone(id).audioBuffer!,
    });
    const prepared = await prepareRecordingApplication({
      instrument: 'multisample',
      state: before,
      target: { kind: 'multisample', rootNote: 60, decision: 'replace', zone: target },
      takes: [take('one', 60), take('two', 60), take('three', 72)],
    });
    const after = appReducer(before, {
      type: 'COMMIT_PREPARED_RECORDINGS',
      payload: { operationId: 'three', prepared },
    });
    expect(
      after.multisampleFiles.map(({ name, rootNote, included: isIn }) => [name, rootNote, isIn]),
    ).toEqual([
      ['three.opfloat', 72, undefined],
      ['one.opfloat', 60, false],
      ['two.opfloat', 60, undefined],
    ]);
  });

  const take = (id: string, rootNote: number) => ({
    id,
    name: id,
    rootNote,
    audioBuffer: duplicateZone(id).audioBuffer!,
  });
  const full = (free: number, target: MultisampleFile) =>
    project([
      ...Array.from({ length: 23 - free }, (_, key) => included(`${key}.wav`, key)),
      target,
    ]);
  /** Only the takes after the free places have these keys: used in the project, twice, or no key. */
  const overflow: [string, number[]][] = [
    ['an occupied key', [5]],
    ['a key that an added take has', [70]],
    ['the same key twice', [90, 90]],
    ['no valid key', [128]],
  ];
  describe.each([0, 1])('with %i free places', (free) => {
    it.each(overflow)('keeps takes in review that have %s, and adds the rest', async (_, keys) => {
      const target = excluded('target.wav');
      const before = full(free, target);
      const added = [take('first', 60), take('second', 70)].slice(0, 1 + free);
      const kept = keys.map((key, index) => take(`kept-${index}`, key));
      const prepared = await prepareRecordingApplication({
        instrument: 'multisample',
        state: before,
        target: { kind: 'multisample', rootNote: 60, decision: 'replace', zone: target },
        takes: [...added, ...kept],
      });
      expect(prepared.retainedIds).toEqual(kept.map(({ id }) => id));
      const after = appReducer(before, {
        type: 'COMMIT_PREPARED_RECORDINGS',
        payload: { operationId: 'full', prepared },
      });
      expect(after.recordingCommitResult).toMatchObject({
        status: 'committed',
        appliedIds: added.map(({ id }) => id),
        retainedIds: kept.map(({ id }) => id),
      });
      expect(after.multisampleFiles).toHaveLength(24);
    });

    it('keeps takes in review for which the places went while they were prepared', async () => {
      const target = excluded('target.wav');
      const before = full(free + 1, target);
      const prepared = await prepareRecordingApplication({
        instrument: 'multisample',
        state: before,
        target: { kind: 'multisample', rootNote: 60, decision: 'replace', zone: target },
        takes: [take('first', 60), take('second', 70), take('third', 71)].slice(0, 2 + free),
      });
      const last = prepared.assets[prepared.assets.length - 1];
      // The new zone takes both the place and the key of the last take.
      const changed = {
        ...before,
        multisampleFiles: [included('meanwhile.wav', last.rootNote), ...before.multisampleFiles],
      };
      const after = appReducer(changed, {
        type: 'COMMIT_PREPARED_RECORDINGS',
        payload: { operationId: 'full', prepared },
      });
      expect(after.recordingCommitResult).toMatchObject({
        status: 'committed',
        retainedIds: [last.id],
      });
      expect(after.multisampleFiles).toHaveLength(24);
    });
  });

  it('treats the takes after a replaced exported zone, or after the last free place, alike', async () => {
    const kept = included('kept.wav');
    const { file, audioBuffer } = kept;
    const replaced = await prepareRecordingApplication({
      instrument: 'multisample',
      state: full(0, kept),
      target: {
        kind: 'multisample',
        rootNote: 60,
        decision: 'replace',
        expected: { file, audioBuffer },
      },
      takes: [take('first', 60), take('second', 5)],
    });
    expect(replaced.retainedIds).toEqual(['second']);
    const added = await prepareRecordingApplication({
      instrument: 'multisample',
      state: full(1, kept),
      target: { kind: 'multisample' },
      takes: [take('first', 70), take('second', 5)],
    });
    expect(added.retainedIds).toEqual(['second']);
  });

  it('says why, when the last place went while the only take was prepared', async () => {
    const before = full(1, excluded('target.wav'));
    const prepared = await prepareRecordingApplication({
      instrument: 'multisample',
      state: before,
      target: { kind: 'multisample' },
      takes: [take('first', 70)],
    });
    const changed = {
      ...before,
      multisampleFiles: [included('meanwhile.wav', 70), ...before.multisampleFiles],
    };
    const after = appReducer(changed, {
      type: 'COMMIT_PREPARED_RECORDINGS',
      payload: { operationId: 'full', prepared },
    });
    expect(after.multisampleFiles).toBe(changed.multisampleFiles);
    expect(after.recordingCommitResult).toMatchObject({
      status: 'rejected',
      error:
        'No takes were added, because the instrument had no place left for a new zone. Replace a recording, or remove a zone first.',
    });
  });

  it('adds no more takes than were agreed to, also when a place became free since', async () => {
    const target = excluded('target.wav');
    const prepared = await prepareRecordingApplication({
      instrument: 'multisample',
      state: project([target]),
      target: { kind: 'multisample', rootNote: 60, decision: 'replace', zone: target },
      takes: [take('first', 60), take('second', 70)],
      atMost: 1,
    });
    expect(prepared.assets.map(({ id }) => id)).toEqual(['first']);
    expect(prepared.retainedIds).toEqual(['second']);
  });
});

describe('a new zone in a full project', () => {
  it('is refused by an import with the reason', async () => {
    const target = excluded('target.wav');
    const before = project([
      ...Array.from({ length: 23 }, (_, key) => included(`${key}.wav`, key)),
      target,
    ]);
    const action = await change('import', before, target);
    if (action.type !== 'COMMIT_PREPARED_IMPORTS') throw new Error('Not an import');
    action.payload.prepared.selections = [
      {
        id: 'new',
        destination: { kind: 'multisample-root', rootNote: 72, decision: 'choose-free' },
      },
    ];
    const after = appReducer(before, action);
    expect(after.multisampleFiles).toBe(before.multisampleFiles);
    expect(after.importCommitResult).toMatchObject({
      status: 'rejected',
      error:
        'Nothing was added, because the instrument already had 24 zones. Replace a recording, or remove a zone first.',
    });
  });
});

describe.each<Route>(['recorder', 'import'])(
  'the crossfades of zones nobody chose (%s)',
  (route) => {
    const region = (sample: string) => ({ sample, 'loop.crossfade': 4, framecount: 8 });
    const reload = async (state: AppState) => {
      const { session, samples } = serializeProject(state);
      return appReducer(initialState, {
        type: 'RESTORE_SESSION',
        payload: await deserializeProject(
          session,
          async (id) => samples.find((sample) => sample.id === id) ?? null,
        ),
      });
    };
    const fades = (state: AppState) =>
      state.multisampleFiles.map(({ loopCrossfade }) => loopCrossfade?.fraction ?? 0);

    it.each<[string, string, string, number[], number[]]>([
      // The preset names a sound that two zones had, so it gave neither of them its crossfade.
      ['the replaced zone had their name', 'tone.wav', 'tone.wav', [0, 0, 0.2, 0], [0, 0, 0.2, 0]],
      // The preset names one zone, and the new sound has that name as well.
      [
        'the new sound has their name',
        newName(route),
        'old.wav',
        [0.5, 0, 0.2, 0],
        [0.5, 0, 0.2, 0],
      ],
    ])('stay through Undo, Redo and a reload when %s', async (_, sibling, old, was, becomes) => {
      const before = appReducer(
        project([
          included(sibling, 48),
          excluded(old),
          included('own.wav', 36),
          included('none.wav', 35),
        ]),
        {
          type: 'SET_IMPORTED_MULTISAMPLE_PRESET',
          payload: { type: 'multisampler', regions: [region(sibling)] } as never,
        },
      );
      before.multisampleFiles[2] = {
        ...before.multisampleFiles[2],
        loopCrossfade: { fraction: 0.2 },
      };
      before.multisampleFiles[3] = {
        ...before.multisampleFiles[3],
        loopCrossfade: { fraction: 0 },
      };
      expect(fades(before)).toEqual(was);
      const siblings = (state: AppState) =>
        state.multisampleFiles.filter((__, index) => index !== 1);

      let history = createHistory(before);
      history = reduceHistory(
        history,
        await change(route, before, before.multisampleFiles[1]),
        appReducer,
      );
      expect(names(history.present)[1]).toBe(newName(route));
      expect(siblings(history.present)).toEqual(siblings(before));
      expect(fades(history.present)).toEqual(becomes);

      history = reduceHistory(history, { type: 'UNDO' }, appReducer);
      expect(names(history.present)[1]).toBe(old);
      expect(siblings(history.present)).toEqual(siblings(before));
      expect(fades(await reload(history.present))).toEqual(was);

      history = reduceHistory(history, { type: 'REDO' }, appReducer);
      expect(names(history.present)[1]).toBe(newName(route));
      expect(siblings(history.present)).toEqual(siblings(before));
      const restored = await reload(history.present);
      expect(fades(restored)).toEqual(becomes);
      expect(fades(await reload(restored))).toEqual(becomes);
    });
  },
);
