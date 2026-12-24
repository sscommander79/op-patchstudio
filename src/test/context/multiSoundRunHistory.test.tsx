import { act, renderHook } from '@testing-library/react';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startMultiSoundRun } from '../../audio/recording/multiSoundRun';
import { RecordingLeaseRegistry } from '../../audio/recording/recordingLease';
import {
  AppContextProvider,
  useAppContext,
  useProjectHistory,
  type AppAction,
} from '../../context/AppContext';
import { RouteLeaseRegistry } from '../../midi/routeLease';
import { indexedDB as database, STORES } from '../../utils/indexedDB';
import { selectEditableProject } from '../../utils/projectHistory';

/** Never written to by the test, so that a change of it is found. */
const recording = () => {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 64, sampleRate: 44_100 });
  audioBuffer.getChannelData(0).fill(0.9);
  return audioBuffer;
};

/** An open project with imported data and audio, with one step to redo and several to undo. */
function openProject() {
  let renders = 0;
  const { result } = renderHook(
      () => {
        renders += 1;
        return { ...useAppContext(), ...useProjectHistory() };
      },
      { wrapper: AppContextProvider },
    ),
    send = (action: AppAction) => act(() => result.current.dispatch(action)),
    project = () => selectEditableProject(result.current.state);
  send({
    type: 'SET_IMPORTED_MULTISAMPLE_PRESET',
    payload: { name: 'Imported', unknown: { fx: 3 } },
  });
  send({
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: {
      file: new File([new Uint8Array([1, 2, 3])], 'mine.wav'),
      audioBuffer: audio,
      metadata: METADATA,
      rootNoteOverride: 72,
    },
  });
  send({ type: 'SET_MULTISAMPLE_PRESET_NAME', payload: 'My project' });
  send({ type: 'SET_MULTISAMPLE_GAIN', payload: 4 });
  send({ type: 'SET_MULTISAMPLE_GAIN', payload: 7 });
  send({ type: 'UNDO' });
  return {
    result,
    project,
    renders: () => renders,
    /** Everything that Undo gives until its end, and then Redo until its end. */
    walk: () => {
      const seen = [];
      while (result.current.canUndo) {
        send({ type: 'UNDO' });
        seen.push(project());
      }
      while (result.current.canRedo) {
        send({ type: 'REDO' });
        seen.push(project());
      }
      return seen;
    },
  };
}
const audio = recording();
const METADATA = {
  duration: audio.duration,
  sampleRate: 44_100,
  bitDepth: 16,
  channels: 1,
  midiNote: 72,
  loopStart: 0,
  loopEnd: audio.duration,
  hasLoopData: false,
  format: 'wav' as const,
  fileSize: 3,
  audioBuffer: audio,
};

type Ending = 'completed' | 'stopped' | 'failed';
/** Two sounds with real presets. The first is saved, and the second as `ending` says. */
async function record(ending: Ending) {
  let note = 0;
  const run = startMultiSoundRun({
    plan: {
      changeBy: 'program',
      loadingSeconds: 0,
      sounds: [
        { name: 'One', program: 1 },
        { name: 'Two', program: 2 },
      ],
    },
    settings: {
      startNote: 48,
      endNote: 60,
      step: 12,
      velocity: 100,
      channel: 1,
      holdSeconds: 1,
      tailSeconds: 0,
      settleSeconds: 0,
      readinessTimeoutSeconds: 2,
    },
    audioDeviceId: 'input',
    outputId: 'output',
    midi: {
      isConnected: () => true,
      onDisconnect: () => () => undefined,
      send: ([status, value]) => {
        if (status === 0x90) note = value;
      },
    },
    createCapture: (callbacks) => ({
      enableInput: async (_device, admit) => admit?.(44_100) !== false,
      start: () => callbacks.onStatus({ state: 'recording', elapsedFrames: 1 }),
      stop: async () => {
        const audioBuffer = new AudioBuffer({
          numberOfChannels: 1,
          length: 64,
          sampleRate: 44_100,
        });
        audioBuffer.getChannelData(0).fill(note / 100);
        callbacks.onTake({
          id: crypto.randomUUID(),
          audioBuffer,
          frames: 64,
          sampleRate: 44_100,
          channels: 1,
          actualPreRollFrames: 0,
          completionReason: 'manual',
        });
      },
      dispose: async () => undefined,
    }),
    midiNoteMapping: 'C4',
    sleep: async () => undefined,
    compare: async (_audio, heardNote) => ({ kind: 'same', heardNote, cents: 0 }),
    routes: new RouteLeaseRegistry(),
    recordings: new RecordingLeaseRegistry(),
    onProgress: ({ sound, step }) => {
      if (sound !== 1 || step !== 'saving') return;
      if (ending === 'completed') return;
      const add = IDBObjectStore.prototype.add;
      vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementation(function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore['add']>
      ) {
        if (ending === 'failed') throw new DOMException('Full', 'QuotaExceededError');
        const request = add.apply(this, args);
        // Both rows are written by then, and are taken back.
        if (this.name === STORES.PRESET_SUMMARIES)
          request.addEventListener('success', () => void run.stop());
        return request;
      });
    },
  });
  return run.done;
}

describe('Undo and Redo of the open project', () => {
  beforeAll(async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await database.init();
  });
  beforeEach(async () => {
    vi.restoreAllMocks();
    await database.clearAll();
  });
  afterAll(() => vi.unstubAllGlobals());

  it.each<Ending>(['completed', 'stopped', 'failed'])(
    'are what they would be without a run of several sounds that has %s',
    async (ending) => {
      const open = openProject(),
        untouched = openProject(),
        { state } = open.result.current,
        before = open.project(),
        renders = open.renders();
      expect(before).toMatchObject({
        importedMultisamplePreset: { name: 'Imported', unknown: { fx: 3 } },
        multisampleSettings: { presetName: 'My project', gain: 4 },
        multisampleFiles: [{ rootNote: 72 }],
      });
      const outcome = await act(() => record(ending));
      expect(outcome.status).toBe(ending);
      expect((await database.getAllPresets()).map(({ name }) => name).sort()).toEqual(
        ending === 'completed' ? ['One', 'Two'] : ['One'],
      );
      // Nothing was dispatched, and nothing changed behind the back of the provider.
      expect(open.result.current.state).toBe(state);
      expect(open.renders()).toBe(renders);
      expect(open.project()).toEqual(before);
      expect(audio.getChannelData(0).every((value) => value === Math.fround(0.9))).toBe(true);
      expect(open.result.current).toMatchObject({ canUndo: true, canRedo: true });
      const steps = open.walk();
      expect(steps).toHaveLength(9);
      expect(steps).toEqual(untouched.walk());
      expect(steps.at(-1)!.multisampleSettings.gain).toBe(7);
    },
  );
});
