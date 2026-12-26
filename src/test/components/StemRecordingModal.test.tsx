import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { StemRecordingModal } from '../../components/common/StemRecordingModal';
import { StemCaptureEngine, type StemSettings } from '../../audio/recording/stemCapture';
import { CaptureSession, type CaptureStatus } from '../../audio/recording/captureSession';
import type { StemMidiAccess } from '../../audio/recording/stemBrowser';
import { midiRoutes } from '../../midi/routeLease';
import { recordingLeases } from '../../audio/recording/recordingLease';

vi.mock('../../audio/recording/captureProcessor.ts?worker&url', () => ({ default: '/capture.js' }));
type MidiNavigator = {
  requestMIDIAccess: (options: { sysex: boolean }) => Promise<StemMidiAccess>;
};
const midiNavigator = navigator as unknown as MidiNavigator;
const originalRequestMidi = midiNavigator.requestMIDIAccess;
const originalEnumerate = navigator.mediaDevices.enumerateDevices;

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function pendingCaptureCleanup(close: ReturnType<typeof deferred>) {
  const disposed = new WeakSet<CaptureSession>();
  vi.spyOn(CaptureSession.prototype, 'enableInput').mockResolvedValue(true);
  const start = vi.spyOn(CaptureSession.prototype, 'start').mockImplementation(() => undefined);
  vi.spyOn(CaptureSession.prototype, 'stop').mockResolvedValue(undefined);
  const dispose = vi.spyOn(CaptureSession.prototype, 'dispose').mockImplementation(function (
    this: CaptureSession,
  ) {
    if (disposed.has(this)) return Promise.resolve();
    disposed.add(this);
    return close.promise;
  });
  return { start, dispose };
}

const advanced = () => document.querySelector<HTMLDetailsElement>('details[data-advanced]')!;
const advancedLine = () => advanced().querySelector('summary small')!.textContent;

const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const row = (track: number) => screen.getByRole('group', { name: `Reviewed track ${track}` });

/** Opens the window with an input and an output chosen, and the tick about mutes set. */
async function openConnected() {
  const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
  midiNavigator.requestMIDIAccess = vi.fn(async () => ({
    outputs: new Map([['xy', output]]),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  navigator.mediaDevices.enumerateDevices = vi
    .fn()
    .mockResolvedValue([{ deviceId: 'input', kind: 'audioinput', label: 'OP-XY input' }]);
  render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
  await press('Enable MIDI');
  await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
  await screen.findByRole('option', { name: 'OP-XY input' });
  await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
  await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
  return output;
}

/** Each track that is recorded arrives at once, with a short sound. */
function recordAtOnce() {
  const audioBuffer = new AudioBuffer({ numberOfChannels: 1, length: 8, sampleRate: 8_000 });
  return vi.spyOn(StemCaptureEngine.prototype, 'run').mockImplementation(async function (
    this: StemCaptureEngine,
    settings: StemSettings,
  ) {
    const { onResult } = (this as unknown as { deps: { onResult: (result: unknown) => void } })
      .deps;
    for (const track of settings.tracks)
      onResult({
        track,
        take: { id: `${track}`, audioBuffer, frames: 8, sampleRate: 8_000, channels: 1 },
        settings,
        warnings: [],
        timingVerified: false,
      });
  });
}

interface Heard {
  resume: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
  sources: Array<{
    onended: (() => void) | null;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }>;
}
/** The contexts that Review plays through, in their order. What is held answers when the test says so. */
function reviewSound({
  resumed = Promise.resolve(),
  closed = Promise.resolve(),
}: { resumed?: Promise<void>; closed?: Promise<void> } = {}) {
  const heard: Heard[] = [];
  vi.stubGlobal(
    'AudioContext',
    class {
      destination = {};
      sources: Heard['sources'] = [];
      resume = vi.fn(() => resumed);
      close = vi.fn(() => closed);
      constructor() {
        heard.push(this);
      }
      createBufferSource() {
        const source = {
          onended: null,
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        this.sources.push(source);
        return source;
      }
    },
  );
  return heard;
}
const stops = () => screen.queryAllByRole('button', { name: 'Stop playback' });
/** Three tracks are in Review. */
async function openReviewed() {
  const run = recordAtOnce();
  await openConnected();
  for (const track of [2, 3])
    await userEvent.click(screen.getByRole('checkbox', { name: `Track ${track}` }));
  await press('Record selected');
  await waitFor(() => expect(row(3)).toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole('button', { name: 'Record test' })).toBeEnabled());
  return run;
}

describe('StemRecordingModal', () => {
  afterEach(async () => {
    cleanup();
    await waitFor(() => expect(midiRoutes.current('xy')).toBeUndefined());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    midiNavigator.requestMIDIAccess = originalRequestMidi;
    navigator.mediaDevices.enumerateDevices = originalEnumerate;
  });
  it('does not request audio or MIDI merely by opening or selecting tracks', async () => {
    const media = vi.spyOn(navigator.mediaDevices, 'getUserMedia'),
      midi = vi.fn(async () => ({
        outputs: new Map(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
    midiNavigator.requestMIDIAccess = midi;
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Record OP-XY tracks' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Track 2' }));
    expect(media).not.toHaveBeenCalled();
    expect(midi).not.toHaveBeenCalled();
    expect(screen.getByText(/untouched modal send nothing/)).toBeInTheDocument();
  });
  it('shows beginner warnings, bounded defaults, Stop, and discard confirmation', async () => {
    const close = vi.fn();
    render(<StemRecordingModal isOpen onClose={close} onSlice={vi.fn()} />);
    expect(screen.getByLabelText('BPM')).toHaveValue(120);
    expect(screen.getByLabelText('Bars (4/4)')).toHaveValue(4);
    expect(screen.getByLabelText('Tail seconds')).toHaveValue(1);
    expect(screen.getByText(/does not separate sources/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop recording' })).toBeDisabled();
    expect(
      screen.getByText(/cannot read or restore the original hardware mute state/i),
    ).toBeInTheDocument();
  });
  it('shows 13 fields before the first track, one Close, and the rest behind a closed line', () => {
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Record OP-XY tracks' }),
      fields = [...dialog.querySelectorAll('input, select')],
      behind = fields.filter((field) => field.closest('details'));
    expect(fields.length - behind.length).toBe(13);
    expect(behind).toHaveLength(11);
    expect(advanced().open).toBe(false);
    expect(advancedLine()).toBe('standard settings');
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
  });
  it('counts on the closed line what is not standard', () => {
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    change('Track 3 name', 'Kick');
    expect(advancedLine()).toBe('1 changed');
    change('Tail seconds', '0');
    change('Mute settling ms', '300');
    change('Input latency adjustment ms', '10');
    expect(advancedLine()).toBe('4 changed');
    // A track without a name of its own is called by its number, which is the standard.
    change('Track 3 name', '');
    expect(advancedLine()).toBe('3 changed');
  });
  it.each([
    ['Bars (4/4)', '8', /fewer bars, or a shorter tail under Advanced/, 'Tail seconds'],
    ['Tail seconds', '5', 'Tail must be from 0 to 4 seconds.', 'Tail seconds'],
    ['Mute settling ms', '100', /Settling time must be a whole number/, 'Mute settling ms'],
    [
      'Input latency adjustment ms',
      '900',
      /Latency adjustment must be a whole number/,
      'Input latency adjustment ms',
    ],
  ])(
    'leads from Start to the setting behind Advanced that stops it (%s %s)',
    (label, value, message, stops) => {
      render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
      expect(screen.queryByRole('button', { name: 'Open it' })).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
      expect(screen.getByRole('button', { name: 'Record selected' })).toBeDisabled();
      const reason = screen.getByText(message);
      expect(reason.closest('details')).toBeNull();
      fireEvent.click(within(reason).getByRole('button', { name: 'Open it' }));
      expect(advanced().open).toBe(true);
      expect(screen.getByLabelText(stops)).toHaveFocus();
    },
  );
  it('leads to the settling time when the music fits and the recorder has no room for both', () => {
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    change('Bars (4/4)', '8');
    change('Tail seconds', '0');
    change('Mute settling ms', '2000');
    const reason = screen.getByText(/shorter settling time under Advanced/);
    fireEvent.click(within(reason).getByRole('button', { name: 'Open it' }));
    expect(screen.getByLabelText('Mute settling ms')).toHaveFocus();
  });
  it.each([
    ['Bars (4/4)', '16'],
    ['BPM', '10'],
  ])('does not lead to Advanced when %s in view is what stops Start', (label, value) => {
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
    expect(screen.getByRole('button', { name: 'Record selected' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Open it' })).not.toBeInTheDocument();
  });
  it('says what helps when a retry is refused for its length, also with no track ticked', async () => {
    const run = recordAtOnce();
    await openConnected();
    await press('Record test');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Track 1' }));
    change('Bars (4/4)', '8');
    expect(screen.getByText('Choose one to eight unique tracks from 1 to 8.')).toBeInTheDocument();
    await press('Retry track 1');
    expect(
      await screen.findByText(
        'Music plus tail must be 16 seconds or less. Use fewer bars, or a shorter tail under Advanced.',
      ),
    ).toHaveAttribute('role', 'alert');
    expect(run).toHaveBeenCalledOnce();
    change('Tail seconds', '0');
    await press('Retry track 1');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
  });
  it('says what helps when the recordings are too large for the real input, and it does help', async () => {
    vi.spyOn(CaptureSession.prototype, 'enableInput').mockResolvedValue(true);
    vi.spyOn(CaptureSession.prototype, 'clockSnapshot').mockImplementation(() => ({
      audioTime: 0,
      sampleRate: 96_000,
      performanceTime: performance.now(),
    }));
    vi.spyOn(CaptureSession.prototype, 'start').mockImplementation(function (this: CaptureSession) {
      const { onStatus } = (
        this as unknown as { deps: { onStatus: (status: CaptureStatus) => void } }
      ).deps;
      onStatus({ state: 'recording', elapsedFrames: 1, sampleRate: 96_000, channels: 2 });
    });
    const output = await openConnected();
    for (let track = 2; track <= 8; track++)
      await userEvent.click(screen.getByRole('checkbox', { name: `Track ${track}` }));
    await press('Record selected');
    expect(
      await screen.findByText(
        'These recordings do not fit in the 64 MiB that this window can hold. Use fewer bars, or a shorter tail under Advanced, or fewer tracks at a time.',
      ),
    ).toHaveAttribute('role', 'alert');
    expect(output.send).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Record selected' })).toBeEnabled(),
    );
    change('Bars (4/4)', '3');
    await press('Record selected');
    await waitFor(() => expect(output.send).toHaveBeenCalled());
    expect(screen.queryByText(/do not fit/)).not.toBeInTheDocument();
    await press('Stop recording');
  });
  it('has Stop playback only in the row that plays, and hands its focus to Play', async () => {
    const heard = reviewSound();
    await openReviewed();
    expect(stops()).toHaveLength(0);

    await press('Play Track 2');
    await waitFor(() => expect(stops()).toHaveLength(1));
    expect(row(2)).toContainElement(stops()[0]);
    // It is the last one, so that its place is empty when it goes and no second click hits another.
    expect(within(row(2)).getAllByRole('button').at(-1)).toBe(stops()[0]);
    await userEvent.click(stops()[0]);
    expect(heard[0].sources[0].stop).toHaveBeenCalledOnce();
    expect(stops()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Play Track 2' })).toHaveFocus();

    await press('Play Track 2');
    await waitFor(() => expect(stops()).toHaveLength(1));
    await press('Play Track 1');
    await waitFor(() => expect(row(1)).toContainElement(stops()[0]));
    expect(stops()).toHaveLength(1);
    stops()[0].focus();
    await waitFor(() => expect(heard[2].sources[0].start).toHaveBeenCalled());
    act(() => heard[2].sources[0].onended!());
    expect(stops()).toHaveLength(0);
    expect(screen.getByRole('button', { name: 'Play Track 1' })).toHaveFocus();

    // A focus that is somewhere else stays there.
    await press('Play Track 1');
    await waitFor(() => expect(stops()).toHaveLength(1));
    screen.getByLabelText('BPM').focus();
    await waitFor(() => expect(heard[3].sources[0].start).toHaveBeenCalled());
    act(() => heard[3].sources[0].onended!());
    expect(stops()).toHaveLength(0);
    expect(screen.getByLabelText('BPM')).toHaveFocus();
  });
  it('plays only the last of three requests when the sound before them ends slowly', async () => {
    const slow = deferred(),
      heard = reviewSound({ closed: slow.promise });
    await openReviewed();
    await press('Play Track 1');
    await waitFor(() => expect(heard[0].sources[0].start).toHaveBeenCalled());
    await press('Play Track 2');
    await press('Play Track 3');
    await act(async () => slow.resolve());
    await waitFor(() => expect(heard.at(-1)!.sources[0]?.start).toHaveBeenCalled());
    await act(async () => {});
    expect(heard.filter(({ close }) => !close.mock.calls.length)).toHaveLength(1);
    expect(heard.flatMap(({ sources }) => sources)).toHaveLength(2);
    expect(stops()).toHaveLength(1);
    expect(row(3)).toContainElement(stops()[0]);
    await userEvent.click(stops()[0]);
    expect(heard.every(({ close }) => close.mock.calls.length === 1)).toBe(true);
  });
  it.each([
    [
      'a recording',
      async () => {
        await press('Record test');
        return () => press('Stop recording');
      },
    ],
    [
      'closing',
      async () => {
        await press('Close');
        await press('Discard and close');
        return async () => {};
      },
    ],
  ])('starts no sound after %s while the sound before it still ends', async (_what, take) => {
    const slow = deferred(),
      heard = reviewSound({ closed: slow.promise });
    const run = await openReviewed(),
      recording = deferred();
    run.mockImplementation(() => recording.promise);
    vi.spyOn(StemCaptureEngine.prototype, 'cancel').mockImplementation(async () =>
      recording.resolve(),
    );
    await press('Play Track 1');
    await waitFor(() => expect(heard[0].sources[0].start).toHaveBeenCalled());
    await press('Play Track 2');
    const end = await take();
    await act(async () => slow.resolve());
    await act(async () => {});
    expect(heard).toHaveLength(1);
    expect(heard[0].sources).toHaveLength(1);
    expect(stops()).toHaveLength(0);
    await end();
  });
  it('gives a sound that never gets ready back at the next Play, Stop, a recording and closing', async () => {
    const heard = reviewSound({ resumed: new Promise(() => {}) });
    const run = await openReviewed(),
      released = () => heard.map(({ close }) => close.mock.calls.length);
    await press('Play Track 1');
    await waitFor(() => expect(heard).toHaveLength(1));
    // It can be stopped although nothing is heard yet.
    expect(row(1)).toContainElement(stops()[0]);
    await press('Play Track 2');
    await waitFor(() => expect(heard).toHaveLength(2));
    expect(released()).toEqual([1, 0]);
    expect(row(2)).toContainElement(stops()[0]);
    await userEvent.click(stops()[0]);
    expect(released()).toEqual([1, 1]);
    expect(stops()).toHaveLength(0);
    await press('Play Track 3');
    await waitFor(() => expect(heard).toHaveLength(3));
    await press('Record test');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(released()).toEqual([1, 1, 1]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Play Track 1' })).toBeEnabled());
    await press('Play Track 1');
    await waitFor(() => expect(heard).toHaveLength(4));
    await press('Close');
    await press('Discard and close');
    expect(released()).toEqual([1, 1, 1, 1]);
  });
  it('says after a failure that the recording did not finish, and what is in Review', async () => {
    const run = recordAtOnce(),
      status = () => within(screen.getByRole('dialog')).getByRole('status').textContent;
    await openConnected();
    run.mockRejectedValueOnce(new Error('Synthetic failure.'));
    await press('Record test');
    expect(await screen.findByText('Synthetic failure.')).toBeInTheDocument();
    await waitFor(() => expect(status()).toBe('The recording did not finish.'));
    await press('Record test');
    await waitFor(() => expect(status()).toMatch(/^Recording complete/));
    // The engine tells some failures without rejecting.
    const refuse = async function (this: StemCaptureEngine) {
      (this as unknown as { deps: { onError: (message: string) => void } }).deps.onError(
        'Refused.',
      );
    };
    run.mockImplementationOnce(refuse);
    await press('Record test');
    await waitFor(() =>
      expect(status()).toBe('The recording did not finish. 1 track is in Review.'),
    );
    await userEvent.click(screen.getByRole('checkbox', { name: 'Track 2' }));
    await press('Record selected');
    await waitFor(() => expect(status()).toMatch(/^Recording complete/));
    change('Bars (4/4)', '8');
    await press('Retry track 1');
    await waitFor(() =>
      expect(status()).toBe('The recording did not start. 2 tracks are in Review.'),
    );
  });
  it('calls a track by its name, or by its number, in Review, the WAV, the ZIP and its manifest', async () => {
    const files: Array<{ name: string; blob: Blob }> = [];
    let blob!: Blob;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
      blob = value as Blob;
      return 'blob:test';
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      files.push({ name: this.download, blob });
    });
    recordAtOnce();
    await openConnected();
    change('Track 2 name', 'Snare');
    change('Track 2 name', '');
    change('Track 3 name', 'Kick');
    for (const track of [2, 3])
      await userEvent.click(screen.getByRole('checkbox', { name: `Track ${track}` }));
    await press('Record selected');
    await waitFor(() => expect(row(3)).toBeInTheDocument());
    const names = ['Track 1', 'Track 2', 'Kick'],
      entries = ['Track-1.wav', 'Track-2.wav', 'Kick.wav'];
    for (const [index, name] of names.entries()) {
      expect(within(row(index + 1)).getByLabelText('Name')).toHaveValue(name);
      await userEvent.click(within(row(index + 1)).getByRole('button', { name: 'Download WAV' }));
      await waitFor(() => expect(files).toHaveLength(index + 1));
    }
    expect(files.map(({ name }) => name)).toEqual(entries);
    await press('Download all ZIP');
    await waitFor(() => expect(files).toHaveLength(4));
    const zip = await JSZip.loadAsync(await files[3].blob.arrayBuffer());
    expect(Object.keys(zip.files).sort()).toEqual([...entries, 'manifest.json'].sort());
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
    expect(
      manifest.tracks.map(({ name, file }: { name: string; file: string }) => [name, file]),
    ).toEqual(names.map((name, index) => [name, entries[index]]));
  });
  it('locks all eleven fields behind Advanced during a recording and keeps their values', async () => {
    const finished = deferred();
    vi.spyOn(StemCaptureEngine.prototype, 'run').mockReturnValue(finished.promise);
    vi.spyOn(StemCaptureEngine.prototype, 'cancel').mockImplementation(async () =>
      finished.resolve(),
    );
    await openConnected();
    change('Track 4 name', 'Bass');
    change('Tail seconds', '2');
    change('Mute settling ms', '300');
    change('Input latency adjustment ms', '20');
    const fields = () => [...advanced().querySelectorAll('input')],
      before = fields().map(({ value }) => value);
    expect(fields()).toHaveLength(11);
    expect(fields().filter(({ disabled }) => disabled)).toHaveLength(0);
    await press('Record selected');
    expect(fields().filter(({ disabled }) => disabled)).toHaveLength(11);
    await press('Stop recording');
    await waitFor(() => expect(fields().filter(({ disabled }) => disabled)).toHaveLength(0));
    expect(fields().map(({ value }) => value)).toEqual(before);
    expect(advancedLine()).toBe('4 changed');
  });
  it('renders readable unsupported guidance while retaining explicit controls', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'AudioWorkletNode');
    Object.defineProperty(globalThis, 'AudioWorkletNode', { value: undefined, configurable: true });
    try {
      render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
      expect(screen.getByRole('alert')).toHaveTextContent(/Chrome or Edge on HTTPS/i);
      expect(screen.getByRole('button', { name: 'Enable audio' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Enable MIDI' })).toBeInTheDocument();
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'AudioWorkletNode', descriptor);
    }
  });
  it('explains invalid track selection even after a MIDI permission error', async () => {
    midiNavigator.requestMIDIAccess = vi
      .fn()
      .mockRejectedValue(new Error('MIDI permission was refused.'));
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    expect(await screen.findByText(/MIDI permission was refused/)).toBeInTheDocument();
    for (const checkbox of screen.getAllByRole('checkbox', { name: /^Track [1-8]$/ }))
      if ((checkbox as HTMLInputElement).checked) await userEvent.click(checkbox);
    expect(screen.getByText('Choose one to eight unique tracks from 1 to 8.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record selected' })).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Track 1' }));
    expect(
      screen.queryByText('Choose one to eight unique tracks from 1 to 8.'),
    ).not.toBeInTheDocument();
  });
  it('discards a pending MIDI permission result after close without attaching a listener', async () => {
    let resolveAccess!: (value: StemMidiAccess) => void;
    const request = new Promise<StemMidiAccess>((resolve) => {
      resolveAccess = resolve;
    });
    const requestMidi = vi.fn(() => request);
    midiNavigator.requestMIDIAccess = requestMidi;
    const close = vi.fn();
    render(<StemRecordingModal isOpen onClose={close} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    expect(screen.getByRole('button', { name: 'Enabling MIDI...' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    const access = {
      outputs: new Map<string, never>(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    resolveAccess(access);
    await waitFor(() => expect(close).toHaveBeenCalled());
    expect(access.addEventListener).not.toHaveBeenCalled();
  });
  it('keeps one stem Stop and the route lock until real idempotent disposal finishes', async () => {
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    const close = deferred();
    const capture = pendingCaptureCleanup(close);
    const cancel = vi.spyOn(StemCaptureEngine.prototype, 'cancel');
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
    await screen.findByRole('option', { name: 'OP-XY input' });
    await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
    await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
    const record = screen.getByRole('button', { name: 'Record test' });
    fireEvent.click(record);
    fireEvent.click(record);
    await waitFor(() => expect(capture.start).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }));
    await waitFor(() => expect(capture.dispose).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('xy');
    const competing = midiRoutes.acquire('xy', 'autosampling');
    const competingSend = vi.fn();
    if (competing) competingSend();
    competing?.release();
    const recordDisabledWhileClosePending = screen
      .getByRole('button', { name: 'Record test' })
      .hasAttribute('disabled');
    const cancelCalls = cancel.mock.calls.length;
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('xy')).toBeUndefined());
    expect(ownerWhileClosePending).toBe('stem-capture');
    expect(competingSend).not.toHaveBeenCalled();
    expect(recordDisabledWhileClosePending).toBe(true);
    expect(cancelCalls).toBe(1);
  });

  it('denies a busy stem output without starting the engine or sending MIDI', async () => {
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    const run = vi.spyOn(StemCaptureEngine.prototype, 'run');
    const competingLease = midiRoutes.acquire('xy', 'autosampling')!;
    try {
      render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
      await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
      await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
      await screen.findByRole('option', { name: 'OP-XY input' });
      await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
      await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
      await userEvent.click(screen.getByRole('button', { name: 'Record test' }));

      expect(
        await screen.findByText(/MIDI output is busy with automatic sampling/i),
      ).toBeInTheDocument();
      expect(run).not.toHaveBeenCalled();
      expect(output.send).not.toHaveBeenCalled();
      expect(midiRoutes.current('xy')).toBe('autosampling');
      expect(recordingLeases.current()).toBeUndefined();

      // The same for the input: only one of all recorders has one open.
      competingLease.release();
      const recording = recordingLeases.acquire('several-sounds')!;
      await userEvent.click(screen.getByRole('button', { name: 'Record test' }));
      expect(await screen.findByText(/Several sounds are being recorded/)).toBeInTheDocument();
      expect(run).not.toHaveBeenCalled();
      expect(midiRoutes.current('xy')).toBeUndefined();
      recording.release();
    } finally {
      competingLease.release();
    }
  });

  it('releases the stem route after run rejection', async () => {
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    let rejectRun!: (reason: Error) => void;
    vi.spyOn(StemCaptureEngine.prototype, 'run').mockReturnValue(
      new Promise<void>((_resolve, reject) => {
        rejectRun = reject;
      }),
    );
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
    await screen.findByRole('option', { name: 'OP-XY input' });
    await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
    await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
    await userEvent.click(screen.getByRole('button', { name: 'Record test' }));

    await waitFor(() => expect(midiRoutes.current('xy')).toBe('stem-capture'));
    expect(midiRoutes.acquire('xy', 'autosampling')).toBeUndefined();
    rejectRun(new Error('Synthetic stem failure.'));
    expect(await screen.findByText(/Synthetic stem failure/i)).toBeInTheDocument();
    await waitFor(() => expect(midiRoutes.current('xy')).toBeUndefined());
  });

  it('holds the stem route through real MIDI-disconnect disposal', async () => {
    let stateChange!: (event: Event) => void;
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn((_name: string, listener: (event: Event) => void) => {
        stateChange = listener;
      }),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    const close = deferred();
    const capture = pendingCaptureCleanup(close);
    const disconnected = vi.spyOn(StemCaptureEngine.prototype, 'outputDisconnected');
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
    await screen.findByRole('option', { name: 'OP-XY input' });
    await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
    await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
    await userEvent.click(screen.getByRole('button', { name: 'Record test' }));
    await waitFor(() => expect(capture.start).toHaveBeenCalledOnce());

    output.state = 'disconnected';
    act(() => stateChange(new Event('statechange')));
    await waitFor(() => expect(capture.dispose).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('xy');
    const competing = midiRoutes.acquire('xy', 'autosampling');
    competing?.release();
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('xy')).toBeUndefined());
    expect(disconnected).toHaveBeenCalledOnce();
    expect(ownerWhileClosePending).toBe('stem-capture');
    expect(competing).toBeUndefined();
  });

  it('revalidates the stem output after asynchronous preview cleanup', async () => {
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    const audioBuffer = new AudioContext().createBuffer(1, 8, 8_000);
    const run = vi.spyOn(StemCaptureEngine.prototype, 'run').mockImplementation(async function (
      this: StemCaptureEngine,
      settings,
    ) {
      if (run.mock.calls.length === 1)
        (this as unknown as { deps: { onResult: (result: unknown) => void } }).deps.onResult({
          track: 1,
          take: {
            id: 'preview',
            audioBuffer,
            frames: 8,
            sampleRate: 8_000,
            channels: 1,
            actualPreRollFrames: 0,
            completionReason: 'manual',
          },
          settings,
          warnings: [],
          timingVerified: false,
        });
    });
    const previewClose = deferred();
    const previewContext = new AudioContext();
    vi.mocked(previewContext.createBufferSource).mockReturnValue({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
      playbackRate: { value: 1 },
    } as unknown as AudioBufferSourceNode);
    vi.spyOn(previewContext, 'close').mockReturnValue(previewClose.promise);
    vi.stubGlobal(
      'AudioContext',
      vi.fn(function MockPreviewAudioContext() {
        return previewContext;
      }) as unknown as typeof AudioContext,
    );
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
    await screen.findByRole('option', { name: 'OP-XY input' });
    await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
    await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
    await userEvent.click(screen.getByRole('button', { name: 'Record test' }));
    await screen.findByRole('button', { name: 'Play Track 1' });
    await userEvent.click(screen.getByRole('button', { name: 'Play Track 1' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Stop playback' })).toBeEnabled(),
    );
    const recordAgain = screen.getByRole('button', { name: 'Record test' });
    expect(recordAgain).toBeEnabled();
    await userEvent.click(recordAgain);
    await waitFor(() => expect(previewContext.close).toHaveBeenCalledOnce());
    output.state = 'disconnected';
    previewClose.resolve();
    expect(await screen.findByText(/Choose a connected MIDI output/i)).toBeInTheDocument();
    expect(run).toHaveBeenCalledTimes(1);
    expect(midiRoutes.current('xy')).toBeUndefined();
  });

  it('stops a hidden stem recording and retains ownership through disposal', async () => {
    const output = { id: 'xy', name: 'OP-XY', state: 'connected', send: vi.fn(), clear: vi.fn() };
    const access = {
      outputs: new Map([['xy', output]]),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    midiNavigator.requestMIDIAccess = vi.fn(async () => access);
    navigator.mediaDevices.enumerateDevices = vi.fn().mockResolvedValue([
      {
        deviceId: 'input',
        kind: 'audioinput',
        label: 'OP-XY input',
        groupId: '',
        toJSON: () => ({}),
      },
    ]);
    const close = deferred();
    const capture = pendingCaptureCleanup(close);
    const cancel = vi.spyOn(StemCaptureEngine.prototype, 'cancel');
    render(<StemRecordingModal isOpen onClose={vi.fn()} onSlice={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Enable MIDI' }));
    await userEvent.selectOptions(screen.getByLabelText('MIDI output'), 'xy');
    await screen.findByRole('option', { name: 'OP-XY input' });
    await userEvent.selectOptions(screen.getByLabelText('Audio input'), 'input');
    await userEvent.click(screen.getByText(/I understand recording will stop transport/i));
    await userEvent.click(screen.getByRole('button', { name: 'Record test' }));
    await waitFor(() => expect(capture.start).toHaveBeenCalledOnce());
    act(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(capture.dispose).toHaveBeenCalled());
    await Promise.resolve();
    await Promise.resolve();
    const ownerWhileClosePending = midiRoutes.current('xy'),
      competing = midiRoutes.acquire('xy', 'autosampling');
    competing?.release();
    close.resolve();
    await waitFor(() => expect(midiRoutes.current('xy')).toBeUndefined());
    expect(cancel).toHaveBeenCalledOnce();
    expect(ownerWhileClosePending).toBe('stem-capture');
    expect(competing).toBeUndefined();
    expect(screen.getByText(/page was hidden/i)).toBeInTheDocument();
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });
});
