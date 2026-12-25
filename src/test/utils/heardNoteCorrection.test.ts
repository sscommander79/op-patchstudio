import { describe, expect, it } from 'vitest';
import {
  believedComparison,
  correctionKeys,
  distanceText,
  keyConflictText,
  makeRoom,
  moveToKeys,
  notesText,
  sharedDifferences,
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
/** Of takes that all belong to one run. */
const shared = (takes: SentTake[]) => sharedDifferences(takes)[0];

describe('what a take counts as sounding at', () => {
  it('is what was heard, but nothing when an earlier sound was still ringing', () => {
    const heard: NoteComparison = { kind: 'different', heardNote: 48, semitones: -12, cents: 0 };
    for (const diagnostics of [undefined, [], ['tail-cut', 'input-paused'] as const]) {
      expect(believedComparison(diagnostics, heard)).toBe(heard);
      expect(believedComparison(diagnostics, undefined)).toBeUndefined();
    }
    // Also before anybody has listened, so nobody has to.
    for (const known of [heard, undefined])
      expect(believedComparison(['tail-cut', 'previous-sound'], known)).toEqual({
        kind: 'unclear',
      });
  });
});

describe('the warning on one take', () => {
  it('names both notes only when the take surely sounds at another note than its key', () => {
    expect(wrongKey(take(60, -12))).toEqual({ sentNote: 60, heardNote: 48, semitones: -12 });
    for (const silent of [take(60, 0), take(60, 'unclear'), take(60, 'waiting'), manual(60)])
      expect(wrongKey(silent)).toBeUndefined();
  });
  it('is gone once the take is on the heard note, or the user chose a key', () => {
    expect(wrongKey(take(60, -12, { rootNote: 48 }))).toBeUndefined();
    expect(wrongKey(take(60, -12, { rootNote: 55, keyChosen: 'now' }))).toBeUndefined();
    expect(wrongKey(take(60, -12, { keyChosen: 'now' }))).toBeUndefined();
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
    expect(shared([take(48, -12), take(60, -12), take(72, 'unclear'), manual(5)])).toEqual({
      semitones: -12,
      notes: [48, 60, 72],
      sure: 2,
      moving: ['t48', 't60', 't72'],
      unanswered: 1,
      staying: 0,
    });
  });
  it('is not claimed without at least two that agree, or against one that does not', () => {
    expect(shared([])).toBeUndefined();
    expect(shared([take(48, -12), take(60, 'unclear')])).toBeUndefined();
    expect(shared([take(48, -12), take(60, -12), take(72, 0)])).toBeUndefined();
    expect(shared([take(48, -12), take(60, -12), take(72, -24)])).toBeUndefined();
    expect(shared([take(48, 0), take(60, 0)])).toBeUndefined();
  });
  it('waits until every take was judged', () => {
    expect(
      shared([take(48, -12), take(60, -12), take(72, 'waiting')]),
    ).toBeUndefined();
  }); // prettier-ignore
  it('leaves keys that the user chose, and takes that are corrected already', () => {
    const takes = [
      take(48, -12, { rootNote: 36 }),
      take(60, -12, { rootNote: 59, keyChosen: 'now' }),
      take(66, -12, { keyChosen: 'before' }),
      take(72, -12),
      take(84, 'unclear'),
    ];
    expect(shared(takes)).toMatchObject({ moving: ['t72', 't84'], staying: 2 });
  });
  it('is not offered beside the correction of a single take, nor when nothing is left', () => {
    const done = take(48, -12, { rootNote: 36 });
    expect(shared([done, take(60, -12)])).toBeUndefined();
    expect(shared([done, take(60, -12, { rootNote: 48 })])).toBeUndefined();
    expect(shared([done, take(60, -12, { rootNote: 48 }), take(72, 'unclear')])).toMatchObject({
      moving: ['t72'],
      unanswered: 1,
    });
  });
});

describe('giving takes another key', () => {
  const run = [take(48, -12), take(60, -12), take(72, -12)],
    down = new Map(run.map(({ id, rootNote }) => [id, rootNote - 12]));
  const roots = (result: ReturnType<typeof moveToKeys>) =>
    'takes' in result ? result.takes.map(({ rootNote }) => rootNote) : result.conflict;

  it('lets a run pass over its own old keys', () => {
    expect(roots(moveToKeys(run, down, [], label))).toEqual([36, 48, 60]);
    const up = new Map(run.map(({ id, rootNote }) => [id, rootNote + 12]));
    expect(roots(moveToKeys(run, up, [], label))).toEqual([60, 72, 84]);
  });
  it('keeps everything else about a take, and the name unless it only told the key', () => {
    const named = [take(48, -12), take(60, -12, { name: 'Bass' })],
      result = moveToKeys(named, down, [], label);
    expect(result).toEqual({
      takes: [
        { ...named[0], rootNote: 36, name: 'N36', nameGiven: 'app', provisional: false },
        { ...named[1], rootNote: 48, provisional: false },
      ],
    });
    expect(named[0].rootNote).toBe(48);
  });
  it.each<[string, Partial<SentTake>, string]>([
    ['the app gave', { name: 'C3', nameGiven: 'app' }, 'N48'],
    ['the app gave, whatever it is', { name: 'Recording 2', nameGiven: 'app' }, 'N48'],
    ['is from before names were marked and only told the key', { name: 'MIDI 60' }, 'N48'],
    ['is from before and says something else', { name: 'C3' }, 'C3'],
    ['the user gave', { name: 'Bass', nameGiven: 'user' }, 'Bass'],
    ['the user gave, also when it looks like a key', { name: 'MIDI 60', nameGiven: 'user' }, 'MIDI 60'],
    ['the user gave, also when it is a note', { name: 'N60', nameGiven: 'user' }, 'N60'],
  ])('with a name that %s', (_, more, name) => {
    const { takes } = moveToKeys([take(60, -12, more)], new Map([['t60', 48]]), [], label) as {
      takes: SentTake[];
    };
    expect(takes[0]).toMatchObject({ name, rootNote: 48 });
    // It can be corrected again, and the mark still tells who gave it.
    if (more.nameGiven) expect(takes[0].nameGiven).toBe(more.nameGiven);
  }); // prettier-ignore
  it('refuses all of it for a key that another take has', () => {
    const result = moveToKeys([...run, manual(36, 'Kick')], down, [], label);
    expect(result).toEqual({
      conflict: { reason: 'occupied', take: 'MIDI 48', rootNote: 36, by: 'Kick', where: 'review' },
    });
    expect(keyConflictText((result as { conflict: never }).conflict, label)).toBe(
      'Nothing was changed. “MIDI 48” would go to N36, and “Kick” in review already uses that key.',
    );
    // One take of a run cannot go where the next one still is.
    expect(moveToKeys(run, new Map([['t60', 48]]), [], label)).toMatchObject({
      conflict: { take: 'MIDI 60', by: 'MIDI 48' },
    });
  });
  it('refuses all of it for a key in the project, but not for an excluded zone', () => {
    const zone = { rootNote: 60, name: 'Piano.wav' };
    expect(moveToKeys(run, down, [zone], label)).toEqual({
      conflict: {
        reason: 'occupied',
        take: 'MIDI 72',
        rootNote: 60,
        by: 'Piano.wav',
        where: 'project',
      },
    });
    expect(roots(moveToKeys(run, down, [{ ...zone, included: false }], label))).toEqual([
      36, 48, 60,
    ]);
  });
  it.each([
    [5, -12],
    [120, 12],
  ])('refuses all of it when %i would leave the MIDI range', (sent, semitones) => {
    const takes = [take(60, semitones), take(sent, semitones)],
      keys = new Map(takes.map(({ id, rootNote }) => [id, rootNote + semitones])),
      result = moveToKeys(takes, keys, [], label);
    expect(result).toMatchObject({ conflict: { reason: 'outside', rootNote: sent + semitones } });
    expect(keyConflictText((result as { conflict: never }).conflict, label)).toMatch(/0 to 127/);
  });
  it('is not stopped by a conflict that was there before and does not concern the take', () => {
    const twice = [manual(20, 'One'), manual(20, 'Two'), ...run];
    expect(roots(moveToKeys(twice, down, [], label))).toEqual([20, 20, 36, 48, 60]);
  });
  it('checks a key that a take is on already, too', () => {
    // After a trim the take only has to be confirmed, but something else can be there by now.
    const open = take(60, 0, { keyOpen: true });
    expect(moveToKeys([open], new Map([['t60', 60]]), [{ rootNote: 60 }], label)).toMatchObject({
      conflict: { reason: 'occupied', where: 'project' },
    });
  });
  it('lets a provisional key make room, which nobody chose', () => {
    const waiting = take(40, 'unclear', { rootNote: 36, provisional: true, keyOpen: true }),
      result = moveToKeys([...run, waiting], down, [], label);
    expect(roots(result)).toEqual([36, 48, 60, 35]);
    expect(makeRoom([waiting, manual(36), manual(35)], [{ rootNote: 37 }])[0].rootNote).toBe(34);
    expect(makeRoom([waiting], [{ rootNote: 36, included: false }])[0]).toBe(waiting);
  });
});

describe('takes of more than one run', () => {
  const low = [take(48, -12, { run: 1 }), take(60, -12, { run: 1 })],
    right = [take(84, 'unclear', { run: 2 })],
    high = [take(50, 24, { run: 3 }), take(52, 24, { run: 3 }), take(54, 'unclear', { run: 3 })];

  it('are judged apart, so neither hides nor moves the other', () => {
    expect(sharedDifferences([...low, ...right])).toMatchObject([
      { run: 1, notes: [48, 60], moving: ['t48', 't60'], unanswered: 0 },
    ]);
    expect(sharedDifferences([...low, take(84, 0, { run: 2 })])).toHaveLength(1);
    expect(sharedDifferences([...low, ...high])).toMatchObject([
      { run: 1, semitones: -12 },
      { run: 3, semitones: 24, notes: [50, 52, 54], unanswered: 1 },
    ]);
    // A run that is still being judged does not hold up the other.
    expect(sharedDifferences([...low, take(84, 'waiting', { run: 2 })])).toHaveLength(1);
  });
  it('are corrected apart', () => {
    const all = [...low, ...right, ...high];
    expect(correctionKeys(all, { run: 3 })).toEqual(
      new Map([
        ['t50', 74],
        ['t52', 76],
        ['t54', 78],
      ]),
    );
    expect(correctionKeys(all, { run: 2 })).toBeUndefined();
  });
  it('are told by their notes', () => {
    const text = (...notes: number[]) => notesText(notes, label);
    expect(text(1)).toBe('N1');
    expect(text(1, 2)).toBe('N1 and N2');
    expect(text(1, 2, 3)).toBe('N1, N2 and N3');
    expect(text(1, 2, 3, 4, 5)).toBe('N1 to N5');
  });
});

describe('the keys that a correction gives', () => {
  it('come from the sent note, wherever each take of the run is now', () => {
    const takes = [
      take(48, 12, { rootNote: 60 }),
      take(60, 12, { rootNote: 61, provisional: true, keyOpen: true }),
      take(72, 12),
      // A provisional key can be the right one by chance. It still has to be given.
      take(73, 12, { rootNote: 85, provisional: true, keyOpen: true }),
    ];
    const keys = correctionKeys(takes, { run: undefined })!;
    expect([...keys]).toEqual([
      ['t60', 72],
      ['t72', 84],
      ['t73', 85],
    ]);
    const result = moveToKeys(takes, keys, [], label) as { takes: SentTake[] };
    expect(result.takes.map(({ rootNote, name }) => [rootNote, name])).toEqual([
      [60, 'MIDI 48'],
      [72, 'N72'],
      [84, 'N84'],
      [85, 'N85'],
    ]);
  });
  it('are for one take the note that was heard, or another one that was proposed', () => {
    const open = { keyOpen: true };
    expect(correctionKeys([take(60, 0, open)], { take: 't60' })).toEqual(new Map([['t60', 60]]));
    expect(correctionKeys([take(60, 'unclear', open)], { take: 't60', key: 64 })).toEqual(
      new Map([['t60', 64]]),
    );
    // The user has given it a key since then.
    expect(correctionKeys([take(60, 'unclear')], { take: 't60', key: 64 })).toBeUndefined();
    expect(correctionKeys([take(60, 12, { keyChosen: 'now' })], { take: 't60' })).toBeUndefined();
    expect(correctionKeys([take(60, 12)], { take: 't61' })).toBeUndefined();
  });
});

describe('a take that replaces a zone which is not exported', () => {
  const into = { id: 'into', name: 'Into', rootNote: 60, sentNote: 60 },
    other = { id: 'other', name: 'Other', rootNote: 72, sentNote: 72 },
    zones = [{ rootNote: 60, included: false }];
  it('holds its key for nobody, as when takes are added', () => {
    expect(moveToKeys([into, other], new Map([['other', 60]]), zones, label, 'into')).toMatchObject(
      {
        takes: [{ rootNote: 60 }, { rootNote: 60 }],
      },
    );
    expect(moveToKeys([into, other], new Map([['other', 60]]), zones, label)).toMatchObject({
      conflict: { reason: 'occupied', by: 'Into' },
    });
  });
  it('is like any other take as soon as it leaves that key', () => {
    expect(moveToKeys([into, other], new Map([['into', 72]]), zones, label, 'into')).toMatchObject({
      conflict: { reason: 'occupied', by: 'Other' },
    });
  });
});
