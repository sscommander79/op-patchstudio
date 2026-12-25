import { describe, expect, it } from 'vitest';
import { markerError, type Markers } from '../../components/multisample/multisampleHelp';
const valid: Markers = { inPoint: 0, outPoint: 6, loopStart: 2, loopEnd: 4 };
describe('multisample field guidance', () => {
  it('accepts valid points without claiming musical correctness', () => {
    for (const key of Object.keys(valid) as (keyof Markers)[])
      expect(markerError(key, valid, 6)).toBeNull();
  });
  it('explains reversed playback and loop points and loops outside playback', () => {
    expect(markerError('outPoint', { ...valid, outPoint: 0 }, 6)).toMatch(
      /after playback start/,
    );
    expect(markerError('loopEnd', { ...valid, loopEnd: 1 }, 6)).toMatch(/after loop start/);
    expect(markerError('loopStart', { ...valid, inPoint: 3 }, 6)).toMatch(
      /inside the playback/,
    );
    expect(markerError('outPoint', { ...valid, outPoint: NaN }, 6)).toMatch(
      /within the selected audio/,
    );
  });
});
