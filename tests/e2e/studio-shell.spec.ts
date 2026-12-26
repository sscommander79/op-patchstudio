import { expect, test } from './control-audit-test';
import { instrumentSource, recordDrumSound, openWorkspace } from './workspace-actions';

test('desktop studio uses the available width and has one brand header', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('.studio-shell')).toBeVisible();
  const shellWidth = await page
    .locator('.studio-shell')
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(shellWidth).toBeGreaterThan(1300);
  await expect(page.locator('.studio-shell-brand')).toHaveCount(1);
  await expect(page.locator('.studio-app-header')).toHaveCount(0);
  await expect(page.locator('.studio-shell-sidebar')).toHaveCount(0);
});

test('overview does not load the drum editor until it is opened', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));
  await page.goto('/', { waitUntil: 'networkidle' });
  expect(requested.some((url) => /\/DrumTool(?:\.tsx|-[^/]+\.js)/.test(url))).toBe(false);
  await page.getByRole('button', { name: 'Open kit', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'where are your drum sounds?' })).toBeVisible();
  expect(requested.some((url) => /\/DrumTool(?:\.tsx|-[^/]+\.js)/.test(url))).toBe(true);
});

test('overview defers recording workspaces until requested', async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => requested.push(request.url()));
  await page.goto('/', { waitUntil: 'networkidle' });
  expect(
    requested.some((url) =>
      /\/(?:StemRecordingModal|SliceAudioModal)(?:\.tsx|-[^/]+\.js)/.test(url),
    ),
  ).toBe(false);
  await page.getByRole('button', { name: 'Record OP-XY tracks', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Record OP-XY tracks', exact: true }),
  ).toBeVisible();
  expect(requested.some((url) => /\/StemRecordingModal(?:\.tsx|-[^/]+\.js)/.test(url))).toBe(true);
});

test('top-level workspace navigation survives reload and browser Back', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Copy to OP-XY', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/transfer$/);
  await page.reload();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Overview', exact: true }).click();
  await page.getByRole('button', { name: 'Library', exact: true }).click();
  await expect(page).toHaveURL(/#\/studio\/library$/);
  await page.reload();
  await expect(page.getByText('Studio / Library')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeVisible();
});

test('drum sound path reaches manual recording; Help search and navigation preserve the recorder', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeVisible();
  await recordDrumSound(page);
  const recorder = page.getByRole('dialog', { name: 'Record one sound', exact: true });
  await expect(recorder).toBeVisible({ timeout: 20_000 });
  await expect(recorder.getByLabel('Sound comes from')).toBeFocused();
  await page.goBack();
  await expect(recorder).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/drum$/);

  await recorder.getByRole('button', { name: 'Recording help' }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help).toBeVisible();
  await expect(help.getByRole('heading', { name: 'Recording and review' })).toBeVisible();
  await help.getByRole('searchbox', { name: 'Search help' }).fill('backup');
  await expect(help.getByRole('heading', { name: 'Recording and review' })).toBeHidden();
  await help.getByRole('button', { name: 'Software synth connections' }).click();
  await expect(help.getByRole('searchbox', { name: 'Search help' })).toHaveValue('');
  await expect(help.getByRole('heading', { name: 'Software synth connections' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(help).toBeHidden();
  await expect(recorder).toBeVisible();
  await expect(recorder.getByRole('button', { name: 'Recording help' })).toBeFocused();

  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview' })
    .evaluate((button) => (button as HTMLElement).click());
  await expect(recorder).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeHidden();
  await recorder.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(recorder).toBeHidden();
});

test('the sources of an instrument and of a drum kit reach their actual recorders', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await instrumentSource(page, 'Record an instrument').click();
  const recorder = page.getByRole('dialog', { name: 'Record an instrument', exact: true });
  await expect(recorder).toBeVisible({ timeout: 20_000 });
  await expect(recorder.getByLabel('Sound comes from')).toBeFocused();
  await expect(recorder.getByRole('heading', { level: 3 })).toHaveText([
    '1. Connect',
    '2. Check',
    '3. Record',
  ]);
  await expect(recorder.getByRole('button', { name: 'Play a test note' })).toBeVisible();
  await recorder.getByRole('button', { name: 'Close', exact: true }).click();
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview' })
    .click();
  await recordDrumSound(page);
  const one = page.getByRole('dialog', { name: 'Record one sound', exact: true });
  await expect(one).toBeVisible({ timeout: 20_000 });
  await expect(one.getByRole('button', { name: 'Play a test note' })).toHaveCount(0);
  await expect(one.getByLabel('Sound comes from')).toBeFocused();
});

test('the copy page has the four steps one click away and keeps an editable project apart from them', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Copy to OP-XY' })
    .click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true }),
  ).toBeVisible();
  await expect(page.getByRole('main').getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('heading', { name: 'Keep your project' })).toBeVisible();
  await expect(page.getByText(/it does not hold the Library/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Back up project', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open project', exact: true })).toBeVisible();
  // Each action is on a screen once: saving and the download belong to the kit and the instrument.
  await expect(page.getByRole('button', { name: 'Download for OP-XY', exact: true })).toHaveCount(
    0,
  );
  await openWorkspace(page, 'drum');
  await expect(page.getByRole('button', { name: 'Download for OP-XY', exact: true })).toBeVisible();
  await page.locator('details.studio-project-menu summary').click();
  await expect(
    page.getByText(
      'A project backup keeps editable audio and settings. An OP-XY preset is a separate file for your device.',
    ),
  ).toBeVisible();
});

test('narrow Overview and Help retain usable navigation without page overflow', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeVisible();
  await expect(
    page.getByRole('navigation', { name: 'Workspace' }).getByRole('button', { name: 'Library' }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('button', { name: 'Help', exact: true }).last().click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help).toBeVisible();
  await expect(help.getByRole('button', { name: 'Close Help' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('route focus keeps narrow navigation visible and uses the shell as the only workspace map', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole('button', { name: 'Help', exact: true }).last()).toBeInViewport();
  await page.getByRole('button', { name: 'Choose a source', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Where will your sound come from?' }),
  ).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole('button', { name: 'Help', exact: true }).last()).toBeInViewport();
  const outline = await page
    .getByRole('heading', { name: 'Where will your sound come from?' })
    .evaluate((element) => getComputedStyle(element).outlineStyle);
  expect(outline).toBe('none');
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Overview' })
    .click();
  await page.getByRole('button', { name: 'Open kit', exact: true }).click();
  await expect(page.getByText('Studio / Drum kit editor')).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'main navigation tabs' })).toHaveCount(0);
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: 'Library' })
    .click();
  await expect(page.getByText('Studio / Library')).toBeVisible();
});

test('the launch page has seven buttons besides the footer, and each place is one click away', async ({
  page,
}) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'What are you working on?' })).toBeVisible();
  const outsideFooter = await page
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => !button.closest('footer'))
        .map((button) => button.getAttribute('aria-label') ?? button.textContent?.trim()),
    );
  expect(outsideFooter).toEqual([
    'Overview',
    'Library',
    'Copy to OP-XY',
    'Help',
    'Open kit →',
    'Choose a source →',
    'Record OP-XY tracks',
  ]);
});
