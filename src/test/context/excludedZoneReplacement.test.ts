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
});
