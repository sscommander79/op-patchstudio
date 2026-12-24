import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioImportProvider } from '../../components/common/AudioImportProvider';
import { DrumFocusWorkspace } from '../../components/drum/DrumFocusWorkspace';
import { DrumSampleTable } from '../../components/drum/DrumSampleTable';
import { DrumTool } from '../../components/drum/DrumTool';
import { MultisampleRootChoiceProvider } from '../../components/multisample/MultisampleRootChoiceProvider';
import { MultisampleSampleTable } from '../../components/multisample/MultisampleSampleTable';
import { AppContextProvider, useAppContext } from '../../context/AppContext';
import { useAudioPlayer } from '../../hooks/useAudioPlayer';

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

/** One sound on the first pad and two zones with a loop that goes on after the release. */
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
          for (const rootNoteOverride of [60, 62])
            dispatch({
              type: 'LOAD_MULTISAMPLE_FILE',
              payload: { file, audioBuffer, metadata, rootNoteOverride },
            });
          dispatch({ type: 'SET_MULTISAMPLE_LOOP_ENABLED', payload: true });
          dispatch({ type: 'SET_MULTISAMPLE_LOOP_ON_RELEASE', payload: true });
          dispatch({
            type: 'SET_MULTISAMPLE_AMP_ENVELOPE',
            payload: { attack: 0, decay: 0, sustain: 32767, release: 0 },
          });
        }}
      >
        load
      </button>
    );
  }
  return children;
}
const nothing = () => {},
  onPlayed = vi.fn();
const views = {
  'drum table': <DrumSampleTable onFileUpload={nothing} onClearSample={nothing} />,
  'drum Focus view': (
    <DrumFocusWorkspace
      selectedIndex={0}
      onPlayed={onPlayed}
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
      onPlayed={onPlayed}
      onSelect={nothing}
      onFileUpload={nothing}
      onClear={nothing}
      onRecord={nothing}
      onSlice={nothing}
    />
  ),
  'drum page': (
    <AudioImportProvider>
      <DrumTool />
    </AudioImportProvider>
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
function show(view: keyof typeof views, beside?: ReactNode) {
  render(
    <AppContextProvider>
      <MultisampleRootChoiceProvider>
        {beside}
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
  settle = () => new Promise((resolve) => setTimeout(resolve, 20)),
  open = (opener: string) => fireEvent.click(screen.getAllByRole('button', { name: opener })[0]);
/** Puts the audio device to sleep, and gives what wakes it. */
function asleep() {
  let wake!: () => void;
  waking = new Promise((resolve) => (wake = resolve));
  return async () => {
    wake();
    await act(settle);
  };
}

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(max-width: 767px)' && window.innerWidth < 768,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  sounding = new Set();
  started = 0;
  onPlayed.mockClear();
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
  open(opener);
  expect(screen.getByText('editor is open')).toBeVisible();
  expect(sounding.size).toBe(0);
});

it.each(cases)('the %s at %i px starts nothing late under it (%s)', async (...test) => {
  const [view, width, opener] = test;
  window.innerWidth = width;
  const wake = asleep();
  show(view);
  listen();
  open(opener);
  await wake();
  expect(started).toBe(0);
});

/** Another part of the app with a player of its own, for example the keyboard above the view. */
function Neighbour() {
  const { play, playWithADSR } = useAudioPlayer();
  useEffect(() => {
    const audio = new AudioContext().createBuffer(1, 800, 8_000);
    void play(audio);
    void playWithADSR(audio, 'multisample-60-neighbour', { loopEnabled: true });
  }, [play, playWithADSR]);
  return null;
}

it.each(cases)('the %s at %i px leaves the sounds of others alone (%s)', async (...test) => {
  const [view, width, opener] = test;
  window.innerWidth = width;
  show(view, <Neighbour />);
  await waitFor(() => expect(sounding.size).toBe(2));
  const others = [...sounding];
  listen();
  await waitFor(() => expect(sounding.size).toBe(3));
  open(opener);
  expect([...sounding]).toEqual(others);
});

it.each(cases)('the %s at %i px lets those of others start late (%s)', async (...test) => {
  const [view, width, opener] = test;
  window.innerWidth = width;
  const wake = asleep();
  show(view, <Neighbour />);
  listen();
  open(opener);
  await wake();
  expect(started).toBe(2);
  expect(sounding.size).toBe(2);
});

const held = {
  'two rows': () => {
    for (const button of screen.getAllByTitle('play').slice(0, 2)) fireEvent.mouseDown(button);
  },
  'Space and then Enter': () => {
    const [button] = screen.getAllByTitle('play');
    for (const key of [' ', 'Enter']) fireEvent.keyDown(button, { key });
  },
};
const ends = {
  'letting go': () => {
    for (const button of screen.getAllByTitle('play')) fireEvent.keyUp(button, { key: ' ' });
  },
  'opening the editor': () => open('waveform'),
  'leaving the view': cleanup,
};
const pairs = ([1280, 390] as const).flatMap((width) =>
  (Object.keys(held) as (keyof typeof held)[]).flatMap((how) =>
    (Object.keys(ends) as (keyof typeof ends)[]).map((end) => [width, how, end] as const),
  ),
);

it.each(pairs)('the zones at %i px with %s start nothing after %s', async (width, how, end) => {
  window.innerWidth = width;
  const wake = asleep();
  show('multisample table');
  held[how]();
  ends[end]();
  await wake();
  expect(started).toBe(0);
  if (end !== 'letting go') return;
  // The next one is not ended with those before it.
  listen();
  await waitFor(() => expect(sounding.size).toBe(1));
});

it.each(pairs)('the zones at %i px with %s are silent after %s', async (width, how, end) => {
  window.innerWidth = width;
  show('multisample table');
  held[how]();
  await waitFor(() => expect(sounding.size).toBe(2));
  ends[end]();
  // The envelope has no release, so a loop that goes on into it ends as well.
  await waitFor(() => expect(sounding.size).toBe(0));
});

it.each(['drum Focus view', 'compact drum Focus view'] as const)(
  'the %s says that a sound plays only once it does',
  async (view) => {
    let wake = asleep();
    show(view);
    listen();
    open('waveform');
    await wake();
    expect(screen.queryByText(/^Playing/)).toBeNull();
    expect(onPlayed).not.toHaveBeenCalled();

    wake = asleep();
    listen();
    await act(settle);
    expect(screen.queryByText(/^Playing/)).toBeNull();
    await wake();
    expect(onPlayed).toHaveBeenCalledOnce();
    // Only the compact view has a line for it.
    if (view === 'compact drum Focus view')
      expect(screen.getByText('Playing sound.wav')).toBeVisible();

    open('waveform');
    expect(screen.queryByText(/^Playing/)).toBeNull();
  },
);

it('the compact drum Focus view says that a sound could not be played', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(nothing);
  waking = Promise.reject(new Error('no device'));
  waking.catch(nothing);
  show('compact drum Focus view');
  listen();
  expect(await screen.findByText('Could not play this sound. Try Listen again.')).toBeVisible();
  expect(onPlayed).not.toHaveBeenCalled();
  error.mockRestore();
});

describe('the drum page', () => {
  beforeEach(() => window.addEventListener('opstudio-sample-played', onPlayed));
  afterEach(() => window.removeEventListener('opstudio-sample-played', onPlayed));
  const play = () => fireEvent.click(screen.getByRole('button', { name: /^Play the selected/ }));

  it('says that the selected sound plays, and moves the guide on, only once it does', async () => {
    show('drum page');
    fireEvent.click(screen.getByRole('button', { name: /Try the kit$/ }));
    const wake = asleep();
    play();
    play();
    await act(settle);
    expect(screen.queryByText(/^Playing/)).toBeNull();
    expect(onPlayed).not.toHaveBeenCalled();
    await wake();
    expect(started).toBe(1);
    expect(screen.getByText('Playing sound.wav')).toBeVisible();
    expect(onPlayed).toHaveBeenCalledOnce();
  });

  it('moves the guide on for a pad only once it sounds', async () => {
    show('drum page');
    const wake = asleep(),
      pad = screen.getByRole('button', { name: /^(KD1 drum key|Pad 1, KD1)/ });
    fireEvent.click(pad);
    fireEvent.click(pad);
    await act(settle);
    expect(onPlayed).not.toHaveBeenCalled();
    await wake();
    expect(started).toBe(1);
    expect(onPlayed).toHaveBeenCalledOnce();
  });

  const go = (phase: RegExp) => fireEvent.click(screen.getByRole('button', { name: phase }));
  const previews = [
    [
      'a pad',
      /Prepare$/,
      () => fireEvent.click(screen.getByRole('button', { name: /^(KD1 drum key|Pad 1, KD1)/ })),
    ],
    ['the Focus view', /Prepare$/, listen],
    ['the table', /Prepare$/, listen],
    ['the selected sound', /Try the kit$/, play],
    ['a key', /Try the kit$/, () => fireEvent.keyDown(document, { key: 'a' })],
  ] as const;
  describe.each(previews)('leaving the phase of %s', (from, phase, start) => {
    beforeEach(() => {
      show('drum page');
      if (from === 'the table')
        fireEvent.click(screen.getByRole('button', { name: 'Table', hidden: true }));
      go(phase);
    });

    it('starts nothing late', async () => {
      const wake = asleep();
      start();
      go(/Export$/);
      await wake();
      expect(started).toBe(0);
    });

    it('ends what plays, and what is said about it', async () => {
      start();
      await waitFor(() => expect(sounding.size).toBe(1));
      go(/Export$/);
      expect(sounding.size).toBe(0);
      go(phase);
      expect(screen.queryByText(/^Playing/)).toBeNull();
    });
  });

  it('says that the selected sound could not be played', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(nothing);
    show('drum page');
    fireEvent.click(screen.getByRole('button', { name: /Try the kit$/ }));
    waking = Promise.reject(new Error('no device'));
    waking.catch(nothing);
    play();
    expect(await screen.findByText('Could not play this sound. Try Listen again.')).toBeVisible();
    expect(onPlayed).not.toHaveBeenCalled();
    error.mockRestore();
  });
});
