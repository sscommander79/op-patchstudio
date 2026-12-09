import { expect, it } from 'vitest';
import { parseNativeAudioHeader } from '../../utils/nativeAudioDecoder';
import { prepareAudioImportFiles } from '../../utils/audioImport';
import { readAudioMetadata } from '../../utils/audioFormats';
import { reviewAiff } from '../fixtures/nativeReviewAudio';

it('classifies allocation-cap sources as the decoded-audio project limit before allocation', async () => {
  const bytes = reviewAiff([0]);
  new DataView(bytes).setUint32(22, 40_000_000);
  expect(() => parseNativeAudioHeader(bytes)).toThrow(/decoded-audio project limit/);
  const file = new File([bytes], 'oversize.aiff');
  const result = await prepareAudioImportFiles(
    [{ id: 'large', path: file.name, file }],
    'drum',
    0,
    'C3',
    undefined,
    undefined,
    (source, mapping) => readAudioMetadata(source, mapping),
  );
  expect(result.excess).toHaveLength(1);
  expect(result.excess[0].reason).toMatch(/decoded-audio project limit/);
  expect(result.rejected).toEqual([]);
  expect(result.resampleOffers).toEqual([]);
  expect(result.assets).toEqual([]);
});
