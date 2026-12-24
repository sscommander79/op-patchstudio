import { describe, expect, it } from 'vitest';
import {
  distanceText,
  keyConflictText,
  moveToKeys,
  sharedDifference,
  wrongKey,
  wrongKeyText,
  type SentTake,
} from '../../utils/heardNoteCorrection';
import type { NoteComparison } from '../../utils/heardNote';

const label = (note: number) => `N${note}`;
/** A take of `sent` that sounds `semitones` away from it, or of which that is not known. */
function take(sent: number, semitones: number | 'unclear' | 'waiting', more: Partial<SentTake> = {}) {
  const comparison: NoteComparison | undefined =
    semitones === 'waiting'
      ? undefined
      : semitones === 'unclear'
        ? { kind: 'unclear' }
        : semitones
          ? { kind: 'different', heardNote: sent + semitones, semitones, cents: 0 }
          : { kind: 'same', heardNote: sent, cents: 0 };
  return { id: `t${sent}`, name: `MIDI ${sent}`, rootNote: sent, sentNote: sent, comparison, ...more };
} // prettier-ignore
const manual = (rootNote: number, name = 'Mine'): SentTake => ({ id: name, name, rootNote });

describe('the warning on one take', () => {
  it('names both notes only when the take surely sounds at another note than its key', () => {
    expect(wrongKey(take(60, -12))).toEqual({ sentNote: 60, heardNote: 48, semitones: -12 });
    for (const silent of [take(60, 0), take(60, 'unclear'), take(60, 'waiting'), manual(60)])
      expect(wrongKey(silent)).toBeUndefined();
  });
  it('is gone once the take is on the heard note, or the user chose a key', () => {
    expect(wrongKey(take(60, -12, { rootNote: 48 }))).toBeUndefined();
    expect(wrongKey(take(60, -12, { rootNote: 55, keyChosen: true }))).toBeUndefined();
    expect(wrongKey(take(60, -12, { keyChosen: true }))).toBeUndefined();
  });
  it('comes back when a retry sounds different on the key that was corrected', () => {
    const again = take(60, 0, { rootNote: 48 });
    expect(wrongKeyText(wrongKey(again)!, 48, label)).toBe(
      'N60 was sent and this take sounds like it, but the take is on N48.',
    );
    const other = take(60, 12, { rootNote: 48 });
    expect(wrongKeyText(wrongKey(other)!, 48, label)).toBe(
      'N60 was sent, but this take sounds like N72, 1 octave higher. The take is on N48.',
    );
  });
  it.each([
    [-12, '1 octave lower'],
    [24, '2 octaves higher'],
    [1, '1 semitone higher'],
    [-7, '7 semitones lower'],
    [-13, '1 octave and 1 semitone lower'],
    [26, '2 octaves and 2 semitones higher'],
  ])('tells %i semitones as "%s"', (semitones, text) => {
    expect(distanceText(semitones)).toBe(text);
  });
});

describe('the difference that a whole run shares', () => {
  it('moves every take that is still on its sent note, also without an answer', () => {
    expect(
      sharedDifference([take(48, -12), take(60, -12), take(72, 'unclear'), manual(5)]),
    ).toEqual({
      semitones: -12,
      sure: 2,
      moving: ['t48', 't60', 't72'],
      unanswered: 1,
      staying: 0,
    });
  });
  it('is not claimed without at least two that agree, or against one that does not', () => {
    expect(sharedDifference([])).toBeUndefined();
    expect(sharedDifference([take(48, -12), take(60, 'unclear')])).toBeUndefined();
    expect(sharedDifference([take(48, -12), take(60, -12), take(72, 0)])).toBeUndefined();
    expect(sharedDifference([take(48, -12), take(60, -12), take(72, -24)])).toBeUndefined();
    expect(sharedDifference([take(48, 0), take(60, 0)])).toBeUndefined();
  });
  it('waits until every take was judged', () => {
    expect(
      sharedDifference([take(48, -12), take(60, -12), take(72, 'waiting')]),
    ).toBeUndefined();
  }); // prettier-ignore
  it('leaves keys that the user chose, and takes that are corrected already', () => {
    const takes = [
      take(48, -12, { rootNote: 36 }),
      take(60, -12, { rootNote: 59, keyChosen: true }),
      take(66, -12, { keyChosen: true }),
      take(72, -12),
      take(84, 'unclear'),
    ];
    expect(sharedDifference(takes)).toMatchObject({ moving: ['t72', 't84'], staying: 2 });
  });
  it('is not offered beside the correction of a single take, nor when nothing is left', () => {
    const done = take(48, -12, { rootNote: 36 });
    expect(sharedDifference([done, take(60, -12)])).toBeUndefined();
    expect(sharedDifference([done, take(60, -12, { rootNote: 48 })])).toBeUndefined();
    expect(
      sharedDifference([done, take(60, -12, { rootNote: 48 }), take(72, 'unclear')]),
    ).toMatchObject({ moving: ['t72'], unanswered: 1 });
  });
});

describe('giving takes another key', () => {
  const run = [take(48, -12), take(60, -12), take(72, -12)],
    down = new Map(run.map(({ id, rootNote }) => [id, rootNote - 12]));
  const roots = (result: ReturnType<typeof moveToKeys>) =>
    'takes' in result ? result.takes.map(({ rootNote }) => rootNote) : result.conflict;

  it('lets a run pass over its own old keys', () => {
    expect(roots(moveToKeys(run, down, []))).toEqual([36, 48, 60]);
    const up = new Map(run.map(({ id, rootNote }) => [id, rootNote + 12]));
    expect(roots(moveToKeys(run, up, []))).toEqual([60, 72, 84]);
  });
  it('keeps everything else about a take, and the name unless it only told the key', () => {
    const named = [take(48, -12), take(60, -12, { name: 'Bass' })],
      result = moveToKeys(named, down, []);
    expect(result).toEqual({
      takes: [
        { ...named[0], rootNote: 36, name: 'MIDI 36' },
        { ...named[1], rootNote: 48 },
      ],
    });
    expect(named[0].rootNote).toBe(48);
  });
  it('refuses all of it for a key that another take has', () => {
    const result = moveToKeys([...run, manual(36, 'Kick')], down, []);
    expect(result).toEqual({
      conflict: { reason: 'occupied', take: 'MIDI 48', rootNote: 36, by: 'Kick', where: 'review' },
    });
    expect(keyConflictText((result as { conflict: never }).conflict, label)).toBe(
      'Nothing was changed. “MIDI 48” would go to N36, and “Kick” in review already uses that key.',
    );
    // One take of a run cannot go where the next one still is.
    expect(moveToKeys(run, new Map([['t60', 48]]), [])).toMatchObject({
      conflict: { take: 'MIDI 60', by: 'MIDI 48' },
    });
  });
  it('refuses all of it for a key in the project, but not for an excluded zone', () => {
    const zone = { rootNote: 60, name: 'Piano.wav' };
    expect(moveToKeys(run, down, [zone])).toEqual({
      conflict: {
        reason: 'occupied',
        take: 'MIDI 72',
        rootNote: 60,
        by: 'Piano.wav',
        where: 'project',
      },
    });
    expect(roots(moveToKeys(run, down, [{ ...zone, included: false }]))).toEqual([36, 48, 60]);
  });
  it.each([
    [5, -12],
    [120, 12],
  ])('refuses all of it when %i would leave the MIDI range', (sent, semitones) => {
    const takes = [take(60, semitones), take(sent, semitones)],
      keys = new Map(takes.map(({ id, rootNote }) => [id, rootNote + semitones])),
      result = moveToKeys(takes, keys, []);
    expect(result).toMatchObject({ conflict: { reason: 'outside', rootNote: sent + semitones } });
    expect(keyConflictText((result as { conflict: never }).conflict, label)).toMatch(/0 to 127/);
  });
  it('is not stopped by a conflict that was there before and does not concern the take', () => {
    const twice = [manual(20, 'One'), manual(20, 'Two'), ...run];
    expect(roots(moveToKeys(twice, down, []))).toEqual([20, 20, 36, 48, 60]);
  });
});
