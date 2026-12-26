import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useRef, useState, type ComponentProps } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SliceAudioModal } from '../../components/drum/SliceAudioModal';
import { SLICE_DRAG_TYPE } from '../../components/drum/SliceKeyboardMapping';
import { AppContextProvider, useAppContext, type DrumSample } from '../../context/AppContext';
import { analyzeSlices, prepareSliceApplication } from '../../utils/audioSlicing';

const audioFormatMocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock('../../utils/audioFormats', () => ({
  readAudioMetadataFromArrayBuffer: audioFormatMocks.read,
}));
const playWithADSR = vi.fn(
    async (
      _audio: AudioBuffer,
      id: string,
      options?: { onEnded?: () => void },
    ): Promise<string | null> => {
      void options;
      return id;
    },
  ),
  releaseNote = vi.fn();
vi.mock('../../hooks/useAudioPlayer', () => ({
  useAudioPlayer: () => ({ playWithADSR, releaseNote }),
}));
let audioClock = 10;
vi.mock('../../utils/audioContext', () => ({
  audioContextManager: { getCurrentTime: () => audioClock, getSampleRate: () => 10_000 },
}));

const PositionalAudioBuffer = globalThis.AudioBuffer as unknown as new (
  numberOfChannels: number,
  length: number,
  sampleRate: number,
) => AudioBuffer;
beforeAll(() =>
  vi.stubGlobal(
    'AudioBuffer',
    class extends PositionalAudioBuffer {
      constructor(options: AudioBufferOptions) {
        super(options.numberOfChannels ?? 1, options.length ?? 1, options.sampleRate);
      }
    },
  ),
);
afterAll(() => vi.unstubAllGlobals());

function audio(frames = 1000, sampleRate = 10_000) {
  const value = new AudioContext().createBuffer(1, frames, sampleRate);
  value.getChannelData(0)[100] = 1;
  value.getChannelData(0)[500] = 0.8;
  return value;
}
function wavBytes(frames = 1000) {
  const bytes = new Uint8Array(44 + frames * 2),
    view = new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode('RIFF'), 0);
  view.setUint32(4, bytes.length - 8, true);
  bytes.set(new TextEncoder().encode('WAVEfmt '), 8);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 10_000, true);
  view.setUint32(28, 20_000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  bytes.set(new TextEncoder().encode('data'), 36);
  view.setUint32(40, frames * 2, true);
  return bytes.buffer;
}
function wavFile(name: string) {
  return new File([wavBytes()], name, { type: 'audio/wav' });
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function sample(audioBuffer: AudioBuffer): DrumSample {
  return {
    file: new File(['source'], 'break.wav', { type: 'audio/wav' }),
    audioBuffer,
    name: 'break.wav',
    isLoaded: true,
    inPoint: 0,
    outPoint: audioBuffer.duration,
    playmode: 'oneshot',
    reverse: false,
    transpose: 0,
    pan: 0,
    gain: 0,
    hasBeenEdited: false,
    isAssigned: true,
    assignedKey: 0,
    originalBitDepth: 16,
    originalSampleRate: 48_000,
    originalChannels: 1,
    fileSize: 6,
    duration: audioBuffer.duration,
    isFloat: false,
  };
}
function props(emptyPads = 23) {
  const sourceBuffer = audio(),
    sourceSample = sample(sourceBuffer);
  const existingSamples = Array.from({ length: 24 }, (_, index) =>
    index === 0 || index > emptyPads
      ? index
        ? { ...sourceSample, assignedKey: index }
        : sourceSample
      : {
          ...sample(sourceBuffer),
          file: null,
          audioBuffer: null,
          name: '',
          isLoaded: false,
          isAssigned: true,
          assignedKey: index,
        },
  );
  return {
    isOpen: true,
    onClose: vi.fn(),
    onApply: vi.fn(),
    existingSamples,
    projectAssets: existingSamples,
    commitResult: undefined,
    request: {
      kind: 'existing' as const,
      source: {
        audioBuffer: sourceBuffer,
        file: sourceSample.file!,
        metadata: {
          format: 'wav' as const,
          sampleRate: 48_000,
          bitDepth: 16,
          channels: 1,
          duration: sourceBuffer.duration,
          audioBuffer: sourceBuffer,
          fileSize: 6,
          midiNote: 60,
          loopStart: 0,
          loopEnd: sourceBuffer.duration,
          hasLoopData: false,
        },
        existingIndex: 0,
      },
    },
    midiNoteMapping: 'C3' as const,
  };
}
async function ready() {
  await screen.findByText('Sound 1 of 2');
}
async function advanced() {
  await userEvent.click(screen.getByText('Advanced', { exact: true }));
}

describe('SliceAudioModal beginner workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    playWithADSR.mockImplementation(async (_audio: AudioBuffer, id: string) => id);
    audioClock = 10;
  });

  it('adds a manually selected sound without committing and keeps the source intact', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    await advanced();
    const original = input.request.source.audioBuffer;
    const samples = Array.from(original.getChannelData(0));
    await userEvent.click(screen.getByRole('button', { name: 'Add sound' }));
    expect(screen.getByRole('button', { name: 'Select sound 3' })).toBeInTheDocument();
    expect(input.onApply).not.toHaveBeenCalled();
    expect(Array.from(original.getChannelData(0))).toEqual(samples);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Discard your slicing changes\?.*sound boundaries or the list of sounds/,
    );
    expect(input.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByText('Discard your slicing changes?')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select sound 3' })).toBeInTheDocument();
    expect(input.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes and close' }));
    expect(input.onClose).toHaveBeenCalledOnce();
    expect(input.onApply).not.toHaveBeenCalled();
    expect(Array.from(original.getChannelData(0))).toEqual(samples);
  });

  it('shows one selected sound, linked navigation, human units, and no autoplay', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    expect(
      screen.getByRole('heading', { name: 'Turn a loop into drum sounds' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Loop overview')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 1 waveform')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 1 Start')).toHaveValue(0.01);
    expect(screen.getByLabelText('Sound 1 End')).toHaveValue(0.05);
    expect(screen.getByRole('button', { name: 'Select sound 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(playWithADSR).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Next sound' }));
    expect(screen.getByText('Sound 2 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select sound 2' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByText(/overlapping or mixed instruments cannot be separated/i),
    ).toBeInTheDocument();
  });

  it('selects and auditions the exact clicked sound range', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Select sound 2' }));
    expect(screen.getByText('Sound 2 of 2')).toBeInTheDocument();
    expect(playWithADSR).toHaveBeenLastCalledWith(
      input.request.source.audioBuffer,
      expect.any(String),
      expect.objectContaining({ inFrame: 500, outFrame: 501 }),
    );
  });

  it('retriggers a numbered sound when its selected number is clicked again', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    const sound = screen.getByRole('button', { name: 'Select sound 1' });
    await userEvent.click(sound);
    await userEvent.click(sound);
    expect(playWithADSR).toHaveBeenCalledTimes(2);
    expect(releaseNote).toHaveBeenCalledTimes(1);
  });

  it('cancels a late numbered preview during rapid clicks', async () => {
    const first = deferred<string>();
    playWithADSR.mockImplementationOnce(() => first.promise);
    render(<SliceAudioModal {...props()} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Select sound 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select sound 2' }));
    first.resolve('late-first-note');
    await waitFor(() => expect(releaseNote).toHaveBeenCalledWith('late-first-note', true));
    expect(screen.getByText('Sound 2 of 2')).toBeInTheDocument();
  });

  it('edits one End independently and uses the same ranges for preview and Apply', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '0.040' } });
    fireEvent.blur(screen.getByLabelText('Sound 1 End'));
    await userEvent.click(screen.getByRole('button', { name: 'Next sound' }));
    expect(screen.getByLabelText('Sound 2 Start')).toHaveValue(0.05);
    await userEvent.click(screen.getByRole('button', { name: 'Previous sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(playWithADSR).toHaveBeenLastCalledWith(
      input.request.source.audioBuffer,
      expect.any(String),
      expect.objectContaining({ inFrame: 100, outFrame: 400 }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalledTimes(1));
    expect(input.onApply.mock.calls[0][1].ranges).toEqual([
      { start: 100, end: 400 },
      { start: 500, end: 501 },
    ]);
    expect(input.onApply.mock.calls[0][1].mapping).toEqual([1, 2]);
  });

  it('does not round an untouched non-millisecond boundary when seconds receives focus', async () => {
    const input = props(),
      prepareApplication = vi.fn(
        async (options: { ranges: readonly { start: number; end: number }[] }) => ({
          actions: [],
          source: input.request.source,
          ranges: options.ranges,
          sourceIdentity: 'source',
          targetKeys: [],
          assignedCount: 0,
          overflowCount: 0,
        }),
      );
    const analyzeAudio = vi.fn(async () => ({
      onsets: [4805],
      ranges: [{ start: 4805, end: 9000 }],
    }));
    const sourceBuffer = audio(10_000, 48_000);
    input.request.source.audioBuffer = sourceBuffer;
    input.request.source.metadata.audioBuffer = sourceBuffer;
    render(
      <SliceAudioModal
        {...input}
        analyzeAudio={analyzeAudio}
        prepareApplication={prepareApplication as never}
      />,
    );
    await screen.findByText('Sound 1 of 1');
    const start = screen.getByLabelText('Sound 1 Start');
    await userEvent.click(start);
    await userEvent.tab();
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(prepareApplication).toHaveBeenCalled());
    expect(prepareApplication.mock.calls[0][0].ranges).toEqual([{ start: 4805, end: 9000 }]);
  });

  it('keeps exact frame edits focused and clamps every sound to a nonempty source range', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await advanced();
    const end = screen.getByLabelText('Sound 1 End frame');
    await userEvent.click(end);
    await userEvent.clear(end);
    await userEvent.type(end, '50{Enter}');
    expect(end).toHaveFocus();
    expect(end).toHaveValue(101);
    const start = screen.getByLabelText('Sound 1 Start frame');
    await userEvent.clear(start);
    await userEvent.type(start, '9999{Enter}');
    expect(start).toHaveValue(100);
  });

  it('does not destroy edits without an inline confirmation on reanalysis or reset', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '.04' } });
    fireEvent.blur(screen.getByLabelText('Sound 1 End'));
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Detect sounds again' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/replace your boundary edits/i);
    await userEvent.click(screen.getByRole('button', { name: 'Keep edits' }));
    expect(screen.getByLabelText('Sound 1 End frame')).toHaveValue(400);
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace edits' }));
    expect(screen.getByText('Sound 1 of 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 1 End frame')).toHaveValue(1000);
  });

  it('splits and deletes deterministically while preserving neighboring independent ranges', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Split sound' }));
    expect(screen.getByText('Sound 2 of 3')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 2 Start frame')).toHaveValue(300);
    expect(screen.getByLabelText('Sound 2 End frame')).toHaveValue(500);
    await userEvent.click(screen.getByRole('button', { name: 'Delete sound' }));
    expect(screen.getByText('Sound 2 of 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 2 Start frame')).toHaveValue(500);
  });

  it('keeps advanced detection settings separate and accepts automatic ranges directly', async () => {
    const input = props();
    const analyzeAudio = vi.fn(async () => ({
      onsets: [10, 700],
      ranges: [
        { start: 10, end: 600 },
        { start: 700, end: 900 },
      ],
    }));
    render(<SliceAudioModal {...input} analyzeAudio={analyzeAudio} />);
    await ready();
    await advanced();
    fireEvent.change(screen.getByLabelText('Detection sensitivity'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Minimum spacing milliseconds'), {
      target: { value: '2' },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Detect sounds again' }));
    await waitFor(() => expect(screen.getByLabelText('Sound 1 End frame')).toHaveValue(600));
    await userEvent.click(screen.getByRole('button', { name: 'Next sound' }));
    expect(screen.getByLabelText('Sound 2 Start frame')).toHaveValue(700);
  });

  it('takes the minimum spacing once it is typed, not its first digits', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await advanced();
    const spacing = screen.getByLabelText('Minimum spacing milliseconds');
    await userEvent.clear(spacing);
    await userEvent.type(spacing, '50');
    expect(spacing).toHaveValue(50);
    expect(screen.getByText('standard settings')).toBeVisible();
    await userEvent.tab();
    expect(spacing).toHaveValue(50);
    expect(screen.getByText('1 changed')).toBeVisible();
  });

  it('stands on free pads at the start, so Add is ready and closing asks nothing', async () => {
    const input = props(),
      analyzeAudio = vi.fn(analyzeSlices);
    render(<SliceAudioModal {...input} analyzeAudio={analyzeAudio} />);
    await ready();
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 1/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pad 3, SD1, Sound 2/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add sounds to kit' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Fill free pads' })).toBeNull();
    expect(screen.queryByText(/remains? without a pad/)).toBeNull();
    // The other check that counts changes starts there too: detecting again asks nothing.
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Detect sounds again' }));
    await waitFor(() => expect(analyzeAudio).toHaveBeenCalledTimes(2));
    await ready();
    expect(screen.queryByRole('button', { name: 'Replace edits' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(input.onClose).toHaveBeenCalledOnce();
  });

  it('asks before it closes or detects again when one slice was moved', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '8');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Detect sounds again' }));
    await userEvent.click(screen.getByRole('button', { name: 'Keep edits' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/You changed 1 pad assignment\./);
    expect(input.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    // Back where it was, there is nothing to lose any more.
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(input.onClose).toHaveBeenCalledOnce();
  });

  it('gives no slice a pad that only an exported sound uses, and says why', async () => {
    const input = props();
    // Shown on pad 6, exported to pad 2.
    input.existingSamples[5] = { ...input.existingSamples[0], name: 'hidden.wav', assignedKey: 1 };
    render(<SliceAudioModal {...input} />);
    await ready();
    expect(screen.getByRole('button', { name: /Pad 3, SD1, Sound 1/i })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^Pad 2, kick alt, is used by “hidden.wav”, which is shown on pad 6, hand clap\./,
    );
    expect(screen.getByRole('button', { name: /Pad 3, SD1, Sound 1/i })).toBeInTheDocument();
  });

  it('gives slices only free pads, and the rest has to be confirmed', async () => {
    render(<SliceAudioModal {...props(1)} />);
    await ready();
    expect(screen.getByText(/1 sound is assigned\. 1 remains without a pad/i)).toBeInTheDocument();
    const apply = screen.getByRole('button', { name: 'Add sounds to kit' });
    expect(apply).toBeDisabled();
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 1/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fill free pads' })).toBeNull();
    await userEvent.click(screen.getByRole('checkbox'));
    expect(apply).toBeEnabled();
  });

  it('supports non-drag assignment, moving, replacement confirmation, preview, and unassign', async () => {
    const input = props(1);
    render(<SliceAudioModal {...input} />);
    await ready();
    const destination = screen.getByLabelText('Destination pad');
    await userEvent.selectOptions(destination, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/preserve the existing sound/i);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    await userEvent.selectOptions(destination, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 1/i })).toBeInTheDocument();
    await userEvent.selectOptions(destination, '2');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/preserve the existing sound/i);
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: /Pad 3, SD1, Sound 1/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Empty/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Pad 3, SD1, Sound 1/i }));
    expect(playWithADSR).toHaveBeenLastCalledWith(
      input.request.source.audioBuffer,
      expect.any(String),
      expect.objectContaining({ inFrame: 100, outFrame: 500 }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    expect(screen.getByText(/0 sounds are assigned/i)).toBeInTheDocument();
  });

  it('confirms before replacing another staged sound and Keep preserves it', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    const destination = screen.getByLabelText('Destination pad');
    await userEvent.selectOptions(destination, '1');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Select sound 2' }));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Sound 1.*without a pad/i);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 1/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 2/i })).toBeInTheDocument();
    expect(screen.getByText(/1 sound is assigned\. 1 remains without a pad/i)).toBeInTheDocument();
  });

  it('accepts only an internal current range id on drop and moves a staged sound', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    const sound = screen.getByRole('button', { name: 'Select sound 1' }),
      pad9 = screen.getByRole('button', { name: /Pad 9, CH, Empty/i });
    const values = new Map<string, string>(),
      dataTransfer = {
        types: [SLICE_DRAG_TYPE],
        effectAllowed: 'none',
        setData: (type: string, value: string) => values.set(type, value),
        getData: (type: string) => values.get(type) ?? '',
      };
    fireEvent.dragStart(sound, { dataTransfer });
    fireEvent.drop(pad9, { dataTransfer });
    expect(screen.getByRole('button', { name: /Pad 9, CH, Sound 1/i })).toBeInTheDocument();
    const invalid = { types: [SLICE_DRAG_TYPE], getData: () => 'stale-sound' };
    fireEvent.drop(screen.getByRole('button', { name: /Pad 10, CL, Empty/i }), {
      dataTransfer: invalid,
    });
    expect(screen.getByRole('button', { name: /Pad 10, CL, Empty/i })).toBeInTheDocument();
    const rangeId = values.get(SLICE_DRAG_TYPE)!,
      external = { types: ['text/plain'], getData: () => rangeId };
    fireEvent.drop(screen.getByRole('button', { name: /Pad 10, CL, Empty/i }), {
      dataTransfer: external,
    });
    expect(screen.getByRole('button', { name: /Pad 10, CL, Empty/i })).toBeInTheDocument();
  });

  it('keeps the original assignment through split and clears mapping on delete and confirmed reset', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '8');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Split sound' }));
    expect(screen.getByRole('button', { name: /Pad 9, CH, Sound 1/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete sound' }));
    expect(screen.getByRole('button', { name: /Pad 9, CH, Sound 1/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Select sound 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete sound' }));
    expect(screen.getByRole('button', { name: /Pad 9, CH, Empty/i })).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '9');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/boundary edits and assignments/i);
    await userEvent.click(screen.getByRole('button', { name: 'Replace edits' }));
    expect(screen.getByRole('button', { name: /Pad 10, CL, Empty/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Pad 2, KD2, Sound 1/i })).toBeInTheDocument();
    expect(screen.getByText(/1 sound is assigned/i)).toBeInTheDocument();
  });

  it('failed preview startup stays stopped, reports failure and permits retry', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    playWithADSR.mockResolvedValueOnce(null);
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeDisabled();
    expect(screen.getByLabelText('Sound 1 End')).toBeEnabled();
    expect(screen.getByRole('alert')).toHaveTextContent(/could not play/i);
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeEnabled();
    expect(screen.queryByText(/could not play/i)).not.toBeInTheDocument();
  });

  it('ignores a failed preview that settles after closing without releasing a phantom note', async () => {
    const input = props(),
      view = render(<SliceAudioModal {...input} />);
    await ready();
    const late = deferred<string | null>();
    playWithADSR.mockImplementationOnce(() => late.promise);
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    view.rerender(<SliceAudioModal {...input} isOpen={false} request={null} />);
    await act(async () => {
      late.resolve(null);
      await late.promise;
    });
    expect(screen.queryByText(/could not play/i)).not.toBeInTheDocument();
    expect(releaseNote).not.toHaveBeenCalled();
  });

  it('changing selected sound stops owned playback and editing is disabled while playing', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(screen.getByLabelText('Sound 1 End')).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Next sound' }));
    expect(releaseNote).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Sound 2 End')).toBeEnabled();
  });

  it('stops owned playback before an unedited reset replaces ranges', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    expect(releaseNote).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Sound 1 of 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play sound' })).toBeEnabled();
  });

  it('captures a clock split only while the dialog owns the M shortcut', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    await userEvent.click(screen.getByRole('button', { name: 'Play source' }));
    audioClock = 10.004;
    fireEvent.keyDown(document, { key: 'm' });
    expect(screen.getByText('Sound 2 of 2')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 2 Start frame')).toHaveValue(40);
    fireEvent.keyDown(screen.getByLabelText('Sound 2 Start frame'), { key: 'm' });
    expect(screen.getAllByRole('button', { name: /Select sound/ })).toHaveLength(2);
  });

  it('keeps an edited draft when stale analysis finishes', async () => {
    const held = deferred<{ onsets: number[]; ranges: Array<{ start: number; end: number }> }>();
    render(<SliceAudioModal {...props()} analyzeAudio={vi.fn(() => held.promise)} />);
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Start manual editing' }));
    expect(screen.getByText('Sound 1 of 1')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '.08' } });
    fireEvent.blur(screen.getByLabelText('Sound 1 End'));
    await act(async () =>
      held.resolve({
        onsets: [100, 500],
        ranges: [
          { start: 100, end: 500 },
          { start: 500, end: 501 },
        ],
      }),
    );
    expect(screen.getByText('Sound 1 of 1')).toBeInTheDocument();
    expect(screen.getByLabelText('Sound 1 End')).toHaveValue(0.08);
  });

  it('does not let a stale file read replace a newer source', async () => {
    const input = props(),
      oldRead = deferred<ArrayBuffer>(),
      newRead = deferred<ArrayBuffer>(),
      oldFile = wavFile('old.wav'),
      newFile = wavFile('new.wav');
    Object.defineProperty(oldFile, 'arrayBuffer', { value: vi.fn(() => oldRead.promise) });
    Object.defineProperty(newFile, 'arrayBuffer', { value: vi.fn(() => newRead.promise) });
    audioFormatMocks.read.mockImplementation(
      async (_bytes: ArrayBuffer, name: string, size: number) => {
        const decoded = audio(name === 'new.wav' ? 900 : 800);
        return {
          format: 'wav',
          sampleRate: 10_000,
          bitDepth: 16,
          channels: 1,
          duration: decoded.duration,
          audioBuffer: decoded,
          fileSize: size,
          midiNote: 60,
          loopStart: 0,
          loopEnd: decoded.duration,
          hasLoopData: false,
        };
      },
    );
    const view = render(<SliceAudioModal {...input} request={{ kind: 'file', file: oldFile }} />);
    view.rerender(<SliceAudioModal {...input} request={{ kind: 'file', file: newFile }} />);
    newRead.resolve(wavBytes());
    await waitFor(() => expect(screen.getByText('new.wav', { exact: false })).toBeInTheDocument());
    await act(async () => oldRead.resolve(wavBytes()));
    expect(screen.queryByText('old.wav', { exact: false })).not.toBeInTheDocument();
  });

  it('preserves cancel/apply atomicity and commit receipt handling', async () => {
    const input = props(),
      view = render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByText('Discard your slicing changes?')).not.toBeInTheDocument();
    expect(input.onApply).not.toHaveBeenCalled();
    expect(input.onClose).toHaveBeenCalledTimes(1);
    view.rerender(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalled());
    const [operationId] = input.onApply.mock.calls[0];
    view.rerender(
      <SliceAudioModal
        {...input}
        commitResult={{
          operationId,
          status: 'rejected',
          error: 'Project filled while preparing; retry.',
        }}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/project filled/i);
    expect(input.onClose).toHaveBeenCalledTimes(1);
  });

  it('releases active and late-starting owned previews on apply and close', async () => {
    const input = props(),
      view = render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(releaseNote).toHaveBeenCalledTimes(1);
    const late = deferred<string>();
    playWithADSR.mockImplementationOnce(() => late.promise);
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    view.rerender(<SliceAudioModal {...input} isOpen={false} request={null} />);
    late.resolve('late-owned-note');
    await waitFor(() => expect(releaseNote).toHaveBeenCalledWith('late-owned-note', true));
  });
});

it.each([
  ['the heading of the kit once the sounds were added', 'Add sounds to kit', 'your drum kit'],
  ['what opened it after Cancel', 'Cancel', 'Slice'],
])('gives the focus to %s', async (_, button, focused) => {
  const input = props();
  /** Closes as the kit does, and says at once that the sounds were added. */
  function Kit() {
    const [open, setOpen] = useState(false),
      [commitResult, setCommitResult] =
        useState<ComponentProps<typeof SliceAudioModal>['commitResult']>();
    return (
      <>
        <h1 tabIndex={-1} data-editor-heading>
          your drum kit
        </h1>
        <button onClick={() => setOpen(true)}>Slice</button>
        <SliceAudioModal
          {...input}
          isOpen={open}
          request={open ? input.request : null}
          commitResult={commitResult}
          onClose={() => setOpen(false)}
          onApply={(operationId) => setCommitResult({ operationId, status: 'committed' })}
        />
      </>
    );
  }
  render(<Kit />);
  await userEvent.click(screen.getByRole('button', { name: 'Slice' }));
  await ready();
  await userEvent.click(screen.getByRole('button', { name: button }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await waitFor(() => expect(screen.getByText(focused)).toHaveFocus());
});

it('selected waveform pointer changes only the draft and Cancel leaves its source intact', async () => {
  const input = props();
  render(<SliceAudioModal {...input} />);
  await ready();
  const originalBytes = Array.from(input.request.source.audioBuffer.getChannelData(0));
  const canvas = screen.getByLabelText('Sound 1 waveform');
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 1000,
    height: 180,
    right: 1000,
    bottom: 180,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  const before = [
    screen.getByLabelText('Sound 1 Start').getAttribute('value'),
    screen.getByLabelText('Sound 1 End').getAttribute('value'),
  ];
  const event = new Event('pointerdown', { bubbles: true, cancelable: true });
  Object.defineProperties(event, { clientX: { value: 300 }, pointerId: { value: 1 } });
  fireEvent(canvas, event);
  expect([
    screen.getByLabelText('Sound 1 Start').getAttribute('value'),
    screen.getByLabelText('Sound 1 End').getAttribute('value'),
  ]).not.toEqual(before);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('alert')).toHaveTextContent(
    /Discard your slicing changes\?.*sound boundaries or the list of sounds/,
  );
  expect(input.onClose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes and close' }));
  expect(input.onApply).not.toHaveBeenCalled();
  expect(Array.from(input.request.source.audioBuffer.getChannelData(0))).toEqual(originalBytes);
  expect(input.onClose).toHaveBeenCalledOnce();
});

describe('slicer organization and decision safety', () => {
  it('counts a yes only for the sound that the question named', async () => {
    const input = props(1),
      other = { ...sample(audio()), name: 'other.wav', assignedKey: 2 },
      withOther = () =>
        input.existingSamples.map((existing, index) => (index === 2 ? other : existing));
    const { rerender } = render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pad 3 contains break.wav.');
    // Another sound comes onto the pad while the question is open.
    rerender(<SliceAudioModal {...input} existingSamples={withOther()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Pad 3 contains break.wav.');
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Pad 3 contains other.wav.');
    expect(screen.queryByRole('button', { name: /^Pad 3, SD1, Sound/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, Sound 1' })).toBeInTheDocument();
  });

  it('takes no held Enter for a yes to another sound than the one that was asked about', async () => {
    const input = props(1),
      other = { ...sample(audio()), name: 'other.wav', assignedKey: 2 },
      { rerender } = render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    rerender(
      <SliceAudioModal
        {...input}
        existingSamples={input.existingSamples.map((existing, index) =>
          index === 2 ? other : existing,
        )}
      />,
    );
    act(() => screen.getByRole('button', { name: 'Replace' }).focus());
    // One press that is held: it goes down again and again, and presses what has the focus.
    await userEvent.keyboard('{Enter>4/}');
    expect(screen.getByRole('alert')).toHaveTextContent('Pad 3 contains other.wav.');
    expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: /^Pad 3, SD1, Sound/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, Sound 1' })).toBeInTheDocument();
  });

  it('counts the yes to a sound without a pad for no other one that Keep takes off its pad', async () => {
    const input = props(1),
      late = { ...sample(audio()), name: 'late.wav', assignedKey: 1 },
      { rerender } = render(<SliceAudioModal {...input} />);
    await ready();
    const yes = () => screen.getByRole('checkbox', { name: /will be added without a pad/ }),
      add = screen.getByRole('button', { name: 'Add sounds to kit' });
    await userEvent.click(yes());
    expect(yes()).toBeChecked();
    rerender(
      <SliceAudioModal
        {...input}
        existingSamples={input.existingSamples.map((existing, index) =>
          index === 1 ? late : existing,
        )}
      />,
    );
    await userEvent.click(add);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByText(/2 remain without a pad/)).toBeInTheDocument();
    expect(yes()).not.toBeChecked();
    expect(add).toBeDisabled();
    expect(input.onApply).not.toHaveBeenCalled();
  });

  it('refuses by name to replace a sound on a pad that another one is exported to', async () => {
    const input = props();
    // Shown on pad 1 and exported to 2, and the other way round.
    input.existingSamples[0] = { ...input.existingSamples[0], assignedKey: 1 };
    input.existingSamples[1] = { ...sample(audio()), name: 'crossed.wav', assignedKey: 0 };
    render(<SliceAudioModal {...input} />);
    await ready();
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /^Pad 1, kick, is used by “crossed.wav”, which is shown on pad 2, kick alt\./,
    );
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    // Without the other one there is nothing in the way.
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: 'Pad 1, KD1, Sound 1' })).toBeInTheDocument();
  });

  it('asks at Add about a sound that came onto a pad after the pad was chosen', async () => {
    const input = props(),
      late = { ...sample(audio()), name: 'late.wav', assignedKey: 1 },
      { rerender } = render(<SliceAudioModal {...input} />);
    await ready();
    const existingSamples = input.existingSamples.map((existing, index) =>
      index === 1 ? late : existing,
    );
    rerender(<SliceAudioModal {...input} existingSamples={existingSamples} />);
    const add = () => userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await add();
    expect(screen.getByRole('alert')).toHaveTextContent('Pad 2 contains late.wav.');
    // The answer that changes nothing has the focus, not the one that replaces a sound.
    expect(screen.getByRole('button', { name: 'Keep' })).toHaveFocus();
    // Keep keeps the sound that is there, so the slice has no pad any more.
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Pad 2, KD2, late.wav' })).toBeInTheDocument();
    expect(screen.getByText(/1 remains without a pad/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fill free pads' }));
    await add();
    await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
    expect(input.onApply.mock.calls[0][1].mapping).toEqual([3, 2]);
  });

  it('never calls a pad empty that a slice has, or that only an exported sound uses', async () => {
    const input = props();
    // Shown on pad 6, exported to pad 5.
    input.existingSamples[5] = { ...input.existingSamples[0], name: 'hidden.wav', assignedKey: 4 };
    render(<SliceAudioModal {...input} />);
    await ready();
    const option = (index: number) =>
      within(screen.getByLabelText('Destination pad')).getAllByRole('option')[index];
    expect(option(0)).toHaveTextContent('KD1 (Pad 1) - break.wav');
    expect(option(1)).toHaveTextContent('KD2 (Pad 2) - Sound 1');
    expect(option(3)).toHaveTextContent('SD2 (Pad 4) - Empty');
    expect(option(4)).toHaveTextContent('RIM (Pad 5) - used by hidden.wav');
    expect(
      screen.getByRole('button', { name: 'Pad 5, RIM, used by hidden.wav' }),
    ).toHaveTextContent('In use');
  });

  it('unassigns a staged replacement first and restores the original before a second unassignment', async () => {
    const input = props(1),
      prepareApplication = vi.fn(prepareSliceApplication);
    render(<SliceAudioModal {...input} prepareApplication={prepareApplication} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, Empty' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
    expect(prepareApplication.mock.calls[0][0].unassignmentApprovals).toEqual([
      { targetKeyIndex: 2, sample: input.existingSamples[2] },
    ]);
  });

  it('shows a changed loaded pad and allows its unassignment to be reviewed again', async () => {
    const input = props(1),
      prepareApplication = vi.fn(prepareSliceApplication),
      view = render(<SliceAudioModal {...input} prepareApplication={prepareApplication} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    const changed = { ...input.existingSamples[2], name: 'changed.wav', gain: 8 },
      existingSamples = input.existingSamples.map((sample, index) =>
        index === 2 ? changed : sample,
      );
    view.rerender(
      <SliceAudioModal
        {...input}
        existingSamples={existingSamples}
        projectAssets={existingSamples}
        prepareApplication={prepareApplication}
      />,
    );
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, changed.wav' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/changed.*unassignment.*cancelled/i);
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/changed.*unassignment.*cancelled/i);
    await userEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
    expect(prepareApplication.mock.calls[0][0].unassignmentApprovals).toEqual([
      { targetKeyIndex: 2, sample: changed },
    ]);
  });

  it('fills an explicitly freed source pad with the exact approval and keeps manual Add available with no slices', async () => {
    const input = props(0),
      prepareApplication = vi.fn(prepareSliceApplication);
    render(<SliceAudioModal {...input} prepareApplication={prepareApplication} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fill free pads' }));
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
    expect(prepareApplication.mock.calls[0][0].replacementApprovals).toEqual([
      { targetKeyIndex: 0, sample: input.existingSamples[0] },
    ]);
    expect(prepareApplication.mock.calls[0][0].unassignmentApprovals).toEqual([]);
  });

  it('does not steal replacement focus when the preview ends', async () => {
    render(<SliceAudioModal {...props(1)} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Play sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    await userEvent.click(screen.getByRole('button', { name: 'Assign selected sound' }));
    const replace = screen.getByRole('button', { name: 'Replace' });
    replace.focus();
    const options = playWithADSR.mock.calls.at(-1)![2] as { onEnded: () => void };
    act(() => options.onEnded());
    expect(replace).toHaveFocus();
  });

  it('can add a manual sound after deleting every detected sound', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    await userEvent.click(screen.getByRole('button', { name: 'Delete sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete sound' }));
    expect(screen.getByRole('button', { name: 'Add sound' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Add sound' }));
    expect(screen.getByRole('button', { name: 'Select sound 1' })).toBeInTheDocument();
  });

  it('places numbered sounds below the waveform and lets loaded pads be selected and unassigned without applying', async () => {
    const input = props(1);
    render(<SliceAudioModal {...input} />);
    await ready();
    const waveform = screen.getByLabelText('Sound 1 waveform'),
      selector = screen.getByRole('button', { name: 'Select sound 1' });
    expect(waveform.nextElementSibling).toContainElement(selector);
    expect(waveform.nextElementSibling).toHaveClass('studio-slicer-sounds');
    await userEvent.click(screen.getByRole('button', { name: 'Pad 3, SD1, break.wav' }));
    expect(screen.getByLabelText('Destination pad')).toHaveValue('2');
    await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
    expect(screen.getByRole('button', { name: 'Pad 3, SD1, Empty' })).toBeInTheDocument();
    expect(input.existingSamples[2].isLoaded).toBe(true);
    expect(input.onApply).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Discard your slicing changes\?.*1 pad unassignment/,
    );
    expect(input.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Discard changes and close' }));
    expect(input.onClose).toHaveBeenCalledOnce();
    expect(input.existingSamples[2].isLoaded).toBe(true);
    expect(input.onApply).not.toHaveBeenCalled();
  });

  it('accepts a dropped replacement on the original source pad after an explicit Keep or Replace decision', async () => {
    const input = props();
    render(<SliceAudioModal {...input} />);
    await ready();
    const dataTransfer = { types: [SLICE_DRAG_TYPE], getData: () => 'sound-1' };
    fireEvent.drop(screen.getByRole('button', { name: 'Pad 1, KD1, break.wav' }), { dataTransfer });
    expect(screen.getByRole('alert')).toHaveTextContent(/preserve the existing sound/i);
    await userEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.getByRole('button', { name: 'Pad 1, KD1, break.wav' })).toBeInTheDocument();
    fireEvent.drop(screen.getByRole('button', { name: 'Pad 1, KD1, break.wav' }), { dataTransfer });
    await userEvent.click(screen.getByRole('button', { name: 'Replace' }));
    expect(screen.getByRole('button', { name: 'Pad 1, KD1, Sound 1' })).toBeInTheDocument();
    expect(screen.getByLabelText('Destination pad')).toHaveValue('0');
    expect(input.existingSamples[0].audioBuffer).toBe(input.request.source.audioBuffer);
  });

  it('keeps slice editing in view and detection, whole source and exact times behind Advanced', async () => {
    render(<SliceAudioModal {...props()} />);
    await ready();
    const make = screen.getByRole('region', { name: 'Make slices' });
    const edit = screen.getByRole('region', { name: 'Edit and listen' });
    const assign = screen.getByRole('region', { name: 'Assign to pads' });
    expect(within(make).getByRole('button', { name: 'Play source' })).toBeVisible();
    expect(within(edit).getByRole('button', { name: 'Split sound' })).toBeVisible();
    expect(within(edit).getByRole('button', { name: 'Delete sound' })).toBeVisible();
    expect(within(assign).getByLabelText('Destination pad')).toBeVisible();
    const behind = [
      screen.getByLabelText('Detection sensitivity'),
      screen.getByLabelText('Minimum spacing milliseconds'),
      screen.getByLabelText('Sound 1 Start'),
      screen.getByLabelText('Sound 1 End frame'),
      screen.getByText('Detect sounds again'),
      screen.getByText('Reset to full source'),
    ];
    behind.forEach((control) => expect(control).not.toBeVisible());
    expect(screen.getByText('standard settings')).toBeVisible();
    await advanced();
    behind.forEach((control) => expect(control).toBeVisible());
    expect(screen.getByLabelText('Sound 1 Start')).toHaveValue(0.01);
    fireEvent.change(screen.getByLabelText('Minimum spacing milliseconds'), {
      target: { value: '45' },
    });
    expect(screen.getByText('1 changed')).toBeVisible();
  });

  it.each(['Reset to full source', 'Detect sounds again'])(
    'blocks competing draft edits while %s waits for a decision and Keep preserves the exact draft',
    async (action) => {
      const input = props();
      render(<SliceAudioModal {...input} />);
      await ready();
      await advanced();
      fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '.04' } });
      fireEvent.blur(screen.getByLabelText('Sound 1 End'));
      const tile = screen.getByRole('button', { name: 'Select sound 1' }),
        values = new Map<string, string>();
      const dataTransfer = {
        types: [SLICE_DRAG_TYPE],
        effectAllowed: 'none',
        setData: (type: string, value: string) => values.set(type, value),
        getData: (type: string) => values.get(type) ?? '',
      };
      fireEvent.dragStart(tile, { dataTransfer });
      // One slice without a pad, so that the free pads can be filled.
      await userEvent.selectOptions(screen.getByLabelText('Destination pad'), '2');
      await userEvent.click(screen.getByRole('button', { name: 'Unassign pad sound' }));
      expect(screen.getByRole('button', { name: 'Fill free pads' })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: action }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        /replace your boundary edits and assignments/i,
      );
      for (const name of [
        'Split sound',
        'Add sound',
        'Delete sound',
        'Assign selected sound',
        'Unassign pad sound',
        'Fill free pads',
        'Add sounds to kit',
        'Reset to full source',
        'Detect sounds again',
        'Select sound 1',
      ])
        expect(screen.getByRole('button', { name })).toBeDisabled();
      expect(screen.getByLabelText('Sound 1 End')).toBeDisabled();
      expect(screen.getByLabelText('Sound 1 End frame')).toBeDisabled();
      fireEvent.drop(screen.getByRole('button', { name: 'Pad 9, CH, Empty' }), { dataTransfer });
      fireEvent.pointerDown(screen.getByLabelText('Sound 1 waveform'), {
        clientX: 100,
        pointerId: 1,
      });
      expect(screen.getByRole('button', { name: 'Pad 2, KD2, Sound 1' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Pad 9, CH, Empty' })).toBeInTheDocument();
      expect(screen.getByLabelText('Sound 1 End frame')).toHaveValue(400);
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeEnabled();
      await userEvent.click(screen.getByRole('button', { name: 'Keep edits' }));
      expect(screen.getByText('Sound 1 of 2')).toBeInTheDocument();
      expect(screen.getByLabelText('Sound 1 End frame')).toHaveValue(400);
      await userEvent.click(screen.getByRole('button', { name: 'Fill free pads' }));
      await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
      await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
      expect(input.onApply.mock.calls[0][1].ranges).toEqual([
        { start: 100, end: 400 },
        { start: 500, end: 501 },
      ]);
      expect(input.onApply.mock.calls[0][1].mapping).toEqual([1, 2]);
    },
  );

  it('confirmed reset followed by Split makes exactly two nonempty halves of the preserved source', async () => {
    const input = props(),
      original = Array.from(input.request.source.audioBuffer.getChannelData(0));
    render(<SliceAudioModal {...input} />);
    await ready();
    await advanced();
    await userEvent.click(screen.getByRole('button', { name: 'Split sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    await userEvent.click(screen.getByRole('button', { name: 'Replace edits' }));
    expect(screen.getByText('Sound 1 of 1')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Split sound' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fill free pads' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
    await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
    expect(input.onApply.mock.calls[0][1].ranges).toEqual([
      { start: 0, end: 500 },
      { start: 500, end: 1000 },
    ]);
    expect(Array.from(input.request.source.audioBuffer.getChannelData(0))).toEqual(original);
  });

  it('keeps an existing source draft when its setup effect reruns and initializes fresh after explicit close', async () => {
    const input = props(),
      view = render(<SliceAudioModal {...input} />);
    await ready();
    await advanced();
    fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '.04' } });
    fireEvent.blur(screen.getByLabelText('Sound 1 End'));
    await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
    view.rerender(<SliceAudioModal {...input} midiNoteMapping="C4" />);
    expect(await screen.findByLabelText('Sound 1 End')).toHaveValue(0.04);
    expect(screen.getByRole('button', { name: 'Pad 2, KD2, Sound 1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep edits' })).toBeInTheDocument();
    view.rerender(<SliceAudioModal {...input} isOpen={false} />);
    view.rerender(<SliceAudioModal {...input} />);
    await ready();
    expect(screen.getByLabelText('Sound 1 End')).toHaveValue(0.05);
    expect(screen.getByRole('button', { name: 'Pad 2, KD2, Sound 1' })).toBeInTheDocument();
  });
});

it('drags the selected sound beside its destinations without losing exact range identity', async () => {
  const input = props();
  render(<SliceAudioModal {...input} />);
  await ready();
  await userEvent.click(screen.getByRole('button', { name: 'Next sound' }));
  const assign = screen.getByRole('region', { name: 'Assign to pads' });
  const drag = screen.getByRole('button', { name: 'Select sound 2' });
  const values = new Map<string, string>(),
    dataTransfer = {
      types: [SLICE_DRAG_TYPE],
      effectAllowed: 'none',
      setData: (type: string, value: string) => values.set(type, value),
      getData: (type: string) => values.get(type) ?? '',
    };
  fireEvent.dragStart(drag, { dataTransfer });
  fireEvent.drop(within(assign).getByRole('button', { name: 'Pad 9, CH, Empty' }), {
    dataTransfer,
  });
  expect(screen.getByRole('button', { name: 'Pad 9, CH, Sound 2' })).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Add sounds to kit' }));
  await waitFor(() => expect(input.onApply).toHaveBeenCalledOnce());
  expect(input.onApply.mock.calls[0][1].ranges).toEqual([
    { start: 100, end: 500 },
    { start: 500, end: 501 },
  ]);
  expect(input.onApply.mock.calls[0][1].mapping).toEqual([1, 8]);
});

it('ignores the M split shortcut while a reset decision is pending', async () => {
  render(<SliceAudioModal {...props()} />);
  await ready();
  fireEvent.change(screen.getByLabelText('Sound 1 End'), { target: { value: '.04' } });
  fireEvent.blur(screen.getByLabelText('Sound 1 End'));
  await userEvent.click(screen.getByRole('button', { name: 'Play source' }));
  await userEvent.click(screen.getByRole('button', { name: 'Reset to full source' }));
  audioClock = 10.02;
  fireEvent.keyDown(document, { key: 'm' });
  expect(screen.getByText('Sound 1 of 2')).toBeInTheDocument();
  expect(screen.getByLabelText('Sound 1 End')).toHaveValue(0.04);
  await userEvent.click(screen.getByRole('button', { name: 'Keep edits' }));
  screen.getByRole('main', { name: 'Slicing controls' }).focus();
  fireEvent.keyDown(document, { key: 'm' });
  expect(screen.getByText('Sound 2 of 3')).toBeInTheDocument();
});

describe('sounds that were cut for another project', () => {
  type Work = Pick<ComponentProps<typeof SliceAudioModal>, 'analyzeAudio' | 'prepareApplication'>;
  let project!: ReturnType<typeof useAppContext>;
  function Host({ always, ...work }: Work & { always: boolean }) {
    project = useAppContext();
    const [open, setOpen] = useState(false),
      { state, dispatch } = project;
    const request = useRef({ kind: 'file' as const, file: wavFile('outside.wav') }).current;
    return (
      <>
        <button onClick={() => setOpen(true)}>Slice a recording</button>
        {(always || open) && (
          <SliceAudioModal
            isOpen={open}
            onClose={() => setOpen(false)}
            request={open ? request : null}
            existingSamples={state.drumSamples}
            projectAssets={state.drumSamples}
            midiNoteMapping={state.midiNoteMapping}
            commitResult={state.sliceCommitResult}
            onApply={(operationId, prepared) =>
              dispatch({ type: 'COMMIT_PREPARED_SLICES', payload: { operationId, prepared } })
            }
            {...work}
          />
        )}
      </>
    );
  }
  const refusal =
      'Another project was opened. These sounds were cut for the one before, so nothing was added.',
    count = () => project.state.drumSamples.filter(({ isLoaded }) => isLoaded).length,
    addToKit = () => screen.getByRole('button', { name: 'Add sounds to kit' }),
    open = () => fireEvent.click(screen.getByRole('button', { name: 'Slice a recording' })),
    show = (host: Parameters<typeof Host>[0]) => {
      audioFormatMocks.read.mockReset();
      audioFormatMocks.read.mockResolvedValue({
        ...props().request.source.metadata,
        audioBuffer: audio(),
      });
      render(<Host {...host} />, { wrapper: AppContextProvider });
      open();
    },
    /** As a backup does it that names the keys in the other way. */
    openAnother = () =>
      act(() => {
        const other = project.state.midiNoteMapping === 'C3' ? 'C4' : 'C3';
        project.dispatch({ type: 'BUMP_PROJECT_GENERATION' });
        project.dispatch({ type: 'SET_MIDI_NOTE_MAPPING', payload: other });
      });

  it.each([
    ['in the kit, where the window is always there', true],
    ['in the recorder, where it comes and goes', false],
  ])('are not added, and the window says so: opened %s', async (_, always) => {
    show({ always });
    await ready();
    act(() => project.dispatch({ type: 'BUMP_PROJECT_GENERATION' }));
    await userEvent.click(addToKit());
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    expect(count()).toBe(0);
    // Cut again, they are for the project that is open now.
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    open();
    await ready();
    await userEvent.click(addToKit());
    await waitFor(() => expect(count()).toBe(3));
    expect(project.state.notifications.at(-1)?.message).toBe('2 assigned to pads');
  });

  it('stay as they are when it names the keys in the other way while they are prepared', async () => {
    let goOn!: () => void;
    const slow = new Promise<void>((resolve) => (goOn = resolve));
    show({
      always: true,
      prepareApplication: async (options) => {
        await slow;
        return prepareSliceApplication(options);
      },
    });
    await ready();
    await userEvent.click(addToKit());
    openAnother();
    expect(screen.getByText('Sound 1 of 2')).toBeInTheDocument();
    await act(async () => goOn());
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    expect(screen.getByText('Sound 1 of 2')).toBeInTheDocument();
    expect(audioFormatMocks.read).toHaveBeenCalledOnce();
    expect(count()).toBe(0);
  });

  it('are found although the window comes, goes and comes again at once', async () => {
    render(
      <StrictMode>
        <SliceAudioModal {...props()} />
      </StrictMode>,
    );
    await ready();
    expect(addToKit()).toBeEnabled();
  });

  it('are still found when it is opened while the app looks for them', async () => {
    let goOn!: () => void;
    const slow = new Promise<void>((resolve) => (goOn = resolve));
    show({
      always: true,
      analyzeAudio: async (...request) => {
        await slow;
        return analyzeSlices(...request);
      },
    });
    await screen.findByText(/^Finding sounds/);
    openAnother();
    await act(async () => goOn());
    await ready();
    expect(screen.getByText('Sound 1 of 2')).toBeInTheDocument();
    expect(audioFormatMocks.read).toHaveBeenCalledOnce();
  });
});
