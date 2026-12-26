import { describe, expect, it } from 'vitest';
import {
  SOUND_PLAN_LIMITS,
  programMessages,
  soundPlanProblems,
  type SoundPlan,
} from '../../../audio/recording/soundPlan';

const settings = {
  startNote: 48,
  endNote: 60,
  step: 6,
  velocity: 100,
  channel: 3,
  holdSeconds: 1,
  tailSeconds: 2,
  settleSeconds: 0.25,
  readinessTimeoutSeconds: 2,
};
type ProgramPlan = Extract<SoundPlan, { changeBy: 'program' }>;
const programs = (...sounds: ProgramPlan['sounds']): ProgramPlan => ({
  changeBy: 'program',
  loadingSeconds: SOUND_PLAN_LIMITS.usualLoadingSeconds,
  sounds,
});
const byHand = (...names: string[]): SoundPlan => ({
  changeBy: 'hand',
  sounds: names.map((name) => ({ name })),
});
const found = (plan: SoundPlan, changes: Partial<typeof settings> = {}) =>
  soundPlanProblems(plan, { ...settings, ...changes });

describe('the list of sounds', () => {
  it('accepts 2 to 16 named sounds and nothing else', () => {
    const names = Array.from({ length: 17 }, (_, index) => `Sound ${index + 1}`);
    expect(found(byHand(...names.slice(0, 2)))).toEqual([]);
    expect(found(byHand(...names.slice(0, 16)))).toEqual([]);
    for (const count of [0, 1, 17])
      expect(found(byHand(...names.slice(0, count)))).toEqual([
        { field: 'count', message: expect.stringMatching(/2 to 16 sounds/) },
      ]);
  });

  it('names the sound that has no name, too long a name or one the device cannot show', () => {
    expect(found(byHand('Bass', '  '))).toEqual([
      { sound: 1, field: 'name', message: 'Give sound 2 a name.' },
    ]);
    expect(found(byHand('Bass', 'x'.repeat(64)))).toEqual([]);
    expect(found(byHand('Bass', 'x'.repeat(65)))).toEqual([
      { sound: 1, field: 'name', message: expect.stringMatching(/sound 2 .*65 .*at most 64/i) },
    ]);
    expect(found(byHand('Bass', 'Bäss/1'))).toEqual([
      { sound: 1, field: 'name', message: expect.stringMatching(/ä \//) },
    ]);
    expect(found(byHand('Bass', '...'))).toEqual([
      { sound: 1, field: 'name', message: expect.stringMatching(/letter or a digit/) },
    ]);
  });

  it.each(['CON.Pad', 'aux', 'Com1'])('refuses %s, which the device would not show', (name) => {
    expect(found(byHand('Lead', name))).toEqual([
      { sound: 1, field: 'name', message: expect.stringMatching(`“${name}”.*reserve`) },
    ]);
    expect(found(byHand('Lead', `My ${name}`))).toEqual([]);
  });

  it('refuses names that differ only in case, spaces or a last dot', () => {
    for (const twin of ['bass one', 'Bass  One ', 'Bass One.'])
      expect(found(byHand('Bass One', 'Lead', twin))).toEqual([
        { sound: 2, field: 'name', message: expect.stringMatching(/sounds 1 and 3/i) },
      ]);
  });

  it.each([
    ['a non-breaking space', 'Warm\u00a0Pad'],
    ['more spaces than a name has room for', `Warm${' '.repeat(80)}Pad`],
    ['a tab and a line break', 'Warm\t\nPad'],
  ])('refuses a name that is another one but for %s', (_, twin) => {
    for (const names of [
      ['Warm Pad', twin],
      [twin, 'Warm Pad'],
    ])
      expect(found(byHand(...names))).toEqual([
        { sound: 1, field: 'name', message: expect.stringMatching(/sounds 1 and 2 .*same name/i) },
      ]);
    // And one that only begins like it is another one.
    expect(found(byHand('Warm', twin))).toEqual([]);
  });

  it('counts programs from 1 to 128 and banks from 0 to 127', () => {
    expect(found(programs({ name: 'A', program: 1 }, { name: 'B', program: 128 }))).toEqual([]);
    for (const program of [0, 129, 1.5, NaN])
      expect(found(programs({ name: 'A', program: 1 }, { name: 'B', program }))).toEqual([
        { sound: 1, field: 'program', message: expect.stringMatching(/1 to 128/) },
      ]);
    for (const field of ['bankMsb', 'bankLsb'] as const) {
      expect(
        found(
          programs({ name: 'A', program: 1, [field]: 0 }, { name: 'B', program: 1, [field]: 127 }),
        ),
      ).toEqual([]);
      for (const wrong of [-1, 128, 0.5])
        expect(
          found(
            programs(
              { name: 'A', program: 1, [field]: 3 },
              { name: 'B', program: 1, [field]: wrong },
            ),
          ),
        ).toEqual([{ sound: 1, field, message: expect.stringMatching(/0 to 127/) }]);
    }
  });

  it('refuses the same program twice, because both presets would hold one sound', () => {
    expect(
      found(
        programs({ name: 'A', program: 5 }, { name: 'B', program: 6 }, { name: 'C', program: 5 }),
      ),
    ).toEqual([{ sound: 2, field: 'program', message: expect.stringMatching(/“A” and “C”/) }]);
    expect(
      found(programs({ name: 'A', program: 5, bankMsb: 0 }, { name: 'B', program: 5, bankMsb: 1 })),
    ).toEqual([]);
  });

  it('refuses a bank for only some sounds: the others would stay in the bank before them', () => {
    expect(
      found(programs({ name: 'A', program: 5, bankMsb: 1 }, { name: 'B', program: 6 })),
    ).toEqual([
      { sound: 1, field: 'bankMsb', message: expect.stringMatching(/every sound or for none/) },
    ]);
    expect(
      found(
        programs(
          { name: 'A', program: 5, bankMsb: 1 },
          { name: 'B', program: 5, bankMsb: 1, bankLsb: 2 },
        ),
      ),
    ).toEqual([
      { sound: 0, field: 'bankLsb', message: expect.stringMatching(/every sound or for none/) },
    ]);
  });

  it('bounds the loading time, which only a program change has', () => {
    const plan = programs({ name: 'A', program: 1 }, { name: 'B', program: 2 });
    for (const loadingSeconds of [0, 0.5, SOUND_PLAN_LIMITS.mostLoadingSeconds])
      expect(found({ ...plan, loadingSeconds })).toEqual([]);
    for (const loadingSeconds of [-1, SOUND_PLAN_LIMITS.mostLoadingSeconds + 0.1, NaN, Infinity])
      expect(found({ ...plan, loadingSeconds })).toEqual([
        { field: 'loading', message: expect.stringMatching(/0 to 30 seconds/) },
      ]);
    expect(SOUND_PLAN_LIMITS.usualLoadingSeconds).toBe(2);
  });

  it('checks the range and the space that one sound needs', () => {
    expect(found(byHand('A', 'B'), { endNote: 40 })).toEqual([
      { field: 'range', message: expect.stringMatching(/lower note to a higher note/) },
    ]);
    expect(found(byHand('A', 'B'), { channel: 17 })).toEqual([
      { field: 'range', message: expect.stringMatching(/Channel/) },
    ]);
    // Twelve sounds need no more space than one, because each is saved before the next.
    const twelve = byHand(...Array.from({ length: 12 }, (_, index) => `S${index}`)),
      full = { startNote: 0, endNote: 23, step: 1, tailSeconds: 6 };
    expect(soundPlanProblems(twelve, { ...settings, ...full }, { sampleRate: 48_000 })).toEqual([]);
    expect(soundPlanProblems(twelve, { ...settings, ...full }, { sampleRate: 96_000 })).toEqual([
      { field: 'space', message: expect.stringMatching(/96 kHz.*Release tail/s) },
    ]);
    // What is in memory already counts.
    expect(
      soundPlanProblems(byHand('A', 'B'), settings, {
        retained: { count: 31, bytes: 0 },
      }),
    ).toEqual([
      { field: 'space', message: expect.stringMatching(/does not have room .*what was recorded/) },
    ]);
  });

  it('reports all problems at once', () => {
    expect(
      found(programs({ name: '', program: 0 }, { name: 'B', program: 200 })).map(
        ({ sound, field }) => [sound, field],
      ),
    ).toEqual([
      [0, 'name'],
      [0, 'program'],
      [1, 'program'],
    ]);
  });
});

describe('the messages that select a program', () => {
  it('sends the bank first and counts programs from 0', () => {
    expect(programMessages({ program: 1 }, 1)).toEqual([[0xc0, 0]]);
    expect(programMessages({ program: 128, bankMsb: 2, bankLsb: 7 }, 16)).toEqual([
      [0xbf, 0, 2],
      [0xbf, 32, 7],
      [0xcf, 127],
    ]);
    expect(programMessages({ program: 10, bankLsb: 0 }, 3)).toEqual([
      [0xb2, 32, 0],
      [0xc2, 9],
    ]);
  });
});
