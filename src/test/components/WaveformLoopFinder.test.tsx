import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WaveformZoomModal } from '../../components/common/WaveformZoomModal';
import { crossfadeLoopChannels } from '../../utils/loopEditing';
import {
  findLoops,
  LOOP_JOIN_THRESHOLD,
  measureLoopJoin,
  type LoopSearchResult,
} from '../../utils/loopFinder';

const audio = vi.hoisted(() => ({
  playWithADSR: vi.fn().mockResolvedValue('preview-note'),
  releaseNote: vi.fn(),
}));
const clock = vi.hoisted(() => ({ now: 0 }));

vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => audio }));
vi.mock('../../utils/audioContext', () => ({
  // The device runs at another rate than every sample used here.
  audioContextManager: { getCurrentTime: () => clock.now, getSampleRate: () => 44_100 },
}));
vi.mock('../../utils/loopFinder', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../utils/loopFinder')>();
  return { ...actual, findLoops: vi.fn(actual.findLoops) };
});

const RATE = 8000;
const makeBuffer = (value: (time: number) => number, seconds = 3) => {
  const buffer = new (AudioBuffer as unknown as new (...args: unknown[]) => AudioBuffer)(
    2,
    seconds * RATE,
    RATE,
  );
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let frame = 0; frame < data.length; frame += 1) data[frame] = value(frame / RATE);
  }
  return buffer;
};
const tone = () => makeBuffer((t) => 0.5 * Math.sin(2 * Math.PI * 221.7 * t));

const found = (...loops: Array<[number, number]>): LoopSearchResult => ({
  candidates: loops.map(([start, end]) => ({ start, end, join: 0.01 })),
  reason: null,
  bestJoin: 0.01,
});
const deferSearch = () => {
  let finish!: (result: LoopSearchResult) => void;
  let signal: AbortSignal | undefined;
  vi.mocked(findLoops).mockImplementationOnce((_channels, _rate, _range, options) => {
    signal = options?.signal;
    return new Promise((resolve) => (finish = resolve));
  });
  return { finish: (result: LoopSearchResult) => finish(result), aborted: () => signal?.aborted };
};

type Props = ComponentProps<typeof WaveformZoomModal>;
const defaults = (): Props => ({
  isOpen: true,
  onClose: vi.fn(),
  audioBuffer: tone(),
  initialInPoint: 0,
  initialOutPoint: 3,
  initialLoopStart: 0.5,
  initialLoopEnd: 2.5,
  onSave: vi.fn(),
});
const openEditor = (overrides: Partial<Props> = {}) => {
  const props = { ...defaults(), ...overrides };
  const view = render(<WaveformZoomModal {...props} />);
  return {
    ...view,
    props,
    update: (next: Partial<Props>) => view.rerender(<WaveformZoomModal {...props} {...next} />),
  };
};
const finder = () => screen.getByRole('region', { name: 'Find a loop' });
const status = () => within(finder()).getByRole('status');
const loopButtons = () => within(finder()).queryAllByRole('button', { name: /^Loop \d/ });
// Real searches share the processor with the rest of the suite.
const patient = { timeout: 15_000 };
const pressFind = () => fireEvent.click(screen.getByRole('button', { name: 'Find loop' }));
const loopFrames = () => [
  Number((screen.getByLabelText('Loop start frames') as HTMLInputElement).value),
  Number((screen.getByLabelText('Loop end frames') as HTMLInputElement).value),
];

describe('Find loop in the waveform editor', () => {
  beforeEach(() => {
    audio.playWithADSR.mockReset().mockResolvedValue('preview-note');
    audio.releaseNote.mockClear();
    vi.mocked(findLoops).mockClear();
    clock.now = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('offers clean loops for a sustained sound, and choosing one moves the markers', async () => {
    const { props } = openEditor();
    pressFind();
    expect(status()).toHaveTextContent('Looking for loops');
    await waitFor(() => expect(loopButtons().length).toBeGreaterThan(0), patient);
    expect(loopButtons().length).toBeLessThanOrEqual(3);
    expect(status()).toHaveTextContent(/^Found/);
    expect(loopFrames()).toEqual([4000, 20_000]);

    fireEvent.click(loopButtons()[0]);
    const [start, end] = loopFrames();
    expect([start, end]).not.toEqual([4000, 20_000]);
    const channels = [0, 1].map((index) => props.audioBuffer!.getChannelData(index));
    expect(measureLoopJoin(channels, RATE, { start, end })).toBeLessThanOrEqual(
      LOOP_JOIN_THRESHOLD,
    );
    expect(loopButtons()[0]).toHaveAttribute('aria-pressed', 'true');

    // Saving is one call, at the exact frames, and searching alone saved nothing.
    expect(props.onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save markers' }));
    expect(props.onSave).toHaveBeenCalledTimes(1);
    const saved = vi.mocked(props.onSave).mock.calls[0];
    expect(Math.round(saved[2]! * RATE)).toBe(start);
    expect(Math.round(saved[3]! * RATE)).toBe(end);
    expect(saved.slice(0, 2)).toEqual([0, 3]);
  }, 20_000);

  it('plays a chosen loop as a loop while the instrument has looping off', async () => {
    let frame: FrameRequestCallback | undefined;
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        frame = callback;
        return 1;
      }),
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      vi.fn(() => (frame = undefined)),
    );
    vi.mocked(findLoops).mockResolvedValueOnce(found([4000, 8000], [6000, 12_000]));
    openEditor({
      loopEnabled: false,
      // A patch that would fade out before the first repeat.
      ampEnvelope: { attack: 0, decay: 1000, sustain: 0, release: 0 },
    });
    pressFind();
    await waitFor(() => expect(loopButtons()).toHaveLength(2));
    fireEvent.click(loopButtons()[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
    const options = audio.playWithADSR.mock.calls[0][2];
    expect(options).toMatchObject({ loopEnabled: true, loopStart: 0.5, loopEnd: 1 });
    expect(options.startTime).toBeGreaterThanOrEqual(0.5);
    expect(options.startTime).toBeLessThan(1);
    expect(options.adsr).toMatchObject({ decay: 0, sustain: 32_767 });

    // The playhead passes the loop end twice and is still inside the loop.
    await waitFor(() => expect(frame).toBeDefined());
    const seen: number[] = [];
    for (let step = 1; step <= 12; step += 1) {
      clock.now = step * 0.1;
      act(() => frame?.(0));
      seen.push(Number(screen.getByText(/^Playhead/).textContent?.match(/\d+/)?.[0]));
    }
    expect(seen.filter((value, index) => index > 0 && value < seen[index - 1])).toHaveLength(2);
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(4000);
    expect(Math.max(...seen)).toBeLessThanOrEqual(8000);

    // Another choice replaces the sound instead of adding to it.
    fireEvent.click(loopButtons()[1]);
    expect(audio.releaseNote).toHaveBeenLastCalledWith('preview-note', true);
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(2));
    expect(audio.playWithADSR.mock.calls[1][2]).toMatchObject({ loopStart: 0.75, loopEnd: 1.5 });
    // The playhead follows the new loop instead of freezing with the old one.
    await act(async () => {});
    clock.now += 0.25;
    act(() => frame?.(0));
    expect(screen.getByText('Playhead: 8000 frames')).toBeInTheDocument();
  });

  it('repeats hand-set markers with Play loop, and leaves ordinary Play as it was', async () => {
    openEditor({ loopEnabled: false });
    fireEvent.change(screen.getByLabelText('Loop start frames'), { target: { value: '8000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    expect(audio.playWithADSR.mock.calls[0][2]).toMatchObject({ loopEnabled: true, loopStart: 1 });
    // Resuming after a pause is still the loop.
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(2));
    expect(audio.playWithADSR.mock.calls[1][2]).toMatchObject({ loopEnabled: true });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Stop loop' }));
    expect(audio.releaseNote).toHaveBeenLastCalledWith('preview-note', true);

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(3));
    expect(audio.playWithADSR.mock.calls[2][2]).toMatchObject({ loopEnabled: false, startTime: 0 });
  });

  it('says so and changes nothing when there is no clean loop', async () => {
    const decay = makeBuffer((t) => 0.8 * Math.exp(-t / 0.15) * Math.sin(2 * Math.PI * 220 * t));
    openEditor({ audioBuffer: decay });
    pressFind();
    await waitFor(() => expect(status()).toHaveTextContent(/^No clean loop found/), patient);
    expect(status()).toHaveTextContent('Your loop points were not changed.');
    expect(loopButtons()).toHaveLength(0);
    expect(loopFrames()).toEqual([4000, 20_000]);
    expect(audio.playWithADSR).not.toHaveBeenCalled();
  }, 20_000);

  it.each([
    [() => makeBuffer(() => 0), /silent/],
    [() => makeBuffer((t) => Math.sin(2 * Math.PI * 440 * t), 0.05), /too short/],
  ])('explains silence and short sounds', async (buffer, message) => {
    openEditor({ audioBuffer: buffer() });
    pressFind();
    await waitFor(() => expect(status()).toHaveTextContent(message), patient);
    expect(loopButtons()).toHaveLength(0);
  });

  it('searches only the current playback range', async () => {
    vi.mocked(findLoops).mockResolvedValueOnce(found());
    openEditor();
    fireEvent.change(screen.getByLabelText('Playback start frames'), { target: { value: '8000' } });
    pressFind();
    await act(async () => {});
    expect(vi.mocked(findLoops).mock.calls[0].slice(1, 3)).toEqual([
      RATE,
      { start: 8000, end: 24_000 },
    ]);
  });

  it('can be cancelled, returns focus and ignores the late result', async () => {
    const search = deferSearch();
    openEditor();
    pressFind();
    const cancelSearch = screen.getByRole('button', { name: 'Cancel search' });
    cancelSearch.focus();
    fireEvent.click(cancelSearch);
    expect(search.aborted()).toBe(true);
    expect(status()).toHaveTextContent('Search cancelled');
    expect(screen.getByRole('button', { name: 'Find loop' })).toHaveFocus();
    await act(async () => search.finish(found([4000, 8000])));
    expect(loopButtons()).toHaveLength(0);
    expect(status()).toHaveTextContent('Search cancelled');
  });

  it('starts one search however often the button is pressed', async () => {
    const search = deferSearch();
    openEditor();
    pressFind();
    pressFind();
    expect(findLoops).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Find loop' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await act(async () => search.finish(found([4000, 8000])));
    expect(loopButtons()).toHaveLength(1);
  });

  it('ignores a result for an older range or an older sample', async () => {
    const byRange = deferSearch();
    const { update } = openEditor();
    pressFind();
    fireEvent.change(screen.getByLabelText('Playback end frames'), { target: { value: '16000' } });
    expect(byRange.aborted()).toBe(true);
    await act(async () => byRange.finish(found([4000, 20_000])));
    expect(loopButtons()).toHaveLength(0);
    expect(status()).toHaveTextContent('The playback range changed');

    const bySample = deferSearch();
    pressFind();
    update({ audioBuffer: tone() });
    expect(bySample.aborted()).toBe(true);
    await act(async () => bySample.finish(found([4000, 8000])));
    expect(loopButtons()).toHaveLength(0);
    expect(status()).toBeEmptyDOMElement();
  });

  it('withdraws its proposals when the playback range changes afterwards', async () => {
    vi.mocked(findLoops).mockResolvedValueOnce(found([4000, 20_000]));
    openEditor();
    pressFind();
    await waitFor(() => expect(loopButtons()).toHaveLength(1));
    fireEvent.change(screen.getByLabelText('Playback end frames'), { target: { value: '16000' } });
    expect(loopButtons()).toHaveLength(0);
    expect(status()).toHaveTextContent('The playback range changed');
  });

  it('stops searching when the editor closes, and starts clean when it opens again', async () => {
    const search = deferSearch();
    const { update, props } = openEditor();
    pressFind();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onSave).not.toHaveBeenCalled();
    update({ isOpen: false });
    expect(search.aborted()).toBe(true);
    await act(async () => search.finish(found([4000, 8000])));
    update({ isOpen: true });
    expect(status()).toBeEmptyDOMElement();
    expect(loopFrames()).toEqual([4000, 20_000]);
  });

  it('reports a failed search without changing anything', async () => {
    vi.mocked(findLoops).mockRejectedValueOnce(new Error('out of memory'));
    openEditor();
    pressFind();
    await waitFor(() => expect(status()).toHaveTextContent('The search did not finish'));
    expect(loopFrames()).toEqual([4000, 20_000]);
  });

  it.each([false, true])(
    'plays the crossfade in a copy, on the side where the loop is left (reverse=%s)',
    async (reverse) => {
      const audioBuffer = makeBuffer((t) => 0.5 * Math.sin(2 * Math.PI * 221.7 * t + t * t));
      const before = [0, 1].map((channel) => audioBuffer.getChannelData(channel).slice());
      const { props } = openEditor({ audioBuffer, reverse, initialCrossfade: { fraction: 0.1 } });
      fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
      await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(1));
      const [heard, , options] = audio.playWithADSR.mock.calls[0];
      expect(options).toMatchObject({ reverse, loopStart: 0.5, loopEnd: 2.5 });
      const loop = { start: 4000, end: 20_000 };
      const faded = crossfadeLoopChannels(
        before,
        { sample: { start: 0, end: 24_000 }, loop },
        2400,
        reverse,
      );
      for (const channel of [0, 1]) {
        expect(heard.getChannelData(channel)).toEqual(faded[channel]);
        expect(faded[channel]).not.toEqual(before[channel]);
        // The sample itself, which is what gets exported, stays as it was.
        expect(audioBuffer.getChannelData(channel)).toEqual(before[channel]);
      }
      fireEvent.click(screen.getByRole('button', { name: 'Save markers' }));
      expect(props.onSave).toHaveBeenCalledWith(0, 3, 0.5, 2.5, { fraction: 0.1 });
    },
  );

  it('says when the preview fades over less than the setting, and saves the setting', () => {
    const { props } = openEditor({ initialCrossfade: { fraction: 0.1 } });
    const notice = () => screen.queryByText(/^The preview/);
    const setStart = (value: string) =>
      fireEvent.change(screen.getByLabelText('Loop start frames'), { target: { value } });
    expect(notice()).not.toBeInTheDocument();
    setStart('1200');
    expect(notice()).toHaveTextContent('The preview can only crossfade 5% here.');
    // 24 of 24,000 frames are 0.1 percent.
    setStart('24');
    expect(notice()).toHaveTextContent('The preview can only crossfade 0.1% here.');
    setStart('23');
    expect(notice()).toHaveTextContent('The preview can only crossfade less than 0.1% here.');
    setStart('0');
    expect(notice()).toHaveTextContent('The preview cannot crossfade here.');
    expect(notice()).toHaveTextContent('Your setting and the export stay as they are.');
    fireEvent.click(screen.getByRole('button', { name: 'Save markers' }));
    expect(vi.mocked(props.onSave).mock.calls[0][4]).toEqual({ fraction: 0.1 });
  });

  it('says on Save that the loop stays silent until looping is turned on', async () => {
    vi.mocked(findLoops).mockResolvedValue(found([4000, 8000]));
    const { update } = openEditor({ loopEnabled: false });
    const save = screen.getByRole('button', { name: 'Save markers' });
    const note = /Looping is off for this instrument.*will not be heard.*Looping switch/;
    expect(save).toHaveAccessibleDescription(note);
    pressFind();
    await waitFor(() => expect(loopButtons()).toHaveLength(1));
    fireEvent.click(loopButtons()[0]);
    expect(save).toHaveAccessibleDescription(note);
    update({ loopEnabled: true });
    expect(save).not.toHaveAccessibleDescription();
    vi.mocked(findLoops).mockReset();
  });

  it('says so for the saved loop itself, and when saving for every sample', async () => {
    vi.mocked(findLoops).mockResolvedValueOnce(found([4000, 20_000]));
    const onSaveForAll = vi.fn();
    openEditor({ loopEnabled: false, onSaveForAll });
    const note = /Looping is off for this instrument.*will not be heard.*Looping switch/;
    pressFind();
    await waitFor(() => expect(loopButtons()).toHaveLength(1));
    fireEvent.click(loopButtons()[0]);
    expect(loopFrames()).toEqual([4000, 20_000]);
    expect(screen.getByRole('button', { name: 'Save markers' })).toHaveAccessibleDescription(note);

    fireEvent.click(screen.getByRole('button', { name: 'Save for all…' }));
    expect(screen.getByRole('alert')).toHaveTextContent(note);
    const replace = screen.getByRole('button', { name: 'Replace markers on all samples' });
    expect(replace).toHaveAccessibleDescription(note);
    fireEvent.click(replace);
    expect(onSaveForAll).toHaveBeenCalledTimes(1);
  });

  it('says so when saving unchanged loop markers for every sample', async () => {
    const onSaveForAll = vi.fn();
    const { update } = openEditor({ loopEnabled: false, onSaveForAll });
    const note = /Looping is off for this instrument.*will not be heard.*Looping switch/;
    // Nothing changed for this sample, but the others are about to get these loop markers.
    fireEvent.click(screen.getByRole('button', { name: 'Save for all…' }));
    const replace = screen.getByRole('button', { name: 'Replace markers on all samples' });
    expect(replace).toHaveAccessibleDescription(note);
    expect(screen.getByRole('alert')).toHaveTextContent(note);
    update({ onSaveForAll, loopEnabled: true });
    expect(replace).not.toHaveAccessibleDescription();
    // Drums have no loop markers to save.
    update({ onSaveForAll, initialLoopStart: undefined, initialLoopEnd: undefined });
    expect(replace).not.toHaveAccessibleDescription();
  });

  it('says so for one sample whose loop did not move, whatever else is saved with it', () => {
    const { props, update } = openEditor({ loopEnabled: false });
    const note = /Looping is off for this instrument.*will not be heard.*Looping switch/;
    const save = screen.getByRole('button', { name: 'Save markers' });
    expect(save).toHaveAccessibleDescription(note);
    fireEvent.change(screen.getByLabelText('Loop crossfade percent'), { target: { value: '25' } });
    expect(save).toHaveAccessibleDescription(note);
    fireEvent.change(screen.getByLabelText('Playback start frames'), { target: { value: '80' } });
    expect(save).toHaveAccessibleDescription(note);
    fireEvent.click(save);
    expect(vi.mocked(props.onSave).mock.calls[0].slice(2)).toEqual([0.5, 2.5, { fraction: 0.25 }]);
    update({ loopEnabled: true });
    expect(save).not.toHaveAccessibleDescription();
    // Drums have no loop markers to save.
    update({ initialLoopStart: undefined, initialLoopEnd: undefined });
    expect(save).not.toHaveAccessibleDescription();
  });

  it('silences a playing loop when the sample is replaced, and can play the new one', async () => {
    const { update } = openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    const replacement = tone();
    update({ audioBuffer: replacement });
    expect(audio.releaseNote).toHaveBeenCalledWith('preview-note', true);
    expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(2));
    expect(audio.playWithADSR.mock.calls[1][0]).toBe(replacement);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
  });

  it('never lets a loop that is still starting outlive its sample', async () => {
    let start!: (noteId: string) => void;
    audio.playWithADSR.mockImplementationOnce(() => new Promise((resolve) => (start = resolve)));
    const { update } = openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    update({ audioBuffer: tone() });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
    await act(async () => start('late-note'));
    expect(audio.releaseNote).toHaveBeenCalledWith('late-note', true);
    expect(audio.releaseNote).not.toHaveBeenCalledWith('preview-note', true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled();
  });

  it('stops when the sample is taken away', async () => {
    const { update } = openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    update({ audioBuffer: null });
    expect(audio.releaseNote).toHaveBeenCalledWith('preview-note', true);
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
  });

  it('writes nothing for a sample that was removed while the editor is open', async () => {
    const onSaveForAll = vi.fn();
    const { props, update } = openEditor({ onSaveForAll });
    fireEvent.change(screen.getByLabelText('Loop start frames'), { target: { value: '8000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save for all…' }));
    const replace = screen.getByRole('button', { name: 'Replace markers on all samples' });

    update({ onSaveForAll, audioBuffer: null });
    // The question is gone and nothing of the old draft is left to save.
    expect(replace).not.toBeInTheDocument();
    expect(loopFrames()).toEqual([0, 1]);
    expect(screen.getByRole('dialog')).toHaveFocus();
    for (const name of ['Save markers', 'Save for all…']) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(screen.queryByText(/^Replace markers on/)).not.toBeInTheDocument();
    expect(props.onSave).not.toHaveBeenCalled();
    expect(onSaveForAll).not.toHaveBeenCalled();
    expect(props.onClose).not.toHaveBeenCalled();

    // A new sample starts from its own markers.
    update({ onSaveForAll, audioBuffer: tone() });
    expect(screen.getByRole('button', { name: 'Save markers' })).toBeEnabled();
    expect(loopFrames()).toEqual([4000, 20_000]);
    expect(screen.queryByText(/^Replace markers on/)).not.toBeInTheDocument();
  });

  it('returns to stopped and says so when the sound cannot be played', async () => {
    audio.playWithADSR.mockResolvedValueOnce(null);
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The sound could not be played');
    expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    // Trying again works and clears the message.
    fireEvent.click(screen.getByRole('button', { name: 'Play loop' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says nothing about a failed sound that was already stopped', async () => {
    let fail!: (result: null) => void;
    audio.playWithADSR.mockImplementationOnce(() => new Promise((resolve) => (fail = resolve)));
    openEditor();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await act(async () => fail(null));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(audio.releaseNote).not.toHaveBeenCalled();
  });

  it('releases with P only the sound that P started', async () => {
    vi.mocked(findLoops).mockResolvedValueOnce(found([4000, 8000]));
    openEditor();
    pressFind();
    await waitFor(() => expect(loopButtons()).toHaveLength(1));

    // Hold P, choose a loop, let go of P: the chosen loop keeps playing.
    fireEvent.keyDown(document, { key: 'p' });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
    fireEvent.click(loopButtons()[0]);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled());
    audio.releaseNote.mockClear();
    fireEvent.keyUp(document, { key: 'p' });
    expect(audio.releaseNote).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Stop loop' })).toBeEnabled();

    // Pressing P while the loop plays starts nothing, so it stops nothing.
    fireEvent.keyDown(document, { key: 'p' });
    fireEvent.keyUp(document, { key: 'p' });
    expect(audio.playWithADSR).toHaveBeenCalledTimes(2);
    expect(audio.releaseNote).not.toHaveBeenCalled();

    // On its own, P still plays while held.
    fireEvent.click(screen.getByRole('button', { name: 'Stop loop' }));
    fireEvent.keyDown(document, { key: 'p' });
    await waitFor(() => expect(audio.playWithADSR).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Pause' })).toBeEnabled());
    audio.releaseNote.mockClear();
    fireEvent.keyUp(document, { key: 'p' });
    expect(audio.releaseNote).toHaveBeenCalledWith('preview-note', true);
  });

  it('is not offered for drums or when choosing a section', () => {
    const { update } = openEditor({ initialLoopStart: undefined, initialLoopEnd: undefined });
    expect(screen.queryByRole('button', { name: 'Find loop' })).not.toBeInTheDocument();
    update({ sectionOnly: true });
    expect(screen.queryByRole('button', { name: 'Find loop' })).not.toBeInTheDocument();
  });
});
