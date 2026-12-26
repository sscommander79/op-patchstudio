import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import { appReducer, initialState } from '../../context/AppContext';
import {
  legacyArchiveFixture,
  legacyLibraryFixture,
  legacySessionFixture,
} from '../fixtures/n5aLegacyStored';
import { renderSavedPreset } from '../../utils/libraryBatchExport';
import { generateMultisamplePatch } from '../../utils/patchGeneration';
import { importProjectArchive } from '../../utils/projectArchive';
import { deserializeProject, type RestoredProject } from '../../utils/projectSerialization';

/**
 * Looping was on for new instruments until December 2026. Everything stored before that has to export
 * the same files, byte by byte. The numbers below were written by the version before the change.
 */
async function files(blob: Blob) {
  const zip = await JSZip.loadAsync(
    await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    }),
  );
  const names = Object.keys(zip.files).sort();
  return Promise.all(
    names.map(
      async (name) =>
        `${name} ${createHash('sha256')
          .update(await zip.file(name)!.async('uint8array'))
          .digest('hex')
          .slice(0, 16)}`,
    ),
  );
}
/** The stored examples have two sounds on one key, which is another test's subject. */
const apart = <Zone extends { rootNote?: number }>(zones: Zone[]) =>
  zones.map((zone, index) => ({ ...zone, rootNote: 60 + 12 * index }));
const exported = async (project: RestoredProject) =>
  files(
    await generateMultisamplePatch(
      appReducer(initialState, {
        type: 'RESTORE_SESSION',
        payload: { ...project, multisampleFiles: apart(project.multisampleFiles) },
      }),
      'Old project',
    ),
  );
/** Stored settings, with some of them changed or taken away. */
const session = async (change: (settings: Record<string, unknown>) => void = () => {}) => {
  const stored = legacySessionFixture();
  change(stored.session.multisampleSettings as unknown as Record<string, unknown>);
  return deserializeProject(
    stored.session,
    async (id) => stored.samples.find((sample) => sample.id === id) ?? null,
  );
};
const withPreset = async () => {
  const project = await session();
  return {
    ...project,
    importedMultisamplePreset: {
      type: 'multisampler',
      engine: { volume: 9000 },
      regions: [{ sample: 'legacy-a.wav', 'loop.enabled': false }],
    },
  };
};

it('a saved project exports the same files', async () => {
  expect(await exported(await session())).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json 1f56fab891f77be9",
    ]
  `);
});
it('so does one from before the loop switch was stored', async () => {
  expect(
    await exported(
      await session((settings) => {
        delete settings.loopEnabled;
        delete settings.loopOnRelease;
      }),
    ),
  ).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json 1f56fab891f77be9",
    ]
  `);
});
it('so does one with looping off', async () => {
  expect(await exported(await session((settings) => (settings.loopEnabled = false))))
    .toMatchInlineSnapshot(`
    [
      "legacy-a.wav a2d1d029457f5cc4",
      "legacy-b.wav bb3d590dc5d64199",
      "patch.json c2400602ff8d2075",
    ]
  `);
});
it('so does one with an imported preset', async () => {
  expect(await exported(await withPreset())).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json 1f56fab891f77be9",
    ]
  `);
});
it('so does a backup', async () => {
  expect(await exported(await importProjectArchive(legacyArchiveFixture()))).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json 1f56fab891f77be9",
    ]
  `);
});
it('so do Library entries, with and without a stored loop switch', async () => {
  const entry = legacyLibraryFixture();
  entry.data.multisampleFiles = apart(entry.data.multisampleFiles);
  // As in the original, so that nothing has to be converted here.
  Object.assign(entry.data.multisampleSettings!, { sampleRate: 0, bitDepth: 0, channels: 0 });
  expect(await files(await renderSavedPreset(entry))).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json cc3fc7aadbd82907",
    ]
  `);
  delete entry.data.multisampleSettings!.loopEnabled;
  expect(await files(await renderSavedPreset(entry))).toMatchInlineSnapshot(`
    [
      "legacy-a.wav 54c32993b2e46166",
      "legacy-b.wav 1aa53e45fcd910fd",
      "patch.json cc3fc7aadbd82907",
    ]
  `);
});
