import { describe, expect, it } from 'vitest';
import {
  autoSampleRefusal,
  autoSampleTakeSeconds,
  type AutoSampleBudget,
  type ProjectAudioUse,
} from '../../../audio/recording/autoSampleCapacity';
import { validateCaptureOptions } from '../../../audio/recording/captureCore';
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
  // Every fewer number of notes can be had here by a larger step.
  range: { startNote: 48, endNote: 48 + (value.notes ?? 24) - 1, step: 1 },
  sampleRate: 48_000,
  holdSeconds: 1,
  tailSeconds: LISTENING.tailSeconds,
  retained: { count: 0, bytes: 0 },
  checkBytes: 0,
  ...value,
});
const takeSeconds = (tailSeconds: number) => autoSampleTakeSeconds({ holdSeconds: 1, tailSeconds });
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
    expect(autoSampleRefusal({ ...budget, tailSeconds: 10 })).toMatch(/what was recorded/);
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
      /test note/,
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

  it('checks no bytes until the real rate is known, unless there is no room at any rate', () => {
    const unknown = range({ sampleRate: undefined, tailSeconds: 10 });
    expect(autoSampleRefusal(range({ sampleRate: 44_100, tailSeconds: 10 }))).toBeDefined();
    expect(autoSampleRefusal(unknown)).toBeUndefined();
    expect(autoSampleRefusal({ ...unknown, sampleRate: 8_000 })).toBeUndefined();
    const nearlyFull = { ...unknown, retained: { count: 1, bytes: 160 * MiB } };
    expect(autoSampleRefusal({ ...nearlyFull, sampleRate: 8_000 })).toBeDefined();
    expect(autoSampleRefusal(nearlyFull)).toBeUndefined();
    const full = { ...unknown, retained: { count: 1, bytes: 256 * MiB } };
    expect(autoSampleRefusal(full)).toMatch(
      /not enough space.*whatever the input rate\. Remove what was recorded first\. /,
    );
    expect(autoSampleRefusal({ ...unknown, notes: 32, retained: full.retained })).toMatch(
      /no room for/,
    );
  });

  it('promises no way out while the rate is unknown', () => {
    const defaults = { ...range({}), sampleRate: undefined },
      take = trayBytes(buffer(3, 96_000));
    for (const count of [9, 10, 31, 32])
      for (const samples of [0, 230, 256]) {
        const refusal = autoSampleRefusal({
          ...defaults,
          retained: { count, bytes: count * take },
          project: { decodedBytes: samples * MiB * 0.1, archiveBytes: 0, samples },
        });
        expect(refusal).toMatch(/checked once the audio input is open\.$/);
        expect(refusal).toContain(`there are ${count} now`);
        expect(refusal).not.toMatch(/at a time|raising|lower|remove/i);
      }
    // The first way out it used to promise, 23 notes, is refused as soon as the rate is known.
    const promised = { ...defaults, notes: 23, retained: { count: 9, bytes: 9 * take } };
    expect(autoSampleRefusal(promised)).toBeUndefined();
    expect(autoSampleRefusal({ ...promised, sampleRate: 96_000 })).toMatch(/not enough space/);
    expect(
      autoSampleRefusal({
        ...defaults,
        notes: 1,
        project: { decodedBytes: 0, archiveBytes: 0, samples: 256 },
      }),
    ).toMatch(/at most 256 samples, and there are 256 now/);
  });

  describe('replaying every suggestion through the same check', () => {
    const project = (seconds: number): ProjectAudioUse => ({
      decodedBytes: seconds * 48_000 * 8,
      archiveBytes: seconds * 48_000 * 8 * 2,
      samples: seconds ? 4 : 0,
    });
    const inReview = (count: number, seconds: number) => ({
      count,
      bytes: count * trayBytes(buffer(seconds, 48_000)),
    });
    const none = { count: 0, bytes: 0 };
    /** Follows one piece of advice, as the user would. */
    function follow(advice: string, budget: AutoSampleBudget): AutoSampleBudget {
      const next = { ...budget },
        used = budget.project ?? project(0);
      let understood = false;
      const read = (pattern: RegExp, apply: (match: RegExpExecArray) => void) => {
        const match = pattern.exec(advice);
        if (!match) return;
        understood = true;
        apply(match);
      };
      read(/Release tail from ([\d.]+) to ([\d.]+)/, ([, from, to]) => {
        expect(Number(from)).toBe(budget.tailSeconds);
        next.tailSeconds = Number(to);
      });
      read(/Hold duration from ([\d.]+) to ([\d.]+)/, ([, from, to]) => {
        expect(Number(from)).toBe(budget.holdSeconds);
        next.holdSeconds = Number(to);
      });
      read(/at most (\d+) at a time/, ([, most]) => (next.notes = Number(most)));
      read(/remove .*what was recorded/i, () => {
        next.retained = none;
        next.replacedBytes = undefined;
      });
      read(/(remove|and) audio from the project/i, () => (next.project = project(0)));
      if (/add or remove/i.test(advice)) {
        const added = {
          ...next,
          project: {
            decodedBytes: used.decodedBytes + budget.retained.bytes / 2,
            archiveBytes: used.archiveBytes + budget.retained.bytes,
            samples: used.samples + budget.retained.count,
          },
        };
        expect(autoSampleRefusal(added), `adding: ${advice}`).toBeUndefined();
      }
      expect(understood, advice).toBe(true);
      return next;
    }
    const cases: AutoSampleBudget[] = [];
    for (const sampleRate of [44_100, 48_000, 96_000])
      for (const notes of [1, 7, 24])
        for (const [holdSeconds, tailSeconds] of [
          [1, 6],
          [10, 0],
          [17.9, 0.05],
          [2.35, 17.25],
          [9.9, 10],
        ])
          for (const retained of [none, inReview(4, 20), inReview(9, 18), inReview(31, 2)])
            for (const used of [0, 200, 340, 1_000])
              for (const purpose of ['range', 'check'] as const)
                cases.push(
                  range({
                    sampleRate,
                    notes: purpose === 'check' ? 1 : notes,
                    holdSeconds,
                    tailSeconds,
                    retained,
                    project: project(used),
                    purpose,
                    checkBytes: purpose === 'range' ? 3 * MiB : 0,
                  }),
                );

    it('finds each of them accepted', () => {
      const kinds = new Set<string>();
      let refused = 0;
      for (const budget of cases) {
        const refusal = autoSampleRefusal(budget);
        if (!refusal) continue;
        refused += 1;
        // After the reason: one or more ways out, separated by ", or".
        const advice = refusal
          .slice(refusal.search(/\. [A-Z]/) + 2)
          .replace(/\.$/, '')
          .split(', or ');
        for (const step of advice) {
          kinds.add(step.replace(/[\d.]+/g, '#').toLowerCase());
          expect(
            autoSampleRefusal(follow(step, budget)),
            `${step} for ${JSON.stringify(budget)}`,
          ).toBeUndefined();
        }
      }
      expect(refused).toBeGreaterThan(200);
      expect([...kinds].sort()).toEqual([
        'add or remove what was recorded',
        'lower hold duration from # to # seconds',
        'lower hold duration from # to # seconds and release tail from # to # seconds',
        'lower release tail from # to # seconds',
        'record at most # at a time by raising note step',
        'remove audio from the project',
        'remove audio from the project, and lower hold duration from # to # seconds',
        'remove audio from the project, and lower hold duration from # to # seconds and release tail from # to # seconds',
        'remove audio from the project, and lower release tail from # to # seconds',
        'remove what was recorded',
        'remove what was recorded and audio from the project',
        'remove what was recorded and audio from the project, and lower hold duration from # to # seconds',
        'remove what was recorded and audio from the project, and lower hold duration from # to # seconds and release tail from # to # seconds',
        'remove what was recorded and audio from the project, and lower release tail from # to # seconds',
      ]);
    });

    it('judges short holds and tails together, and never leaves out a second step', () => {
      const waysOut = (budget: AutoSampleBudget) => {
        const refusal = autoSampleRefusal(budget)!;
        return refusal
          .slice(refusal.search(/\. [A-Z]|\.$/) + 2)
          .replace(/\.$/, '')
          .split(', or ')
          .filter(Boolean);
      };
      let refused = 0,
        together = 0;
      for (const [holdSeconds, tailSeconds] of [
        [0.9, 0.9],
        [0.3, 1.2],
        [0.05, 2],
        [2, 0.1],
        [0.5, 0],
        [0.4, 0.05],
      ])
        for (const notes of [1, 12, 24])
          for (const sampleRate of [48_000, 96_000])
            for (let used = 0; used <= 340; used += 4)
              for (const retained of [none, inReview(1, 160)]) {
                const budget = range({
                  sampleRate,
                  notes,
                  holdSeconds,
                  tailSeconds,
                  retained,
                  project: project(used),
                });
                if (!autoSampleRefusal(budget)) continue;
                refused += 1;
                for (const step of waysOut(budget)) {
                  const next = follow(step, budget);
                  expect(
                    autoSampleRefusal(next),
                    `${step} for ${JSON.stringify(budget)}`,
                  ).toBeUndefined();
                  if (/Lower/i.test(step)) {
                    expect(next.holdSeconds + next.tailSeconds).toBeGreaterThan(0.499);
                    expect(next.holdSeconds).toBeGreaterThan(0);
                    if (next.holdSeconds < 0.5 && next.holdSeconds < holdSeconds) together += 1;
                  }
                }
              }
      // Too much in every way: what is in the way goes first, and the rest is still too much.
      for (const sampleRate of [48_000, 96_000]) {
        const budget = range({
            sampleRate,
            holdSeconds: 0.5,
            tailSeconds: 0,
            checkBytes: sampleRate === 96_000 ? 200 * MiB : 230 * MiB,
            retained: inReview(1, 60),
            project: project(330),
          }),
          [step, ...others] = waysOut(budget);
        expect(others).toEqual([]);
        expect(step).toMatch(/^Remove what was recorded and audio.*, and record at most \d+ at/);
        expect(autoSampleRefusal(follow(step, budget))).toBeUndefined();
        expect(waysOut({ ...budget, range: undefined })).toEqual([]);
      }
      expect(refused).toBeGreaterThan(100);
      expect(together).toBeGreaterThan(0);
    });

    it('accepts the lowered settings of a retry too', () => {
      const retained = inReview(14, 18),
        budget = range({
          sampleRate: 96_000,
          notes: 1,
          tailSeconds: 17,
          retained,
          replacedBytes: retained.bytes / 14,
        }),
        refusal = autoSampleRefusal(budget)!;
      expect(refusal).toMatch(/^There is not enough space to record and add this note/);
      expect(autoSampleRefusal(follow(refusal.split(', or ')[0], budget))).toBeUndefined();
    });
  });

  it.each([
    ['a range', 24, 1, LISTENING.tailSeconds],
    ['a held note without a tail', 24, 6, 0],
    ['a hold that is short already', 24, 0.2, LISTENING.tailSeconds],
  ])('never suggests a take too short to hold a note, for %s', (_what, notes, hold, tail) => {
    const refusal = autoSampleRefusal(
      range({
        notes,
        holdSeconds: hold,
        tailSeconds: tail,
        sampleRate: 96_000,
        project: { decodedBytes: 96_000_000, archiveBytes: 192_000_000, samples: 10 },
      }),
    );
    expect(refusal).toMatch(/not enough space.*Record at most \d+ at a time/);
    expect(refusal).not.toMatch(/lower (Release|Hold)/i);
  });

  describe('advice about the range', () => {
    const tooLong = (startNote: number, endNote: number, step: number) => {
      const notes = Math.floor((endNote - startNote) / step) + 1;
      return range({
        notes,
        range: { startNote, endNote, step },
        sampleRate: 96_000,
        holdSeconds: 1,
        tailSeconds: 15,
        // Leaves room for one note, but not for two.
        retained: { count: 1, bytes: 130 * MiB },
      });
    };
    it.each([
      [0, 127, 127],
      [0, 127, 64],
    ])('names Highest note when no step gives few enough notes (%i to %i, step %i)', (...notes) => {
      const refusal = autoSampleRefusal(tooLong(...notes));
      expect(refusal).toMatch(/record at most 1 at a time by lowering Highest note/);
      expect(refusal).not.toMatch(/Note step/);
    });
    it('names the number of pads for a drum kit, where that is a setting', () => {
      const refusal = autoSampleRefusal({ ...tooLong(0, 126, 64), range: 'pads' });
      expect(refusal).toMatch(/record at most 1 at a time by lowering Number of pads/);
      expect(refusal).not.toMatch(/Note step|Highest note/);
    });
    it('names the pads that can be left out for a drum kit, where they are chosen', () => {
      const refusal = autoSampleRefusal({ ...tooLong(0, 126, 64), range: 'chosen-pads' });
      expect(refusal).toMatch(/record at most 1 at a time by leaving pads out/);
      expect(refusal).not.toMatch(/Note step|Highest note|Number of pads/);
    });
    it('names Note step when a larger one is enough', () => {
      expect(autoSampleRefusal(tooLong(0, 126, 64))).toMatch(
        /record at most 1 at a time by raising Note step/,
      );
    });
    it('gives none for notes that do not come from the range settings', () => {
      expect(autoSampleRefusal({ ...tooLong(0, 126, 64), range: undefined })).not.toMatch(
        /at a time/,
      );
    });
  });

  describe('adding the takes in review first', () => {
    // Too much in review to record one more, but not too much for the project.
    const crowded = (count: number, freeZones?: number) =>
      autoSampleRefusal(
        range({
          notes: 1,
          sampleRate: 96_000,
          tailSeconds: 15,
          retained: { count, bytes: 180 * MiB },
          freeZones,
        }),
      );
    it.each([
      ['18 zones and 6 takes', 6, 6],
      ['23 zones and 1 take', 1, 1],
      ['20 zones and 6 takes', 6, 4],
    ])('is not suggested with %s', (_what, count, freeZones) => {
      const refusal = crowded(count, freeZones);
      expect(refusal).toMatch(/remove what was recorded/i);
      expect(refusal).not.toMatch(/add or remove/i);
    });
    it.each([
      ['17 zones and 6 takes', 6, 7],
      ['an unknown number of zones', 6, undefined],
    ])('is suggested with %s', (_what, count, freeZones) => {
      expect(crowded(count, freeZones)).toMatch(/add or remove what was recorded/i);
    });
  });

  describe('a full tray', () => {
    const project = { decodedBytes: 0, archiveBytes: 0, samples: 0 },
      full = (value: Partial<AutoSampleBudget> = {}) =>
        range({ notes: 1, retained: { count: 32, bytes: 32 * 32 }, project, ...value });
    it.each([undefined, 48_000])('has room for the retry of one of its takes at %s Hz', (rate) => {
      expect(autoSampleRefusal(full({ sampleRate: rate, replacedBytes: 32 }))).toBeUndefined();
      expect(autoSampleRefusal(full({ sampleRate: rate }))).toMatch(/no room for/);
      // One take gives its place to one take, not to two.
      expect(autoSampleRefusal(full({ sampleRate: rate, replacedBytes: 32, notes: 2 }))).toMatch(
        /no room for/,
      );
    });
    it('has room for a test note', () => {
      expect(autoSampleRefusal(full({ purpose: 'check' }))).toBeUndefined();
    });
    it('counts a retry once in a full project too', () => {
      const one = {
        retained: { count: 1, bytes: 32 },
        project: { ...project, samples: 255 },
      };
      expect(autoSampleRefusal(full({ ...one, replacedBytes: 32 }))).toBeUndefined();
      expect(autoSampleRefusal(full(one))).toMatch(/project does not have room/);
      expect(
        autoSampleRefusal(
          full({ ...one, replacedBytes: 32, project: { ...project, samples: 256 } }),
        ),
      ).toMatch(/project does not have room/);
    });
    it('keeps the replaced take in memory until the retry has succeeded', () => {
      const long = trayBytes(buffer(20, 96_000)),
        // Applying does not need the replaced take, so only recording can run out of space for it.
        retry = (replacedBytes: number) =>
          autoSampleRefusal(
            full({
              sampleRate: 96_000,
              tailSeconds: 17,
              retained: { count: 5, bytes: 4 * long + replacedBytes },
              replacedBytes,
            }),
          );
      expect(retry(2 * long)).toBeUndefined();
      expect(retry(3 * long)).toMatch(/not enough space/);
    });
  });

  it('refuses when the tray cannot hold the range', () => {
    expect(autoSampleRefusal(range({ notes: 2, retained: { count: 31, bytes: 31 * 32 } }))).toMatch(
      /no room for/,
    );
  });

  it('never plans for less than the recorder is allowed to record', () => {
    const longest = (holdSeconds: number, tailSeconds: number) =>
      autoSampleTakeSeconds({ holdSeconds, tailSeconds });
    expect(longest(0, 0)).toBe(LISTENING.takeOverheadSeconds);
    expect(longest(1, 6)).toBe(9);
    expect(longest(1, 17)).toBe(20);
    // The longest settings that are accepted; the recorder must take that as well.
    expect(longest(9, 10.9)).toBeCloseTo(21.9, 6);
    const options = { mode: 'manual', sampleRate: 96_000, channels: 2 } as const;
    expect(() =>
      validateCaptureOptions({ ...options, maxSeconds: longest(9, 10.9) }),
    ).not.toThrow();
  });
});
