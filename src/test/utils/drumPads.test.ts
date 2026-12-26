import { describe, expect, it } from 'vitest';
import { initialState, type DrumSample } from '../../context/AppContext';
import {
  asDecided,
  decidePad,
  decidePads,
  decisionsNow,
  drumRunNotes,
  onPadsNow,
  padBlockedText,
  padConflict,
  padConflictText,
  padList,
  padSubject,
  planDrumRun,
  planLayoutRun,
  type DrumRunRequest,
} from '../../utils/drumPads';
import { atPlace } from '../../utils/drumPlaces';
import { DRUM_LAYOUT, STANDARD_LAYOUT, type PadLayout } from '../../utils/drumLayout';

const sound = (name: string): DrumSample => ({
  ...initialState.drumSamples[0],
  name,
  isLoaded: true,
  file: new File([name], name),
  audioBuffer: new AudioContext().createBuffer(1, 8, 8_000),
});
const pads = (loaded: Record<number, DrumSample> = {}) =>
  initialState.drumSamples.map((empty, index) =>
    loaded[index] ? atPlace(loaded[index], index) : empty,
  );
const layout = (patch: Partial<PadLayout> = {}): PadLayout => ({ ...STANDARD_LAYOUT, ...patch });
const request = (patch: Partial<DrumRunRequest> = {}): DrumRunRequest => ({
  firstNote: 36,
  firstPad: 0,
  count: 3,
  ...patch,
});
const actions = (plan: ReturnType<typeof planDrumRun>) => plan.rows.map(({ action }) => action);

describe('the plan of a drum run', () => {
  it('gives each note its own pad, from any first pad', () => {
    expect(
      planDrumRun(request({ firstPad: 4 }), pads()).rows.map(({ note, padIndex }) => [
        note,
        padIndex,
      ]),
    ).toEqual([
      [36, 4],
      [37, 5],
      [38, 6],
    ]);
  });

  it.each([
    [
      { firstPad: 20, count: 5 },
      /^5 pads from pad 21 would go past pad 24, the last one, so there is no pad for MIDI 40\. Record at most 4, or start at a lower pad\.$/,
    ],
    [{ firstPad: 20, count: 8 }, /no pad for MIDI 40 to 43\. Record at most 4/],
    // Both end, so what is advised has to fit both.
    [
      { firstNote: 126, firstPad: 20, count: 8 },
      /^8 pads from pad 21 would go past pad 24, the last one, and 8 notes from MIDI 126 past MIDI 127, the highest note\. Record at most 2, or start at a lower pad and a lower note\.$/,
    ],
    [{ firstNote: 120, firstPad: 20, count: 9 }, /past pad 24.*past MIDI 127.*at most 4/],
    // Only the pads end, although fewer than 24 notes are left.
    [
      { firstNote: 120, firstPad: 20, count: 6 },
      /MIDI 124 to 125\. Record at most 4, or start at a lower pad\.$/,
    ],
    [{ firstNote: 120, count: 9 }, /past MIDI 127.*at most 8/],
    [{ count: 25 }, /1 to 24/],
    [{ count: 0 }, /1 to 24/],
    [{ firstNote: 128 }, /0 to 127/],
    [{ firstPad: 24, count: 1 }, /1 to 24/],
    [{ firstNote: 36.5 }, /whole number/],
  ])('refuses %o', (patch, message) => {
    const plan = planDrumRun(request(patch), pads());
    expect(plan.problem).toMatch(message);
    expect(plan.rows).toEqual([]);
    expect(drumRunNotes(plan)).toEqual({ problem: plan.problem });
  });

  it.each([
    { firstPad: 23, count: 1 },
    { firstPad: 0, count: 24 },
    { firstNote: 104, count: 24 },
  ])('reaches the last pad and the highest note with %o', (patch) => {
    expect(planDrumRun(request(patch), pads()).problem).toBeUndefined();
  });

  it('asks about pads that have a sound, and neither choice moves another note', () => {
    const kit = pads({ 1: sound('snare.wav') }),
      open = planDrumRun(request(), kit),
      kept = planDrumRun(request({ decisions: decidePads([], [1], kit, 'keep') }), kit),
      replaced = planDrumRun(request({ decisions: decidePads([], [1], kit, 'replace') }), kit);
    expect(actions(open)).toEqual(['record', 'undecided', 'record']);
    expect(drumRunNotes(open).problem).toMatch(/pad 2, which already has a sound/);
    expect(actions(kept)).toEqual(['record', 'keep', 'record']);
    expect(drumRunNotes(kept).notes?.map(({ note, pad }) => [note, pad.padIndex])).toEqual([
      [36, 0],
      [38, 2],
    ]);
    expect(actions(replaced)).toEqual(['record', 'replace', 'record']);
    expect(drumRunNotes(replaced).notes?.map(({ pad }) => pad.replace)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it.each(['replace', 'keep'] as const)(
    'holds a choice to %s only for the sounds and pads it was made for',
    (choice) => {
      const snare = sound('snare.wav'),
        kit = pads({ 1: snare }),
        decisions = decidePads([], [0, 1, 2], kit, choice);
      for (const changed of [
        pads({ 1: sound('other.wav') }),
        pads({ 1: snare, 2: sound('hat.wav') }),
        pads({ 2: snare }),
      ])
        expect(actions(planDrumRun(request({ decisions }), changed))).toContain('undecided');
    },
  );

  it('plays nothing for a pad that looks empty and is used by a sound shown elsewhere', () => {
    const kit = pads({ 5: sound('clap.wav') }).map((sample, index) =>
        index === 5 ? { ...sample, assignedKey: 1 } : sample,
      ),
      plan = planDrumRun(request(), kit);
    expect(actions(plan)).toEqual(['record', 'unseen', 'record']);
    expect(drumRunNotes(plan).notes?.map(({ pad }) => pad.padIndex)).toEqual([0, 2]);
    expect(drumRunNotes(planDrumRun(request({ firstPad: 1, count: 1 }), kit)).problem).toMatch(
      /used by sounds that are shown elsewhere.*nothing to record/,
    );
    // It can come to that after the note was recorded.
    expect(padConflict(decidePad(1, pads(), false), kit)).toBe('unseen');
    expect(padConflictText([decidePad(1, pads(), false)], kit)).toBe(
      'No recordings were added. Pad 2, kick alt, is used by “clap.wav”, which is shown on pad 6, hand clap. Move or swap it; then it goes to the pad that is shown.',
    );
  });

  describe('with sounds that are exported to the pads of others', () => {
    /** Sounds on these pads, each exported to another one. All counted from 1. */
    const old = (exported: Record<number, number>) =>
        pads(
          Object.fromEntries(
            Object.keys(exported).map((pad) => [Number(pad) - 1, sound(`${pad}.wav`)]),
          ),
        ).map((sample, index) =>
          exported[index + 1] ? { ...sample, assignedKey: exported[index + 1] - 1 } : sample,
        ),
      both = (kit: DrumSample[], count: number) => {
        const decisions = decidePads([], [0, 1, 2, 3, 4, 5, 6], kit, 'replace'),
          leftOut = DRUM_LAYOUT.map((_, index) => index).filter((index) => index >= count);
        return [
          planDrumRun(request({ count, decisions }), kit),
          planLayoutRun({ layout: layout({ leftOut }), decisions }, kit),
        ].map((plan) =>
          plan.rows.map(({ padIndex, action }) =>
            action === 'unseen'
              ? padBlockedText(
                  { padIndex, numbered: true },
                  kit,
                  decisions,
                  plan.rows.map((row) => row.padIndex),
                )!.match(/“.*”/)![0]
              : action,
          ),
        );
      };
    it('does not count a pad as freed that is skipped itself, however long the chain', () => {
      const chain = ['record', '“5.wav”', 'record', 'record', '“7.wav”'];
      // Pad 5 is exported to 2, and pad 7, which is not in the run, to 5.
      expect(both(old({ 2: 2, 5: 2, 7: 5 }), 5)).toEqual([chain, chain]);
      const longer = ['“3.wav”', 'record', '“5.wav”', 'record', '“7.wav”'];
      expect(both(old({ 1: 1, 3: 1, 5: 3, 7: 5 }), 5)).toEqual([longer, longer]);
    });
    it('replaces pads that free each other', () => {
      const swapped = ['record', 'replace', 'record', 'record', 'replace'];
      expect(both(old({ 2: 5, 5: 2 }), 5)).toEqual([swapped, swapped]);
    });
  });

  it('has nothing to record when every pad is kept', () => {
    const kit = pads({ 0: sound('a'), 1: sound('b'), 2: sound('c') });
    expect(
      drumRunNotes(planDrumRun(request({ decisions: decidePads([], [0, 1, 2], kit, 'keep') }), kit))
        .problem,
    ).toMatch(/nothing to record/);
  });
});

describe('the plan of a run that matches the layout of the OP-XY', () => {
  const planned = (plan: ReturnType<typeof planLayoutRun>) =>
    drumRunNotes(plan).notes?.map(({ note, pad }) => [note, pad.padIndex]);

  it('plays for each pad the note of its sound, by pad', () => {
    expect(planned(planLayoutRun({ layout: layout() }, pads()))).toEqual(
      DRUM_LAYOUT.map(({ note }, padIndex) => [note, padIndex]),
    );
  });

  it('plays a changed note, and nothing for a pad that is left out', () => {
    const some = Array.from({ length: 21 }, (_, index) => index + 3),
      plan = planLayoutRun({ layout: layout({ notes: { 1: 24 }, leftOut: some }) }, pads());
    expect(planned(plan)).toEqual([
      [36, 0],
      [24, 1],
      [38, 2],
    ]);
  });

  it('refuses one note for two pads, and names them', () => {
    const plan = planLayoutRun({ layout: layout({ notes: { 8: 36, 9: 38 } }) }, pads());
    expect(plan.problem).toBe(
      'MIDI note 36 is chosen for pads 1 and 9. MIDI note 38 is chosen for pads 3 and 10. Give each pad a note of its own, or leave pads out.',
    );
    expect(drumRunNotes(plan)).toEqual({ problem: plan.problem });
    // What was chosen is still there, to be corrected.
    expect(plan.rows).toHaveLength(24);
    expect(plan.rows.filter(({ shared }) => shared).map(({ padIndex }) => padIndex)).toEqual([
      0, 2, 8, 9,
    ]);
  });

  it('does not count the note of a pad that is left out', () => {
    const plan = planLayoutRun({ layout: layout({ notes: { 8: 36 }, leftOut: [0] }) }, pads());
    expect(plan.problem).toBeUndefined();
    expect(planned(plan)?.[7]).toEqual([36, 8]);
  });

  it('has nothing to record when every pad is left out', () => {
    const all = DRUM_LAYOUT.map((_, index) => index);
    expect(planLayoutRun({ layout: layout({ leftOut: all }) }, pads()).problem).toMatch(
      /All pads are left out/,
    );
  });

  it('asks about pads that have a sound, but not about those left out', () => {
    const kit = pads({ 1: sound('kick.wav'), 4: sound('rim.wav') }),
      open = planLayoutRun({ layout: layout({ leftOut: [4] }) }, kit),
      decisions = decidePads([], [1], kit, 'keep');
    expect(drumRunNotes(open).problem).toMatch(/pad 2, kick alt, which already has a sound/);
    expect(
      planned(planLayoutRun({ layout: layout({ leftOut: [4] }), decisions }, kit))?.slice(0, 3),
    ).toEqual([
      [36, 0],
      [38, 2],
      [40, 3],
    ]);
  });
});

describe('the pad of a take', () => {
  const kick = sound('kick.wav');
  it('is only used as it was decided', () => {
    const kit = pads({ 2: kick });
    expect(padConflict(decidePad(2, kit, true), kit)).toBeUndefined();
    expect(padConflict(decidePad(2, kit, false), kit)).toBe('undecided');
    expect(padConflict(decidePad(2, pads(), false), kit)).toBe('changed');
    expect(padConflict(decidePad(2, kit, true), pads({ 2: sound('other') }))).toBe('changed');
  });
  it('can be used without a question once it was emptied, and with one again after that', () => {
    const chosen = onPadsNow(decidePad(2, pads({ 2: kick }), true), pads());
    expect(padConflict(chosen, pads())).toBeUndefined();
    expect(padConflict(chosen, pads({ 2: kick }))).toBe('changed');
  });
  it('of an earlier plan follows the latest answer about the sound that is there', () => {
    const kit = pads({ 2: kick }),
      planned = decidePad(2, kit, true),
      replace = decidePads([], [2], kit, 'replace'),
      other = pads({ 2: sound('other') });
    expect(padConflict(asDecided(planned, replace, kit), kit)).toBeUndefined();
    expect(padConflict(asDecided(decidePad(2, pads(), false), replace, kit), kit)).toBeUndefined();
    for (const choice of ['keep', undefined] as const)
      expect(padConflict(asDecided(planned, decidePads(replace, [2], kit, choice), kit), kit)).toBe(
        'undecided',
      );
    expect(padConflict(asDecided(planned, replace, other), other)).toBe('changed');
    // Once the sound was gone, the answer about it is as well.
    expect(decisionsNow(replace, kit)).toBe(replace);
    expect(decisionsNow(replace, other)).toEqual([]);
  });
  it('is named in one text with every other pad that stands in the way', () => {
    const kit = pads({ 0: kick, 4: sound('late.wav') }),
      text = padConflictText(
        [decidePad(0, kit, false), decidePad(4, pads(), false), decidePad(7, kit, false)],
        kit,
        [7],
      );
    expect(text).toMatch(/^No recordings were added/);
    expect(text).toMatch(/meant for pad 8, shaker\. Tick only one of them\./);
    expect(text).toMatch(/Pad 5, rim, has changed/);
    expect(text).toMatch(/Pad 1, kick, already has a sound/);
    expect(padConflictText([decidePad(7, kit, false)], kit)).toBeUndefined();
    expect(padConflictText([decidePad(0, kit, false), decidePad(4, kit, false)], kit)).toMatch(
      /Pads 1 and 5 already have sounds/,
    );
  });
  it('is counted from 1', () => {
    const pads = (...indices: number[]) => indices.map((padIndex) => ({ padIndex }));
    expect(padList(pads(4))).toBe('pad 5, rim');
    expect(padList(pads(4, 0, 1, 4))).toBe('pads 1, 2 and 5');
  });
  it('is not called by a sound that nobody knows, also when only one of its takes was in order', () => {
    const known = { padIndex: 4 },
      inOrder = { padIndex: 4, numbered: true };
    expect(padList([inOrder])).toBe('pad 5');
    expect(padList([known, inOrder])).toBe('pad 5');
    expect(padSubject([inOrder])).toBe('Pad 5');
    expect(padSubject([known])).toBe('Pad 5, rim,');
    // The answer about its sound does not change what is known about it.
    expect(asDecided({ ...decidePad(4, [], false), numbered: true }, [], [])).toMatchObject({
      numbered: true,
    });
  });
});
