import { describe, expect, it, vi } from 'vitest';
import { libraryPresetFolderNames } from '../../utils/libraryBatchExport';
import {
  PRESET_NAME_LENGTH,
  cleanPresetName,
  freePresetName,
  presetFolderStem,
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

  it.each([
    ['reserved', 'CON'],
    ['reserved, in small letters', 'aux'],
    ['reserved with an extension', 'CON.Pad'],
    ['reserved with an extension that has a number', 'com1.x 2'],
    ['reserved after dots', '..NUL.a'],
    ['reserved once characters are taken out', 'C\u00e9ON.Pad'],
    ['only dots', '...'],
    ['only characters that are taken out', '\u00e9\u4e16/'],
    ['empty after cleaning', ' \t '],
    ['reserved and too long', `LPT9.${'x'.repeat(80)}`],
    ['too long and taken out', '\u4e16'.repeat(80)],
  ])('numbers the folder that a name really gets: %s', (_, name) => {
    // Counts what is asked, so that an endless search fails here instead of hanging.
    const free = (taken: string[]) => {
      let asked = 0;
      const has = vi.spyOn(Set.prototype, 'has').mockImplementation(function (
        this: Set<unknown>,
        value: unknown,
      ) {
        if ((asked += 1) > 500) throw new Error('The search does not end');
        return [...this].includes(value);
      });
      try {
        return freePresetName(name, taken);
      } finally {
        has.mockRestore();
      }
    };
    expect(free([])).toBe('Preset');
    expect(free(['Preset'])).toBe('Preset 2');
    // An earlier preset with such a name has that folder as well.
    expect(free([name])).toBe('Preset 2');
    const many = ['preset', ...Array.from({ length: 120 }, (_, index) => `Preset ${index + 2}`)];
    expect(free(many.slice(0, 11))).toBe('Preset 12');
    expect(free(many)).toBe('Preset 122');
  });

  it('gives free folders within the length limit for names of every kind and length', () => {
    const names = ['CON.Pad', 'CON', '...', '\u00e9', 'a', '9', 'Bass 2'];
    for (const length of [61, 62, 63, 64, 65, 90])
      for (const part of ['a', '\u00e9', '. ', 'a.', 'a ', 'CON', '\u00e9a'])
        names.push(
          part.repeat(length).slice(0, length),
          `B${part.repeat(length)}`.slice(0, length),
        );
    for (const name of names) {
      const taken: string[] = [];
      for (let count = 0; count < 102; count += 1) taken.push(freePresetName(name, taken));
      const folders = taken.map(presetFolderStem);
      expect(new Set(folders.map((folder) => folder.toLowerCase())).size).toBe(102);
      expect(libraryPresetFolderNames(taken.map((item) => ({ name: item })))).toEqual(
        folders.map((folder) => `${folder}.preset`),
      );
      // The number is still there to be read.
      expect(folders[101]).toMatch(/ \d+$/);
      expect(Math.max(...taken.slice(1).map((item) => item.length))).toBeLessThanOrEqual(
        PRESET_NAME_LENGTH,
      );
    }
  });

  it('collapses spaces', () => {
    expect(cleanPresetName('\t A \n B ')).toBe('A B');
  });
});
