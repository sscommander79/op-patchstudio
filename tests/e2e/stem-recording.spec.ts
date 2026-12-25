import { expect, test } from './control-audit-test';

test('track recording entry opens the production beginner workflow', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Record OP-XY tracks' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record OP-XY tracks' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '1. Connect' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '2. Choose tracks' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '3. Record' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: '4. Review' })).toBeVisible();
  await expect(dialog.getByLabel('BPM')).toHaveValue('120');
  await expect(dialog.getByText(/untouched modal send nothing/)).toBeVisible();
});

for (const width of [1280, 390])
  test(`track recorder ${width}px shows 13 fields, one Close, and leads to the setting that stops it`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Record OP-XY tracks' }).click();
    const dialog = page.getByRole('dialog', { name: 'Record OP-XY tracks' }),
      fields = dialog.locator('input:visible, select:visible'),
      tail = dialog.getByLabel('Tail seconds');
    await expect(dialog.getByRole('button', { name: 'Close', exact: true })).toHaveCount(1);
    await expect(fields).toHaveCount(13);
    await expect(tail).toBeHidden();
    await expect(
      dialog.getByRole('checkbox', { name: /I understand recording/ }),
    ).not.toBeChecked();
    // Eight bars at 120 BPM fill the 16 seconds, so the tail behind Advanced is one second too many.
    await dialog.getByLabel('Bars (4/4)').fill('8');
    await expect(dialog.getByRole('button', { name: 'Record selected' })).toBeDisabled();
    await dialog.getByRole('button', { name: 'Open it' }).click();
    await expect(tail).toBeFocused();
    await expect(fields).toHaveCount(24);
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    await tail.fill('0');
    await expect(dialog.getByRole('button', { name: 'Open it' })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Record selected' })).toBeEnabled();
    await expect(dialog.locator('details[data-advanced] > summary')).toHaveText(
      'Advanced 1 changed',
    );
  });

test('unsupported browser path stays readable and does not offer product simulation', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: undefined, configurable: true });
  });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Record OP-XY tracks' }).click();
  const dialog = page.getByRole('dialog', { name: 'Record OP-XY tracks' });
  await expect(dialog.getByRole('alert')).toContainText('Chrome or Edge on HTTPS');
  await expect(dialog.getByRole('button', { name: /simulate|fake/i })).toHaveCount(0);
});
