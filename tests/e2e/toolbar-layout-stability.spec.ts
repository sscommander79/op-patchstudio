import { expect, test, type Page } from '@playwright/test';
import type { AppAction } from '../../src/context/AppContext';
import { gotoWorkspace } from './workspace-actions';

// Instrument only the disposable Vite response, never the production application.
// Real provider dispatch/reducer/history and the complete workspace stay in use.
test.skip(process.env.PLAYWRIGHT_PRODUCTION === '1', 'Requires the test-only Vite response seam');
test.beforeEach(async ({ page }) => {
  await page.route('**/src/context/AppContext.tsx', async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const marker = 'const state = history.present;';
    expect(source.split(marker)).toHaveLength(2);
    await route.fulfill({
      response,
      body: source.replace(marker, `${marker} window.__toolbarLayoutDispatch = dispatch;`),
    });
  });
});

async function dispatch(page: Page, action: AppAction) {
  await page.evaluate((action) => {
    (
      window as typeof window & { __toolbarLayoutDispatch: (action: AppAction) => void }
    ).__toolbarLayoutDispatch(action);
  }, action);
}

const states = [
  { status: 'checking', text: 'Checking saved work…' },
  { status: 'saving', text: 'Saving…' },
  { status: 'saved', text: 'Saved in this browser' },
  { status: 'error', text: 'Save failed · Retry', error: 'Storage is unavailable.' },
  { status: 'error', text: 'Save failed · Retry', error: 'Project changed in another tab.' },
  { status: 'idle', text: 'Unsaved changes' },
] as const;

for (const workspace of ['drum', 'multisample'] as const) {
  for (const viewport of [undefined, { width: 390, height: 640 }, { width: 1280, height: 720 }]) {
    test(`${workspace}: actions stay fixed across save states at ${viewport ? `${viewport.width}x${viewport.height}` : 'project viewport'}`, async ({
      page,
    }, testInfo) => {
      if (viewport) await page.setViewportSize(viewport);
      await gotoWorkspace(page, workspace);
      const toolbar = page.getByRole('region', {
        name: 'Instrument project controls',
        exact: true,
      });
      const status = toolbar.locator('.studio-save-state');
      // Let real startup/autosave finish before taking control of metadata only.
      await expect(status).toHaveText('Ready to edit');
      const name = toolbar.getByRole('textbox', { name: 'Instrument name', exact: true });
      const original = await name.inputValue();
      await toolbar.locator('.studio-project-menu summary').click();
      const controls = toolbar.locator(
        '.studio-toolbar-actions > button, .studio-project-menu summary, .studio-project-menu-popover button',
      );
      const measure = () =>
        controls.evaluateAll((elements) =>
          elements.map((element) => {
            const { x, y, width, height } = element.getBoundingClientRect();
            return { name: element.textContent!.trim(), x, y, width, height };
          }),
        );
      const baseline = await measure();
      expect(baseline.map(({ name }) => name)).toEqual([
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
      const measurements = [{ state: 'Ready to edit', controls: baseline }];
      await name.fill(`${original} layout`);
      await expect(status).toHaveText('Saved in this browser');
      for (const state of states) {
        await dispatch(page, {
          type: 'SET_SESSION_SAVE_STATUS',
          payload: { status: state.status, error: 'error' in state ? state.error : null },
        });
        await expect(status).toHaveText(state.text);
        measurements.push({
          state: `${state.text}${'error' in state ? ` (${state.error})` : ''}`,
          controls: await measure(),
        });
      }
      await testInfo.attach('toolbar-geometry', {
        body: JSON.stringify({ viewport: page.viewportSize(), measurements }, null, 2),
        contentType: 'application/json',
      });
      const shifts = measurements.flatMap(({ state, controls }) =>
        controls.flatMap((control, index) =>
          (['x', 'y', 'width', 'height'] as const).flatMap((axis) => {
            const shift = control[axis] - baseline[index][axis];
            return Math.abs(shift) > 0.5 ? [{ state, control: control.name, axis, shift }] : [];
          }),
        ),
      );
      expect(shifts, 'No action may move or resize by more than 0.5 CSS px').toEqual([]);
    });
  }
}
