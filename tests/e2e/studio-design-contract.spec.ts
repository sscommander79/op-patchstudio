import { nativeControlKeys } from './keyboard-policy';
import { expect, test, type Locator, type Page } from './control-audit-test';
import { drumAdvanced, showDrumPads, instrumentSource, recordDrumSound } from './workspace-actions';

// Semantic and layout contract for the unified launch surface and the drum workbench.
// These assertions are independent of the pixel baselines in tests/visual, so a re-recorded
// screenshot cannot approve a structural regression. See docs/design-system/studio-launch-contract.md.

const production = process.env.PLAYWRIGHT_PRODUCTION === '1';

async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  expect(bounds, 'element should be rendered').not.toBeNull();
  return bounds!;
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

// Resolves a CSS colour expression to the browser's computed rgb() string for comparison.
async function resolveColor(page: Page, value: string) {
  return page.evaluate((color) => {
    const probe = document.createElement('span');
    probe.style.color = color;
    document.body.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }, value);
}

// WCAG contrast ratio between an element's text colour and the solid background of `backgroundOf`.
async function contrast(
  foreground: Locator,
  backgroundOf: Locator,
  property: 'color' | 'fill' = 'color',
) {
  const channels = (value: string) =>
    value
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map(Number);
  const luminance = ([r, g, b]: number[]) => {
    const [lr, lg, lb] = [r, g, b].map((channel) => {
      const c = channel / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  };
  const fg = luminance(
    channels(
      await foreground.evaluate(
        (element, key) => getComputedStyle(element)[key as 'color'],
        property,
      ),
    ),
  );
  const bg = luminance(
    channels(await backgroundOf.evaluate((element) => getComputedStyle(element).backgroundColor)),
  );
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
}

async function openLaunch(page: Page) {
  await page.goto('/#/studio/overview', { waitUntil: 'domcontentloaded' });
  const launch = page.getByRole('region', { name: 'What are you working on?' });
  await expect(launch).toBeVisible();
  return launch;
}

test.describe('unified launch surface', () => {
  test.skip(
    ({ isMobile }) => isMobile,
    'Desktop contract; the narrow contract below covers small screens.',
  );

  test('desktop: one horizontal header, one launch row, and nothing below it', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const launch = await openLaunch(page);

    await expect(page.locator('.studio-shell-brand')).toHaveCount(1);
    await expect(page.locator('.studio-shell-sidebar, .studio-app-header')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Workspace' })).toHaveCount(1);
    const primary = page.getByRole('navigation', { name: 'Workspace' }).getByRole('button');
    await expect(primary).toHaveText(['Overview', 'Library', 'Copy to OP-XY']);
    const primaryTops = await primary.evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
    expect(new Set(primaryTops).size).toBe(1);
    await expect(page.getByRole('navigation', { name: 'Tools' })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(['What are you working on?']);

    const modules = launch.getByRole('article');
    await expect(modules).toHaveCount(3);
    await expect(modules.getByRole('heading', { level: 2 })).toHaveText([
      'Drum kit',
      'Playable instrument',
      'OP-XY tracks',
    ]);
    const moduleBoxes = await Promise.all([0, 1, 2].map((index) => box(modules.nth(index))));
    for (const bounds of moduleBoxes) {
      expect(Math.abs(bounds.y - moduleBoxes[0].y)).toBeLessThanOrEqual(2);
      expect(Math.abs(bounds.width - moduleBoxes[0].width)).toBeLessThanOrEqual(4);
      expect(Math.abs(bounds.height - moduleBoxes[0].height)).toBeLessThanOrEqual(2);
    }
    for (const [index, kind] of ['pad-map', 'note-range', 'tracks'].entries()) {
      const diagram = modules.nth(index).locator(`[data-launch-diagram="${kind}"]`);
      await expect(diagram).toHaveAttribute('role', 'img');
      const bounds = await box(diagram);
      expect(bounds.height, `${kind} diagram height`).toBeGreaterThanOrEqual(96);
      expect(
        bounds.height / moduleBoxes[index].height,
        `${kind} diagram share of module`,
      ).toBeGreaterThanOrEqual(0.3);
      expect(
        bounds.width / moduleBoxes[index].width,
        `${kind} diagram width`,
      ).toBeGreaterThanOrEqual(0.85);
    }
    await expect(modules.nth(1).locator('[data-zone]')).toHaveCount(24);
    await expect(modules.nth(0).locator('[data-pad-illustration]')).toHaveCount(6);
    const padPositions = await modules
      .nth(0)
      .locator('.studio-launch-pad')
      .evaluateAll((pads) =>
        pads.map((pad) => ({ x: pad.getAttribute('x'), y: pad.getAttribute('y') })),
      );
    expect(new Set(padPositions.map((pad) => pad.x)).size).toBe(3);
    expect(new Set(padPositions.map((pad) => pad.y)).size).toBe(2);
    const padDiagram = await box(modules.nth(0).locator('[data-launch-diagram="pad-map"]'));
    const firstPad = await box(modules.nth(0).locator('.studio-launch-pad').first());
    const lastPad = await box(modules.nth(0).locator('.studio-launch-pad').last());
    expect(Math.abs(firstPad.x - padDiagram.x)).toBeLessThan(1);
    expect((lastPad.x + lastPad.width - firstPad.x) / padDiagram.width).toBeGreaterThan(0.95);
    const padHeading = await box(modules.nth(0).locator('.studio-launch-module-heading'));
    expect(Math.abs(firstPad.x - padHeading.x)).toBeLessThan(1);
    await expect(modules.nth(0).locator('[data-percussion]')).toHaveCount(6);
    await expect(launch.getByRole('button')).toHaveCount(3);

    // Compact: the whole launch surface fits in one 1440×1000 desktop viewport.
    const launchBox = await box(launch);
    expect(launchBox.y + launchBox.height).toBeLessThanOrEqual(1000);
    await noHorizontalOverflow(page);
  });

  test('keyboard order follows the launch hierarchy and every target is operable', async ({
    page,
  }) => {
    const { forward, backward } = await nativeControlKeys(page.context());
    await page.setViewportSize({ width: 1440, height: 1000 });
    await openLaunch(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'What are you working on?' }),
    ).toBeFocused();
    const launch = page.getByRole('region', { name: 'What are you working on?' });
    const order = ['Open kit', 'Choose a source', 'Record OP-XY tracks'];
    for (const name of order) {
      await page.keyboard.press(forward);
      await expect(launch.getByRole('button', { name, exact: true })).toBeFocused();
      const outline = await page.evaluate(
        () => getComputedStyle(document.activeElement!).outlineStyle,
      );
      expect(outline, `${name} shows a focus outline`).not.toBe('none');
    }
    await page.keyboard.press(backward);
    await page.keyboard.press(backward);
    await expect(page.getByRole('button', { name: 'Open kit', exact: true })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/studio\/drum$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'where are your drum sounds?' }),
    ).toBeVisible();
  });

  test('task calls to action open their tools directly, without a page in between', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const launch = await openLaunch(page);

    await launch.getByRole('button', { name: 'Open kit', exact: true }).click();
    await expect(page).toHaveURL(/#\/studio\/drum$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'where are your drum sounds?' }),
    ).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name: 'Overview' })
      .click();
    await launch.getByRole('button', { name: 'Choose a source', exact: true }).click();
    await instrumentSource(page, 'Record an instrument').click();
    const recorder = page.getByRole('dialog', { name: 'Record an instrument', exact: true });
    await expect(recorder).toBeVisible({ timeout: 20_000 });
    await expect(recorder).toContainText(
      'Choose the sound on your instrument, or open it in your music software. Then play a test note.',
    );
    await recorder.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page).toHaveURL(/#\/studio\/multisample$/);

    await page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name: 'Overview' })
      .click();
    await recordDrumSound(page);
    const one = page.getByRole('dialog', { name: 'Record one sound', exact: true });
    await expect(one).toBeVisible({ timeout: 20_000 });
    await expect(one.getByLabel('Sound comes from')).toBeFocused();
    await expect(one.getByRole('button', { name: 'Play a test note' })).toHaveCount(0);
    await one.getByRole('button', { name: 'Close', exact: true }).click();

    await page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name: 'Overview' })
      .click();
    await expect(
      page.getByRole('heading', { name: 'What are you working on?', exact: true }),
    ).toBeVisible();
    await launch.getByRole('button', { name: 'Record OP-XY tracks', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Record OP-XY tracks', exact: true }),
    ).toBeVisible({ timeout: 20_000 });
  });

  test('semantic colour: neutral actions, cyan loaded, orange selected, red destructive', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    const launch = await openLaunch(page);
    const cyan = await resolveColor(page, 'var(--studio-system-cyan)');
    const red = await resolveColor(page, 'var(--studio-system-red)');
    const background = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);

    for (const name of ['Choose a source', 'Record OP-XY tracks', 'Open kit']) {
      expect(await background(launch.getByRole('button', { name, exact: true }))).not.toBe(cyan);
    }
    await launch.getByRole('button', { name: 'Open kit', exact: true }).click();
    await showDrumPads(page);
    expect(
      await background(page.getByRole('button', { name: 'Download for OP-XY', exact: true })),
    ).not.toBe(cyan);
    await drumAdvanced(page).click();
    expect(
      await background(page.getByRole('button', { name: 'Load demo kit', exact: true })),
    ).not.toBe(cyan);
    expect(await background(page.getByRole('button', { name: 'Focus', exact: true }))).not.toBe(
      cyan,
    );
    expect(
      await background(page.getByRole('button', { name: 'Add sounds', exact: true })),
    ).not.toBe(cyan);
    expect(
      await page
        .getByRole('button', { name: 'Reset whole instrument' })
        .evaluate((element) => getComputedStyle(element).borderLeftColor),
    ).toBe(red);

    await page.getByRole('button', { name: 'Load demo kit', exact: true }).click();
    await expect(
      page.getByRole('region', { name: 'Drum pad instrument, 10 of 24 loaded' }),
    ).toBeVisible();
    const loaded = page
      .locator('[data-drum-pad][data-pad-state="loaded"]:not([data-pad-selected])')
      .first();
    expect(
      await loaded
        .locator('.drum-design-cap-locator')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
    ).toBe('rgb(80, 167, 210)');
    const selected = page.locator('[data-drum-pad][data-pad-selected="true"]').first();
    expect(await selected.evaluate((element) => getComputedStyle(element).outlineColor)).toBe(
      'rgb(80, 167, 210)',
    );
    await expect(selected).toHaveCSS('outline-width', '3px');
    await expect(page.locator('.drum-design-context')).toContainText('10 / 24 pads loaded');
    await page
      .getByRole('navigation', { name: 'Workspace' })
      .getByRole('button', { name: 'Overview' })
      .click();
    await expect(launch.getByText('10 / 24 pads loaded')).toBeVisible();
    expect(
      await launch
        .getByText('10 / 24 pads loaded')
        .evaluate((element) => getComputedStyle(element, '::before').backgroundColor),
    ).toBe(cyan);
  });

  test('build identity is exposed and matches the server that delivered it', async ({ page }) => {
    await openLaunch(page);
    const html = page.locator('html');
    const mode = production ? 'production' : 'development';
    await expect(html).toHaveAttribute('data-opstudio-mode', mode);
    await expect(html).toHaveAttribute('data-opstudio-version', /^\d+\.\d+\.\d+$/);
    const buildId = await html.getAttribute('data-opstudio-build');
    expect(buildId).toBeTruthy();
    await expect(page.locator(`footer [data-opstudio-build="${buildId}"]`)).toHaveText(
      new RegExp(`^v\\d+\\.\\d+\\.\\d+ · ${production ? '' : 'dev '}build ${buildId!.slice(-8)}$`),
    );
    if (!production) {
      const served = await page.evaluate(async () =>
        (await fetch('/__opstudio/build.json', { cache: 'no-store' })).json(),
      );
      expect(served).toMatchObject({ buildId, mode: 'development' });
    }
    await expect(
      page.getByText('This tab is running a different build from the local server.'),
    ).toHaveCount(0);
  });
});

test.describe('narrow launch and drum workbench', () => {
  test('medium launch keeps one row with aligned actions', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 1100 });
    const launch = await openLaunch(page);
    const modules = launch.getByRole('article');
    const bounds = await Promise.all([0, 1, 2].map((index) => box(modules.nth(index))));
    expect(Math.abs(bounds[0].y - bounds[1].y)).toBeLessThan(2);
    expect(Math.abs(bounds[0].y - bounds[2].y)).toBeLessThan(2);
    expect(Math.abs(bounds[0].width - bounds[2].width)).toBeLessThan(2);
    const actions = await Promise.all(
      [0, 1, 2].map((index) => box(modules.nth(index).locator('.studio-launch-cta'))),
    );
    expect(Math.abs(actions[0].y - actions[1].y)).toBeLessThan(2);
    expect(Math.abs(actions[0].y - actions[2].y)).toBeLessThan(2);
    await noHorizontalOverflow(page);
  });

  test('narrow launch stacks modules without overflow and keeps 44px targets', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const launch = await openLaunch(page);
    const modules = launch.getByRole('article');
    const boxes = await Promise.all([0, 1, 2].map((index) => box(modules.nth(index))));
    expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].y + boxes[0].height);
    expect(boxes[2].y).toBeGreaterThanOrEqual(boxes[1].y + boxes[1].height);
    for (const bounds of boxes) expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    for (const target of await launch.getByRole('button').all()) {
      const bounds = await box(target);
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
    }
    for (const meta of await launch.locator('.studio-launch-meta').all()) {
      expect(await meta.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
        true,
      );
    }
    await noHorizontalOverflow(page);
  });

  for (const width of [1440, 1024]) {
    test(`desktop drum workbench at ${width}px: compact header zone, keyboard above editor, bounded keys, quiet EMPTY labels`, async ({
      page,
      isMobile,
    }, testInfo) => {
      test.skip(isMobile, 'Desktop contract');
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#/studio/drum', { waitUntil: 'domcontentloaded' });
      await showDrumPads(page);
      await expect(page.getByRole('group', { name: 'Drum keyboard', exact: true })).toBeVisible();

      const toolbar = await box(page.getByRole('region', { name: 'Instrument project controls' }));
      expect(toolbar.height, 'project toolbar is a single compact row').toBeLessThanOrEqual(64);
      const compactGeometry = await page.locator('.studio-toolbar-main').evaluate((main) => {
        const bounds = (selector: string) => {
          const { x, y, width, height } = main.querySelector(selector)!.getBoundingClientRect();
          return { x, y, width, height };
        };
        const name = main.querySelector('.studio-name-field')!;
        return {
          containerWidth: main.clientWidth,
          name: bounds('.studio-name-field'),
          label: bounds('.studio-name-field > span'),
          input: bounds('.studio-name-field input'),
          status: bounds('.studio-save-state'),
          actions: bounds('.studio-toolbar-actions'),
          nameGap: parseFloat(getComputedStyle(name).columnGap),
        };
      });
      await testInfo.attach('compact-toolbar-geometry', {
        body: JSON.stringify(compactGeometry),
        contentType: 'application/json',
      });
      // Leave room for platform font differences above the usable 260px input minimum.
      const requiredNameWidth = compactGeometry.label.width + compactGeometry.nameGap + 260;
      expect(
        compactGeometry.name.width,
        'name group has at least 10% width slack',
      ).toBeGreaterThanOrEqual(requiredNameWidth * 1.1);
      // cab49ea places the full-width hardware keyboard above the focused editor.
      const performance = await box(
        page.getByRole('group', { name: 'Drum keyboard', exact: true }),
      );
      const editor = await box(
        page.getByRole('region', { name: 'Focused sample editor', exact: true }),
      );
      expect(editor.y).toBeGreaterThanOrEqual(performance.y + performance.height - 2);
      expect(editor.x + editor.width).toBeLessThanOrEqual(width);
      for (const key of await page
        .getByRole('group', { name: 'Drum keyboard', exact: true })
        .getByRole('button')
        .all()) {
        const bounds = await box(key);
        expect(bounds.x).toBeGreaterThanOrEqual(performance.x);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(performance.x + performance.width);
      }
      await drumAdvanced(page).click();
      const demo = page.getByRole('region', { name: 'Studio Seed demo kit', exact: true });
      await expect(demo).toBeVisible();
      await testInfo.attach('disclosed-drum-layout', {
        body: JSON.stringify({
          width,
          demo: await box(demo),
          keyboard: performance,
          editor,
          toolbar,
        }),
        contentType: 'application/json',
      });
      await drumAdvanced(page).click();
      await expect(demo).toBeHidden();
      const statuses = page.locator('.studio-desktop-pad-banks .studio-drum-pad-status');
      await expect(statuses).toHaveCount(24);
      const visibleEmpty = await statuses.evaluateAll(
        (labels) =>
          labels.filter(
            (label) => label.textContent === 'EMPTY' && getComputedStyle(label).clipPath === 'none',
          ).length,
      );
      expect(visibleEmpty, 'EMPTY is not repeated visually under empty pads').toBe(0);
      await expect(
        page.getByRole('button', { name: 'SD1 drum key S', exact: true }),
      ).toHaveAccessibleDescription('EMPTY');
      await expect(
        page.getByRole('button', { name: 'KD1 drum key A', exact: true }),
      ).toHaveAccessibleDescription('SELECTED');

      // The one count of the kit is readable, and the help on the dark tray as well.
      const header = page.locator('.studio-drum-surface > .studio-performance-header');
      const context = page.locator('.drum-design-context'),
        count = context.getByText('0 / 24 pads loaded', { exact: true });
      await expect(count).toBeVisible();
      expect(
        await contrast(count, page.locator('.drum-design')),
        'loaded count contrast',
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        await contrast(header.locator('.fa-question-circle'), header),
        'help icon contrast',
      ).toBeGreaterThanOrEqual(3);
      await expect(
        page.getByRole('region', { name: 'Drum pad instrument, 0 of 24 loaded' }),
      ).toBeVisible();
      const toolbarRegion = page.getByRole('region', { name: 'Instrument project controls' });
      expect(
        await contrast(toolbarRegion.locator('.studio-save-state'), toolbarRegion),
        'save state contrast',
      ).toBeGreaterThanOrEqual(4.5);

      // The empty selected-pad panel is sized by its content, not a fixed tall block.
      const emptyPanel = await box(
        page
          .getByRole('region', { name: 'Focused sample editor', exact: true })
          .locator('.drum-sound-identity'),
      );
      expect(emptyPanel.height, 'empty selected-pad panel height').toBeLessThanOrEqual(150);
      await noHorizontalOverflow(page);
    });
  }

  for (const width of [900, 390]) {
    test(`drum workbench collapses to one column without overflow at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/#/studio/drum', { waitUntil: 'domcontentloaded' });
      await showDrumPads(page);
      await expect(page.getByRole('group', { name: 'Drum keyboard', exact: true })).toBeVisible();
      const performance = await box(
        page.getByRole('group', { name: 'Drum keyboard', exact: true }),
      );
      const editor = await box(
        page.getByRole('region', { name: 'Focused sample editor', exact: true }),
      );
      expect(editor.y).toBeGreaterThanOrEqual(performance.y + performance.height - 2);
      expect(editor.x + editor.width).toBeLessThanOrEqual(width);
      await noHorizontalOverflow(page);
    });
  }
});

// Real history events, rather than a manually dispatched jsdom event. Kept in the workflow functional list.
test('legacy Devices URLs normalize to Overview and Back returns to the copy page', async ({
  page,
}) => {
  await page.goto('/#/studio/devices');
  await expect(
    page.getByRole('heading', { name: 'What are you working on?', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/overview$/);
  await page.getByRole('button', { name: 'Copy to OP-XY', exact: true }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/transfer$/);
  await page.evaluate(() => {
    window.location.hash = '#/studio/devices';
  });
  await expect(
    page.getByRole('heading', { name: 'What are you working on?', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/overview$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/studio\/transfer$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Copy to OP-XY', exact: true }),
  ).toBeVisible();

  // pushState emits no route event: Back must normalize an unseen stale entry.
  await page.evaluate(() => {
    history.pushState(null, '', '#/studio/devices');
    history.pushState(null, '', '#/studio/library');
  });
  await page.goBack();
  await expect(
    page.getByRole('heading', { level: 1, name: 'What are you working on?', exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/#\/studio\/overview$/);
});
