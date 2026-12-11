import { test, expect } from './control-audit-test';
import { gotoWorkspace, openDrumAdvanced } from './workspace-actions';

test('pinned drum keyboard stays visible and plays after scrolling', async ({ page }, testInfo) => {
  await gotoWorkspace(page, 'drum');
  await openDrumAdvanced(page);
  await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
  const instrument = page.getByRole('region', {
    name: 'Drum pad instrument, 10 of 24 loaded',
    exact: true,
  });
  await expect(instrument).toBeVisible();
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  const pin = instrument.getByRole('button', { name: 'Pin drum pads to the top of the screen' });
  if ((await pin.getAttribute('aria-pressed')) !== 'true') await pin.click();
  await expect(pin).toHaveAttribute('aria-pressed', 'true');
  await expect(instrument).toHaveCSS('position', 'sticky');
  const origin = await instrument.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const pad = instrument.getByRole('button', { name: /^(KD1 drum key A|Pad 1, KD1)/ });
  await expect(instrument.getByRole('group', { name: 'Drum keyboard' })).toHaveCSS(
    'touch-action',
    'none',
  );
  await page.evaluate(() => {
    document.documentElement.dataset.n6Played = '0';
    window.addEventListener('opstudio-sample-played', () => {
      document.documentElement.dataset.n6Played = String(
        Number(document.documentElement.dataset.n6Played) + 1,
      );
    });
  });
  for (const [index, distance] of [150, 350].entries()) {
    await page.evaluate((top) => window.scrollTo(0, top), origin + distance);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(origin + 100);
    await expect
      .poll(() => instrument.evaluate((el) => Math.round(el.getBoundingClientRect().top)))
      .toBe(10);
    expect(
      await pad.evaluate((el) => {
        const rect = el.getBoundingClientRect();
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2;
        return (
          rect.top >= 0 &&
          rect.bottom <= window.innerHeight &&
          el.contains(document.elementFromPoint(x, y))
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
  }
});
