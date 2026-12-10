import { expect, test } from '@playwright/test';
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
          await page.clock.pauseAt(new Date(Date.now() + 60_000));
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
