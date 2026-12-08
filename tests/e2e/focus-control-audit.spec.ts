import { test, expect } from './control-audit-test';
import { gotoWorkspace } from './workspace-actions';

test('focused drum controls persist modes trim and slider gestures with Undo', async ({ page }) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Focused sample editor', exact: true });
  const options = page.getByRole('dialog', { name: 'Sample options', exact: true });
  const openOptions = () =>
    editor.getByRole('button', { name: 'Sound settings →', exact: true }).click();
  const undo = () =>
    page
      .getByRole('region', { name: 'Instrument project controls', exact: true })
      .getByRole('button', { name: 'Undo', exact: true })
      .click();
  await openOptions();
  const mode = options.getByRole('combobox', { name: 'Play mode', exact: true });
  await expect(mode).toBeVisible();
  const originalMode = await mode.inputValue();
  for (const value of ['oneshot', 'group', 'loop', 'gate'].filter(
    (value) => value !== originalMode,
  )) {
    await mode.selectOption(value);
    await options.getByRole('button', { name: 'Save', exact: true }).click();
    await openOptions();
    await expect(mode).toHaveValue(value);
    await options.getByRole('button', { name: 'Cancel', exact: true }).click();
    await undo();
    await openOptions();
    await expect(mode).toHaveValue(originalMode);
  }
  await options.getByRole('button', { name: 'Cancel', exact: true }).click();
  const zoom = page.getByRole('dialog', { name: 'Zoom and edit', exact: true });
  const openZoom = () => editor.getByRole('button', { name: 'Trim', exact: true }).click();
  for (const label of ['Playback start frames', 'Playback end frames']) {
    await openZoom();
    // Studio Seed is an exact 44.1 kHz fixture: the former 0.01-second start is 441 frames.
    await expect(zoom.getByLabel('Playback end frames', { exact: true })).toHaveValue('21168');
    const field = zoom.getByLabel(label, { exact: true });
    const original = await field.inputValue();
    const changed = label.startsWith('Playback start') ? '441' : String(Number(original) / 2);
    await field.fill(changed);
    await zoom.getByRole('button', { name: 'Save markers', exact: true }).click();
    await openZoom();
    await expect(field).toHaveValue(changed);
    await zoom.getByRole('button', { name: 'Cancel', exact: true }).click();
    await undo();
    await openZoom();
    await expect(field).toHaveValue(original);
    await zoom.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
  for (const label of ['Transpose (semitones)', 'Gain (dB)', 'Pan (−100 left to 100 right)']) {
    await openOptions();
    const slider = options.getByRole('slider', { name: label, exact: true });
    const original = await slider.getAttribute('aria-valuenow');
    await slider.focus();
    await slider.press('ArrowRight');
    await slider.blur();
    await options.getByRole('button', { name: 'Save', exact: true }).click();
    await openOptions();
    await expect(slider).toHaveAttribute('aria-valuenow', String(Number(original) + 1));
    await options.getByRole('button', { name: 'Cancel', exact: true }).click();
    await undo();
    await openOptions();
    await expect(slider).toHaveAttribute('aria-valuenow', original!);
    await options.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
});

test('focused drum moves a sound to an empty pad then Undo restores its position', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await page.getByRole('button', { name: 'Organize →', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Focused sample editor' });
  await expect(editor.getByRole('button', { name: 'Listen', exact: true })).toBeVisible();
  const original = await editor.getByRole('heading', { level: 2 }).textContent();
  await editor.getByLabel('Move or swap with pad').selectOption('23');
  await editor.getByRole('button', { name: 'Move or swap', exact: true }).click();
  await expect(editor.getByRole('heading', { level: 2 })).toHaveText(original || '');
  await expect(editor.getByText('GUI · key 24', { exact: true })).toBeVisible();
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  const lowerBank = page.getByRole('button', { name: 'Lower pads 1–12', exact: true });
  if (await lowerBank.isVisible()) await lowerBank.click();
  await page.locator('[data-drum-pad="0"]').click();
  await expect(editor.getByRole('heading', { level: 2 })).toHaveText(original || '');
  await expect(editor.getByText('KD1 · key 01', { exact: true })).toBeVisible();
});

test('focused drum clear cancellation preserves sound and confirmation is undoable', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await page.getByRole('button', { name: 'Organize →', exact: true }).click();
  const editor = page.getByRole('region', { name: 'Focused sample editor' }),
    title = editor.getByRole('heading', { level: 2 });
  await expect(editor.getByRole('button', { name: 'Listen', exact: true })).toBeVisible();
  const original = await title.textContent();
  await editor.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'cancel', exact: true }).click();
  await expect(title).toHaveText(original || '');
  await expect(editor.getByText('KD1 · key 01', { exact: true })).toBeVisible();
  await editor.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'ok', exact: true }).click();
  await expect(title).toHaveText('No sound assigned');
  await expect(editor.getByText('KD1 · key 01', { exact: true })).toBeVisible();
  await page
    .getByRole('region', { name: 'Instrument project controls', exact: true })
    .getByRole('button', { name: 'Undo', exact: true })
    .click();
  await expect(title).toHaveText(original || '');
  await expect(editor.getByText('KD1 · key 01', { exact: true })).toBeVisible();
});
