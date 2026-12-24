import type { BrowserContext, Page } from '@playwright/test';
import JSZip from 'jszip';

/** The export knows components, which the development server only serves to a page with this. */
const PAGE = `<!doctype html><title>Sounds</title><script>
  window.$RefreshReg$ = () => {};
  window.$RefreshSig$ = () => (type) => type;
  window.__vite_plugin_react_preamble_installed__ = true;
</script>`;

/**
 * Runs the app's real source for recorded sounds with the real storage of the browser, on a page
 * without the app, whose autosave would write to the same storage.
 */
export async function openLab(context: BrowserContext): Promise<Page> {
  await context.route('http://127.0.0.1:5187/', (route) =>
    route.fulfill({ contentType: 'text/html', body: PAGE }),
  );
  const page = await context.newPage();
  await page.goto('/');
  await page.evaluate(async () => {
    // Through variables, because these addresses only exist on the development server.
    const url = (name: string) => `/src/utils/${name}.ts`;
    const [{ saveSoundPreset }, { indexedDB: db }, library, batch] = await Promise.all([
      import(url('soundPreset')),
      import(url('indexedDB')),
      import(url('libraryUtils')),
      import(url('libraryBatchExport')),
    ]);
    const take = (rootNote: number, level: number, frames = 4410) => {
      const audioBuffer = new AudioBuffer({
        length: frames,
        sampleRate: 44_100,
        numberOfChannels: 2,
      });
      audioBuffer.getChannelData(0).fill(level);
      audioBuffer.getChannelData(1).fill(-level);
      return { id: `${rootNote} at ${level}`, rootNote, audioBuffer };
    };
    window.lab = {
      db,
      take,
      save: (name, takes, signal, otherNames = []) =>
        saveSoundPreset({ name, takes, otherNames, midiNoteMapping: 'C3', signal }),
      opened: async () => {
        const presets = await db.getAllPresets(),
          read = await Promise.all(
            presets.map(async (preset: { name: string }) => {
              const { multisampleFiles } = await library.deserializeLibraryPreset(preset);
              return [
                preset.name,
                multisampleFiles.map((zone: { rootNote: number; audioBuffer: AudioBuffer }) => [
                  zone.rootNote,
                  ...[0, 1].map((channel) => zone.audioBuffer.getChannelData(channel)[2000]),
                ]),
              ];
            }),
          );
        return Object.fromEntries(read);
      },
      names: async () => {
        const [presets, summaries] = await Promise.all([
          db.getAllPresets(),
          db.getPresetSummaries(),
        ]);
        const sorted = (rows: Array<{ name: string }>) => rows.map(({ name }) => name).sort();
        return { presets: sorted(presets), summaries: sorted(summaries) };
      },
      exported: async () => {
        const blob: Blob = await batch.buildLibraryBatchArchive(await db.getAllPresets()),
          bytes = new Uint8Array(await blob.arrayBuffer());
        let text = '';
        for (const byte of bytes) text += String.fromCharCode(byte);
        return btoa(text);
      },
    };
  });
  return page;
}

export interface Lab {
  // The source modules are only known to the browser.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any;
  take: (rootNote: number, level: number, frames?: number) => LabTake;
  save: (
    name: string,
    takes: LabTake[],
    signal?: AbortSignal,
    otherNames?: string[],
  ) => Promise<{
    status: string;
    name?: string;
    presetId?: string;
    revision?: string;
    message?: string;
  }>;
  /** For each preset its zones as they open: root, left and right level. */
  opened: () => Promise<Record<string, number[][]>>;
  names: () => Promise<{ presets: string[]; summaries: string[] }>;
  /** All presets as the Library exports them, in base64. */
  exported: () => Promise<string>;
}
export interface LabTake {
  id: string;
  rootNote: number;
  audioBuffer: AudioBuffer;
}
declare global {
  interface Window {
    lab: Lab;
  }
}

/** For each preset folder: the regions with their root, their file, and the level in that file. */
export async function readExport(base64: string): Promise<Record<string, unknown[]>> {
  const zip = await JSZip.loadAsync(base64, { base64: true }),
    folders = Object.keys(zip.files).filter((name) => name.endsWith('patch.json')),
    result: Record<string, unknown[]> = {};
  for (const path of folders) {
    const folder = path.slice(0, -'patch.json'.length),
      patch = JSON.parse(await zip.file(path)!.async('string'));
    result[folder.replace(/\/$/, '')] = await Promise.all(
      patch.regions.map(async (region: Record<string, unknown>) => {
        const audio = await zip.file(`${folder}${region.sample}`)!.async('nodebuffer'),
          at = audio.indexOf('data') + 8 + 2000 * 4;
        return [
          region['pitch.keycenter'],
          region.sample,
          Number((audio.readInt16LE(at) / 32768).toFixed(2)),
        ];
      }),
    );
  }
  return result;
}
