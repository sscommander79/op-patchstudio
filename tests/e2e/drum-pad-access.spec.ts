import { expect, test } from './control-audit-test';
import { openWorkspace } from './workspace-actions';

for (const width of [1440, 1024]) {
  test(`desktop drum workbench keeps both banks beside the editor at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await openWorkspace(page, 'drum');

    const pads = page.getByRole('group', { name: 'Drum keyboard', exact: true });
    const editor = page.getByRole('region', { name: 'Focused sample editor', exact: true });
    const keyboard = await pads.boundingBox();
    const focus = await editor.boundingBox();
    expect(keyboard).not.toBeNull();
    expect(focus).not.toBeNull();
    expect(focus!.y).toBeGreaterThanOrEqual(keyboard!.y + keyboard!.height - 2);
    await expect(pads.getByRole('button')).toHaveCount(24);
    for (const key of await pads.getByRole('button').all()) {
      await expect(key).toBeVisible();
      const bounds = await key.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(keyboard!.x);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(keyboard!.x + keyboard!.width);
    }
    await expect(
      pads.getByRole('button', { name: 'KD1 drum key A', exact: true }),
    ).toHaveAccessibleDescription('SELECTED');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

for (const width of [1280, 900, 770]) {
  test(`all desktop drum pads remain reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await openWorkspace(page, 'drum');
    const pads = page.getByRole('group', { name: 'Drum keyboard', exact: true });
    await expect(pads.locator('[data-drum-pad]')).toHaveCount(24);
    const first = pads.getByRole('button', { name: 'KD1 drum key A', exact: true });
    const last = pads.getByRole('button', { name: 'GUI drum key J', exact: true });
    const w = await pads.locator('[data-drum-pad="1"]').boundingBox();
    const a = await first.boundingBox();
    const s = await pads.locator('[data-drum-pad="2"]').boundingBox();
    expect(w).not.toBeNull();
    expect(a).not.toBeNull();
    expect(s).not.toBeNull();
    expect(w!.y + w!.height).toBeLessThanOrEqual(a!.y);
    expect(w!.x + w!.width / 2).toBeGreaterThan(a!.x + a!.width / 2);
    expect(w!.x + w!.width / 2).toBeLessThan(s!.x + s!.width / 2);
    expect(
      await first
        .locator('.studio-drum-pad-status')
        .evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    ).toBeGreaterThanOrEqual(10);
    await expect(first.locator('.drum-design-cap-label')).toHaveCSS('text-align', 'center');
    // cab49ea puts both banks in a single hardware surface; bank wrappers use display:contents.
    const bounds = await pads.boundingBox();
    for (const key of await pads.getByRole('button').all()) {
      await expect(key).toBeVisible();
      const keyBounds = await key.boundingBox();
      expect(keyBounds!.x).toBeGreaterThanOrEqual(bounds!.x);
      expect(keyBounds!.x + keyBounds!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
    }
    await expect(pads.getByText('Lower pads · 1–12')).toBeAttached();
    await expect(pads.getByText('Upper pads · 13–24')).toBeAttached();
    await last.click();
    await expect(
      page
        .getByRole('region', { name: 'Focused sample editor', exact: true })
        .getByRole('heading', { name: 'No sound assigned', exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Focused sample editor', exact: true })
        .getByText('GUI · key 24', { exact: true }),
    ).toBeVisible();
    await first.click();
    await expect(
      page
        .getByRole('region', { name: 'Focused sample editor', exact: true })
        .getByRole('heading', { name: 'No sound assigned', exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole('region', { name: 'Focused sample editor', exact: true })
        .getByText('KD1 · key 01', { exact: true }),
    ).toBeVisible();
    await expect(first.locator('.studio-drum-pad-status')).toHaveText('SELECTED');
    await expect(last.locator('.studio-drum-pad-status')).toHaveText('EMPTY');
    await pads.locator('[data-drum-pad="11"]').press('ArrowRight');
    await expect(pads.locator('[data-drum-pad="12"]')).toBeFocused();
    await page
      .getByRole('region', { name: 'Focused sample editor', exact: true })
      .getByRole('button', { name: 'Add sounds', exact: true })
      .click();
    await expect(page.getByRole('button', { name: 'Choose files', exact: true })).toBeVisible();
    for (const what of ['a whole kit', 'one sound'])
      await expect(
        page.getByRole('button', { name: `Record ${what} record →`, exact: true }),
      ).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('phone bank controls still expose all 24 drum slots', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await openWorkspace(page, 'drum');
  const pads = page.getByRole('group', { name: 'Drum keyboard', exact: true });
  await expect(pads.locator('[data-drum-pad]')).toHaveCount(12);
  const upperRow = await pads.locator('.studio-pad-row--upper').boundingBox();
  const lowerRow = await pads.locator('.studio-pad-row--lower').boundingBox();
  expect(upperRow).not.toBeNull();
  expect(lowerRow).not.toBeNull();
  expect(lowerRow!.y).toBeGreaterThanOrEqual(upperRow!.y + upperRow!.height);
  const grid = await pads.locator('.studio-mobile-pad-grid').boundingBox();
  const lastLowerKey = await pads.locator('[data-drum-pad="11"]').boundingBox();
  expect(grid).not.toBeNull();
  expect(lastLowerKey).not.toBeNull();
  expect(lastLowerKey!.width).toBeGreaterThanOrEqual(44);
  expect(lastLowerKey!.x + lastLowerKey!.width).toBeLessThanOrEqual(grid!.x + grid!.width);
  const upperKey = await pads.locator('[data-drum-pad="1"]').boundingBox();
  const upperStatus = await pads
    .locator('[data-drum-pad="1"] .studio-drum-pad-status')
    .boundingBox();
  expect(upperKey).not.toBeNull();
  expect(upperStatus).not.toBeNull();
  expect(upperStatus!.y).toBeGreaterThanOrEqual(upperKey!.y + upperKey!.height);
  expect(lowerRow!.y).toBeGreaterThanOrEqual(upperStatus!.y + upperStatus!.height);
  await pads.getByRole('button', { name: 'Upper pads 13–24', exact: true }).click();
  await pads.locator('[data-drum-pad="23"]').click();
  const focus = page.getByRole('region', { name: 'Focused sample editor', exact: true });
  await expect(focus.getByRole('paragraph').filter({ hasText: /^GUI · key 24$/ })).toBeVisible();
  await expect(
    focus.getByRole('heading', { name: 'No sound assigned', exact: true }),
  ).toBeVisible();
  await expect(focus.getByRole('paragraph').filter({ hasText: /^Empty key$/ })).toBeVisible();
  await pads.getByRole('button', { name: 'Lower pads 1–12', exact: true }).click();
  await pads.locator('[data-drum-pad="0"]').click();
  await expect(focus.getByRole('paragraph').filter({ hasText: /^KD1 · key 01$/ })).toBeVisible();
  await expect(
    focus.getByRole('heading', { name: 'No sound assigned', exact: true }),
  ).toBeVisible();
  await expect(focus.getByRole('paragraph').filter({ hasText: /^Empty key$/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('loaded labels remain legible on the narrow drum keys', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await openWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const loadedLabels = page.locator(
    '.studio-mobile-pad-grid .studio-pad-row--lower [data-pad-state="loaded"] .studio-drum-pad-status',
  );
  await expect(loadedLabels.first()).toBeVisible();
  for (const status of await page
    .locator('.studio-mobile-pad-grid .studio-drum-pad-status')
    .all()) {
    expect(
      await status.evaluate((element) => parseFloat(getComputedStyle(element).fontSize)),
    ).toBeGreaterThanOrEqual(10);
  }
  const clipped = await loadedLabels.evaluateAll(
    (labels) => labels.filter((label) => label.scrollWidth > label.clientWidth).length,
  );
  expect(clipped).toBe(0);
});
