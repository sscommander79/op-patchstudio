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
