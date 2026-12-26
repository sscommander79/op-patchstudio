import { errors, expect, type FileChooser, type Page, type TestInfo } from '@playwright/test';
import path from 'node:path';

/** Playwright 1.63 can register its directory input listener after selection.
 * Record both native events before selection; never retry or replace the upload.
 * Callers must still assert the application's import review and resulting state.
 */
export async function setDirectoryFiles(
  chooser: FileChooser,
  folder: string,
  names: string[],
  testInfo: TestInfo,
) {
  const input = chooser.element();
  const observed = await input.evaluateHandle((node) => {
    if (!(node instanceof HTMLInputElement) || !node.webkitdirectory)
      throw new Error('Expected a directory input');
    type FileEntry = { name: string; relativePath: string };
    const events: { input: FileEntry[] | null; change: FileEntry[] | null } = {
      input: null,
      change: null,
    };
    const capture = (event: Event) => {
      events[event.type as 'input' | 'change'] = Array.from(node.files ?? [], (file) => ({
        name: file.name,
        relativePath: file.webkitRelativePath,
      })).sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    };
    node.addEventListener('input', capture);
    node.addEventListener('change', capture);
    return {
      events,
      dispose: () => {
        node.removeEventListener('input', capture);
        node.removeEventListener('change', capture);
      },
    };
  });
  try {
    let driverTimeout = false;
    try {
      await chooser.setFiles(folder, { timeout: 5000 });
    } catch (error) {
      if (!(error instanceof errors.TimeoutError)) throw error;
      driverTimeout = true;
    }
    const expected = names
      .map((name) => ({ name, relativePath: `${path.basename(folder)}/${name}` }))
      .sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    const events = await observed.evaluate((record) => record.events);
    expect(
      events,
      'Both native directory events must contain exactly the expected files and relative paths',
    ).toEqual({ input: expected, change: expected });
    await testInfo.attach('directory-selection-events', {
      body: JSON.stringify({ driverTimeout, events }),
      contentType: 'application/json',
    });
    if (driverTimeout) {
      testInfo.annotations.push({
        type: 'playwright-directory-event-race',
        description:
          'setFiles timed out after both native events confirmed the exact directory selection; application assertions still required.',
      });
      console.warn(
        'Playwright directory wait timed out; exact native input/change events verified.',
      );
    }
  } finally {
    await observed.evaluate((record) => record.dispose());
    await observed.dispose();
  }
}

/** The button that adds the files that were looked at. It says how many. */
export const ADD_SOUNDS = /^Add (\d+ )?sounds?$/;

/** Files for a kit are shown before they are added, as the setting of that name does. Call it before the page opens. */
export async function lookAtFiles(page: Page) {
  await page.addInitScript(() => {
    document.cookie = 'opxy_look_at_files=true;path=/';
  });
}

/** The check of files is open, and nothing gets a key by itself any more. */
async function readyImport(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Import audio' });
  await expect(dialog.getByText(/\d+ audio files? ready\./)).toBeVisible({ timeout: 20_000 });
  await expect(dialog.getByText(/^Listening for the note/)).toHaveCount(0, { timeout: 30_000 });
  return dialog;
}
const importRow = (page: Page, fileName: string) =>
  page
    .getByRole('dialog', { name: 'Import audio' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('checkbox', { name: `Include ${fileName}`, exact: true }) });

/**
 * Answers what the check of files still asks, and adds them. Files for a kit that leave no question
 * are added without this check.
 */
export async function applyAudioImport(page: Page) {
  const dialog = await readyImport(page);
  const includes = dialog.getByRole('checkbox', { name: /^Include / });
  for (let index = 0; index < (await includes.count()); index++) {
    const include = includes.nth(index);
    const fileName = (await include.getAttribute('aria-label'))!.slice('Include '.length);
    const row = importRow(page, fileName);
    if (await include.isDisabled()) {
      const suggestion = row.getByRole('button', { name: /^Yes, assign to / });
      const picker = row.getByRole('combobox', { name: `Assign key for ${fileName}`, exact: true });
      await expect(suggestion.or(picker)).toBeVisible();
      if (await suggestion.count()) await suggestion.click();
      else await picker.selectOption(String(60 + index));
    }
    const conflict = row.getByRole('combobox', { name: `Assignment for ${fileName}`, exact: true });
    if ((await conflict.count()) && (await conflict.inputValue()) === 'unassigned')
      await conflict.selectOption('nearest');
  }
  const add = dialog.getByRole('button', { name: ADD_SOUNDS });
  await expect(add).toBeEnabled();
  await add.click();
  await expect(dialog).not.toBeVisible();
}

/** The list of keys for one file, also when its note was heard and it has a key already. */
export async function importKeyPicker(page: Page, fileName: string) {
  await readyImport(page);
  const row = importRow(page, fileName);
  const choose = row.getByRole('button', { name: /^(No, choose another key|Change)$/ });
  const picker = row.getByRole('combobox', { name: `Assign key for ${fileName}`, exact: true });
  await choose.or(picker).waitFor({ state: 'visible' });
  if (await choose.isVisible()) await choose.click();
  return picker;
}

export async function assignImportKey(page: Page, fileName: string, note: number) {
  await (await importKeyPicker(page, fileName)).selectOption(String(note));
}
