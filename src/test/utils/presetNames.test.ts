import { describe, expect, it } from 'vitest';
import { libraryPresetFolderNames } from '../../utils/libraryBatchExport';
import {
  PRESET_NAME_LENGTH,
  cleanPresetName,
  freePresetName,
  presetNameKey,
} from '../../utils/presetNames';

describe('preset names', () => {
  it('takes names for equal when their folders on the device would be', () => {
    for (const same of ['Warm Pad', ' warm pad ', 'WARM  PAD', 'Warm/ Pad', 'Warm Pad.'])
      expect(presetNameKey(same)).toBe('warm pad');
    expect(presetNameKey('Warm Pad 2')).not.toBe('warm pad');
    const long = 'x'.repeat(PRESET_NAME_LENGTH);
    expect(presetNameKey(`${long}A`)).toBe(presetNameKey(`${long}B`));
  });

  it('keeps a free name and counts up from a taken one', () => {
    expect(freePresetName('  Warm   Pad ', [])).toBe('Warm Pad');
    expect(freePresetName('Bass', ['Lead'])).toBe('Bass');
    expect(freePresetName('Bass', ['BASS '])).toBe('Bass 2');
    expect(freePresetName('Bass', ['Bass', 'bass 2', 'Bass 4'])).toBe('Bass 3');
  });

  it('makes room for the number, so that it is not cut off again on the device', () => {
    const long = 'a'.repeat(PRESET_NAME_LENGTH),
      second = freePresetName(long, [long]),
      tenth = freePresetName(
        long,
        Array.from({ length: 9 }, (_, index) =>
          index ? `${'a'.repeat(PRESET_NAME_LENGTH - 2)} ${index + 1}` : long,
        ),
      );
    expect(second).toBe(`${'a'.repeat(PRESET_NAME_LENGTH - 2)} 2`);
    expect(tenth).toBe(`${'a'.repeat(PRESET_NAME_LENGTH - 3)} 10`);
    expect(
      new Set(libraryPresetFolderNames([long, second, tenth].map((name) => ({ name })))),
    ).toEqual(new Set([`${long}.preset`, `${second}.preset`, `${tenth}.preset`]));
  });

  it('collapses spaces', () => {
    expect(cleanPresetName('\t A \n B ')).toBe('A B');
  });
});
