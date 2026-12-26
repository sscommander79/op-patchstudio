import { test, expect, type Page } from './control-audit-test';
import { drumAdvanced, gotoWorkspace, openWorkspace, saveToLibrary } from './workspace-actions';

test('theme picker persists explicit choices and follows system changes', async ({ page }) => {
  await page.goto('/');
  const picker = page.getByRole('combobox', { name: 'Theme', exact: true });
  for (const choice of ['dark', 'light']) {
    await picker.selectOption(choice);
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', choice);
    await page.reload();
    await expect(picker).toHaveValue(choice);
    await expect(page.locator('html')).toHaveAttribute('data-studio-theme', choice);
  }
  await picker.selectOption('system');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-studio-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-studio-theme', 'light');
});

test('start new discards the offered session while retaining library presets', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await drumAdvanced(page).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const name = page.getByLabel('Instrument name', { exact: true });
  await name.fill('Recovery library keep');
  await name.blur();
  await saveToLibrary(page);
  await expect(
    page.getByText('Saved drum kit “Recovery library keep” to the library in this browser.', {
      exact: true,
    }),
  ).toBeVisible();
  await name.fill('Discard this draft');
  await name.blur();
  await expect(page.getByRole('status').filter({ hasText: 'Saved in this browser' })).toBeVisible();
  await page.reload();
  const recovery = page.getByRole('dialog', { name: 'Restore saved work?', exact: true });
  await expect(recovery).toBeVisible();
  await expect(recovery).toContainText('It cannot be brought back afterwards.');
  await recovery
    .getByRole('button', { name: 'Discard saved work and start new', exact: true })
    .click();
  await expect(recovery).toBeHidden();
  await openWorkspace(page, 'drum');
  await expect(
    page.getByRole('region', { name: 'Drum pad instrument, 0 of 24 loaded', exact: true }),
  ).toBeVisible();
  await expect(name).not.toHaveValue('Discard this draft');
  await openWorkspace(page, 'library');
  await expect(
    page.getByRole('checkbox', { name: 'Select Recovery library keep', exact: true }),
  ).toBeVisible();
});

/** As the service worker tells it when other tabs hold back an update. */
const tellOfUpdate = (page: Page) =>
  page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent('message', { data: { type: 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS' } }),
    ),
  );

for (const width of [390, 1280])
  test(`the update notice covers no control and moves nothing above it at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    for (const place of ['overview', 'source', 'transfer', 'drum']) {
      await page.goto('about:blank');
      await page.goto(`/#/studio/${place}`);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      if (place === 'drum')
        await expect(
          page.getByRole('region', { name: 'add to your kit', exact: true }),
        ).toBeVisible();
      const controls = () =>
        page.locator('button, a[href], input, select, summary').evaluateAll((all) =>
          all
            .filter((one) => !one.closest('.studio-pwa-notice') && one.checkVisibility())
            .map((one) => {
              const { left, top, right, bottom } = one.getBoundingClientRect();
              return {
                left,
                right,
                top: top + scrollY,
                bottom: bottom + scrollY,
                footer: !!one.closest('footer'),
              };
            }),
        );
      // A font that arrives in between would change the widths.
      await page.evaluate(async () => void (await document.fonts.ready));
      const before = await controls();
      await tellOfUpdate(page);
      const notice = page.locator('.studio-pwa-notice');
      await expect(notice).toBeVisible();
      const after = await controls(),
        own = await notice.evaluate((element) => {
          const { left, top, right, bottom } = element.getBoundingClientRect();
          return { left, right, top: top + scrollY, bottom: bottom + scrollY };
        });
      const covered = after.filter(
        (one) =>
          one.left < own.right &&
          own.left < one.right &&
          one.top < own.bottom &&
          own.top < one.bottom,
      );
      expect(covered, place).toEqual([]);
      expect(
        after.filter(({ footer }) => !footer),
        place,
      ).toEqual(before.filter(({ footer }) => !footer));
    }
  });

test('the update notice does not come under a press that has begun', async ({ page }) => {
  await page.goto('/');
  const open = page.getByRole('button', { name: 'Library', exact: true }),
    notice = page.locator('.studio-pwa-notice');
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  const bounds = (await open.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await tellOfUpdate(page);
  await page.waitForTimeout(700);
  await expect(notice).toHaveCount(0);
  await page.mouse.up();
  await expect(page).toHaveURL(/#\/studio\/library$/);
  await expect(notice).toBeVisible();
});
