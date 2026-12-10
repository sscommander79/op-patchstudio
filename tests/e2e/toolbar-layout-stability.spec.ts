import { expect, test, type Locator, type Page } from '@playwright/test';
import { installToolbarStorageControl, writeCompetingRevision } from './toolbar-storage-control';

for (const workspace of ['drum', 'multisample'] as const) {
  for (const fileActions of [false, true]) {
    for (const fontPercent of [100, 200]) {
      // Both sides of the phone boundary and 52rem at the actual root font size.
      const boundary = (52 * 16 * fontPercent) / 100;
      const widths = [
        ...new Set([
          390,
          640,
          641,
          700,
          800,
          834,
          860,
          1024,
          1280,
          boundary - 1,
          boundary,
          boundary + 1,
        ]),
      ];
      for (const width of widths) {
        test(`${workspace}: ${fileActions ? 'file actions' : 'editor'} ${width}px ${fontPercent}%: actions stay fixed across real save states`, async ({
          page,
          context,
        }, testInfo) => {
          await page.setViewportSize({ width, height: width === 390 ? 640 : 720 });
          await page.clock.install();
          await installToolbarStorageControl(page);
          await page.goto(`/#/studio/${fileActions ? 'transfer' : workspace}`, {
            waitUntil: 'domcontentloaded',
          });
          if (fileActions)
            await page.getByLabel('Instrument to save or download').selectOption(workspace);
          await page.addStyleTag({ content: `html { font-size: ${fontPercent}% !important; }` });
          const toolbar = page.getByRole('region', {
            name: 'Instrument project controls',
            exact: true,
          });
          const status = toolbar.locator('.studio-save-state');
          const name = toolbar.getByRole('textbox', { name: 'Instrument name', exact: true });
          await expect(status).toHaveText('Checking saved work…');
          const projectMenu = toolbar.locator('.studio-project-menu summary');
          await projectMenu.click();
          const controls = toolbar.locator(
            '.studio-toolbar-actions > button, .studio-project-menu summary, .studio-project-menu-popover button',
          );
          const measure = async (intended: string) => {
            const result = await controls.evaluateAll((elements) => {
              const root = elements[0].closest('.studio-toolbar')!;
              const rect = (element: Element) => {
                const { x, y, width, height } = element.getBoundingClientRect();
                return {
                  name: element.textContent!.trim(),
                  x: x + window.scrollX,
                  y: y + window.scrollY,
                  width,
                  height,
                };
              };
              return {
                status: root.querySelector('.studio-save-state')!.textContent,
                fullStatusWidth: (() => {
                  const full = root.querySelector('.studio-save-state-full')!;
                  return { available: full.clientWidth, text: full.scrollWidth };
                })(),
                name: rect(root.querySelector('input')!),
                controls: elements.map(rect),
              };
            });
            expect(result.status).toBe(intended);
            // Preserve a 260px name field wherever the viewport can accommodate it.
            // At enlarged phone text allow only the available toolbar content width.
            const available = await toolbar
              .locator('.studio-toolbar-main')
              .evaluate((el) => el.clientWidth);
            expect(result.name.width).toBeGreaterThanOrEqual(Math.min(260, available) - 1);
            return result;
          };
          const baseline = await measure('Checking saved work…');
          expect(baseline.controls.map(({ name }) => name)).toEqual([
            ...(fileActions ? ['Back up project', 'Open project', 'Save to library'] : []),
            'Undo',
            'Redo',
            'Project',
            'Save to library',
            'Back up project',
            'Open project',
            'Use these settings for new instruments',
            'Open library',
            'Download OP-XY preset',
          ]);
          const measurements = [baseline];
          const record = async (text: string) => {
            await expect(status).toHaveText(text);
            measurements.push(await measure(text));
          };
          await page.evaluate(() => window.toolbarStorage.release());
          await record('Ready to edit');
          // Hold the native autosave timer until both idle-state assertions finish.
          // IndexedDB completion control below holds Saving, not this earlier state.
          const browserNow = await page.evaluate(() => Date.now());
          await page.clock.pauseAt(new Date(browserNow + 60_000));
          await page.evaluate(() => {
            window.toolbarStorage.saving = true;
          });
          await name.fill(`${workspace} layout`);
          await record('Unsaved changes');
          await page.clock.resume();
          await record('Saving…');
          await expect
            .poll(() => page.evaluate(() => window.toolbarStorage.pending.length))
            .toBeGreaterThan(0);
          await page.evaluate(() => window.toolbarStorage.release());
          await record('Saved in this browser');
          await page.evaluate(() => {
            window.toolbarStorage.fail = true;
          });
          await name.fill(`${workspace} quota`);
          await record('Save failed · Retry');
          const alert = toolbar.getByRole('alert');
          await expect(alert).toHaveText('Toolbar storage quota exceeded');
          await expect(alert).toBeVisible();
          // This test opened Project to measure its actions. Dismiss it before
          // exercising Retry, then reopen it for the remaining geometry samples.
          await projectMenu.click();
          const retry = toolbar.getByRole('button', { name: 'Retry save', exact: true });
          await retry.scrollIntoViewIfNeeded();
          await expect(retry).toBeVisible();
          await expect(retry).toBeInViewport({ ratio: 1 });
          const attempts = await page.evaluate(() => window.toolbarStorage.puts);
          await page.evaluate(() => {
            window.toolbarStorage.fail = false;
          });
          await retry.click();
          await expect
            .poll(() => page.evaluate(() => window.toolbarStorage.puts))
            .toBeGreaterThan(attempts);
          await expect(status).toHaveText('Saved in this browser');
          await projectMenu.click();
          // Reset scrolling before comparing absolute viewport rectangles.
          await page.evaluate(() => window.scrollTo(0, 0));
          await record('Saved in this browser');
          const other = await context.newPage();
          await other.route('**/*', (route) =>
            route.fulfill({ contentType: 'text/html', body: '<title>Competing tab</title>' }),
          );
          await other.goto('/');
          await writeCompetingRevision(other);
          await other.close();
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await record('Save failed · Retry');
          await expect(alert).toContainText('another tab');
          await expect(alert).toBeVisible();
          await expect(retry).toHaveCount(0);
          await testInfo.attach('toolbar-geometry', {
            body: JSON.stringify({ width, fontPercent, fileActions, measurements }),
            contentType: 'application/json',
          });
          const shifts = measurements.flatMap(({ status, controls, name }) =>
            [...controls, name].flatMap((control, index) =>
              (['x', 'y', 'width', 'height'] as const).flatMap((axis) => {
                const base = [...baseline.controls, baseline.name][index];
                const shift = control[axis] - base[axis];
                return Math.abs(shift) > 0.5
                  ? [{ status, control: control.name, axis, shift }]
                  : [];
              }),
            ),
          );
          expect(
            shifts,
            'No action or name field may move or resize by more than 0.5 CSS px',
          ).toEqual([]);
        });
      }
    }
  }
}

// A viewport breakpoint is not a container breakpoint: measure the real offset
// each time, including font-scaled padding and any surrounding content constraints.
async function resizeToolbarContainer(page: Page, main: Locator, target: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const offset = await main.evaluate((element) => window.innerWidth - element.clientWidth);
    await page.setViewportSize({ width: target + offset, height: 900 });
    if ((await main.evaluate((element) => element.clientWidth)) === target) break;
  }
  await expect.poll(() => main.evaluate((element) => element.clientWidth)).toBe(target);
}

async function toolbarLayout(toolbar: Locator) {
  return toolbar.evaluate((root) => {
    const main = root.querySelector('.studio-toolbar-main')!;
    const bounds = (element: Element) => {
      const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
      return { x, y, width, height, right, bottom };
    };
    const status = main.querySelector('.studio-save-state')!;
    const full = status.querySelector('.studio-save-state-full')!;
    const short = status.querySelector('.studio-save-state-short')!;
    const name = main.querySelector('.studio-name-field')!;
    const actions = main.querySelector('.studio-toolbar-actions')!;
    const fullStyle = getComputedStyle(full);
    return {
      container: main.clientWidth,
      rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
      toolbar: bounds(root),
      main: bounds(main),
      name: bounds(name),
      label: bounds(name.querySelector('span')!),
      nameGap: parseFloat(getComputedStyle(name).columnGap),
      input: bounds(name.querySelector('input')!),
      status: bounds(status),
      actions: bounds(actions),
      controls: Array.from(actions.children)
        .filter((element) => element.getBoundingClientRect().width > 0)
        .map(bounds),
      full: {
        ...bounds(full),
        clipped: fullStyle.position === 'absolute' && fullStyle.clip !== 'auto',
        scrollWidth: full.scrollWidth,
        clientWidth: full.clientWidth,
      },
      short: {
        ...bounds(short),
        display: getComputedStyle(short).display,
        text: getComputedStyle(short, '::before').content,
        scrollWidth: short.scrollWidth,
        clientWidth: short.clientWidth,
      },
    };
  });
}

function expectNoToolbarOverlap(layout: Awaited<ReturnType<typeof toolbarLayout>>) {
  const groups = [layout.name, layout.status, layout.actions];
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i];
    expect(a.x).toBeGreaterThanOrEqual(layout.main.x - 1);
    expect(a.right).toBeLessThanOrEqual(layout.main.right + 1);
    for (const b of groups.slice(i + 1)) {
      const horizontal = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      expect(horizontal <= 1 || vertical <= 1, 'toolbar groups do not overlap').toBe(true);
    }
  }
  for (const control of layout.controls) {
    expect(control.x).toBeGreaterThanOrEqual(layout.actions.x - 1);
    expect(control.right).toBeLessThanOrEqual(layout.actions.right + 1);
  }
}

for (const workspace of ['drum', 'multisample'] as const) {
  for (const fileActions of [false, true]) {
    for (const fontPercent of [100, 200]) {
      // max-width:1500px caps the 200% container at 1370px after the measured
      // offset. 59.75rem (1912px) and 64rem (2048px) cannot be reached by resizing.
      const breakpoints = fontPercent === 100 ? [12, 32, 59.75, 64] : [12, 32];
      for (const breakpoint of breakpoints) {
        for (const side of [-1, 1]) {
          test(`${workspace}: ${fileActions ? 'file actions' : 'editor'} real container ${breakpoint}rem${side < 0 ? '-1' : '+1'}px ${fontPercent}%`, async ({
            page,
          }, testInfo) => {
            await page.setViewportSize({ width: 1280, height: 900 });
            await installToolbarStorageControl(page);
            await page.goto(`/#/studio/${fileActions ? 'transfer' : workspace}`);
            if (fileActions)
              await page.getByLabel('Instrument to save or download').selectOption(workspace);
            await page.addStyleTag({ content: `html { font-size: ${fontPercent}% !important; }` });
            await page.evaluate(() => document.fonts.ready);
            const toolbar = page.getByRole('region', {
              name: 'Instrument project controls',
              exact: true,
            });
            const main = toolbar.locator('.studio-toolbar-main');
            const status = toolbar.getByRole('status');
            const rootFont = await page.evaluate(() =>
              parseFloat(getComputedStyle(document.documentElement).fontSize),
            );
            const boundary = breakpoint * rootFont;
            await resizeToolbarContainer(page, main, boundary + side);
            if (!fileActions && fontPercent === 100 && breakpoint === 59.75 && side === -1) {
              const actions = (await toolbar.locator('.studio-toolbar-actions').boundingBox())!;
              const name = (await toolbar.locator('.studio-name-field').boundingBox())!;
              expect(
                actions.y,
                'actions stack below the name before the one-row threshold',
              ).toBeGreaterThanOrEqual(name.y + name.height);
            }
            const layout = await toolbarLayout(toolbar);
            if (side < 0) expect(layout.container).toBeLessThan(boundary);
            else expect(layout.container).toBeGreaterThan(boundary);
            expect(layout.input.width).toBeGreaterThanOrEqual(Math.min(260, layout.container) - 1);
            expectNoToolbarOverlap(layout);
            const compact =
              !fileActions &&
              fontPercent === 100 &&
              layout.container >= 59.75 * rootFont &&
              layout.container <= 64 * rootFont;
            if (!fileActions && fontPercent === 100 && layout.container > 59.75 * rootFont) {
              expect(
                Math.abs(
                  layout.name.y +
                    layout.name.height / 2 -
                    (layout.status.y + layout.status.height / 2),
                ),
              ).toBeLessThanOrEqual(1);
              expect(
                Math.abs(
                  layout.name.y +
                    layout.name.height / 2 -
                    (layout.actions.y + layout.actions.height / 2),
                ),
              ).toBeLessThanOrEqual(1);
              expect(layout.toolbar.height).toBeLessThanOrEqual(64);
              if (breakpoint === 59.75) {
                expect(
                  layout.name.width,
                  'one-row name group retains at least 10% slack at the threshold',
                ).toBeGreaterThanOrEqual((layout.label.width + layout.nameGap + 260) * 1.1);
              }
            } else {
              expect(layout.actions.y).toBeGreaterThanOrEqual(
                Math.max(layout.name.bottom, layout.status.bottom),
              );
            }
            await expect(status).toMatchAriaSnapshot('- status: Checking saved work…');
            await expect(status).toHaveText('Checking saved work…');
            if (compact) {
              expect(layout.short.display).not.toBe('none');
              expect(layout.short.text).toBe('"Checking…"');
              expect(layout.short.width).toBeGreaterThan(0);
              expect(layout.short.scrollWidth).toBeLessThanOrEqual(layout.short.clientWidth);
              expect(layout.full.clipped).toBe(true);
              const lineHeight = await status.evaluate((element) =>
                parseFloat(getComputedStyle(element).lineHeight),
              );
              expect(layout.short.height).toBeLessThanOrEqual(lineHeight + 1);
            } else {
              expect(layout.short.display).toBe('none');
              expect(layout.full.clipped).toBe(false);
              await expect(status.locator('.studio-save-state-full')).toBeVisible();
            }
            await testInfo.attach('toolbar-container-boundary', {
              body: JSON.stringify({ breakpoint, side, fontPercent, fileActions, layout }),
              contentType: 'application/json',
            });
          });
        }
      }
      if (fontPercent === 200) {
        test(`${workspace}: ${fileActions ? 'file actions' : 'editor'} 200% maximum container stays stacked below 59.75rem`, async ({
          page,
        }, testInfo) => {
          await page.setViewportSize({ width: 3000, height: 900 });
          await installToolbarStorageControl(page);
          await page.goto(`/#/studio/${fileActions ? 'transfer' : workspace}`);
          if (fileActions)
            await page.getByLabel('Instrument to save or download').selectOption(workspace);
          await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
          await page.evaluate(() => document.fonts.ready);
          const toolbar = page.getByRole('region', {
            name: 'Instrument project controls',
            exact: true,
          });
          const main = toolbar.locator('.studio-toolbar-main');
          const at3000 = await main.evaluate((element) => element.clientWidth);
          await page.setViewportSize({ width: 4000, height: 900 });
          const layout = await toolbarLayout(toolbar);
          expect(layout.container, 'container has reached its production width cap').toBe(at3000);
          expect(layout.container).toBeLessThan(59.75 * layout.rootFont);
          expect(layout.actions.y).toBeGreaterThanOrEqual(
            Math.max(layout.name.bottom, layout.status.bottom),
          );
          expectNoToolbarOverlap(layout);
          await expect(toolbar.getByRole('status')).toMatchAriaSnapshot(
            '- status: Checking saved work…',
          );
          expect(layout.short.display).toBe('none');
          expect(layout.full.clipped).toBe(false);
          await testInfo.attach('toolbar-maximum-container', {
            body: JSON.stringify({ viewport: 4000, offset: 4000 - layout.container, layout }),
            contentType: 'application/json',
          });
        });
      }
    }
  }
}

for (const workspace of ['drum', 'multisample'] as const) {
  test(`${workspace}: compact labels retain one full-text live region across real save states`, async ({
    page,
    context,
  }) => {
    await page.clock.install();
    await installToolbarStorageControl(page);
    await page.goto(`/#/studio/${workspace}`);
    await page.evaluate(() => document.fonts.ready);
    const toolbar = page.getByRole('region', { name: 'Instrument project controls', exact: true });
    const main = toolbar.locator('.studio-toolbar-main');
    const rootFont = await page.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    await resizeToolbarContainer(page, main, 59.75 * rootFont);
    const status = toolbar.getByRole('status');
    const name = toolbar.getByRole('textbox', { name: 'Instrument name', exact: true });
    const check = async (full: string, short: string) => {
      await expect(status).toHaveCount(1);
      await expect(status).toHaveText(full);
      await expect(status).toMatchAriaSnapshot(`- status: ${full}`);
      await expect(status.locator('.studio-save-state-short')).toHaveAttribute(
        'aria-hidden',
        'true',
      );
      await expect(status.locator('.studio-save-state-short')).toHaveAttribute('data-label', short);
      const layout = await toolbarLayout(toolbar);
      expect(layout.short.text).toBe(JSON.stringify(short));
      expect(layout.short.display).not.toBe('none');
      expect(layout.short.scrollWidth).toBeLessThanOrEqual(layout.short.clientWidth);
      expect(layout.full.clipped).toBe(true);
      if (layout.container === 59.75 * rootFont) {
        expect(
          layout.name.width,
          'name slack at the inclusive lower compact-band edge',
        ).toBeGreaterThanOrEqual((layout.label.width + layout.nameGap + 260) * 1.1);
      }
    };
    await check('Checking saved work…', 'Checking…');
    await page.evaluate(() => window.toolbarStorage.release());
    await check('Ready to edit', 'Ready');
    const browserNow = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(new Date(browserNow + 60_000));
    await page.evaluate(() => {
      window.toolbarStorage.saving = true;
    });
    await name.fill('Compact status');
    await check('Unsaved changes', 'Unsaved');
    await page.clock.resume();
    await check('Saving…', 'Saving…');
    await expect
      .poll(() => page.evaluate(() => window.toolbarStorage.pending.length))
      .toBeGreaterThan(0);
    await page.evaluate(() => window.toolbarStorage.release());
    await check('Saved in this browser', 'Saved');
    await page.evaluate(() => {
      window.toolbarStorage.fail = true;
    });
    await name.fill('Compact quota');
    await check('Save failed · Retry', 'Save failed');
    await expect(toolbar.getByRole('alert')).toHaveText('Toolbar storage quota exceeded');
    await page.evaluate(() => {
      window.toolbarStorage.fail = false;
    });
    await toolbar.getByRole('button', { name: 'Retry save', exact: true }).click();
    await check('Saved in this browser', 'Saved');
    const other = await context.newPage();
    await other.route('**/*', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<title>Competing tab</title>' }),
    );
    await other.goto('/');
    await writeCompetingRevision(other);
    await other.close();
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await check('Save failed · Retry', 'Save failed');
    await expect(toolbar.getByRole('alert')).toContainText('another tab');
    await expect(toolbar.getByRole('button', { name: 'Retry save', exact: true })).toHaveCount(0);
    await resizeToolbarContainer(page, main, 64 * rootFont);
    await check('Save failed · Retry', 'Save failed');
  });
}
