import JSZip from 'jszip';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { appReducer, initialState, type AppAction, type AppState } from '../../context/AppContext';
import * as projectHistory from '../../utils/projectHistory';
import { decidePad, type PadDestination } from '../../utils/drumPads';
import { generateDrumPatch } from '../../utils/patchGeneration';
import {
  prepareRecordingApplication,
  type RecordingTakeDraft,
  type RecordingTarget,
} from '../../utils/recordingApplication';

const { createHistory, reduceHistory } = projectHistory;
const RATE = 8_000;
/** Every sound has a length of its own, so it can be recognised in the exported regions. */
function audio(frames: number) {
  const result = new AudioContext().createBuffer(1, frames, RATE);
  result.copyToChannel(new Float32Array(frames).fill(0.25), 0);
  return result;
}
const load = (index: number, frames: number): AppAction => {
  const audioBuffer = audio(frames),
    file = new File(['x'], `old-${index + 1}.wav`);
  return {
    type: 'LOAD_DRUM_SAMPLE',
    payload: {
      index,
      file,
      audioBuffer,
      metadata: {
        format: 'wav',
        sampleRate: RATE,
        bitDepth: 16,
        channels: 1,
        duration: audioBuffer.duration,
        audioBuffer,
        fileSize: file.size,
        midiNote: 60,
        loopStart: 0,
        loopEnd: 0,
        hasLoopData: false,
      },
    },
  };
};
let history: ReturnType<typeof createHistory>;
const dispatch = (action: AppAction) => {
  history = reduceHistory(history, action, appReducer);
};
const now = () => history.present;
/** A take for a pad, as it was decided with the project as it is now. */
const take = (padIndex: number, frames: number, replace = false): RecordingTakeDraft => ({
  id: `take-${frames}`,
  name: `Take ${frames}`,
  audioBuffer: audio(frames),
  rootNote: 60,
  pad: decidePad(padIndex, now().drumSamples, replace),
});
const prepare = (
  takes: RecordingTakeDraft[],
  target: RecordingTarget = { kind: 'drum' },
  state: AppState = now(),
) => prepareRecordingApplication({ instrument: 'drum', takes, state, target });
async function add(takes: RecordingTakeDraft[], target?: RecordingTarget) {
  const prepared = await prepare(takes, target);
  dispatch({
    type: 'COMMIT_PREPARED_RECORDINGS',
    payload: { operationId: 'add', prepared },
  });
}
/** Pad number and length of what the device will play there. */
async function regions() {
  const blob = await generateDrumPatch(now(), 'kit'),
    zip = await JSZip.loadAsync(await blob.arrayBuffer()),
    patch = JSON.parse(await zip.file('patch.json')!.async('string')) as {
      regions: Array<{ lokey: number; hikey: number; framecount: number }>;
    };
  expect(patch.regions.every(({ lokey, hikey }) => lokey === hikey)).toBe(true);
  return patch.regions.map(({ lokey, framecount }) => [lokey - 52, framecount]);
}

describe('preparing several takes', () => {
  beforeEach(() => void (history = createHistory(initialState)));

  /** The takes that were read before the page had another turn after the one before it. */
  async function prepareAndWatch(count: number, stopAfter = Infinity) {
    const takes = Array.from({ length: count }, (_, index) => take(index, index + 1)),
      controller = new AbortController(),
      read: string[] = [],
      inOneGo: string[] = [];
    let hadTurn = true;
    for (const { id, audioBuffer } of takes) {
      const channel = audioBuffer.getChannelData.bind(audioBuffer);
      vi.spyOn(audioBuffer, 'getChannelData').mockImplementation((index) => {
        if (!hadTurn) inOneGo.push(id);
        hadTurn = false;
        read.push(id);
        setTimeout(() => {
          hadTurn = true;
          if (read.length === stopAfter) controller.abort();
        });
        return channel(index);
      });
    }
    const outcome = await prepareRecordingApplication({
      instrument: 'drum',
      takes,
      state: now(),
      target: { kind: 'drum' },
      signal: controller.signal,
    }).catch((reason: Error) => reason);
    return { ids: takes.map(({ id }) => id), read, inOneGo, outcome };
  }

  it('gives the page a turn between any two of them', async () => {
    const { ids, read, inOneGo, outcome } = await prepareAndWatch(5);
    expect(read).toEqual(ids);
    expect(inOneGo).toEqual([]);
    expect(outcome).toMatchObject({ assets: ids.map((id) => ({ id })) });
  });

  it('reads no more of them once the recorder was closed', async () => {
    const { ids, read, outcome } = await prepareAndWatch(5, 2);
    expect(read).toEqual(ids.slice(0, 2));
    expect(outcome).toMatchObject({ name: 'AbortError' });
  });
});

describe('takes of a drum kit, each with a pad of its own', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    history = createHistory({ ...initialState });
  });

  it('go on their own pads, leave gaps alone, and are one step of Undo and Redo', async () => {
    dispatch(load(3, 90));
    await add([take(1, 101), take(2, 102), take(6, 106)]);
    const added = [
      [2, 101],
      [3, 102],
      [4, 90],
      [7, 106],
    ];
    expect(await regions()).toEqual(added);
    expect(now().recordingCommitResult).toMatchObject({ assignedCount: 3, overflowCount: 0 });
    dispatch({ type: 'UNDO' });
    expect(await regions()).toEqual([[4, 90]]);
    dispatch({ type: 'REDO' });
    expect(await regions()).toEqual(added);
  });

  it('fill all 24 pads', async () => {
    await add(Array.from({ length: 24 }, (_, index) => take(index, 100 + index)).reverse());
    expect(await regions()).toEqual(
      Array.from({ length: 24 }, (_, index) => [index + 1, 100 + index]),
    );
  });

  it('replace a sound only as chosen, which then waits unassigned', async () => {
    dispatch(load(0, 90));
    dispatch(load(1, 91));
    await add([take(0, 101, true), take(2, 103)]);
    expect(await regions()).toEqual([
      [1, 101],
      [2, 91],
      [3, 103],
    ]);
    expect(now().drumSamples[24]).toMatchObject({ name: 'old-1.wav', isAssigned: false });
    dispatch({ type: 'UNDO' });
    expect(await regions()).toEqual([
      [1, 90],
      [2, 91],
    ]);
    expect(now().drumSamples).toHaveLength(24);
  });

  describe('change nothing at all, and name the pads, when', () => {
    /** Prepared first, then the project changes, and only then the takes arrive. */
    async function afterwards(
      takes: RecordingTakeDraft[],
      changes: AppAction[],
      target?: RecordingTarget,
    ) {
      const prepared = await prepare(takes, target);
      changes.forEach(dispatch);
      const before = now();
      dispatch({ type: 'COMMIT_PREPARED_RECORDINGS', payload: { operationId: 'late', prepared } });
      expect(now().drumSamples).toBe(before.drumSamples);
      expect(now().recordingCommitResult?.status).toBe('rejected');
      return now().recordingCommitResult?.error;
    }

    it('empty pads were filled since', async () => {
      expect(
        await afterwards([take(0, 101), take(1, 102), take(2, 103)], [load(1, 91), load(2, 92)]),
      ).toMatch(/^No recordings were added\. Pads 2 and 3 have changed/);
    });
    it('the sound to replace is another one now', async () => {
      dispatch(load(4, 90));
      expect(await afterwards([take(4, 101, true), take(5, 102)], [load(4, 91)])).toMatch(
        /Pad 5, rim, has changed/,
      );
    });
    it('two pads were swapped', async () => {
      dispatch(load(0, 90));
      dispatch(load(1, 91));
      expect(
        await afterwards(
          [take(0, 101, true), take(1, 102, true)],
          [{ type: 'SWAP_DRUM_SAMPLES', payload: { fromIndex: 0, toIndex: 1 } }],
        ),
      ).toMatch(/Pads 1 and 2 have changed/);
    });
    it('the sound to replace was cleared', async () => {
      dispatch(load(4, 90));
      expect(
        await afterwards([take(4, 101, true)], [{ type: 'CLEAR_DRUM_SAMPLE', payload: 4 }]),
      ).toMatch(/Pad 5, rim, has changed/);
    });
    it('nobody chose to replace', async () => {
      dispatch(load(4, 90));
      await expect(prepare([take(4, 101), take(5, 102)])).rejects.toThrow(
        /Pad 5, rim, already has/,
      );
    });
    it('two takes are meant for one pad', async () => {
      await expect(prepare([take(4, 101), take(4, 102), take(5, 103)])).rejects.toThrow(
        /More than one recording that is ticked is meant for pad 5/,
      );
    });
    it('a pad that looks empty is used by a sound that is shown elsewhere', async () => {
      const before = [...now().drumSamples];
      dispatch(load(0, 90));
      const elsewhere = now().drumSamples.map((sample, index) =>
        index ? sample : { ...sample, isAssigned: true, assignedKey: 6 },
      );
      history = createHistory({ ...now(), drumSamples: before });
      const prepared = await prepare([take(6, 101), take(7, 102)]);
      history = createHistory({ ...now(), drumSamples: elsewhere });
      dispatch({ type: 'COMMIT_PREPARED_RECORDINGS', payload: { operationId: 'late', prepared } });
      expect(now().drumSamples).toBe(elsewhere);
      expect(now().recordingCommitResult?.error).toMatch(
        /^No recordings were added\. Pad 7, tambourine, is used by “old-1\.wav”, which is shown on pad 1/,
      );
    });
    it('a sound that is shown elsewhere uses the pad of the one to replace', async () => {
      dispatch(load(0, 90));
      dispatch(load(6, 91));
      const crossed = now().drumSamples.map((sample, index) =>
        index === 0
          ? { ...sample, assignedKey: 6 }
          : index === 6
            ? { ...sample, assignedKey: 0 }
            : sample,
      );
      history = createHistory({ ...now(), drumSamples: crossed });
      const refused = /Pad 7, tambourine, is used by “old-1\.wav”, which is shown on pad 1/;
      await expect(prepare([take(6, 101, true)])).rejects.toThrow(refused);
      const { pad, ...byHand } = take(6, 101);
      await expect(
        prepare([byHand], {
          kind: 'drum',
          padIndex: 6,
          decision: 'replace',
          expected: pad!.expected,
        }),
      ).rejects.toThrow(refused);
      // Both go together, because then neither of them has a pad any more.
      await add([take(0, 101, true), take(6, 102, true)]);
      expect(await regions()).toEqual([
        [1, 101],
        [7, 102],
      ]);
    });
    it('another project was opened, also with the same pads empty', async () => {
      const prepared = {
        ...(await prepare([take(0, 101), take(1, 102)])),
        projectGeneration: now().projectGeneration ?? 0,
      };
      const commit: AppAction = {
        type: 'COMMIT_PREPARED_RECORDINGS',
        payload: { operationId: 'late', prepared },
      };
      expect(appReducer(now(), commit).recordingCommitResult?.status).toBe('committed');

      const keeps = vi.spyOn(projectHistory, 'canRetainUndoSnapshot').mockReturnValue(false);
      const asked = appReducer(now(), commit);
      keeps.mockRestore();
      expect(asked.recordingCommitResult?.status).toBe('undo-loss');

      const answer: AppAction = { type: 'APPLY_WITHOUT_UNDO', payload: { operationId: 'late' } };
      for (const [before, late] of [
        [now(), commit],
        [asked, answer],
      ] as const) {
        const opened = appReducer(before, {
          type: 'RESTORE_SESSION',
          payload: { ...initialState, drumSamples: [] },
        });
        const refused = appReducer(opened, late);
        expect(refused.drumSamples).toBe(opened.drumSamples);
        expect(refused.recordingCommitResult).toMatchObject({
          status: 'rejected',
          error: expect.stringMatching(/^Another project was opened/),
        });
      }
    });

    it('a pad does not exist', async () => {
      const wrong = { ...take(0, 101), pad: { ...take(0, 101).pad!, padIndex: 24 } };
      await expect(prepare([wrong])).rejects.toThrow(/pad/);
    });
  });

  describe('next to a take that was recorded by hand', () => {
    const byHand = (frames: number): RecordingTakeDraft => ({ ...take(0, frames), pad: undefined });
    const onPad = (padIndex: number, decision?: 'replace' | 'choose-empty'): RecordingTarget => ({
      kind: 'drum',
      padIndex,
      decision,
      expected: {
        audioBuffer: now().drumSamples[padIndex].audioBuffer,
        file: now().drumSamples[padIndex].file,
      },
    });

    it('keep their pads, while that goes to its target or the first pad left empty', async () => {
      await add([byHand(80), take(0, 101), byHand(81), take(1, 102)], onPad(5));
      expect(await regions()).toEqual([
        [1, 101],
        [2, 102],
        [3, 81],
        [6, 80],
      ]);
    });
    it('never go to a pad that only an exported sound uses', async () => {
      dispatch(load(5, 90));
      const unseen = (key: number) => {
        history = createHistory({
          ...now(),
          drumSamples: now().drumSamples.map((sample, index) =>
            index === 5 ? { ...sample, isAssigned: true, assignedKey: key } : sample,
          ),
        });
      };
      unseen(8);
      await expect(prepare([byHand(80)], onPad(8))).rejects.toThrow(
        /^Pad 9, closed hi-hat, is used by “old-6\.wav”/,
      );
      unseen(0);
      await add([byHand(80), byHand(81)]);
      expect(await regions()).toEqual([
        [1, 90],
        [2, 80],
        [3, 81],
      ]);
    });
    it('are refused together when both are meant for the same pad', async () => {
      const takes = [byHand(80), take(5, 101)];
      await expect(prepare(takes, onPad(5))).rejects.toThrow(/More than one .* pad 6/);
      await add(takes, onPad(5, 'choose-empty'));
      expect(await regions()).toEqual([
        [1, 80],
        [6, 101],
      ]);
    });
    it('do not use up a decision that was made for that take', async () => {
      dispatch(load(5, 90));
      await add([take(0, 101)], onPad(5, 'replace'));
      expect(await regions()).toEqual([
        [1, 101],
        [6, 90],
      ]);
    });
  });

  it('are plain project sounds afterwards, with nothing left of the run', async () => {
    await add([take(3, 101)]);
    const plain: Partial<Record<string, unknown>> = now().drumSamples[3] as never;
    expect(plain).toMatchObject({ isAssigned: true, assignedKey: 3, name: 'Take 101.opfloat' });
    expect(plain).not.toHaveProperty('pad');
  });
});

describe('the pad that a take was decided for', () => {
  it('is empty when nothing was on it', () => {
    expect(decidePad(3, initialState.drumSamples, true)).toEqual({
      padIndex: 3,
      expected: { audioBuffer: null, file: null },
      replace: false,
    } satisfies PadDestination);
  });
});
