import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrumTool } from '../../components/drum/DrumTool';
import {
  AppContextProvider,
  useAppContext,
  useProjectHistory,
  type AppAction,
  type AppState,
} from '../../context/AppContext';
import { drumPadClashes } from '../../utils/drumPlaces';
import type { OP1DrumPreset } from '../../utils/op1DrumPresetParser';

const parser = vi.hoisted(() => ({ parse: vi.fn() }));
const wav = vi.hoisted(() => ({ encode: vi.fn() }));
vi.mock('../../utils/wavExport', () => ({ audioBufferToWav: wav.encode }));
vi.mock('../../utils/op1DrumPresetParser', () => ({
  isOP1DrumPreset: () => true,
  parseOP1DrumPreset: parser.parse,
}));
vi.mock('../../components/drum/DrumFocusWorkspace', () => ({ DrumFocusWorkspace: () => null }));
vi.mock('../../components/drum/DrumKeyboardContainer', () => ({
  DrumKeyboardContainer: () => null,
}));
vi.mock('../../components/common/RecordingModal', () => ({ RecordingModal: () => null }));

let state: AppState;
let dispatch: (action: AppAction) => void;
let undo: () => void;
let canUndo: boolean;

function Studio() {
  const app = useAppContext();
  const history = useProjectHistory();
  state = app.state;
  dispatch = app.dispatch;
  undo = () => app.dispatch({ type: 'UNDO' });
  canUndo = history.canUndo;
  return app.state.currentTab === 'drum' ? <DrumTool /> : <p>another tool</p>;
}

const buffer = (length = 8) => new AudioContext().createBuffer(1, length, 44100);
const preset = (name: string, sounds = 2): OP1DrumPreset => ({
  name,
  totalDuration: 1,
  sampleRate: 44100,
  channels: 1,
  bitDepth: 16,
  samples: Array.from({ length: sounds }, (_, keyIndex) => {
    const audioBuffer = buffer();
    return {
      keyIndex,
      startSample: 0,
      endSample: 8,
      duration: audioBuffer.duration,
      name: `${name} sample ${keyIndex + 1}`,
      audioBuffer,
      metadata: {
        format: 'aiff',
        sampleRate: 44100,
        bitDepth: 16,
        channels: 1,
        duration: audioBuffer.duration,
        audioBuffer,
        fileSize: 16,
        midiNote: 60,
        loopStart: 0,
        loopEnd: 0,
        hasLoopData: false,
      },
    };
  }),
});

const pads = () => state.drumSamples.filter((sample) => sample?.isLoaded).map(({ name }) => name);
const told = () =>
  state.notifications.map(({ type, title, message }) => `${type}: ${title} – ${message}`);
const imported = () => state.notifications.filter(({ type }) => type === 'success');

/** Chooses a file and returns the way to let its reading end. */
async function choose(name: string) {
  let finish!: (value: OP1DrumPreset) => void;
  let fail!: (reason: Error) => void;
  const calls = parser.parse.mock.calls.length;
  parser.parse.mockImplementationOnce(
    () =>
      new Promise<OP1DrumPreset>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );
  fireEvent.change(screen.getByLabelText('choose OP-1 preset'), {
    target: { files: [new File(['op-1'], `${name}.aif`)] },
  });
  await waitFor(() => expect(parser.parse).toHaveBeenCalledTimes(calls + 1));
  const settle = (end: () => void) =>
    act(async () => {
      end();
      // The sounds are encoded after the reading, over a few more turns.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  return {
    finish: (value = preset(name)) => settle(() => finish(value)),
    fail: (message: string) => settle(() => fail(new Error(message))),
  };
}

const load = (index: number, name: string): AppAction => {
  const audioBuffer = buffer();
  return {
    type: 'LOAD_DRUM_SAMPLE',
    payload: {
      index,
      file: new File(['pad'], `${name}.wav`),
      audioBuffer,
      metadata: { ...preset(name, 1).samples[0].metadata, audioBuffer },
    },
  };
};

describe('an OP-1 import belongs to the drum project that it was started for', () => {
  beforeEach(() => {
    parser.parse.mockReset();
    wav.encode.mockReset().mockImplementation(async () => new Blob(['wav']));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <StrictMode>
        <AppContextProvider>
          <Studio />
        </AppContextProvider>
      </StrictMode>,
    );
    act(() => dispatch({ type: 'SET_TAB', payload: 'drum' }));
  });
  afterEach(() => vi.restoreAllMocks());

  it('applies to the project it was started for, as one Undo step, and says so', async () => {
    const job = await choose('kit');
    expect(state.isLoading).toBe(true);
    await job.finish();
    expect(pads()).toEqual(['kit sample 1', 'kit sample 2']);
    expect(state.drumSettings.presetName).toBe('kit');
    expect(told()).toEqual(['success: OP-1 preset imported – "kit" loaded with 2 samples']);
    expect(state.isLoading).toBe(false);
    act(() => undo());
    expect(pads()).toEqual([]);
    expect(canUndo).toBe(false);
  });

  it('leaves a pad to the sound that is exported to it, and tells what found none', async () => {
    for (let index = 0; index < 24; index++)
      if (index !== 1 && index !== 2) act(() => dispatch(load(index, `pad ${index + 1}`)));
    // Shown on pad 6 and exported to pad 3, as in projects of an earlier version.
    act(() =>
      dispatch({ type: 'UPDATE_DRUM_SAMPLE', payload: { index: 5, updates: { assignedKey: 2 } } }),
    );
    const job = await choose('kit');
    await job.finish();
    expect(state.drumSamples[1].name).toBe('kit sample 1');
    expect(state.drumSamples[2].isLoaded).toBe(false);
    expect(state.drumSamples[24].name).toBe('kit sample 2');
    expect(drumPadClashes(state.drumSamples)).toEqual([]);
    expect(told().at(-1)).toBe(
      'success: OP-1 preset imported – "kit" loaded with 2 samples; 1 kept without a pad',
    );
  });

  it.each<[string, () => void]>([
    ['a sound was put on a pad', () => dispatch(load(3, 'snare'))],
    ['the kit was renamed', () => dispatch({ type: 'SET_DRUM_PRESET_NAME', payload: 'mine' })],
    [
      'another kit was loaded',
      () =>
        dispatch({
          type: 'RESTORE_LIBRARY',
          payload: {
            mode: 'drum',
            project: {
              ...state,
              drumSamples: state.drumSamples.map((sample, originalIndex) => ({
                ...sample,
                originalIndex,
              })),
            },
          },
        }),
    ],
  ])('applies nothing when %s', async (_name, change) => {
    const job = await choose('kit');
    act(change);
    const samples = state.drumSamples;
    const settings = state.drumSettings;
    await job.finish();
    expect(state.drumSamples).toBe(samples);
    expect(state.drumSettings).toBe(settings);
    expect(imported()).toEqual([]);
    expect(told()).toEqual([
      'error: OP-1 preset not imported – The drum kit changed while “kit.aif” was being read. Nothing was added. Import the file again to add it to this kit.',
    ]);
    expect(state.isLoading).toBe(false);
  });

  it('applies nothing after Undo, also when Undo leads back to the same kit', async () => {
    act(() => dispatch(load(3, 'snare')));
    const first = await choose('kit');
    act(() => undo());
    await first.finish();
    expect(pads()).toEqual([]);

    const second = await choose('kit');
    act(() => dispatch(load(3, 'snare')));
    act(() => undo());
    await second.finish();
    expect(pads()).toEqual([]);
    expect(imported()).toEqual([]);
    expect(state.notifications).toHaveLength(2);
  });

  it('is not disturbed by a change of the multisample project', async () => {
    const job = await choose('kit');
    act(() => dispatch({ type: 'SET_MULTISAMPLE_PRESET_NAME', payload: 'other' }));
    await job.finish();
    expect(pads()).toHaveLength(2);
    expect(imported()).toHaveLength(1);
  });

  it('stops when the tool is left, and says so once, at once', async () => {
    const job = await choose('kit');
    const samples = state.drumSamples;
    act(() => dispatch({ type: 'SET_TAB', payload: 'multisample' }));
    const stopped = [
      'info: OP-1 import stopped – You left the drum tool while “kit.aif” was being read. Nothing was added.',
    ];
    expect(told()).toEqual(stopped);
    expect(state.isLoading).toBe(false);
    act(() => dispatch({ type: 'SET_TAB', payload: 'drum' }));
    await job.finish();
    expect(state.drumSamples).toBe(samples);
    expect(told()).toEqual(stopped);
  });

  it('does no more work after the tool was left while the file was opened', async () => {
    let open!: (bytes: ArrayBuffer) => void;
    const file = new File(['op-1'], 'kit.aif');
    file.arrayBuffer = () => new Promise((resolve) => (open = resolve));
    fireEvent.change(screen.getByLabelText('choose OP-1 preset'), { target: { files: [file] } });
    act(() => dispatch({ type: 'SET_TAB', payload: 'multisample' }));
    await act(async () => open(new ArrayBuffer(4)));
    expect(parser.parse).not.toHaveBeenCalled();
  });

  it('encodes nothing after the tool was left while the file was read', async () => {
    const job = await choose('kit');
    act(() => dispatch({ type: 'SET_TAB', payload: 'multisample' }));
    await job.finish();
    expect(wav.encode).not.toHaveBeenCalled();
  });

  it('stops the encoding when the tool is left', async () => {
    const job = await choose('kit');
    wav.encode.mockImplementation(
      (_audio: AudioBuffer, _bits: number, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason)),
        ),
    );
    await job.finish();
    const signals = wav.encode.mock.calls.map(([, , options]) => options.signal as AbortSignal);
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    act(() => dispatch({ type: 'SET_TAB', payload: 'multisample' }));
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
    await act(async () => {});
    expect(told()).toHaveLength(1);
  });

  it('applies nothing when the tool is left and the import ends in one go', () => {
    const { drumSamples, drumSettings, importedDrumPreset } = state;
    act(() => {
      dispatch({ type: 'SET_TAB', payload: 'multisample' });
      dispatch({
        type: 'IMPORT_OP1_DRUM_PRESET',
        payload: {
          operationId: 'one',
          filename: 'kit.aif',
          expected: { drumSamples, drumSettings, importedDrumPreset },
          samples: preset('kit').samples.map((sample) => ({
            ...sample,
            file: new File(['wav'], `${sample.name}.wav`),
          })),
          presetName: 'kit',
        },
      });
    });
    expect(state.drumSamples).toBe(drumSamples);
    expect(told()).toEqual([
      'info: OP-1 import stopped – You left the drum tool while “kit.aif” was being read. Nothing was added.',
    ]);
  });

  it('says nothing about leaving when no import is running', async () => {
    const job = await choose('kit');
    await job.finish();
    act(() => dispatch({ type: 'SET_TAB', payload: 'multisample' }));
    expect(state.notifications).toHaveLength(1);
  });

  it('keeps only the last import when a second one is started', async () => {
    const first = await choose('first');
    const second = await choose('second');
    await first.finish();
    expect(state.isLoading).toBe(true);
    await second.finish();
    expect(pads()).toEqual(['second sample 1', 'second sample 2']);
    expect(told()).toEqual([
      'info: OP-1 import stopped – Another OP-1 import was started while “first.aif” was being read. Nothing was added from “first.aif”.',
      'success: OP-1 preset imported – "second" loaded with 2 samples',
    ]);
    expect(state.isLoading).toBe(false);
  });

  it('does not say imported for a file without a sound that can be read', async () => {
    const samples = state.drumSamples;
    const job = await choose('kit');
    await job.finish(preset('kit', 0));
    expect(state.drumSamples).toBe(samples);
    expect(told()).toEqual([
      'error: import failed – No sound could be read from “kit.aif”. Nothing was changed.',
    ]);
  });

  it('still tells why a file could not be read', async () => {
    const job = await choose('kit');
    await job.fail('the reason');
    expect(told()).toEqual(['error: import failed – the reason']);
    expect(state.isLoading).toBe(false);
  });
});
