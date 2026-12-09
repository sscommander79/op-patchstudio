import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';
import { describe, expect, it } from 'vitest';
import {
  validateMultisampleZones,
  nearestFreeRoot,
  assignMultisampleZone,
  multisampleAuditionRanges,
} from '../../utils/multisampleZones';

const zone = (rootNote: number, name = `zone-${rootNote}`, included = true) => ({
  rootNote,
  name,
  included,
});
describe('multisample root-note invariant', () => {
  it.each([
    [[60], [[0, 127]]],
    [
      [48, 72],
      [
        [0, 48],
        [49, 127],
      ],
    ],
    [
      [60, 61],
      [
        [0, 60],
        [61, 127],
      ],
    ],
    [
      [0, 127],
      [
        [0, 0],
        [1, 127],
      ],
    ],
    [[127], [[0, 127]]],
    [[0], [[0, 127]]],
  ])('generates export ranges for %j', (roots, expected) => {
    const result = validateMultisampleZones(roots.map((root) => zone(root)));
    expect(result.valid).toBe(true);
    expect(result.ranges.map(({ lokey, hikey }) => [lokey, hikey])).toEqual(expected);
    result.ranges.forEach((range, index) => {
      expect(range.lokey).toBeGreaterThanOrEqual(0);
      expect(range.hikey).toBeLessThanOrEqual(127);
      expect(range.lokey).toBeLessThanOrEqual(range.hikey);
      if (index) expect(range.lokey).toBeGreaterThan(result.ranges[index - 1].hikey);
    });
  });
  it('reports both original indices and names without changing zones or inventing ranges', () => {
    const zones = [zone(72), zone(60, 'first.wav'), zone(60, 'second.wav')];
    const before = JSON.stringify(zones);
    expect(validateMultisampleZones(zones)).toEqual({
      valid: false,
      ranges: [],
      conflicts: [
        {
          reason: 'duplicate-root',
          rootNote: 60,
          indices: [1, 2],
          names: ['first.wav', 'second.wav'],
        },
      ],
    });
    expect(JSON.stringify(zones)).toBe(before);
  });
  it('ignores excluded zones, but includes legacy zones with no inclusion property', () => {
    expect(validateMultisampleZones([zone(60), zone(60, 'excluded', false)]).valid).toBe(true);
    expect(validateMultisampleZones([{ rootNote: 60 }, { rootNote: 60 }]).valid).toBe(false);
  });
  it.each([-1, 128, NaN, 60.5])('rejects invalid root %s', (root) => {
    expect(validateMultisampleZones([zone(root)]).conflicts[0].reason).toBe('invalid-root');
  });
  it('searches both directions, picks lower on ties, searches all 128 keys and reports exhaustion', () => {
    expect(nearestFreeRoot([zone(60)], 60)).toBe(59);
    expect(nearestFreeRoot([zone(60), zone(59)], 60)).toBe(61);
    expect(
      nearestFreeRoot(
        Array.from({ length: 127 }, (_, n) => zone(n)),
        0,
      ),
    ).toBe(127);
    expect(
      nearestFreeRoot(
        Array.from({ length: 128 }, (_, n) => zone(n)),
        60,
      ),
    ).toBeNull();
    expect(nearestFreeRoot([zone(60, 'excluded', false)], 60)).toBe(60);
  });
});

it('maps descending source indices and keeps one duplicate representative for audition only', () => {
  const zones = [72, 60, 60, 48].map((root, index) => ({
    ...zone(root),
    file: new File(['audio'], `${index}.wav`),
    audioBuffer: {} as AudioBuffer,
  }));
  expect(validateMultisampleZones(zones).ranges).toEqual([]);
  expect(multisampleAuditionRanges(zones)).toEqual([
    { index: 3, rootNote: 48, lokey: 0, hikey: 48 },
    { index: 1, rootNote: 60, lokey: 49, hikey: 60 },
    { index: 0, rootNote: 72, lokey: 61, hikey: 127 },
  ]);
  expect(
    validateMultisampleZones([zone(72), zone(60), zone(48)]).ranges.map((range) => range.index),
  ).toEqual([2, 1, 0]);
});

it('nearest exhaustion retains the original array without throwing', () => {
  const zones = Array.from({ length: 128 }, (_, root) => zone(root));
  expect(assignMultisampleZone(zones, zone(60), undefined, 'nearest')).toBe(zones);
});

it('capacity fixtures have distinct source audio for every zone, including transposed digits', () => {
  const audio = Array.from({ length: 24 }, (_, index) => [
    ...duplicateZone(`zone-${index}.wav`, index + 48).audioBuffer!.getChannelData(0),
  ]);
  expect(new Set(audio.map((bytes) => JSON.stringify(bytes))).size).toBe(24);
});
