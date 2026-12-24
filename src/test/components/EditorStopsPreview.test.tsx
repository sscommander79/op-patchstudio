import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DrumFocusWorkspace } from '../../components/drum/DrumFocusWorkspace';
import { DrumSampleTable } from '../../components/drum/DrumSampleTable';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { MultisampleSampleTable } from '../../components/multisample/MultisampleSampleTable';
import { AppContextProvider, useAppContext } from '../../context/AppContext';

vi.mock('../../components/common/SmallWaveform', () => ({
  SmallWaveform: ({ onZoomEdit }: { onZoomEdit?: () => void }) => (
    <button type="button" onClick={onZoomEdit}>
      waveform
    </button>
  ),
}));
vi.mock('../../components/common/WaveformZoomModal', () => ({
  WaveformZoomModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <p>editor is open</p> : null),
}));

/** The sounds that were started and neither stopped nor disconnected. */
let sounding: Set<object>, started: number;
/** Holds back the audio device, as when it has to wake up first. */
let waking: Promise<void> | undefined;
vi.mock('../../utils/audioContext', () => {
  const param = () => ({ value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setValueCurveAtTime: vi.fn(), cancelScheduledValues: vi.fn() }); // prettier-ignore
  const node = () => ({
    context,
    gain: param(),
    pan: param(),
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const context: object = {
    state: 'running',
    currentTime: 0,
    destination: {},
    createGain: node,
    createStereoPanner: node,
    createBuffer: (channels: number, length: number, rate: number) =>
      new AudioContext().createBuffer(channels, length, rate),
    createBufferSource: () => {
      const source = {
        playbackRate: param(),
        connect: vi.fn(),
        start: () => {
          started += 1;
          sounding.add(source);
        },
        stop: () => sounding.delete(source),
        disconnect: () => sounding.delete(source),
      };
      return source;
    },
  };
  return {
    audioContextManager: {
      getAudioContext: async () => {
        await waking;
        return context;
      },
    },
  };
});

/** One sound on the first pad and one zone, both with a loop that goes on after the release. */
function Loaded({ children }: { children: ReactNode }) {
  const { state, dispatch } = useAppContext();
  if (!state.drumSamples[0].isLoaded) {
    const audioBuffer = new AudioContext().createBuffer(1, 800, 8_000),
      file = new File(['a'], 'sound.wav'),
      metadata = { format: 'wav' as const, sampleRate: 8_000, bitDepth: 16, channels: 1, duration: 0.1, audioBuffer, fileSize: 1, midiNote: 60, loopStart: 0, loopEnd: 0, hasLoopData: false }; // prettier-ignore
    return (
      <button
        type="button"
        onClick={() => {
          dispatch({
            type: 'LOAD_DRUM_SAMPLE',
            payload: { index: 0, file, audioBuffer, metadata },
          });
          dispatch({
            type: 'LOAD_MULTISAMPLE_FILE',
            payload: { file, audioBuffer, metadata, rootNoteOverride: 60 },
          });
          dispatch({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true });
          dispatch({ type: 'SET_MULTISAMPLE_LOOP_ON_RELEASE', payload: true });
        }}
      >
        load
      </button>
    );
  }
  return children;
}
const nothing = () => {};
const views = {
  'drum table': <DrumSampleTable onFileUpload={nothing} onClearSample={nothing} />,
  'drum Focus view': (
    <DrumFocusWorkspace
      selectedIndex={0}
      onSelect={nothing}
      onFileUpload={nothing}
      onClear={nothing}
      onRecord={nothing}
      onSlice={nothing}
    />
  ),
  'compact drum Focus view': (
    <DrumFocusWorkspace
      compact
      selectedIndex={0}
      onSelect={nothing}
      onFileUpload={nothing}
      onClear={nothing}
      onRecord={nothing}
      onSlice={nothing}
    />
  ),
  'multisample table': (
    <MultisampleSampleTable
      onFileUpload={nothing}
      onClearSample={nothing}
      onRecordSample={nothing}
      onFilesSelected={nothing}
    />
  ),
};
function show(view: keyof typeof views) {
  render(
    <AppContextProvider>
      <MultisampleRootChoiceProvider>
        <Loaded>{views[view]}</Loaded>
      </MultisampleRootChoiceProvider>
    </AppContextProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'load' }));
}
/** The zones play as long as the button is held, and their loop goes on while they are released. */
const listen = () => {
    const button =
      screen.queryAllByTitle('play')[0] ??
      screen.getAllByRole('button', { name: /^(Listen|Play)/ })[0];
    fireEvent.mouseDown(button);
    fireEvent.click(button);
  },
  settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 767px)' && window.innerWidth < 768,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  sounding = new Set();
  started = 0;
  waking = undefined;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.innerWidth = 1280;
});

const cases = [
  ['drum table', 1280, 'waveform'],
  ['drum table', 390, 'waveform'],
  ['drum Focus view', 1280, 'waveform'],
  ['compact drum Focus view', 1280, 'waveform'],
  ['compact drum Focus view', 1280, 'Trim'],
  ['multisample table', 1280, 'waveform'],
  ['multisample table', 390, 'waveform'],
] as const;

it.each(cases)('the %s at %i px is silent under the editor that %s opens', async (...test) => {
  const [view, width, opener] = test;
  window.innerWidth = width;
  show(view);
  listen();
  await waitFor(() => expect(sounding.size).toBe(1));
  fireEvent.click(screen.getByRole('button', { name: opener }));
  expect(screen.getByText('editor is open')).toBeVisible();
  expect(sounding.size).toBe(0);
});

it.each(cases)('the %s at %i px starts nothing late under it (%s)', async (...test) => {
  const [view, width, opener] = test;
  window.innerWidth = width;
  let wake!: () => void;
  waking = new Promise((resolve) => (wake = resolve));
  show(view);
  listen();
  fireEvent.click(screen.getByRole('button', { name: opener }));
  wake();
  await settle();
  expect(started).toBe(0);
});
