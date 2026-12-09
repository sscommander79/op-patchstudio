import { test, expect } from './control-audit-test';
import { gotoWorkspace } from './workspace-actions';
import { applyAudioImport } from './import-helpers';
import { nativeControlKeys } from './keyboard-policy';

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

test('multisample focus changes keep Replace sample stationary at 390px', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 1000 });
  await gotoWorkspace(page, 'multisample');
  const frames = 4800;
  const buffer = Buffer.alloc(44 + frames * 2);
  buffer.write('RIFF');
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(48000, 24);
  buffer.writeUInt32LE(96000, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(frames * 2, 40);
  for (let i = 0; i < frames; i++)
    buffer.writeInt16LE(Math.round(10000 * Math.sin(i / 20)), 44 + i * 2);
  await page.getByLabel('choose multisample audio files').setInputFiles({
    name: 'audit-C4.wav',
    mimeType: 'audio/wav',
    buffer,
  });
  await applyAudioImport(page);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const root = page.getByPlaceholder('C4 or 60').first();
  const original = await root.inputValue();
  for (const value of ['64', '0', 'Bb4']) {
    await root.fill(value);
    await root.press('Enter');
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(root).toHaveValue(original);
  }
  await root.fill('invalid');
  await root.blur();
  await expect(root).toHaveValue(original);
  const focus = page.getByRole('button', { name: 'Focus', exact: true });
  await focus.click();
  const replace = page.getByRole('button', { name: 'Replace sample', exact: true });
  await expect(replace).toBeVisible();
  await focus.evaluate((button) => button.focus());
  await expect(focus).toBeFocused();
  await replace.scrollIntoViewIfNeeded();
  // Capture each rendered focus state: immediate rectangle reads can precede WebKit's grid relayout.
  await testInfo.attach('focused-view-switch', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  const measure = async () => ({
    replace: await replace.boundingBox(),
    columns: await page.locator('.studio-editor-stage--multisample > div').evaluateAll((columns) =>
      columns.map((column) => ({
        className: column.className,
        height: column.getBoundingClientRect().height,
      })),
    ),
    scrollY: await page.evaluate(() => scrollY),
  });
  const before = await measure();
  await replace.evaluate((button) => button.focus());
  await expect(replace).toBeFocused();
  await testInfo.attach('focused-replace', {
    body: await page.screenshot(),
    contentType: 'image/png',
  });
  const after = await measure();
  await testInfo.attach('focus-layout', {
    body: JSON.stringify({ before, after }, null, 2),
    contentType: 'application/json',
  });
  expect(before.replace).not.toBeNull();
  expect(after.replace).not.toBeNull();
  expect(Math.abs(after.replace!.y - before.replace!.y)).toBeLessThanOrEqual(0.5);
});

test('drum detailed editor transfers focus and resets when selecting another pad', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  const editor = page.getByRole('region', { name: 'Focused sample editor', exact: true });
  await editor.getByRole('button', { name: 'Organize →', exact: true }).click();
  const detailed = editor.getByRole('button', { name: 'Detailed sample editor', exact: true });
  await detailed.click();
  const back = editor.getByRole('button', { name: 'Back to compact editor', exact: true });
  await expect(back).toBeFocused();
  await back.click();
  await expect(detailed).toBeFocused();
  await detailed.click();
  await expect(back).toBeFocused();
  const pad2 = page
    .getByRole('group', { name: 'Drum keyboard', exact: true })
    .locator('[data-drum-pad="2"]');
  await pad2.click();
  await expect(pad2).toBeFocused();
  await expect(back).toHaveCount(0);
  await expect(editor.getByText('SD1 · key 03', { exact: true })).toBeVisible();
});

test('selection from the detailed drum editor restores focus to its compact entry', async ({
  page,
}) => {
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Drum pad instrument, 10 of 24 loaded', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('group', { name: 'Drum keyboard', exact: true })
    .locator('[data-drum-pad="0"]')
    .click();
  const editor = page.getByRole('region', { name: 'Focused sample editor', exact: true });
  await editor.getByRole('button', { name: 'Organize →', exact: true }).click();
  const detailed = editor.getByRole('button', { name: 'Detailed sample editor', exact: true });
  await detailed.click();
  await editor
    .getByRole('combobox', { name: 'Move or swap with pad', exact: true })
    .selectOption('23');
  await editor.getByRole('button', { name: 'Move or swap', exact: true }).click();
  await expect(detailed).toBeFocused();
  await expect(editor.getByText('GUI · key 24', { exact: true })).toBeVisible();
  await detailed.click();
  await editor.getByRole('button', { name: 'Previous pad', exact: true }).click();
  await expect(detailed).toBeFocused();
  await expect(editor.getByText('HC · key 23', { exact: true })).toBeVisible();
});

test('OP-XY light drum table has a visible Tab focus indicator', async ({ page, context }) => {
  const keys = await nativeControlKeys(context);
  await page.addInitScript(() => {
    localStorage.setItem('opstudio-appearance', 'opxy');
    localStorage.setItem('opstudio-theme', 'light');
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await gotoWorkspace(page, 'drum');
  await page.getByText('Advanced settings +', { exact: true }).click();
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const table = page.locator('.drum-sample-table');
  // Table inputs are file choosers hidden from Tab order. Its row buttons are the keyboard targets.
  await expect(table.locator('input:not([type="file"])')).toHaveCount(0);
  const target = table.getByTitle('settings', { exact: true }).first();
  await target.focus();
  await page.keyboard.press(keys.backward);
  await page.keyboard.press(keys.forward);
  await expect(target).toBeFocused();
  const indicator = await target.evaluate((element) => {
    const style = getComputedStyle(element);
    let surface: Element | null = element.parentElement;
    while (surface && getComputedStyle(surface).backgroundColor === 'rgba(0, 0, 0, 0)')
      surface = surface.parentElement;
    const luminance = (color: string) =>
      color
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
        .reduce((sum, value, index) => {
          const channel = value / 255;
          return (
            sum +
            (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4) *
              [0.2126, 0.7152, 0.0722][index]
          );
        }, 0);
    const foreground = luminance(style.outlineColor),
      background = luminance(getComputedStyle(surface!).backgroundColor);
    return {
      style: style.outlineStyle,
      width: parseFloat(style.outlineWidth),
      ratio: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05),
    };
  });
  expect(indicator.style).not.toBe('none');
  expect(indicator.width).toBeGreaterThanOrEqual(2);
  expect(indicator.ratio).toBeGreaterThanOrEqual(3);
});
