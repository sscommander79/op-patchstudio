import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { multisampleExportRanges } from '../../utils/multisampleZones';
import { initialState } from '../../context/AppContext';
import { duplicateZone } from '../fixtures/n5aLegacyDuplicates';

// Full ZIP hashes captured from base 9ed3cce with real encoders and a pinned ZIP timestamp.
// To regenerate: run these fixtures against the chosen base generator at the same pinned Date,
// capture SHA-256 of each complete ZIP, and compare base/head bytes before replacing hashes.
const fixtures = [
  {
    name: 'gaps',
    roots: [84, 36, 60],
    sha256: '6591d80e98c1902f178f44b17a5162b6209ca4996ec43aa67c2b46d23d5805c8',
  },
  {
    name: 'adjacent',
    roots: [61, 60],
    sha256: '31f308c6cc2e3702e5ce8c2bcddb7093a3c3f28b04807a4671d65decbaa13373',
  },
  {
    name: 'single',
    roots: [60],
    sha256: 'f908b464b058be0418f5bbd8fccca522493e483934ea343f8767f7bbd105a104',
  },
];
afterEach(() => vi.useRealTimers());
describe('N7a export byte identity', () => {
  it.each(fixtures)(
    'retains base archive bytes and shared export ranges for $name',
    async ({ roots, sha256 }) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-01T00:00:00Z'));
      const state = {
        ...initialState,
        // As in every project when these numbers were written.
        multisampleSettings: { ...initialState.multisampleSettings, loopEnabled: true },
        multisampleFiles: roots.map((root, i) => duplicateZone(`source-${i}.wav`, root)),
      };
      const blob = await generateMultisamplePatch(state, 'N7a identity', 8000, 16, 'mono');
      const bytes = new Uint8Array(await blob.arrayBuffer());
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(sha256);
      const zip = await JSZip.loadAsync(bytes);
      const patch: { regions: { lokey: number; hikey: number }[] } = JSON.parse(
        await zip.file('patch.json')!.async('string'),
      );
      expect(patch.regions.map(({ lokey, hikey }) => ({ lokey, hikey }))).toEqual(
        multisampleExportRanges(state.multisampleFiles).map(({ lokey, hikey }) => ({
          lokey,
          hikey,
        })),
      );
    },
  );
});
