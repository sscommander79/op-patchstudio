import sessionText from '../../../tests/fixtures/n5a/legacy-session.json?raw';
import libraryText from '../../../tests/fixtures/n5a/legacy-library.json?raw';
import archiveBase64 from '../../../tests/fixtures/n5a/legacy-archive.base64?raw';
import type { SessionData, SampleData } from '../../utils/indexedDB';
import type { LibraryPreset } from '../../utils/libraryUtils';
export function fixtureBlob(base64: string, type: string) {
  return new Blob([Uint8Array.from(atob(base64.trim()), (char) => char.charCodeAt(0))], { type });
}
export function legacySessionFixture() {
  const data = JSON.parse(sessionText) as {
    session: SessionData;
    samples: Array<Omit<SampleData, 'data'> & { data: string; blobType: string }>;
  };
  return {
    session: data.session,
    samples: data.samples.map((sample) => ({
      ...sample,
      data: fixtureBlob(sample.data, sample.blobType),
    })),
  };
}
export function legacyLibraryFixture(): LibraryPreset {
  const data = JSON.parse(libraryText) as LibraryPreset;
  return {
    ...data,
    data: {
      ...data.data,
      multisampleFiles: data.data.multisampleFiles.map((zone) => ({
        ...zone,
        audioBlob: fixtureBlob(String(zone.audioBlob), 'application/vnd.op-patchstudio.float32'),
      })),
    },
  };
}
export function legacyArchiveFixture() {
  return fixtureBlob(archiveBase64, 'application/zip');
}
