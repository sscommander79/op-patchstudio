import { describe, expect, it } from 'vitest';
import { initialState, type DrumSample } from '../../context/AppContext';
import {
  asDecided,
  decidePad,
  decidePads,
  decisionsNow,
  drumRunNotes,
  onPadsNow,
  padConflict,
  padConflictText,
  padList,
  planDrumRun,
  type DrumRunRequest,
} from '../../utils/drumPads';

const sound = (name: string): DrumSample => ({
  ...initialState.drumSamples[0],
  name,
  isLoaded: true,
  file: new File([name], name),
  audioBuffer: new AudioContext().createBuffer(1, 8, 8_000),
});
const pads = (loaded: Record<number, DrumSample> = {}) =>
  initialState.drumSamples.map((empty, index) => loaded[index] ?? empty);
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
    [{ firstPad: 20, count: 5 }, /past pad 24.*at most 4/],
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

  it('has nothing to record when every pad is kept', () => {
    const kit = pads({ 0: sound('a'), 1: sound('b'), 2: sound('c') });
    expect(
      drumRunNotes(planDrumRun(request({ decisions: decidePads([], [0, 1, 2], kit, 'keep') }), kit))
        .problem,
    ).toMatch(/nothing to record/);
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
    expect(text).toMatch(/^No takes were added/);
    expect(text).toMatch(/meant for pad 8\. Select only one of them\./);
    expect(text).toMatch(/Pad 5 has changed/);
    expect(text).toMatch(/Pad 1 already has a sound/);
    expect(padConflictText([decidePad(7, kit, false)], kit)).toBeUndefined();
  });
  it('is counted from 1', () => {
    expect(padList([4])).toBe('pad 5');
    expect(padList([4, 0, 1, 4])).toBe('pads 1, 2 and 5');
  });
});
