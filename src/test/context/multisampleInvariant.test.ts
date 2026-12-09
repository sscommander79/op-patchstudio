import { describe, expect, it } from 'vitest';
import { appReducer, type AppAction } from '../../context/AppContext';
import { createHistory, reduceHistory } from '../../utils/projectHistory';
import { validateMultisampleZones } from '../../utils/multisampleZones';
import { duplicateZone, legacyDuplicateState } from '../fixtures/n5aLegacyDuplicates';

const load = (extra = {}): AppAction => {
  const zone = duplicateZone('new.wav');
  return {
    type: 'LOAD_MULTISAMPLE_FILE',
    payload: {
      file: zone.file!,
      audioBuffer: zone.audioBuffer,
      metadata: { duration: zone.outPoint, midiNote: 60, hasLoopData: false },
      ...extra,
    },
  } as AppAction;
};
describe('multisample invariant mutation paths', () => {
  it('imports duplicate detected roots without silently reassigning or losing audio', () => {
    const state = legacyDuplicateState();
    const result = appReducer(state, load());
    expect(result.multisampleFiles.map((zone) => zone.rootNote)).toEqual([60, 60, 60]);
    expect(validateMultisampleZones(result.multisampleFiles).conflicts[0].indices).toHaveLength(3);
  });
  it.each(['replace', 'nearest', 'cancel'] as const)('explicit drop supports %s', (resolution) => {
    const state = legacyDuplicateState();
    const result = appReducer(state, load({ rootNoteOverride: 60, resolution }));
    if (resolution === 'cancel') expect(result).toBe(state);
    else if (resolution === 'replace')
      expect(result.multisampleFiles.map((zone) => zone.name)).toEqual(['new.wav']);
    else expect(result.multisampleFiles.find((zone) => zone.name === 'new.wav')?.rootNote).toBe(59);
  });
  it.each(['replace', 'nearest', 'cancel', undefined] as const)(
    'root edits and file replacement support %s without losing unresolved zones',
    (resolution) => {
      const state = {
        ...legacyDuplicateState(),
        multisampleFiles: [duplicateZone('a.wav', 48), duplicateZone('b.wav', 60)],
      };
      const result = appReducer(state, {
        type: 'UPDATE_MULTISAMPLE_FILE',
        payload: { index: 0, updates: { ...duplicateZone('replacement.wav', 60) }, resolution },
      } as AppAction);
      if (resolution === 'cancel') expect(result).toBe(state);
      else if (resolution === 'replace')
        expect(result.multisampleFiles.map((zone) => zone.name)).toEqual(['replacement.wav']);
      else {
        expect(result.multisampleFiles).toHaveLength(2);
        expect(
          result.multisampleFiles.find((zone) => zone.name === 'replacement.wav')?.rootNote,
        ).toBe(resolution === 'nearest' ? 59 : 60);
        expect(validateMultisampleZones(result.multisampleFiles).valid).toBe(
          resolution === 'nearest',
        );
      }
    },
  );
  it('undo of replace restores both conflicting zones and redo restores the replacement', () => {
    const state = legacyDuplicateState();
    let history = createHistory(state);
    history = reduceHistory(
      history,
      load({ rootNoteOverride: 60, resolution: 'replace' }),
      appReducer,
    );
    expect(history.present.multisampleFiles).toHaveLength(1);
    history = reduceHistory(history, { type: 'UNDO' }, appReducer);
    expect(history.present.multisampleFiles).toEqual(state.multisampleFiles);
    expect(validateMultisampleZones(history.present.multisampleFiles).valid).toBe(false);
    history = reduceHistory(history, { type: 'REDO' }, appReducer);
    expect(history.present.multisampleFiles.map((zone) => zone.name)).toEqual(['new.wav']);
  });
});

it('explicit replace works at the 24-zone limit; a new unresolved add reports capacity instead of disappearing silently', () => {
  const state = {
    ...legacyDuplicateState(),
    multisampleFiles: Array.from({ length: 24 }, (_, index) =>
      duplicateZone(`zone-${index}.wav`, index + 48),
    ),
  };
  const result = appReducer(state, load({ rootNoteOverride: 60, resolution: 'replace' }));
  expect(result.multisampleFiles).toHaveLength(24);
  expect(result.multisampleFiles.find((zone) => zone.rootNote === 60)?.name).toBe('new.wav');
  const full = appReducer(state, load({ rootNoteOverride: 100 }));
  expect(full.multisampleFiles).toBe(state.multisampleFiles);
  expect(full.error).toMatch(/24.*replace.*cancel/i);
});
it('nearest reinclusion keeps note text synchronized and does not mutate the saved excluded zone', () => {
  const excluded = { ...duplicateZone('excluded.wav'), included: false, note: 'C3' };
  const state = {
    ...legacyDuplicateState(),
    multisampleFiles: [duplicateZone('existing.wav'), excluded],
  };
  const result = appReducer(state, {
    type: 'UPDATE_MULTISAMPLE_FILE',
    payload: { index: 1, updates: { included: true }, resolution: 'nearest' },
  });
  expect(result.multisampleFiles.find((zone) => zone.name === 'excluded.wav')).toMatchObject({
    included: true,
    rootNote: 59,
    note: 'B2',
  });
  expect(excluded).toMatchObject({ included: false, rootNote: 60, note: 'C3' });
});
