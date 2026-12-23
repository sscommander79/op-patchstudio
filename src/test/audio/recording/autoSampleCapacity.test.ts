import { describe, expect, it } from 'vitest';
import {
  autoSampleRefusal,
  autoSampleTakeSeconds,
  type AutoSampleBudget,
} from '../../../audio/recording/autoSampleCapacity';
import { LISTENING } from '../../../audio/recording/listening';
import { prepareRecordingApplication } from '../../../utils/recordingApplication';
import { planProjectAudioCapacity } from '../../../utils/audioSlicing';
import { initialState, type AppState, type MultisampleFile } from '../../../context/AppContext';

const MiB = 1024 * 1024;
/** Has the dimensions of real audio without its memory; the size checks read nothing else. */
const buffer = (seconds: number, sampleRate: number) =>
  ({
    length: Math.ceil(seconds * sampleRate),
    numberOfChannels: 2,
    sampleRate,
    duration: seconds,
  }) as unknown as AudioBuffer;
const trayBytes = (audio: AudioBuffer) => audio.length * audio.numberOfChannels * 4 * 2 + 24;

/** Runs every size check of the real Apply. The aborted signal stops it before any encoding. */
async function applies(takes: AudioBuffer[], state: AppState = initialState) {
  const controller = new AbortController();
  controller.abort();
  try {
    await prepareRecordingApplication({
      instrument: 'multisample',
      takes: takes.map((audioBuffer, index) => ({
        id: String(index),
        name: String(index),
        audioBuffer,
        rootNote: index,
      })),
      state,
      target: { kind: 'multisample' },
      signal: controller.signal,
    });
  } catch (reason) {
    if ((reason as Error).name === 'AbortError') return true;
    return (reason as Error).message;
  }
  throw new Error('Apply was expected to stop at the aborted signal');
}
const range = (value: Partial<AutoSampleBudget>): AutoSampleBudget => ({
  purpose: 'range',
  notes: 24,
  sampleRate: 48_000,
  holdSeconds: 1,
  tailSeconds: LISTENING.tailSeconds,
  retained: { count: 0, bytes: 0 },
  checkBytes: 0,
  ...value,
});
/** The longest tail that is admitted, to a hundredth of a second. */
function longestTail(budget: AutoSampleBudget) {
  let tail = -1;
  for (let step = 0; step <= 1_700; step += 1)
    if (!autoSampleRefusal({ ...budget, tailSeconds: step / 100 })) tail = step / 100;
  return tail;
}

describe('capacity of an automatic run', () => {
  it('lets a full 24-note range start at 48 kHz stereo with the default settings', () => {
    expect(autoSampleRefusal(range({}))).toBeUndefined();
  });

  it.each([
    [48_000, 24],
    [48_000, 13],
    [96_000, 24],
    [96_000, 12],
    [96_000, 5],
  ])(
    'admits at %i Hz with %i notes only what Apply accepts, up to the limit',
    async (rate, notes) => {
      const budget = range({ sampleRate: rate, notes }),
        tail = longestTail(budget),
        longest = (tailSeconds: number) =>
          Array.from({ length: notes }, () =>
            buffer(autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds }), rate),
          );
      expect(tail).toBeGreaterThan(0);
      expect(await applies(longest(tail))).toBe(true);
      if (tail < 17) {
        expect(autoSampleRefusal({ ...budget, tailSeconds: tail + 0.01 })).toMatch(/Release tail/);
        expect(await applies(longest(tail + 0.02))).not.toBe(true);
      }
    },
  );

  it('refuses twice as early at 96 kHz as at 48 kHz', () => {
    expect(autoSampleRefusal(range({ sampleRate: 96_000 }))).toMatch(/96 kHz/);
    expect(autoSampleRefusal(range({ sampleRate: 96_000, notes: 12 }))).toBeUndefined();
    expect(autoSampleRefusal(range({ sampleRate: 96_000, notes: 13 }))).toMatch(/Release tail/);
  });

  it('names a tail that really is accepted', () => {
    const budget = range({ sampleRate: 96_000 }),
      named = /from 6 to ([\d.]+) seconds/.exec(autoSampleRefusal(budget)!);
    expect(named).not.toBeNull();
    expect(autoSampleRefusal({ ...budget, tailSeconds: Number(named![1]) })).toBeUndefined();
    expect(
      autoSampleRefusal({ ...budget, tailSeconds: Number(named![1]) + 0.2 }),
    ).not.toBeUndefined();
  });

  it('counts the takes in review as Apply does', async () => {
    const waiting = Array.from({ length: 10 }, () => buffer(15, 48_000)),
      budget = range({
        notes: 8,
        retained: { count: 10, bytes: waiting.reduce((sum, take) => sum + trayBytes(take), 0) },
      }),
      tail = longestTail(budget),
      takes = (tailSeconds: number) => [
        ...waiting,
        ...Array.from({ length: 8 }, () =>
          buffer(autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds }), 48_000),
        ),
      ];
    expect(tail).toBeGreaterThan(0);
    expect(await applies(takes(tail))).toBe(true);
    expect(await applies(takes(tail + 0.02))).not.toBe(true);
    expect(autoSampleRefusal({ ...budget, tailSeconds: 10 })).toMatch(/takes in review/);
  });

  it('counts the audio already in the project', async () => {
    const audioBuffer = buffer(200, 48_000),
      state: AppState = {
        ...initialState,
        multisampleFiles: [
          {
            audioBuffer,
            isLoaded: true,
            rootNote: 100,
            file: { size: audioBuffer.length * 8 } as File,
          } as unknown as MultisampleFile,
        ],
      },
      use = planProjectAudioCapacity(state.multisampleFiles, []),
      budget = range({
        notes: 10,
        project: {
          decodedBytes: use.decodedBytes,
          archiveBytes: use.projectedArchiveBytes,
          samples: use.sampleCount,
        },
      }),
      tail = longestTail(budget),
      takes = (tailSeconds: number) =>
        Array.from({ length: 10 }, () =>
          buffer(autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds }), 48_000),
        );
    expect(tail).toBeGreaterThan(0);
    expect(tail).toBeLessThan(longestTail(range({ notes: 10 })));
    expect(await applies(takes(tail), state)).toBe(true);
    expect(await applies(takes(tail + 0.02), state)).not.toBe(true);
  });

  it('does not charge a retry for the take it replaces when it is applied', () => {
    const old = trayBytes(buffer(20, 96_000)),
      full = range({
        notes: 1,
        sampleRate: 96_000,
        holdSeconds: 2,
        tailSeconds: 14,
        retained: { count: 5, bytes: 5 * old },
      });
    expect(autoSampleRefusal(full)).toMatch(/not enough space/);
    expect(autoSampleRefusal({ ...full, replacedBytes: old })).toBeUndefined();
  });

  it('reserves room for the sound check that stays in memory', () => {
    const budget = range({ notes: 1, tailSeconds: 6, retained: { count: 1, bytes: 230 * MiB } });
    expect(autoSampleRefusal({ ...budget, purpose: 'check' })).toBeUndefined();
    expect(autoSampleRefusal({ ...budget, purpose: 'check', checkBytes: 20 * MiB })).toMatch(
      /sound check/,
    );
  });

  it('refuses when the tray cannot hold the range', () => {
    expect(autoSampleRefusal(range({ notes: 2, retained: { count: 31, bytes: 31 * 32 } }))).toMatch(
      /review tray/,
    );
  });

  it('never plans for less than the recorder is allowed to record', () => {
    expect(autoSampleTakeSeconds({ holdSeconds: 0, tailSeconds: 0 })).toBe(2);
    expect(autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds: 17 })).toBe(20);
    expect(autoSampleTakeSeconds({ holdSeconds: 9, tailSeconds: 10.9 })).toBe(20);
  });
});
