import { test, expect, type Page } from './control-audit-test';
import { gotoWorkspace, openDrumAdvanced } from './workspace-actions';

async function loadKeyboard(page: Page) {
  await gotoWorkspace(page, 'drum');
  await openDrumAdvanced(page);
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const instrument = page.getByRole('region', {
    name: 'Drum pad instrument, 10 of 24 loaded',
    exact: true,
  });
  await expect(instrument).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const guide = page.locator('details[aria-label="First preset guide"]');
  await expect(guide).not.toHaveAttribute('open', '');
  await guide.locator('summary').click();
  await expect(guide.getByRole('button', { name: 'Dismiss guide', exact: true })).toBeVisible();
  return instrument;
}

test('pinned drum keyboard stays visible and plays through the last Advanced settings control', async ({
  page,
}, testInfo) => {
  const instrument = await loadKeyboard(page);
  const origin = await instrument.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const pin = instrument.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(instrument).toHaveCSS('position', 'sticky');
  const group = instrument.getByRole('group', { name: 'Drum keyboard', exact: true });
  await expect(group).not.toHaveCSS('touch-action', 'none');
  if (testInfo.project.use.hasTouch) {
    const nonPads = group.locator(
      '.studio-mobile-bank, .studio-mobile-bank-tabs, .studio-mobile-bank-tabs button, .studio-mobile-pad-grid, .studio-pad-row, .studio-desktop-pad-slot',
    );
    expect(await nonPads.count()).toBeGreaterThan(0);
    for (const area of await nonPads.all())
      await expect(area).not.toHaveCSS('touch-action', 'none');
  }
  await page.evaluate(() => {
    document.documentElement.dataset.n6Played = '0';
    window.addEventListener('opstudio-sample-played', () => {
      document.documentElement.dataset.n6Played = String(
        Number(document.documentElement.dataset.n6Played) + 1,
      );
    });
  });
  const keys = [
    /^(SD1 drum key S|Pad 3, SD1)/,
    /^(RIM drum key D|Pad 5, RIM)/,
    /^(KD1 drum key A|Pad 1, KD1)/,
  ];
  const lastControl = page
    .locator('details[aria-label="First preset guide"]')
    .getByRole('button', { name: 'Dismiss guide', exact: true });
  for (const [index, requested] of [origin + 150, origin + 350, 'last-control'].entries()) {
    const maximum = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    const requestedTop =
      requested === 'last-control'
        ? await lastControl.evaluate(
            (el) => el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 24,
          )
        : Number(requested);
    const target = Math.max(0, Math.min(requestedTop, maximum));
    await page.evaluate((top) => window.scrollTo(0, top), target);
    await expect
      .poll(() => page.evaluate((top) => Math.abs(window.scrollY - top), target))
      .toBeLessThanOrEqual(2);
    await expect
      .poll(() => instrument.evaluate((el) => Math.round(el.getBoundingClientRect().top)))
      .toBe(10);
    if (requested === 'last-control') await expect(lastControl).toBeInViewport({ ratio: 1 });
    const pad = instrument.getByRole('button', { name: keys[index] });
    await expect(pad).toHaveCSS('touch-action', 'none');
    await expect(pad).not.toHaveAttribute('aria-current', 'true');
    expect(
      await pad.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        return (
          rect.top >= 0 &&
          rect.bottom <= window.innerHeight &&
          el.contains(
            document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
          )
        );
      }),
    ).toBe(true);
    if (testInfo.project.use.hasTouch) await pad.tap();
    else await pad.click();
    await expect(pad).toHaveAttribute('aria-pressed', 'false');
    await expect(pad).toHaveAttribute('aria-current', 'true');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.dataset.n6Played))
      .toBe(String(index + 1));
    await expect
      .poll(() => instrument.evaluate((el) => Math.round(el.getBoundingClientRect().top)))
      .toBe(10);
    await expect
      .poll(() => page.evaluate((top) => Math.abs(window.scrollY - top), target))
      .toBeLessThanOrEqual(2);
  }
  // Observe the final count after the usual delayed compatibility-click window.
  await page.waitForTimeout(350);
  expect(await page.evaluate(() => document.documentElement.dataset.n6Played)).toBe(
    String(keys.length),
  );
});

test('pinned drum keyboard hides in Try and Export and returns pinned in Prepare', async ({
  page,
}, testInfo) => {
  const instrument = await loadKeyboard(page);
  const origin = await instrument.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const pin = instrument.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  await expect(pin).toHaveAttribute('aria-pressed', 'false');
  await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  const region = page.getByRole('region', {
    name: 'Drum pad instrument, 10 of 24 loaded',
    exact: true,
    includeHidden: true,
  });
  const workflow = page.getByRole('navigation', { name: 'Drum workflow' });
  const nativeTap = async (point: { x: number; y: number }) => {
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(point.x, point.y);
    else await page.mouse.click(point.x, point.y);
  };
  const choosePhase = async (name: RegExp) => {
    const notice = page.locator('aside.studio-pwa-notice[role="status"]');
    const dismissNotice = notice.getByRole('button', { name: /^(Later|Got it)$/ });
    const button = workflow.getByRole('button', { name });
    const measure = async () => {
      // Keep the real control below the pinned keyboard instead of centring it under it.
      const top = await button.evaluate((el) =>
        Math.max(0, el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 48),
      );
      await page.evaluate((target) => window.scrollTo(0, target), top);
      await expect
        .poll(() => page.evaluate((target) => Math.abs(window.scrollY - target), top))
        .toBeLessThanOrEqual(1);
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
          }),
      );
      await expect(button).toBeInViewport({ ratio: 1 });
      return button.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const x = bounds.left + bounds.width / 2,
          y = bounds.top + bounds.height / 2;
        const hit = document.elementFromPoint(x, y);
        const keyboard = document.querySelector('.studio-drum-surface');
        return {
          x,
          y,
          reachable: el.contains(hit),
          coveredByNotice: Boolean(hit?.closest('aside.studio-pwa-notice[role="status"]')),
          button: bounds.toJSON(),
          keyboard: keyboard?.getBoundingClientRect().toJSON(),
          hit: hit ? `${hit.tagName}.${hit.className}` : null,
          scrollY: window.scrollY,
        };
      });
    };
    let target = await measure();
    // The service worker can asynchronously announce offline-ready or an update.
    // Only those allowlisted app notices may be acknowledged, and only on a measured obstruction.
    for (
      let acknowledged = 0;
      acknowledged < 2 && !target.reachable && target.coveredByNotice;
      acknowledged++
    ) {
      await expect(dismissNotice).toBeVisible();
      await expect(dismissNotice).toBeInViewport({ ratio: 1 });
      const dismiss = await dismissNotice.evaluate((el) => {
        const bounds = el.getBoundingClientRect();
        const x = bounds.left + bounds.width / 2,
          y = bounds.top + bounds.height / 2;
        return { x, y, reachable: el.contains(document.elementFromPoint(x, y)) };
      });
      expect(dismiss.reachable).toBe(true);
      await nativeTap(dismiss);
      await expect(notice).toBeHidden();
      target = await measure();
    }
    expect(target.reachable, JSON.stringify(target)).toBe(true);
    // Native coordinate input preserves the measured position; no forced click or keyboard bypass.
    await nativeTap(target);
  };
  await choosePhase(/Try the kit/);
  await expect(region).toHaveCount(1);
  await expect(region).toBeHidden();
  await choosePhase(/Export/);
  await expect(region).toHaveCount(1);
  await expect(region).toBeHidden();
  await choosePhase(/Prepare/);
  await expect(region).toBeVisible();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(region).toHaveCSS('position', 'sticky');
  const target = origin + 150;
  await page.evaluate((top) => window.scrollTo(0, top), target);
  await expect
    .poll(() => region.evaluate((el) => Math.round(el.getBoundingClientRect().top)))
    .toBe(10);
});

test.describe('browser-native touch scrolling', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('a real touch swipe over the bank-tab gap scrolls the page', async ({
    page,
    browserName,
  }) => {
    test.skip(
      browserName !== 'chromium',
      'Native swipe requires Chromium CDP Input.dispatchTouchEvent; Playwright Touchscreen is tap-only and WebKit has no CDP session. Native iOS swipe remains an owner device check.',
    );
    const instrument = await loadKeyboard(page);
    const tabs = instrument.getByRole('group', { name: 'Drum pad bank' });
    await tabs.scrollIntoViewIfNeeded();
    const gap = await tabs.evaluate((el) => {
      const buttons = el.querySelectorAll('button');
      const left = buttons[0]?.getBoundingClientRect(),
        right = buttons[1]?.getBoundingClientRect();
      if (!left || !right) throw new Error('Both bank tabs are required');
      return { x: (left.right + right.left) / 2, y: left.top + left.height / 2 };
    });
    expect(
      await page.evaluate(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.classList.contains('studio-mobile-bank-tabs'),
        gap,
      ),
    ).toBe(true);
    await expect(tabs).not.toHaveCSS('touch-action', 'none');
    const before = await page.evaluate(() => window.scrollY);
    const session = await page.context().newCDPSession(page);
    try {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ ...gap, id: 1 }],
      });
      const distance = Math.min(180, gap.y - 20);
      expect(distance).toBeGreaterThan(40);
      for (let step = 1; step <= 12; step++) {
        await session.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: gap.x, y: gap.y - (distance * step) / 12, id: 1 }],
        });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before + 30);
    } finally {
      await session.detach();
    }
  });
});
