import { expect, type Download, type Locator, type Page } from '@playwright/test';

/** On a loaded machine the page can stand still for some seconds after the click, and opens then. */
const OPENING = { timeout: 20_000 };
export type StudioWorkspace = 'drum' | 'multisample' | 'library';

export async function openWorkspace(page: Page, workspace: StudioWorkspace) {
  const navigation = page.getByRole('navigation', { name: 'Workspace' });
  if (workspace === 'library')
    await navigation.getByRole('button', { name: 'Library', exact: true }).click();
  else {
    const editor = page.getByRole('region', {
      name: workspace === 'drum' ? /Drum pad instrument/ : /Multisample instrument/,
    });
    if (!(await editor.isVisible())) {
      await navigation.getByRole('button', { name: 'Overview', exact: true }).click();
      const open = page.getByRole('button', {
          name: workspace === 'drum' ? 'Open kit' : 'Open instrument',
          exact: true,
        }),
        choose = page.getByRole('button', { name: 'Choose a source', exact: true });
      if (workspace === 'drum') await open.click();
      else {
        // An instrument without recordings opens on its sources; its editor is one click further.
        await expect(open.or(choose)).toBeVisible();
        const empty = await choose.isVisible();
        await open.or(choose).click();
        if (empty) await page.getByRole('button', { name: 'Open the empty instrument →' }).click();
      }
    }
  }
  if (workspace === 'drum') await showDrumPads(page);
  else if (workspace === 'multisample')
    await expect(page.getByRole('region', { name: /Multisample instrument/ })).toBeVisible(OPENING);
  else
    await expect(page.getByRole('complementary', { name: 'Library collections' })).toBeVisible(
      OPENING,
    );
}

/** An empty kit opens on the list of its sources; its pads are one click further. */
export async function showDrumPads(page: Page) {
  const pads = page.getByRole('region', { name: /Drum pad instrument/ }),
    openKit = page.getByRole('button', { name: 'Open the empty kit →', exact: true });
  await expect(pads.or(openKit)).toBeVisible(OPENING);
  if (await openKit.isVisible()) await openKit.click();
  await expect(pads).toBeVisible();
}

export async function gotoWorkspace(page: Page, workspace: StudioWorkspace) {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await openWorkspace(page, workspace);
}

export async function projectAction(
  page: Page,
  name: 'Back up project' | 'Open project' | 'Use these settings for new instruments',
) {
  const menu = page.locator('details.studio-project-menu');
  if ((await menu.getAttribute('open')) === null) await menu.locator('summary').click();
  const action = menu.getByRole('button', { name, exact: true });
  await expect(action).toBeVisible();
  await action.click();
}

/** Beside the download, outside the project menu. */
export const saveToLibrary = (page: Page) =>
  page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Save', exact: true })
    .click();

/** The closed line of the download window. */
export const downloadAdvanced = (dialog: Locator) =>
  dialog.locator('details[data-advanced] > summary');

export async function downloadDevicePreset(page: Page): Promise<Download> {
  await page.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Download for OP-XY' });
  await expect(dialog).toBeVisible();
  const event = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download for OP-XY', exact: true }).click();
  const download = await event;
  await expect(dialog.getByRole('status', { name: 'Preset download status' })).toContainText(
    'browser was asked to save',
  );
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  return download;
}

export async function chooseDrumPadFile(page: Page, padName: string) {
  const desktop = page.getByRole('button', { name: padName, exact: true });
  const padByLabel: Record<string, number> = {
    KD1: 1,
    KD2: 2,
    SD1: 3,
    SD2: 4,
    RIM: 5,
    CLP: 6,
    TB: 7,
    SH: 8,
    CH: 9,
    CL: 10,
    OH: 11,
    CAB: 12,
    LT1: 13,
    RC: 14,
    MT: 15,
    CC: 16,
    HT: 17,
    COW: 18,
    TRI: 19,
    LT2: 20,
    LC: 21,
    WS: 22,
    HC: 23,
    GUI: 24,
  };
  const label = padName.split(' ')[0],
    mobile = page.getByRole('button', { name: new RegExp(`^Pad ${padByLabel[label]},`) });
  if (await desktop.count()) await desktop.click();
  else await mobile.click();
  const chooser = page.waitForEvent('filechooser');
  await page
    .getByRole('region', { name: 'Focused sample editor', exact: true })
    .getByRole('button', { name: 'Add sounds', exact: true })
    .click();
  await drumSource(page, 'Audio files').click();
  return chooser;
}

/** The one closed line of the editor in view, be it a kit or an instrument. */
export async function openEditorAdvanced(page: Page) {
  const summary = page
    .locator(':is(.drum-design, .studio-editor-root) > details[data-advanced] > summary')
    .filter({ visible: true });
  await expect(summary).toHaveCount(1);
  if (!(await summary.evaluate((element) => element.closest('details')!.open)))
    await summary.click();
  expect(await summary.evaluate((element) => element.closest('details')!.open)).toBe(true);
}

/** Focus and Table stand behind that line. */
export async function chooseView(page: Page, view: 'Focus' | 'Table') {
  await openEditorAdvanced(page);
  await page.getByRole('button', { name: view, exact: true }).click();
}

/** The settings of the chosen recording of an instrument, behind that line. */
export async function openRecordingSettings(page: Page) {
  await openEditorAdvanced(page);
  const settings = page.getByRole('region', { name: 'This recording', exact: true });
  await expect(settings).toBeVisible();
  return settings;
}

/** An instrument shows these settings at once behind its closed line, a kit has fold-outs for them. */
export async function openAdvanced(page: Page, name: RegExp) {
  if (!(await page.locator('.drum-design').count())) {
    await openEditorAdvanced(page);
    return page.getByRole('region', { name: 'All recordings', exact: true });
  }
  const details = page
    .locator('details.studio-advanced-disclosure')
    .filter({ hasText: name })
    .first();
  await openDrumAdvanced(page);
  if ((await details.getAttribute('open')) === null) await details.locator('summary').click();
  return details;
}

export async function expectDrumLoaded(page: Page, count: number) {
  // An empty kit can stand on the list of its sources, with its pads out of view.
  const pads = page.getByRole('region', {
    name: `Drum pad instrument, ${count} of 24 loaded`,
    includeHidden: count === 0,
  });
  if (count === 0) await expect(pads).toHaveCount(1);
  else await expect(pads).toBeVisible();
}

/** One of the four ways to add sounds, on the list that "Add sounds" and an empty kit show. */
export const drumSource = (
  page: Page,
  name: 'Audio files' | 'Record a whole kit' | 'Record one sound' | 'Slice a recording',
) =>
  page
    .getByRole('region', { name: 'add to your kit', exact: true })
    .getByRole('button', { name: new RegExp(`^${name}`) });

/** One of the three ways to begin an instrument, on the page with its sources. */
export const instrumentSource = (
  page: Page,
  name: 'Audio files' | 'Record an instrument' | 'Record one sound',
) =>
  page
    .getByRole('region', { name: 'Where will your sound come from?', exact: true })
    .getByRole('button', { name: new RegExp(`^${name}`) });

/** From the launch page to the recorder for one drum sound. */
export async function recordDrumSound(page: Page) {
  await page.getByRole('button', { name: 'Open kit', exact: true }).click();
  const list = page.getByRole('region', { name: 'add to your kit', exact: true }),
    add = page.getByRole('button', { name: 'Add sounds', exact: true });
  await expect(list.or(add).first()).toBeVisible(OPENING);
  await openDrumSources(page);
  await drumSource(page, 'Record one sound').click();
}

/** Shows the list of the sources, which an empty kit may show already. */
export async function openDrumSources(page: Page) {
  const list = page.getByRole('region', { name: 'add to your kit', exact: true });
  if (!(await list.isVisible()))
    await page.getByRole('button', { name: 'Add sounds', exact: true }).click();
  await expect(list).toBeVisible();
}

/** The settings of the chosen sound, behind the closed line. */
export const drumSound = (page: Page) =>
  page.getByRole('region', { name: 'This sound', exact: true });

/** The one closed line of the drum kit. The recorder has its own, inside its window. */
export const drumAdvanced = (page: Page) =>
  page.locator('.drum-design > details[data-advanced] > summary');

export async function expectMultisampleLoaded(page: Page, count: number) {
  await expect(
    page.getByRole('region', { name: `Multisample instrument, ${count} of 24 loaded` }),
  ).toBeVisible();
}

export async function multisampleAssignmentPicker(page: Page) {
  const editor = page.getByRole('region', { name: 'Chosen recording', exact: true });
  await editor.getByRole('button', { name: 'Change key', exact: true }).click();
  return editor.getByRole('combobox', { name: 'Key of this recording', exact: true });
}

/** Open the drum disclosure from its settled native open state, never transient visibility. */
export async function openDrumAdvanced(page: Page) {
  const summary = drumAdvanced(page);
  await expect(summary).toBeVisible();
  if (!(await summary.evaluate((element) => element.closest('details')!.open)))
    await summary.click();
  expect(await summary.evaluate((element) => element.closest('details')!.open)).toBe(true);
}
