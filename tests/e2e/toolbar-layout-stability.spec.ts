import { expect, test, type Locator, type Page } from '@playwright/test';
import { installToolbarStorageControl, writeCompetingRevision } from './toolbar-storage-control';

for (const workspace of ['drum', 'multisample'] as const) {
  for (const fileActions of [false, true]) {
    for (const fontPercent of [100, 200]) {
      // Preserve the original viewport samples, including the legacy 52rem-based
      // widths. These are not container edges; retargeting them is an owner item.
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
          // Hold Checking until the rendered toolbar/menu webfonts have loaded.
          // Otherwise a fallback-font swap can look like save-state movement.
          await page.evaluate(() => document.fonts.ready);
          const measure = async (intended: string) => {
            const result = await controls.evaluateAll((elements) => {
              const root = elements[0].closest('.studio-toolbar')!;
              const nameGroup = root.querySelector('.studio-name-field')!;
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
                nameGroupWidth: nameGroup.getBoundingClientRect().width,
                nameLabelWidth: nameGroup.querySelector('span')!.getBoundingClientRect().width,
                nameGap: parseFloat(getComputedStyle(nameGroup).columnGap),
                rootFont: parseFloat(getComputedStyle(document.documentElement).fontSize),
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
            if (!fileActions && available >= Math.max(59.75 * result.rootFont, 956)) {
              expect(
                result.nameGroupWidth,
                `${workspace}/${width}px/${fontPercent}%/${intended}: >=10% one-row name slack`,
              ).toBeGreaterThanOrEqual((result.nameLabelWidth + result.nameGap + 260) * 1.1);
            }
            if (width === 390) {
              const full = status.locator('.studio-save-state-full');
              await expect(full, `${fontPercent}%/${intended}: full phone sentence`).toBeVisible();
              const text = await full.evaluate((element) => {
                const style = getComputedStyle(element);
                return {
                  whiteSpace: style.whiteSpace,
                  textOverflow: style.textOverflow,
                  lineHeight: parseFloat(style.lineHeight),
                  height: element.getBoundingClientRect().height,
                  scrollWidth: element.scrollWidth,
                  clientWidth: element.clientWidth,
                  scrollHeight: element.scrollHeight,
                  clientHeight: element.clientHeight,
                };
              });
              const label = `${workspace}/${fileActions}/${fontPercent}%/${intended}`;
              expect(text.whiteSpace, label).not.toBe('nowrap');
              expect(text.textOverflow, label).not.toBe('ellipsis');
              expect(text.scrollWidth, label).toBeLessThanOrEqual(text.clientWidth);
              expect(text.scrollHeight, label).toBeLessThanOrEqual(text.clientHeight);
              expect(text.height, `${label}: at most two lines`).toBeLessThanOrEqual(
                2 * text.lineHeight + 1,
              );
            }
            return result;
          };
          const baseline = await measure('Checking saved work…');
          expect(baseline.controls.map(({ name }) => name)).toEqual([
            ...(fileActions ? ['Back up project', 'Open project'] : []),
            'Undo',
            'Redo',
            'Project',
            'Back up project',
            'Open project',
            'Use these settings for new instruments',
            'Save',
            'Download for OP-XY',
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
async function resizeToolbarContainer(
  page: Page,
  main: Locator,
  target: number,
  context = `${target}px container`,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    // Against the width that was set. `innerWidth` on a phone is as wide as whatever sticks out of
    // the page, so an offset taken from it changes with every width.
    const { width } = page.viewportSize()!;
    const offset = width - (await main.evaluate((element) => element.clientWidth));
    await page.setViewportSize({ width: target + offset, height: 900 });
    if ((await main.evaluate((element) => element.clientWidth)) === target) break;
  }
  await expect
    .poll(() => main.evaluate((element) => element.clientWidth), { message: context })
    .toBe(target);
}

async function toolbarLayout(toolbar: Locator) {
  return toolbar.evaluate((root) => {
    const main = root.querySelector('.studio-toolbar-main')!;
    const bounds = (element: Element) => {
      const { x, y, width, height, right, bottom } = element.getBoundingClientRect();
      return {
        x: x + scrollX,
        y: y + scrollY,
        width,
        height,
        right: right + scrollX,
        bottom: bottom + scrollY,
      };
    };
    const status = main.querySelector('.studio-save-state')!;
    const full = status.querySelector('.studio-save-state-full')!;
    const short = status.querySelector('.studio-save-state-short')!;
    const name = main.querySelector('.studio-name-field')!;
    const actions = main.querySelector('.studio-toolbar-actions')!;
    const fullStyle = getComputedStyle(full);
    return {
      container: main.clientWidth,
      viewport: innerWidth,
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

type ToolbarLayout = Awaited<ReturnType<typeof toolbarLayout>>;

function expectNoToolbarOverlap(layout: ToolbarLayout, context: string) {
  const groups = [layout.name, layout.status, layout.actions];
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i];
    expect(a.x, context).toBeGreaterThanOrEqual(layout.main.x - 1);
    expect(a.right, context).toBeLessThanOrEqual(layout.main.right + 1);
    for (const b of groups.slice(i + 1)) {
      const horizontal = Math.min(a.right, b.right) - Math.max(a.x, b.x);
      const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
      expect(horizontal <= 1 || vertical <= 1, `${context}: toolbar groups do not overlap`).toBe(
        true,
      );
    }
  }
  for (const control of layout.controls) {
    expect(control.x, context).toBeGreaterThanOrEqual(layout.actions.x - 1);
    expect(control.right, context).toBeLessThanOrEqual(layout.actions.right + 1);
  }
}

function expectStableToolbarControls(
  baseline: ToolbarLayout,
  current: ToolbarLayout,
  context: string,
) {
  const old = [baseline.name, baseline.input, ...baseline.controls];
  const next = [current.name, current.input, ...current.controls];
  expect(next.length, context).toBe(old.length);
  for (let index = 0; index < next.length; index++) {
    for (const axis of ['x', 'y', 'width', 'height'] as const) {
      expect(
        Math.abs(next[index][axis] - old[index][axis]),
        `${context}: control ${index} ${axis} movement`,
      ).toBeLessThanOrEqual(0.5);
    }
  }
}

for (const workspace of ['drum', 'multisample'] as const) {
  for (const fileActions of [false, true]) {
    for (const fontPercent of [75, 100, 125, 200]) {
      test(`${workspace}: ${fileActions ? 'file actions' : 'editor'} consolidated real container edges ${fontPercent}%`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({ width: 1280, height: 900 });
        await installToolbarStorageControl(page);
        await page.goto(`/#/studio/${fileActions ? 'transfer' : workspace}`);
        if (fileActions)
          await page.getByLabel('Instrument to save or download').selectOption(workspace);
        await page.addStyleTag({ content: `html { font-size: ${fontPercent}% !important; }` });
        const toolbar = page.getByRole('region', {
          name: 'Instrument project controls',
          exact: true,
        });
        const main = toolbar.locator('.studio-toolbar-main');
        const status = toolbar.getByRole('status');
        await expect(status).toHaveText('Checking saved work…');
        await page.evaluate(() => document.fonts.ready);
        const rootFont = await page.evaluate(() =>
          parseFloat(getComputedStyle(document.documentElement).fontSize),
        );
        // The 1500px page cap leaves at most 1370px at 200% after the measured
        // offset: the 59.75rem/67.5rem edges are unreachable, not test-only widened.
        const boundaries = [
          ...(fontPercent === 125
            ? []
            : [
                { label: '12rem', pixels: 12 * rootFont },
                { label: '32rem', pixels: 32 * rootFont },
              ]),
          ...(fontPercent === 200
            ? []
            : [
                { label: '59.75rem', pixels: 59.75 * rootFont },
                // The old 64rem edge is masked; the transition is at 67.5rem/1080px.
                { label: '64rem', pixels: 64 * rootFont },
                // The transfer page is at most 1328px wide at 125%. Its actions always have their own
                // row, so this edge changes nothing there, and the earlier one stays as a sample.
                fileActions && fontPercent === 125
                  ? { label: '65rem', pixels: 65 * rootFont }
                  : { label: '67.5rem', pixels: 67.5 * rootFont },
              ]),
          ...(fontPercent === 125
            ? []
            : [
                { label: '956px', pixels: 956 },
                // Retain the old full-row floor as a masked regression sample.
                { label: '1023px', pixels: 1023 },
                { label: '1080px', pixels: 1080 },
              ]),
        ];
        // At 75% the pixel floors mask the rem edges; at 125% rem guards decide.
        // At 100% 59.75rem/956px and 67.5rem/1080px coincide. At 200% the
        // unreachable rem floors keep both sides of every px sample stacked.
        for (const boundary of boundaries) {
          for (const side of [-1, 1]) {
            const context = `${workspace}/${fileActions ? 'transfer' : 'editor'} ${fontPercent}% ${boundary.label}${side < 0 ? '-1' : '+1'}px`;
            await test.step(context, async () => {
              await resizeToolbarContainer(page, main, boundary.pixels + side, context);
              const layout = await toolbarLayout(toolbar);
              if (side < 0) expect(layout.container, context).toBeLessThan(boundary.pixels);
              else expect(layout.container, context).toBeGreaterThan(boundary.pixels);
              expect(layout.input.width, context).toBeGreaterThanOrEqual(
                Math.min(260, layout.container) - 1,
              );
              expectNoToolbarOverlap(layout, context);
              const oneRow = !fileActions && layout.container >= Math.max(59.75 * rootFont, 956);
              const compact = oneRow && layout.container <= Math.max(67.5 * rootFont, 1080);
              if (oneRow) {
                expect(
                  Math.abs(
                    layout.name.y +
                      layout.name.height / 2 -
                      (layout.status.y + layout.status.height / 2),
                  ),
                  context,
                ).toBeLessThanOrEqual(1);
                expect(
                  Math.abs(
                    layout.name.y +
                      layout.name.height / 2 -
                      (layout.actions.y + layout.actions.height / 2),
                  ),
                  context,
                ).toBeLessThanOrEqual(1);
                expect(layout.toolbar.height, context).toBeLessThanOrEqual(64);
                expect(
                  layout.name.width,
                  `${context}: >=10% name slack in every one-row sample`,
                ).toBeGreaterThanOrEqual((layout.label.width + layout.nameGap + 260) * 1.1);
                const lineHeight = await status.evaluate((element) =>
                  parseFloat(getComputedStyle(element).lineHeight),
                );
                expect((compact ? layout.short : layout.full).height, context).toBeLessThanOrEqual(
                  lineHeight + 1,
                );
              } else {
                expect(layout.actions.y, context).toBeGreaterThanOrEqual(
                  Math.max(layout.name.bottom, layout.status.bottom),
                );
              }
              // The phone media rule masks both 32rem edges at 75% and 100%.
              // Its name/status transition is independently observable at 200%.
              // Both 12rem action-column edges are below 640px and observable.
              if (boundary.label === '32rem') {
                if (side < 0)
                  expect(layout.status.y, context).toBeGreaterThanOrEqual(layout.name.bottom);
                else if (layout.viewport > 640) {
                  expect(
                    Math.abs(
                      layout.name.y +
                        layout.name.height / 2 -
                        (layout.status.y + layout.status.height / 2),
                    ),
                    context,
                  ).toBeLessThanOrEqual(1);
                }
              }
              if (boundary.label === '12rem') {
                const columns = new Set(layout.controls.map((control) => Math.round(control.x)));
                if (side < 0) expect(columns.size, `${context}: one action column`).toBe(1);
                else
                  expect(
                    columns.size,
                    `${context}: multiple action columns`,
                  ).toBeGreaterThanOrEqual(2);
              }
              if (layout.actions.y >= Math.max(layout.name.bottom, layout.status.bottom)) {
                expect(
                  layout.short.display,
                  `${context}: stacked actions never show short labels`,
                ).toBe('none');
              }
              await expect(status, context).toMatchAriaSnapshot('- status: Checking saved work…');
              await expect(status, context).toHaveText('Checking saved work…');
              if (compact) {
                expect(layout.short.display, context).not.toBe('none');
                expect(layout.short.text, context).toBe('"Checking…"');
                expect(layout.short.width, context).toBeGreaterThan(0);
                expect(layout.short.scrollWidth, context).toBeLessThanOrEqual(
                  layout.short.clientWidth,
                );
                expect(layout.full.clipped, context).toBe(true);
                const lineHeight = await status.evaluate((element) =>
                  parseFloat(getComputedStyle(element).lineHeight),
                );
                expect(layout.short.height, context).toBeLessThanOrEqual(lineHeight + 1);
              } else {
                expect(layout.short.display, context).toBe('none');
                expect(layout.full.clipped, context).toBe(false);
                await expect(status.locator('.studio-save-state-full'), context).toBeVisible();
              }
              await testInfo.attach(`toolbar-container-boundary-${boundary.label}-${side}`, {
                body: JSON.stringify({
                  breakpoint: boundary.label,
                  side,
                  fontPercent,
                  fileActions,
                  layout,
                }),
                contentType: 'application/json',
              });
            });
          }
        }
        if (fontPercent === 100 && !fileActions) {
          for (const viewport of [1024, 1440]) {
            await test.step(`${workspace}: ${viewport}px viewport contract`, async () => {
              await page.setViewportSize({ width: viewport, height: 900 });
              const layout = await toolbarLayout(toolbar);
              expect(layout.toolbar.height).toBeLessThanOrEqual(64);
              expect(layout.container).toBeGreaterThanOrEqual(Math.max(59.75 * rootFont, 956));
              expect(layout.name.width).toBeGreaterThanOrEqual(
                (layout.label.width + layout.nameGap + 260) * 1.1,
              );
              if (viewport === 1024) {
                expect(layout.container).toBe(958);
                expect(layout.short.display).not.toBe('none');
              }
            });
          }
        }
        if (fontPercent === 75) {
          for (const edge of [1023, 1080]) {
            await test.step(`${workspace}/${fileActions}: 75% equality at ${edge}px`, async () => {
              await resizeToolbarContainer(page, main, edge);
              const layout = await toolbarLayout(toolbar);
              expect(
                Math.abs(layout.main.width - edge),
                'exact bounding-box equality',
              ).toBeLessThan(0.01);
              expectNoToolbarOverlap(layout, `${edge}px equality`);
              if (!fileActions) {
                expect(layout.name.width).toBeGreaterThanOrEqual(
                  (layout.label.width + layout.nameGap + 260) * 1.1,
                );
                expect(layout.short.display).not.toBe('none');
                expect(layout.toolbar.height).toBeLessThanOrEqual(64);
              } else {
                expect(layout.actions.y).toBeGreaterThanOrEqual(
                  Math.max(layout.name.bottom, layout.status.bottom),
                );
                expect(layout.short.display).toBe('none');
              }
            });
          }
        }
        if (fontPercent === 200) {
          const context = `${workspace}/${fileActions ? 'transfer' : 'editor'} 200% maximum container`;
          await page.setViewportSize({ width: 3000, height: 900 });
          const at3000 = await main.evaluate((element) => element.clientWidth);
          await page.setViewportSize({ width: 4000, height: 900 });
          const layout = await toolbarLayout(toolbar);
          expect(layout.container, `${context}: production width cap`).toBe(at3000);
          expect(layout.container, context).toBeLessThan(59.75 * layout.rootFont);
          expect(layout.actions.y, context).toBeGreaterThanOrEqual(
            Math.max(layout.name.bottom, layout.status.bottom),
          );
          expectNoToolbarOverlap(layout, context);
          await expect(status, context).toMatchAriaSnapshot('- status: Checking saved work…');
          expect(layout.short.display, context).toBe('none');
          expect(layout.full.clipped, context).toBe(false);
          await testInfo.attach('toolbar-maximum-container', {
            body: JSON.stringify({ viewport: 4000, offset: 4000 - layout.container, layout }),
            contentType: 'application/json',
          });
        }
        if (fontPercent === 75) {
          // At an 8px root, 62rem would sit inside the old rem-only compact band
          // and the <=640px phone layout. The pixel floor must keep labels full.
          await page.addStyleTag({ content: 'html { font-size: 50% !important; }' });
          const smallRoot = await page.evaluate(() =>
            parseFloat(getComputedStyle(document.documentElement).fontSize),
          );
          const context = `${workspace}/${fileActions ? 'transfer' : 'editor'} 8px root, 62rem phone container`;
          await resizeToolbarContainer(page, main, 62 * smallRoot, context);
          const layout = await toolbarLayout(toolbar);
          expect(layout.viewport, context).toBeLessThanOrEqual(640);
          expect(layout.actions.y, context).toBeGreaterThanOrEqual(
            Math.max(layout.name.bottom, layout.status.bottom),
          );
          expect(layout.short.display, context).toBe('none');
          expect(layout.full.clipped, context).toBe(false);
          expectNoToolbarOverlap(layout, context);
        }
      });
    }
  }
}

for (const workspace of ['drum', 'multisample'] as const) {
  for (const { edge, fontPercent } of [
    { edge: 956, fontPercent: 100 },
    { edge: 1024, fontPercent: 100 },
    ...(workspace === 'drum' ? [{ edge: 956, fontPercent: 75 }] : []),
  ]) {
    test(`${workspace}: compact labels and stable controls across real save states at ${edge}px container${fontPercent === 100 ? '' : ` ${fontPercent}%`}`, async ({
      page,
      context,
    }, testInfo) => {
      await page.clock.install();
      await installToolbarStorageControl(page);
      await page.goto(`/#/studio/${workspace}`);
      await page.addStyleTag({ content: `html { font-size: ${fontPercent}% !important; }` });
      const toolbar = page.getByRole('region', {
        name: 'Instrument project controls',
        exact: true,
      });
      const main = toolbar.locator('.studio-toolbar-main');
      const rootFont = await page.evaluate(() =>
        parseFloat(getComputedStyle(document.documentElement).fontSize),
      );
      const status = toolbar.getByRole('status');
      const name = toolbar.getByRole('textbox', { name: 'Instrument name', exact: true });
      await expect(status).toHaveText('Checking saved work…');
      await page.evaluate(() => document.fonts.ready);
      await resizeToolbarContainer(page, main, edge);
      const measurements: Array<{ status: string; layout: ToolbarLayout }> = [];
      const check = async (full: string, short: string) => {
        const label = `${workspace}/${edge}px/${full}`;
        await expect(status, label).toHaveCount(1);
        await expect(status, label).toHaveText(full);
        await expect(status, label).toMatchAriaSnapshot(`- status: ${full}`);
        await expect(status.locator('.studio-save-state-short'), label).toHaveAttribute(
          'aria-hidden',
          'true',
        );
        await expect(status.locator('.studio-save-state-short'), label).toHaveAttribute(
          'data-label',
          short,
        );
        const layout = await toolbarLayout(toolbar);
        expect(layout.short.text, label).toBe(JSON.stringify(short));
        expect(layout.short.display, label).not.toBe('none');
        expect(layout.short.scrollWidth, label).toBeLessThanOrEqual(layout.short.clientWidth);
        expect(layout.full.clipped, label).toBe(true);
        expect(layout.container, label).toBeGreaterThanOrEqual(Math.max(59.75 * rootFont, 956));
        expect(Math.abs(layout.main.width - edge), `${label}: exact equality`).toBeLessThan(0.01);
        expect(
          layout.name.width,
          `${label}: >=10% name slack in every one-row state`,
        ).toBeGreaterThanOrEqual((layout.label.width + layout.nameGap + 260) * 1.1);
        expectNoToolbarOverlap(layout, label);
        if (measurements.length) expectStableToolbarControls(measurements[0].layout, layout, label);
        measurements.push({ status: full, layout });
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
      await testInfo.attach('compact-toolbar-save-state-geometry', {
        body: JSON.stringify({ edge, workspace, measurements }),
        contentType: 'application/json',
      });
    });
  }
}

for (const width of [390, 320]) {
  for (const fileActions of [false, true]) {
    test(`the open project menu lies within a screen of ${width}px (${fileActions ? 'file actions' : 'editor'})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.goto(`/#/studio/${fileActions ? 'transfer' : 'drum'}`, {
        waitUntil: 'domcontentloaded',
      });
      const menu = page.locator('details.studio-project-menu');
      await menu.locator('summary').click();
      const actions = menu.getByRole('button');
      await expect(actions).toHaveCount(3);
      for (const action of await actions.all()) {
        const box = (await action.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
      }
    });
  }
}
