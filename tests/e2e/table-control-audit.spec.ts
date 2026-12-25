import { test, expect } from './control-audit-test';
import { gotoWorkspace } from './workspace-actions';

for (const width of [1440, 390]) {
  test(`drum table ${width}px settings Save Cancel and Undo preserve edits`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await gotoWorkspace(page, 'drum');
    await page.getByText('Advanced settings +', { exact: true }).click();
    await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    const settings = page.getByTitle('settings', { exact: true }).first();
    await settings.click();
    const dialog = page.getByRole('dialog', { name: 'Sample options', exact: true });
    const mode = dialog.getByRole('combobox', { name: 'Play mode', exact: true });
    const forward = dialog.getByRole('button', {
      name: 'Direction: Forward. Switch to reverse',
      exact: true,
    });
    const reverse = dialog.getByRole('button', {
      name: 'Direction: Reverse. Switch to forward',
      exact: true,
    });
    await expect(mode).toHaveValue('oneshot');
    await mode.selectOption('loop');
    await forward.click();
    for (const id of ['sample-transpose', 'sample-gain', 'sample-pan']) {
      const slider = dialog.locator(`[id="${id}"]`);
      await slider.focus();
      await page.keyboard.press('ArrowRight');
    }
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    await settings.click();
    await expect(mode).toHaveValue('oneshot');
    await expect(forward).toBeVisible();
    await mode.selectOption('group');
    await forward.click();
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(dialog).toBeHidden();
    await settings.click();
    await expect(mode).toHaveValue('group');
    await expect(reverse).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    await settings.click();
    await expect(mode).toHaveValue('oneshot');
    await expect(forward).toBeVisible();
  });
  test(`drum table ${width}px clear and undo restore a loaded pad`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await gotoWorkspace(page, 'drum');
    await page.getByText('Advanced settings +', { exact: true }).click();
    await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
    await page.getByRole('button', { name: 'Table', exact: true }).click();
    const clear = page.getByTitle('clear', { exact: true }).first();
    await expect(clear).toBeEnabled();
    await clear.click();
    await page.getByRole('button', { name: 'ok', exact: true }).click();
    await expect(clear).toBeDisabled();
    await page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
    await expect(clear).toBeEnabled();
  });
}

test('bulk editing all ten demo sounds is one undoable operation', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Focused sample editor' });
  await expect(editor.getByRole('button', { name: 'Listen', exact: true })).toBeVisible();
  // The notice that other tabs hold back an update, as the service worker asks for it.
  await page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent('message', { data: { type: 'OPSTUDIO_UPDATE_BLOCKED_OPEN_TABS' } }),
    ),
  );
  await expect(page.locator('.studio-pwa-notice')).toBeVisible();
  await page.getByRole('button', { name: 'Edit multiple sounds', exact: true }).click();
  await expect(page.locator('.studio-pwa-notice')).not.toBeVisible();
  const dialog = page.getByRole('dialog', { name: 'Bulk edit samples', exact: true });
  await dialog.getByRole('combobox', { name: 'Play mode', exact: true }).selectOption('gate');
  for (const [index, value] of ['12', '-6', '25'].entries())
    await dialog.locator('input[type="number"]').nth(index).fill(value);
  for (const index of [1, 2]) {
    const slider = dialog.locator('input[type="range"]').nth(index);
    const before = Number(await slider.inputValue());
    await slider.focus();
    await slider.press('ArrowRight');
    await expect(slider).toHaveValue(String(before + 1));
    await slider.press('ArrowLeft');
    await expect(slider).toHaveValue(String(before));
  }
  await dialog.getByRole('button', { name: 'Apply to 10 samples', exact: true }).click();
  await expect(dialog).toBeHidden();
  await editor.getByRole('button', { name: 'Sound settings →', exact: true }).click();
  const options = page.getByRole('dialog', { name: 'Sample options', exact: true });
  await expect(options.getByRole('combobox', { name: 'Play mode', exact: true })).toHaveValue(
    'gate',
  );
  await expect(
    options.getByRole('slider', { name: 'Transpose (semitones)', exact: true }),
  ).toHaveAttribute('aria-valuenow', '12');
  await expect(options.getByRole('slider', { name: 'Gain (dB)', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '-6',
  );
  await expect(
    options.getByRole('slider', { name: 'Pan (−100 left to 100 right)', exact: true }),
  ).toHaveAttribute('aria-valuenow', '25');
  await options.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await editor.getByRole('button', { name: 'Sound settings →', exact: true }).click();
  await expect(options.getByRole('combobox', { name: 'Play mode', exact: true })).toHaveValue(
    'oneshot',
  );
  await expect(
    options.getByRole('slider', { name: 'Transpose (semitones)', exact: true }),
  ).toHaveAttribute('aria-valuenow', '0');
  await expect(options.getByRole('slider', { name: 'Gain (dB)', exact: true })).toHaveAttribute(
    'aria-valuenow',
    '0',
  );
  await expect(
    options.getByRole('slider', { name: 'Pan (−100 left to 100 right)', exact: true }),
  ).toHaveAttribute('aria-valuenow', '0');
});
