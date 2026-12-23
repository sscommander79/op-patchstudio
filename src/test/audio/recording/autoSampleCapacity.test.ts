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
  readinessTimeoutSeconds: 2,
  retained: { count: 0, bytes: 0 },
  checkBytes: 0,
  ...value,
});
const takeSeconds = (tailSeconds: number) =>
  autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds, readinessTimeoutSeconds: 2 });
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
          Array.from({ length: notes }, () => buffer(takeSeconds(tailSeconds), rate));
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
        ...Array.from({ length: 8 }, () => buffer(takeSeconds(tailSeconds), 48_000)),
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
        Array.from({ length: 10 }, () => buffer(takeSeconds(tailSeconds), 48_000));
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

  it('leaves room for the sound check that stays in memory while Apply runs', async () => {
    // Three copies of every take plus the check have to fit in the same 256 MiB.
    const checkBytes = 24 * MiB,
      budget = range({ checkBytes }),
      tail = longestTail(budget),
      takes = (tailSeconds: number) =>
        Array.from({ length: 24 }, () => buffer(takeSeconds(tailSeconds), 48_000)),
      whileApplying = (tailSeconds: number) =>
        checkBytes +
        takes(tailSeconds).reduce((sum, take) => sum + 3 * take.length * 8 + 2 * 24, 0);
    expect(tail).toBeGreaterThan(0);
    expect(tail).toBeLessThan(longestTail(range({})));
    expect(await applies(takes(tail))).toBe(true);
    expect(whileApplying(tail)).toBeLessThanOrEqual(256 * MiB);
    expect(whileApplying(tail + 0.02)).toBeGreaterThan(256 * MiB);
  });

  it('still starts 24 default notes at 48 kHz after a sound check of the longest length', () => {
    const checkBytes = buffer(takeSeconds(LISTENING.tailSeconds), 48_000).length * 8;
    expect(autoSampleRefusal(range({ checkBytes }))).toBeUndefined();
  });

  it('reserves the time the input may take to become ready', () => {
    const budget = range({ readinessTimeoutSeconds: 10 }),
      named = /Audio readiness timeout from 10 to ([\d.]+) seconds/.exec(
        autoSampleRefusal(budget)!,
      );
    expect(named).not.toBeNull();
    const allowed = Number(named![1]);
    expect(allowed).toBeGreaterThanOrEqual(2);
    expect(autoSampleRefusal({ ...budget, readinessTimeoutSeconds: allowed })).toBeUndefined();
    expect(autoSampleRefusal({ ...budget, readinessTimeoutSeconds: allowed + 0.2 })).toBeDefined();
  });

  it('without a known rate refuses only what no supported rate allows', () => {
    const unknown = range({ sampleRate: undefined, tailSeconds: 10 });
    expect(autoSampleRefusal(range({ sampleRate: 44_100, tailSeconds: 10 }))).toBeDefined();
    expect(autoSampleRefusal(unknown)).toBeUndefined();
    expect(autoSampleRefusal({ ...unknown, sampleRate: 8_000 })).toBeUndefined();
    const full = { ...unknown, retained: { count: 1, bytes: 250 * MiB } };
    expect(autoSampleRefusal({ ...full, sampleRate: 8_000 })).toBeDefined();
    expect(autoSampleRefusal(full)).toMatch(/at any supported input rate/);
  });

  it('refuses when the tray cannot hold the range', () => {
    expect(autoSampleRefusal(range({ notes: 2, retained: { count: 31, bytes: 31 * 32 } }))).toMatch(
      /review tray/,
    );
  });

  it('never plans for less than the recorder is allowed to record', () => {
    const longest = (holdSeconds: number, tailSeconds: number, readinessTimeoutSeconds: number) =>
      autoSampleTakeSeconds({ holdSeconds, tailSeconds, readinessTimeoutSeconds });
    expect(longest(0, 0, 0.1)).toBe(LISTENING.takeOverheadSeconds);
    expect(longest(1, 6, 2)).toBe(9.5);
    expect(longest(1, 6, 10)).toBe(17.5);
    expect(longest(1, 17, 2)).toBe(20);
    expect(longest(9, 10.9, 0.1)).toBe(20);
  });
});
