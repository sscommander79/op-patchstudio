import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MultisampleTool } from '../../components/multisample/MultisampleTool';
import { useAppContext, useProjectHistory, type MultisampleFile } from '../../context/AppContext';
import { normalizeSecondRanges } from '../../utils/loopEditing';
import { createCompleteMultisampleSettings } from '../utils/testHelpers';

type Keys = { onKeyClick(note: number): void; onKeyRelease(note: number): void };
const { keys, player } = vi.hoisted(() => ({
  keys: { current: null as Keys | null },
  player: {
    playWithADSR: vi.fn(async (_audio: AudioBuffer, id: string) => id),
    releaseNote: vi.fn(),
    stopAllNotes: vi.fn(),
    play: vi.fn(),
    stop: vi.fn(),
  },
}));
vi.mock('../../context/AppContext');
vi.mock('../../hooks/useAudioPlayer', () => ({ useAudioPlayer: () => player }));
vi.mock('../../hooks/useFileUpload', () => ({
  useFileUpload: () => ({ handleMultisampleUpload: vi.fn(), clearMultisampleFile: vi.fn() }),
}));
vi.mock('../../components/multisample/VirtualMidiKeyboard', () => ({
  VirtualMidiKeyboard: (props: Keys) => {
    keys.current = props;
    return null;
  },
}));
vi.mock('../../components/multisample/MultisampleFocusWorkspace', () => ({
  MultisampleFocusWorkspace: () => null,
}));
vi.mock('../../components/multisample/MultisampleSampleTable', () => ({
  MultisampleSampleTable: () => null,
}));
vi.mock('../../components/common/GeneratePresetSection', () => ({
  GeneratePresetSection: () => null,
}));
vi.mock('../../components/common/RecordingModal', () => ({ RecordingModal: () => null }));

const RATE = 44100;
const audioBuffer = {
  duration: 2,
  length: 2 * RATE,
  sampleRate: RATE,
  numberOfChannels: 1,
  getChannelData: () => new Float32Array(2 * RATE),
} as unknown as AudioBuffer;

function open(zone: Partial<MultisampleFile> = {}, loopEnabled = true) {
  vi.mocked(useAppContext).mockReturnValue({
    state: {
      currentTab: 'multisample',
      multisampleFiles: [
        {
          name: 'tone.wav',
          file: new File([''], 'tone.wav'),
          isLoaded: true,
          audioBuffer,
          rootNote: 60,
          inPoint: 0,
          outPoint: 2,
          loopStart: 0,
          loopEnd: 2,
          ...zone,
        },
      ],
      multisampleSettings: createCompleteMultisampleSettings({ loopEnabled }),
      importedMultisamplePreset: null,
      notifications: [],
      midiNoteMapping: 'C3',
    },
    dispatch: vi.fn(),
  } as unknown as ReturnType<typeof useAppContext>);
  vi.mocked(useProjectHistory).mockReturnValue({
    beginEdit: vi.fn(),
    endEdit: vi.fn(),
    cancelEdit: vi.fn(),
  } as unknown as ReturnType<typeof useProjectHistory>);
  return render(<MultisampleTool />);
}
const press = (note: number) => act(async () => keys.current!.onKeyClick(note));
const release = (note: number) => act(async () => keys.current!.onKeyRelease(note));

beforeEach(() => {
  vi.clearAllMocks();
  window.opPatchstudioActiveNotes = [];
  HTMLCanvasElement.prototype.getContext = vi.fn(() => null);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.opPatchstudioActiveNotes = [];
});

describe('the voices of the multisample keyboard', () => {
  it('gives each voice a name of its own, also within one millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1234567890);
    open();
    for (const note of [60, 60, 60, 61]) await press(note);
    const names = player.playWithADSR.mock.calls.map(([, name]) => name);
    expect(new Set(names).size).toBe(4);
    expect(names.map((name) => name.split('-')[1])).toEqual(['60', '60', '60', '61']);
  });

  it.each([
    [6, [60, 65, 69]],
    [10, [100, 109]],
    [1, [10, 19, 127]],
  ])('releases note %i only', async (note, others) => {
    open();
    const own = [`multisample-${note}-1`, `multisample-${note}-2`];
    window.opPatchstudioActiveNotes = [...own, ...others.map((other) => `multisample-${other}-3`)];
    await release(note);
    expect(player.releaseNote.mock.calls).toEqual(own.map((name) => [name]));
  });

  it.each([
    ['a trimmed sound', { inPoint: 0.5, outPoint: 1.5, loopStart: 0.75, loopEnd: 1.25 }],
    // Both ends lie between two frames.
    ['a trim between frames', { inPoint: 100.6 / RATE, outPoint: 900.7 / RATE }],
    ['a loop that reaches out of the trim', { inPoint: 0.5, outPoint: 1, loopEnd: 1.75 }],
    ['the whole sound', {}],
  ])('plays the frames and the loop that the export writes for %s', async (_name, points) => {
    const zone = { inPoint: 0, outPoint: 2, loopStart: 0, loopEnd: 2, ...points };
    open(zone);
    await press(64);
    const { sample, loop } = normalizeSecondRanges(
      audioBuffer.length,
      RATE,
      { start: zone.inPoint, end: zone.outPoint },
      { start: zone.loopStart, end: zone.loopEnd },
    );
    const options = player.playWithADSR.mock.calls[0].at(2) as unknown as Record<string, number>;
    expect(options).toMatchObject({ inFrame: sample.start, outFrame: sample.end });
    expect(Math.round(options.loopStart * RATE)).toBe(loop.start);
    expect(Math.round(options.loopEnd * RATE)).toBe(loop.end);
  });
});
